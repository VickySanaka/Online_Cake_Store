// index.js — Order Microservice (MongoDB version)
//
// Data model note: each customer's basket is stored as ONE document in
// the "baskets" collection (_id = customerId), with an embedded "items"
// array. This is the natural MongoDB way to model a basket (vs. the
// separate basket_items table we used with SQLite). Because of this,
// basket line items are now addressed by cakeId instead of an internal
// row id — e.g. PUT /basket/items/:cakeId instead of /basket/items/:id.
const express = require('express');
const cors = require('cors');
const { ObjectId } = require('mongodb');
const { connectDB, getDB } = require('./db');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 4002;
const CATALOG_SERVICE_URL = process.env.CATALOG_SERVICE_URL || 'http://localhost:4001';
const EVENT_BUS_URL = process.env.EVENT_BUS_URL || 'http://localhost:4005';

// Identity comes from the x-customer-id / x-customer-email headers, which
// the API Gateway sets AFTER verifying the caller's JWT — this service
// never sees or checks tokens itself. Trusting these headers is safe
// specifically because only the Gateway can reach this service in a real
// deployment (it's not exposed to the public internet directly).
function getCustomerId(req) {
  return req.header('x-customer-id') || 'guest';
}

app.get('/health', (req, res) => res.json({ status: 'UP', service: 'order-service' }));

async function getOrCreateBasket(customerId) {
  const baskets = getDB().collection('baskets');
  let basket = await baskets.findOne({ _id: customerId });
  if (!basket) {
    basket = { _id: customerId, items: [] };
  }
  return basket;
}

function basketTotal(basket) {
  return basket.items.reduce((sum, i) => sum + i.price * i.quantity, 0);
}

// ---------- BASKET ----------

app.get('/basket', async (req, res) => {
  try {
    const basket = await getOrCreateBasket(getCustomerId(req));
    res.json({ customerId: basket._id, items: basket.items, total: basketTotal(basket) });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch basket', details: err.message });
  }
});

// POST /basket/items { cakeId, quantity } — validates against Catalog
// Service over REST (service-to-service communication requirement).
app.post('/basket/items', async (req, res) => {
  const { cakeId, quantity = 1 } = req.body;
  if (!cakeId) return res.status(400).json({ error: 'cakeId is required' });

  let cake;
  try {
    const response = await fetch(`${CATALOG_SERVICE_URL}/cakes/${cakeId}`);
    if (!response.ok) return res.status(404).json({ error: 'Cake not found in catalog' });
    cake = await response.json();
  } catch (err) {
    return res.status(502).json({ error: 'Catalog service unavailable', details: err.message });
  }

  if (!cake.available) {
    return res.status(400).json({ error: 'Cake is currently unavailable' });
  }

  try {
    const customerId = getCustomerId(req);
    const basket = await getOrCreateBasket(customerId);

    const existing = basket.items.find(i => i.cakeId === cake._id);
    if (existing) {
      existing.quantity += Number(quantity);
    } else {
      basket.items.push({ cakeId: cake._id, cakeName: cake.name, price: cake.price, quantity: Number(quantity) });
    }

    await getDB().collection('baskets').replaceOne({ _id: customerId }, basket, { upsert: true });
    res.status(201).json({ customerId, items: basket.items });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update basket', details: err.message });
  }
});

// PUT /basket/items/:cakeId { quantity }
app.put('/basket/items/:cakeId', async (req, res) => {
  const { quantity } = req.body;
  if (!quantity || quantity < 1) {
    return res.status(400).json({ error: 'quantity must be at least 1 (use DELETE to remove)' });
  }

  try {
    const customerId = getCustomerId(req);
    const basket = await getOrCreateBasket(customerId);
    const item = basket.items.find(i => i.cakeId === req.params.cakeId);
    if (!item) return res.status(404).json({ error: 'Basket item not found' });

    item.quantity = Number(quantity);
    await getDB().collection('baskets').replaceOne({ _id: customerId }, basket);
    res.json(item);
  } catch (err) {
    res.status(500).json({ error: 'Failed to update item', details: err.message });
  }
});

// DELETE /basket/items/:cakeId
app.delete('/basket/items/:cakeId', async (req, res) => {
  try {
    const customerId = getCustomerId(req);
    const basket = await getOrCreateBasket(customerId);
    const before = basket.items.length;
    basket.items = basket.items.filter(i => i.cakeId !== req.params.cakeId);

    if (basket.items.length === before) {
      return res.status(404).json({ error: 'Basket item not found' });
    }

    await getDB().collection('baskets').replaceOne({ _id: customerId }, basket);
    res.status(204).send();
  } catch (err) {
    res.status(500).json({ error: 'Failed to remove item', details: err.message });
  }
});

// ---------- CHECKOUT ----------

app.post('/checkout', async (req, res) => {
  try {
    const customerId = getCustomerId(req);
    const { deliveryAddress } = req.body || {};
    const basket = await getOrCreateBasket(customerId);

    if (basket.items.length === 0) {
      return res.status(400).json({ error: 'Basket is empty' });
    }

    const total = basketTotal(basket);
    const order = {
      customerId,
      items: basket.items,
      total,
      status: 'CONFIRMED',
      deliveryAddress: deliveryAddress || 'Not provided',
      createdAt: new Date()
    };

    const result = await getDB().collection('orders').insertOne(order);
    order.orderId = result.insertedId;

    // Clear the basket now that it's been converted into an order.
    await getDB().collection('baskets').replaceOne({ _id: customerId }, { _id: customerId, items: [] });

    // Publish order-completion event. Order creation already succeeded
    // above, so a temporarily-down event bus doesn't block checkout —
    // this is what keeps the architecture event-driven/decoupled.
    try {
      await fetch(`${EVENT_BUS_URL}/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventType: 'order.completed',
          payload: {
            orderId: order.orderId,
            customerId,
            customerEmail: req.header('x-customer-email'),
            total,
            status: 'CONFIRMED',
            deliveryAddress: order.deliveryAddress,
            items: basket.items
          }
        })
      });
    } catch (err) {
      console.error('Failed to publish order.completed event:', err.message);
    }

    res.status(201).json(order);
  } catch (err) {
    res.status(500).json({ error: 'Checkout failed', details: err.message });
  }
});

app.get('/orders', async (req, res) => {
  try {
    const customerId = getCustomerId(req);
    const orders = await getDB().collection('orders')
      .find({ customerId })
      .sort({ createdAt: -1 })
      .toArray();
    res.json(orders);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch orders', details: err.message });
  }
});

app.get('/orders/:id', async (req, res) => {
  try {
    if (!ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: 'Invalid order id' });
    }
    const order = await getDB().collection('orders').findOne({ _id: new ObjectId(req.params.id) });
    if (!order) return res.status(404).json({ error: 'Order not found' });
    res.json(order);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch order', details: err.message });
  }
});

connectDB()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Order service running on port ${PORT}`);
    });
  })
  .catch(err => {
    console.error('Failed to connect to MongoDB:', err.message);
    process.exit(1);
  });
