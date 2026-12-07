// db.js — owns its own MongoDB database ("cakedelight_auth").
const { MongoClient } = require('mongodb');

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017';
const DB_NAME = process.env.DB_NAME || 'cakedelight_auth';

let db;

async function connectDB() {
  const client = new MongoClient(MONGODB_URI);
  await client.connect();
  db = client.db(DB_NAME);

  // Emails must be unique — this is what makes "email already registered"
  // a database-level guarantee, not just an application-level check.
  await db.collection('users').createIndex({ email: 1 }, { unique: true });

  console.log(`Connected to MongoDB: ${DB_NAME}`);
  return db;
}

function getDB() {
  if (!db) throw new Error('Database not initialized — call connectDB() first');
  return db;
}

module.exports = { connectDB, getDB };
