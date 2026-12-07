// index.js — Notification Microservice (MongoDB + real Gmail email)
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { connectDB, getDB } = require('./db');
const { sendOrderConfirmationEmail } = require('./mailer');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 4004;
const EVENT_BUS_URL = process.env.EVENT_BUS_URL || 'http://localhost:4005';
const SELF_URL = process.env.SELF_URL || `http://localhost:${PORT}`;

app.get('/health', (req, res) => res.json({ status: 'UP', service: 'notification-service' }));

// POST /events — the event bus delivers "order.completed" here.
app.post('/events', async (req, res) => {
  const { eventType, payload } = req.body;

  if (eventType !== 'order.completed') {
    return res.status(200).json({ ignored: true });
  }

  const { orderId, customerId, customerEmail, total, items } = payload;
  const itemSummary = items.map(i => `${i.quantity}x ${i.cakeName}`).join(', ');
  const message = `Hi ${customerId}, your order #${orderId} (${itemSummary}) totaling ₹${total} is confirmed!`;

  let deliveryResult;
  try {
    deliveryResult = await sendOrderConfirmationEmail(payload, customerEmail);
    console.log(`[NOTIFICATION] -> ${customerId} (${deliveryResult.mode}): ${message}`);
  } catch (err) {
    console.error('Failed to send confirmation email:', err.message);
    deliveryResult = { sent: false, mode: 'failed' };
  }

  try {
    await getDB().collection('notifications').insertOne({
      orderId: String(orderId),
      customerId,
      customerEmail: customerEmail || null,
      channel: 'EMAIL',
      message,
      status: deliveryResult.sent ? 'SENT' : (deliveryResult.mode === 'failed' ? 'FAILED' : 'LOGGED_ONLY'),
      createdAt: new Date()
    });
  } catch (err) {
    console.error('Failed to store notification record:', err.message);
  }

  res.status(200).json({ received: true, delivery: deliveryResult });
});

app.get('/notifications', async (req, res) => {
  try {
    const notifications = await getDB().collection('notifications')
      .find({})
      .sort({ createdAt: -1 })
      .toArray();
    res.json(notifications);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch notifications', details: err.message });
  }
});

app.get('/notifications/order/:orderId', async (req, res) => {
  try {
    const notifications = await getDB().collection('notifications')
      .find({ orderId: req.params.orderId })
      .toArray();
    res.json(notifications);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch notifications', details: err.message });
  }
});

async function subscribeToEventBus(retries = 5) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const response = await fetch(`${EVENT_BUS_URL}/subscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventType: 'order.completed', callbackUrl: `${SELF_URL}/events` })
      });
      if (response.ok) {
        console.log('Subscribed to order.completed events on the event bus');
        return;
      }
    } catch (err) {
      console.log(`Event bus not ready yet (attempt ${attempt}/${retries}), retrying in 2s...`);
    }
    await new Promise(r => setTimeout(r, 2000));
  }
  console.error('Failed to subscribe to event bus after retries.');
}

connectDB()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Notification service running on port ${PORT}`);
      subscribeToEventBus();
    });
  })
  .catch(err => {
    console.error('Failed to connect to MongoDB:', err.message);
    process.exit(1);
  });
