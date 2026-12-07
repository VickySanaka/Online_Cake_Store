// index.js — Authentication Microservice
// Responsibilities: user registration, login, issuing JWTs. The API
// Gateway is the only service that verifies these tokens on incoming
// requests — this service's only job is to create accounts and hand out
// tokens when credentials are correct.
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { ObjectId } = require('mongodb');
const { connectDB, getDB } = require('./db');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 4006;

// IMPORTANT: this secret must be IDENTICAL to the one used by api-gateway
// (which is the service that actually verifies tokens on every request).
// A default is provided so the project runs out of the box for the
// capstone; change it (and set the same value in both .env files) before
// using this anywhere beyond a class assignment.
const JWT_SECRET = process.env.JWT_SECRET || 'cakedelight-dev-secret-change-in-production';
const TOKEN_EXPIRY = '7d';

function issueToken(user) {
  return jwt.sign(
    { sub: user._id.toString(), name: user.name, email: user.email },
    JWT_SECRET,
    { expiresIn: TOKEN_EXPIRY }
  );
}

app.get('/health', (req, res) => res.json({ status: 'UP', service: 'auth-service' }));

// POST /register { name, email, password }
app.post('/register', async (req, res) => {
  try {
    const { name, email, password } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({ error: 'name, email, and password are all required' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'password must be at least 6 characters' });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const passwordHash = await bcrypt.hash(password, 10);

    const users = getDB().collection('users');

    let result;
    try {
      result = await users.insertOne({
        name: name.trim(),
        email: normalizedEmail,
        passwordHash,
        createdAt: new Date()
      });
    } catch (err) {
      if (err.code === 11000) {
        return res.status(409).json({ error: 'An account with this email already exists' });
      }
      throw err;
    }

    const user = { _id: result.insertedId, name: name.trim(), email: normalizedEmail };
    const token = issueToken(user);

    res.status(201).json({
      token,
      user: { id: user._id, name: user.name, email: user.email }
    });
  } catch (err) {
    res.status(500).json({ error: 'Registration failed', details: err.message });
  }
});

// POST /login { email, password }
app.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'email and password are required' });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const user = await getDB().collection('users').findOne({ email: normalizedEmail });

    // Deliberately vague error for both "no such user" and "wrong password"
    // — doesn't leak which emails are registered.
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const match = await bcrypt.compare(password, user.passwordHash);
    if (!match) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const token = issueToken(user);
    res.json({
      token,
      user: { id: user._id, name: user.name, email: user.email }
    });
  } catch (err) {
    res.status(500).json({ error: 'Login failed', details: err.message });
  }
});

// GET /me — verifies the caller's own token and returns their profile.
// Used by the frontend on page load to check "am I still logged in?"
// without re-sending a password.
app.get('/me', async (req, res) => {
  const authHeader = req.header('Authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;

  if (!token) return res.status(401).json({ error: 'No token provided' });

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await getDB().collection('users').findOne({ _id: new ObjectId(decoded.sub) });
    if (!user) return res.status(401).json({ error: 'User no longer exists' });

    res.json({ id: user._id, name: user.name, email: user.email });
  } catch (err) {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
});

connectDB()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Auth service running on port ${PORT}`);
    });
  })
  .catch(err => {
    console.error('Failed to connect to MongoDB:', err.message);
    process.exit(1);
  });
