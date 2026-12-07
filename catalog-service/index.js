// index.js — Cake Catalog Microservice (MongoDB version)
// Responsibilities: list cakes, get cake by id, filter by name/category/price range.
const express = require('express');
const cors = require('cors');
const { ObjectId } = require('mongodb');
const { connectDB, getDB } = require('./db');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 4001;

app.get('/health', (req, res) => res.json({ status: 'UP', service: 'catalog-service' }));

// GET /cakes?name=choc&category=Chocolate&minPrice=100&maxPrice=700
app.get('/cakes', async (req, res) => {
  try {
    const { name, category, minPrice, maxPrice } = req.query;
    const filter = {};

    if (name) filter.name = { $regex: name, $options: 'i' };
    if (category) filter.category = category;
    if (minPrice || maxPrice) {
      filter.price = {};
      if (minPrice) filter.price.$gte = Number(minPrice);
      if (maxPrice) filter.price.$lte = Number(maxPrice);
    }

    const cakes = await getDB().collection('cakes').find(filter).toArray();
    res.json(cakes);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch cakes', details: err.message });
  }
});

// GET /cakes/:id — details of a single cake
app.get('/cakes/:id', async (req, res) => {
  try {
    if (!ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: 'Invalid cake id' });
    }
    const cake = await getDB().collection('cakes').findOne({ _id: new ObjectId(req.params.id) });
    if (!cake) return res.status(404).json({ error: 'Cake not found' });
    res.json(cake);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch cake', details: err.message });
  }
});

// POST /cakes — add a new cake to the catalog.
// Body: { name, description, category, price, available, imageUrl }
// "available" and "description"/"imageUrl" are optional; everything else
// is required. This endpoint is intentionally left open (no login
// required) for this capstone — in a real system you'd restrict it to an
// admin role via the API Gateway, the same way /api/order is restricted
// to logged-in customers.
app.post('/cakes', async (req, res) => {
  try {
    const { name, description, category, price, available, imageUrl } = req.body;

    if (!name || !category || price === undefined) {
      return res.status(400).json({ error: 'name, category, and price are required' });
    }
    if (typeof price !== 'number' || price < 0) {
      return res.status(400).json({ error: 'price must be a non-negative number' });
    }

    const cake = {
      name,
      description: description || '',
      category,
      price,
      available: available === undefined ? true : Boolean(available),
      imageUrl: imageUrl || ''
    };

    const result = await getDB().collection('cakes').insertOne(cake);
    res.status(201).json({ _id: result.insertedId, ...cake });
  } catch (err) {
    res.status(500).json({ error: 'Failed to create cake', details: err.message });
  }
});

// Connect to MongoDB first, THEN start listening — avoids handling
// requests before the database connection is ready.
connectDB()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Catalog service running on port ${PORT}`);
    });
  })
  .catch(err => {
    console.error('Failed to connect to MongoDB:', err.message);
    process.exit(1);
  });
