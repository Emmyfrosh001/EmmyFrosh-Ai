// lib/mongodb.js
// MongoDB persistent database layer (Mongoose)

const mongoose = require('mongoose');

// Connection URLs, tried in order
const MONGO_URLS = [
  'mongodb+srv://Emmyfrosh:emmy123@emmyfrosh.9hoes6l.mongodb.net/',
];

// economy.js calls this to decide whether the economy is unlocked
const getMongoUrls = () => MONGO_URLS;
// lib/Emmyfrosh.js reads the list from here
global.MONGO_URIS = MONGO_URLS;
// main.js checks this before it connects and saves (set in memory only, no .env needed)
process.env.MONGO_URI = MONGO_URLS[0];

const DB_NAME = 'emmyfrosh_bot';

// ---------------- SCHEMAS ----------------

const dataSchema = () => new mongoose.Schema({
  id:        { type: String, required: true, unique: true },
  data:      { type: mongoose.Schema.Types.Mixed, default: {} },
  updatedAt: { type: Number, default: Date.now }
});

// ---------------- MODELS ----------------

const model = (name, schema) => mongoose.models[name] || mongoose.model(name, schema);

const User     = model('User',     dataSchema());
const Settings = model('Settings', dataSchema());   // only the 'economy' record is used

// ONLY the economy is saved. Sudo, mods, anti settings, bans, filters and
// stickers are never written to or read from MongoDB.
// market, shop state and website job history
const ECONOMY_KEYS = ['market', 'economy', 'appliedAdj', 'appliedRes'];

// ---------------- CONNECT ----------------

const connected = () => mongoose.connection.readyState === 1;

async function connectMongo(uri) {
  if (connected()) return;

  // lib/Emmyfrosh.js can pass one URL to pick a database
  const urls = uri ? [uri] : MONGO_URLS;

  for (const [i, url] of urls.entries()) {
    try {
      await mongoose.connect(url, {
        dbName:                   DB_NAME,
        serverSelectionTimeoutMS: 10000,
        socketTimeoutMS:          45000,
      });
      console.log('✅ MongoDB connected:', mongoose.connection.name);
      return;
    } catch (err) {
      console.error(`❌ MongoDB URL #${i + 1} failed:`, err.message);
    }
  }
  throw new Error('All MongoDB URLs failed');
}

// ---------------- LOAD INTO global.db ----------------

async function LoadMongoToMemory() {
  if (!global.db) global.db = {};

  global.db.users = global.db.users || {};
  for (const doc of await User.find({}).lean()) {
    global.db.users[doc.id] = doc.data || {};
  }

  const eco = await Settings.findOne({ id: 'economy' }).lean();
  for (const key of ECONOMY_KEYS) {
    if (eco?.data?.[key]) global.db[key] = eco.data[key];
  }

  console.log('✅ global.db loaded from MongoDB');
}

// ---------------- SAVE global.db ----------------

function upsert(Model, id, fields) {
  return Model.updateOne(
    { id },
    { $set: { id, ...fields, updatedAt: Date.now() } },
    { upsert: true }
  );
}

async function SaveMongoFromMemory() {
  if (!connected() || !global.db) return;

  const ops = [];

    for (const [id, data] of Object.entries(global.db.users || {})) {
      ops.push(upsert(User, id, { data }));
    }

    const eco = {};
    for (const key of ECONOMY_KEYS) {
      if (global.db[key]) eco[key] = global.db[key];
    }
    if (Object.keys(eco).length) ops.push(upsert(Settings, 'economy', { data: eco }));

    await Promise.all(ops);
}

// ---------------- AUTO-SYNC ----------------

function startAutoSync(intervalMs = 30000) {
  setInterval(() => SaveMongoFromMemory().catch(e => console.error('❌ MongoDB sync error:', e.message)), intervalMs);
  console.log(`MongoDB auto-sync started (every ${intervalMs / 1000}s)`);
}

module.exports = {
  MONGO_URLS,
  getMongoUrls,
  connectMongo,
  LoadMongoToMemory,
  SaveMongoFromMemory,
  startAutoSync,
};
