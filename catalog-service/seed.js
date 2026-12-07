// seed.js — run with `npm run seed` to populate sample cakes into MongoDB.
// Safe to re-run: it clears the cakes collection first.
// Images are real, freely-licensed photos from Wikimedia Commons (not
// random placeholder stock photos), served via Special:FilePath so the
// URL stays stable and works as a direct <img src>.
const { connectDB } = require('./db');

const cakes = [
  { name: 'Chocolate Truffle', description: 'Rich chocolate sponge with truffle ganache', category: 'Chocolate', price: 599, available: true, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Chocolate_cake_%281%29.jpg?width=400' },
  { name: 'Red Velvet Delight', description: 'Classic red velvet with cream cheese frosting', category: 'Classic', price: 649, available: true, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Homemade_red_velvet_cake.jpg?width=400' },
  { name: 'Vanilla Bliss', description: 'Light vanilla sponge with buttercream', category: 'Vanilla', price: 449, available: true, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/CAKE_01.jpg?width=400' },
  { name: 'Black Forest', description: 'Chocolate sponge, cherries, and whipped cream', category: 'Chocolate', price: 599, available: true, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Black_Forest_gateau.jpg?width=400' },
  { name: 'Butterscotch Crunch', description: 'Butterscotch sponge with praline crunch', category: 'Butterscotch', price: 549, available: true, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Chocolate_Butterscotch_cake.jpg?width=400' },
  { name: 'Fresh Fruit Cake', description: 'Vanilla sponge topped with seasonal fruits', category: 'Fruit', price: 699, available: false, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Sliced_fruit_on_a_cream_cake.jpg?width=400' },
  { name: 'Strawberry Shortcake', description: 'Layers of vanilla sponge with fresh strawberries and cream', category: 'Fruit', price: 579, available: true, imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Strawberry_shortcake_on_white_plate%2C_March_2009.jpg?width=400' }
];

async function seed() {
  const db = await connectDB();
  const collection = db.collection('cakes');

  await collection.deleteMany({});
  const result = await collection.insertMany(cakes);

  console.log(`Seeded ${result.insertedCount} cakes into MongoDB`);
  process.exit(0);
}

seed().catch(err => {
  console.error('Seed failed:', err);
  process.exit(1);
});

