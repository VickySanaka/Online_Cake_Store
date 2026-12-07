// index.js — Rating Microservice (MongoDB version)
const express = require('express');
const cors = require('cors');
const { connectDB, getDB } = require('./db');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 4003;

// Identity comes from x-customer-id / x-customer-name headers, set by the
// API Gateway after it verifies the caller's JWT — this service trusts
// them without checking the token itself (only the Gateway can reach it).
function getCustomerId(req) {
  return req.header('x-customer-id') || 'guest';
}

app.get('/health', (req, res) => res.json({ status: 'UP', service: 'rating-service' }));

// POST /cakes/:cakeId/ratings { stars, comment } — requires login (enforced
// by the Gateway before the request ever reaches here — if there's no
// x-customer-id header, the Gateway already rejected the request).
// One rating per customer per cake — enforced by the unique index in
// db.js. Re-rating updates the existing document instead of duplicating.
// GET routes below stay public — anyone browsing can see ratings/averages
// without logging in, matching the "browse the catalog" flow.
app.post('/cakes/:cakeId/ratings', async (req, res) => {
  try {
    const { stars, comment } = req.body;
    const cakeId = req.params.cakeId;
    const customerId = getCustomerId(req);
    const customerName = req.header('x-customer-name') || 'Anonymous';

    if (!stars || stars < 1 || stars > 5) {
      return res.status(400).json({ error: 'stars must be an integer between 1 and 5' });
    }

    const ratings = getDB().collection('ratings');
    await ratings.updateOne(
      { cakeId, customerId },
      { $set: { stars, comment: comment || null, customerName, createdAt: new Date() } },
      { upsert: true }
    );

    const rating = await ratings.findOne({ cakeId, customerId });
    res.status(201).json(rating);
  } catch (err) {
    res.status(500).json({ error: 'Failed to submit rating', details: err.message });
  }
});

// GET /cakes/:cakeId/ratings
app.get('/cakes/:cakeId/ratings', async (req, res) => {
  try {
    const ratings = await getDB().collection('ratings')
      .find({ cakeId: req.params.cakeId })
      .sort({ createdAt: -1 })
      .toArray();
    res.json(ratings);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch ratings', details: err.message });
  }
});

// GET /cakes/:cakeId/ratings/summary — average + count
app.get('/cakes/:cakeId/ratings/summary', async (req, res) => {
  try {
    const cakeId = req.params.cakeId;
    const result = await getDB().collection('ratings').aggregate([
      { $match: { cakeId } },
      { $group: { _id: '$cakeId', count: { $sum: 1 }, average: { $avg: '$stars' } } }
    ]).toArray();

    if (result.length === 0) {
      return res.json({ cakeId, count: 0, average: null });
    }

    res.json({ cakeId, count: result[0].count, average: Math.round(result[0].average * 10) / 10 });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch summary', details: err.message });
  }
});

connectDB()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Rating service running on port ${PORT}`);
    });
  })
  .catch(err => {
    console.error('Failed to connect to MongoDB:', err.message);
    process.exit(1);
  });
