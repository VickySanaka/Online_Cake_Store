// db.js — owns its own MongoDB database ("cakedelight_ratings").
const { MongoClient } = require('mongodb');

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017';
const DB_NAME = process.env.DB_NAME || 'cakedelight_ratings';

let db;

async function connectDB() {
  const client = new MongoClient(MONGODB_URI);
  await client.connect();
  db = client.db(DB_NAME);

  // Unique index: one rating per customer per cake. This is what makes
  // re-rating an UPSERT instead of creating duplicate rating documents.
  await db.collection('ratings').createIndex({ cakeId: 1, customerId: 1 }, { unique: true });

  console.log(`Connected to MongoDB: ${DB_NAME}`);
  return db;
}

function getDB() {
  if (!db) throw new Error('Database not initialized — call connectDB() first');
  return db;
}

module.exports = { connectDB, getDB };
