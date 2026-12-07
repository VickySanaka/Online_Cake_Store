// db.js — owns its own MongoDB database ("cakedelight_catalog").
// Uses the official MongoDB Node.js driver (no ORM) for a clear, simple
// capstone codebase. Each service connects to its own database, satisfying
// the "each microservice owns its business capability and data persistence
// mechanism" requirement from the brief.
const { MongoClient } = require('mongodb');

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017';
const DB_NAME = process.env.DB_NAME || 'cakedelight_catalog';

let db;

async function connectDB() {
  const client = new MongoClient(MONGODB_URI);
  await client.connect();
  db = client.db(DB_NAME);
  console.log(`Connected to MongoDB: ${DB_NAME}`);
  return db;
}

function getDB() {
  if (!db) throw new Error('Database not initialized — call connectDB() first');
  return db;
}

module.exports = { connectDB, getDB };
