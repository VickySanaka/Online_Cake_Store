// server.js — serves the CakeDelight frontend as static files.
// This is a plain static server, not a "real" microservice with its own
// database — it exists so the browser has a proper http:// origin to load
// from (avoids file:// quirks) and to mirror how the app would be served
// in production (e.g. behind the API Gateway or a CDN).
const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 4000;

app.use(express.static(path.join(__dirname, 'public')));

app.listen(PORT, () => {
  console.log(`Frontend running at http://localhost:${PORT}`);
});
