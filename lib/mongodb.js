// lib/mongodb.js
// MongoDB persistent database layer (Mongoose)

const mongoose = require('mongoose');

// Connection URLs, tried in order. .env comes first, the second is the backup.
const MONGO_URLS = [...new Set([
  process.env.MONGO_URI,
  'mongodb+srv://Emmyfrosh:emmy123@emmyfrosh.9hoes6l.mongodb.net/',
].filter(Boolean).map(u => u.trim()))];

// Database names cannot contain dots, spaces, slashes, etc.
const DB_NAME = (process.env.MONGO_DB || 'emmyfrosh_bot').trim().replace(/[\/\\. "$*<>:|?]/g, '_');

// ---------------- SCHEMAS ----------------

const dataSchema = () => new mongoose.Schema({
  id:        { type: String, required: true, unique: true },
  data:      { type: mongoose.Schema.Types.Mixed, default: {} },
  updatedAt: { type: Number, default: Date.now }
});

const listSchema = new mongoose.Schema({
  id:        { type: String, required: true, unique: true },
  values:    { type: mongoose.Schema.Types.Mixed, default: [] },
  updatedAt: { type: Number, default: Date.now }
});

const filterSchema = new mongoose.Schema({
  id:        { type: String, required: true, unique: true },
  trigger:   { type: String },
  response:  { type: String },
  type:      { type: String, enum: ['private', 'group'] },
  updatedAt: { type: Number, default: Date.now }
});

// ---------------- MODELS ----------------

const model = (name, schema) => mongoose.models[name] || mongoose.model(name, schema);

const User     = model('User',     dataSchema());
const Group    = model('Group',    dataSchema());
const Settings = model('Settings', dataSchema());
const List     = model('List',     listSchema);
const Sticker  = model('Sticker',  dataSchema());
const Filter   = model('Filter',   filterSchema);

const LIST_KEYS = ['setmod', 'setsudo', 'disabled', 'ban', 'gcban'];

// ---------------- CONNECT ----------------

let isConnected = false;

async function connectMongo() {
  if (isConnected) return;

  for (const [i, uri] of MONGO_URLS.entries()) {
    try {
      await mongoose.connect(uri, {
        dbName:                   DB_NAME,
        serverSelectionTimeoutMS: 10000,
        socketTimeoutMS:          45000,
      });
      isConnected = true;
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

  for (const [Model, key] of [[User, 'users'], [Group, 'groups'], [Sticker, 'sticker']]) {
    global.db[key] = global.db[key] || {};
    for (const doc of await Model.find({}).lean()) {
      global.db[key][doc.id] = doc.data || {};
    }
  }

  const settings = await Settings.findOne({ id: 'global' }).lean();
  if (settings?.data) {
    global.db.settings = { ...global.db.settings, ...settings.data };
  }

  for (const key of LIST_KEYS) {
    const list = await List.findOne({ id: key }).lean();
    if (list?.values) global.db[key] = list.values;
  }

  // AFK lives in memory only, so nobody is AFK after a restart
  global.db.afk = {};

  global.db.pfilters = global.db.pfilters || {};
  global.db.gfilters = global.db.gfilters || {};
  for (const doc of await Filter.find({}).lean()) {
    if (doc.type === 'private') global.db.pfilters[doc.trigger] = doc.response;
    if (doc.type === 'group')   global.db.gfilters[doc.trigger] = doc.response;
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
  if (!isConnected || !global.db) return;

  try {
    const ops = [];

    for (const [Model, key] of [[User, 'users'], [Group, 'groups'], [Sticker, 'sticker']]) {
      for (const [id, data] of Object.entries(global.db[key] || {})) {
        ops.push(upsert(Model, id, { data }));
      }
    }

    if (global.db.settings) {
      ops.push(upsert(Settings, 'global', { data: global.db.settings }));
    }

    for (const key of LIST_KEYS) {
      if (Array.isArray(global.db[key])) {
        ops.push(upsert(List, key, { values: global.db[key] }));
      }
    }

    for (const [prefix, key, type] of [['p', 'pfilters', 'private'], ['g', 'gfilters', 'group']]) {
      for (const [trigger, response] of Object.entries(global.db[key] || {})) {
        ops.push(upsert(Filter, `${prefix}_${trigger}`, { trigger, response, type }));
      }
    }

    await Promise.all(ops);
  } catch (err) {
    console.error('❌ MongoDB sync error:', err.message);
  }
}

// ---------------- AUTO-SYNC ----------------

function startAutoSync(intervalMs = 30000) {
  setInterval(SaveMongoFromMemory, intervalMs);
  console.log(`MongoDB auto-sync started (every ${intervalMs / 1000}s)`);
}

module.exports = {
  MONGO_URLS,
  connectMongo,
  LoadMongoToMemory,
  SaveMongoFromMemory,
  startAutoSync,
};
