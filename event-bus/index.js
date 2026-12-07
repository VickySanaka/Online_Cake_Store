// index.js — Event Bus (simulated message broker)
//
// Why this exists: the capstone brief wants "event-driven notifications"
// and "asynchronous communication via events or messages" without forcing
// you to install/configure RabbitMQ/Kafka just to pass the assignment.
// This is a minimal HTTP-based pub/sub: services POST /subscribe once at
// startup with a callback URL, and Order Service POSTs /publish on
// checkout. The bus fans the event out to every subscriber's callback.
//
// This keeps Order Service and Notification Service fully decoupled —
// neither knows the other's address, only the event bus's address.
// (See README for how to swap this for real RabbitMQ later.)
const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 4005;

// In-memory subscriber registry: { eventType: [callbackUrl, ...] }
const subscribers = {};

app.get('/health', (req, res) => res.json({ status: 'UP', service: 'event-bus' }));

// POST /subscribe { eventType, callbackUrl }
app.post('/subscribe', (req, res) => {
  const { eventType, callbackUrl } = req.body;
  if (!eventType || !callbackUrl) {
    return res.status(400).json({ error: 'eventType and callbackUrl are required' });
  }
  if (!subscribers[eventType]) subscribers[eventType] = [];
  if (!subscribers[eventType].includes(callbackUrl)) {
    subscribers[eventType].push(callbackUrl);
  }
  console.log(`Subscribed ${callbackUrl} to "${eventType}"`);
  res.status(201).json({ eventType, callbackUrl, subscriberCount: subscribers[eventType].length });
});

// POST /publish { eventType, payload }
app.post('/publish', async (req, res) => {
  const { eventType, payload } = req.body;
  if (!eventType) return res.status(400).json({ error: 'eventType is required' });

  const targets = subscribers[eventType] || [];
  console.log(`Publishing "${eventType}" to ${targets.length} subscriber(s)`);

  // Fan out. Each delivery is independent — one failing subscriber
  // shouldn't block the response to the publisher.
  const results = await Promise.allSettled(
    targets.map(url =>
      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventType, payload })
      })
    )
  );

  const delivered = results.filter(r => r.status === 'fulfilled').length;
  res.status(202).json({ eventType, subscriberCount: targets.length, delivered });
});

app.listen(PORT, () => {
  console.log(`Event bus running on port ${PORT}`);
});
