// index.js — API Gateway
//
// This is the single entry point the brief describes: the frontend talks
// ONLY to this service, never directly to catalog/order/rating/etc.
//
// Two jobs:
//   1. ROUTING — forward /api/<service>/* to the right microservice.
//   2. AUTHENTICATION — verify the JWT issued by auth-service on every
//      request to a protected route (order, rating), and inject TRUSTED
//      identity headers (x-customer-id/name/email) before forwarding.
//      Downstream services never see the client's raw claims about who
//      they are — only what the Gateway verified from a valid token.
//      This is why order-service and rating-service didn't need to
//      change at all: they already trusted x-customer-id from a header;
//      now that header is guaranteed correct instead of just self-reported.
//
// IMPORTANT: we deliberately do NOT use express.json() here. Parsing the
// body would consume the request stream, and http-proxy-middleware needs
// that raw stream intact to forward POST/PUT bodies onward. We only need
// to read the Authorization header, which doesn't require body parsing.
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const { createProxyMiddleware } = require('http-proxy-middleware');

const app = express();
app.use(cors());

const PORT = process.env.PORT || 5000;

// Must match auth-service's JWT_SECRET exactly.
const JWT_SECRET = process.env.JWT_SECRET || 'cakedelight-dev-secret-change-in-production';

const SERVICES = {
  auth: process.env.AUTH_SERVICE_URL || 'http://localhost:4006',
  catalog: process.env.CATALOG_SERVICE_URL || 'http://localhost:4001',
  order: process.env.ORDER_SERVICE_URL || 'http://localhost:4002',
  rating: process.env.RATING_SERVICE_URL || 'http://localhost:4003',
  notification: process.env.NOTIFICATION_SERVICE_URL || 'http://localhost:4004'
};

app.get('/health', (req, res) => res.json({ status: 'UP', service: 'api-gateway' }));

// Defense in depth: strip any identity headers the client tried to set
// themselves, on EVERY route, before anything else runs. Only requireAuth
// below is allowed to set them, and only from a verified token.
function stripIdentityHeaders(req, res, next) {
  delete req.headers['x-customer-id'];
  delete req.headers['x-customer-name'];
  delete req.headers['x-customer-email'];
  next();
}
app.use(stripIdentityHeaders);

function requireAuth(req, res, next) {
  const authHeader = req.headers['authorization'] || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;

  if (!token) {
    return res.status(401).json({ error: 'Authentication required. Please log in.' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.headers['x-customer-id'] = decoded.sub;
    req.headers['x-customer-name'] = decoded.name;
    req.headers['x-customer-email'] = decoded.email;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired session. Please log in again.' });
  }
}

// ---------- Public routes (no login required) ----------

app.use('/api/auth', createProxyMiddleware({
  target: SERVICES.auth,
  changeOrigin: true,
  pathRewrite: { '^/api/auth': '' }
}));

app.use('/api/catalog', createProxyMiddleware({
  target: SERVICES.catalog,
  changeOrigin: true,
  pathRewrite: { '^/api/catalog': '' }
}));

app.use('/api/notification', createProxyMiddleware({
  target: SERVICES.notification,
  changeOrigin: true,
  pathRewrite: { '^/api/notification': '' }
}));

// ---------- Protected routes (must be logged in) ----------

app.use('/api/order', requireAuth, createProxyMiddleware({
  target: SERVICES.order,
  changeOrigin: true,
  pathRewrite: { '^/api/order': '' }
}));

// Ratings are readable by anyone browsing (like product reviews on any
// shopping site), but only a logged-in customer can submit one. So this
// route only requires auth for non-GET methods.
function requireAuthForWrites(req, res, next) {
  if (req.method === 'GET') return next();
  return requireAuth(req, res, next);
}

app.use('/api/rating', requireAuthForWrites, createProxyMiddleware({
  target: SERVICES.rating,
  changeOrigin: true,
  pathRewrite: { '^/api/rating': '' }
}));

app.listen(PORT, () => {
  console.log(`API Gateway running on port ${PORT}`);
  console.log('Routing:');
  Object.entries(SERVICES).forEach(([name, url]) => console.log(`  /api/${name} -> ${url}`));
});
