const chalk = require("chalk")
const fs = require("fs")
require('dotenv').config(); 


global.session = process.env.SESSION_ID || ""
//example "Emmy-Frosh-AI:~xxxxxxxxxx"
//notice the "  "

// Other Settings 
global.prefix = (process.env.PREFIX || ".").trim().split(/\s+/);
// your desired prefix symbol only

// In your config.js
global.ownerNumber = process.env.OWNER_NUMBER || '';
global.sudo = process.env.SUDO || " ";
global.ownername = process.env.OWNER_NAME || "Elijah"; //set bot owner name here 
global.botname = process.env.BOT_NAME || "EMMYFROSH"
global.author = process.env.AUTHOR || "Elijah";
global.packname = process.env.PACK_NAME || "EMMYFROSH ²⁰";
global.timezone = process.env.TIME_ZONE || "Africa/Lagos";
global.simbol = process.env.SYMBOL || '🔶';
global.thumb = process.env.THUMB || ""
global.footer = process.env.FOOTER || '';
global.warn = process.env.WARN || '3'
global.menutype = process.env.MENU_TYPE || ''
global.scan = 'https://emmyfrosh.name.ng'

//======= MOD / MODE (from .env) =======\\

// MOD_NUMBERS: comma-separated list, e.g. "2348012345678,2347098765432"
if (!global.db) global.db = {};
global.db.setmod = (process.env.MOD_NUMBERS || "")
  .split(",")
  .map(n => n.trim())
  .filter(Boolean);

// MODE: "private" (or "true") locks the bot to owner/sudo/mod only.
// Anything else (blank, "public", "false") leaves it public.
if (!global.db.settings) global.db.settings = {};
global.db.settings.mode =
  process.env.MODE === "private" || process.env.MODE === "true";

//======= Don't touch =======\\
global.msg = {
    succes: '✅ 𝘀𝘂𝗰𝗰𝗲𝘀𝘀! 𝘆𝗼𝘂𝗿 𝗿𝗲𝗾𝘂𝗲𝘀𝘁 𝘄𝗮𝘀 𝗰𝗼𝗺𝗽𝗹𝗲𝘁𝗲𝗱.',
    owner: '⚠️ 𝗼𝗻𝗹𝘆 𝘁𝗵𝗲 𝗯𝗼𝘁 𝗼𝘄𝗻𝗲𝗿 𝗰𝗮𝗻 𝘂𝘀𝗲 𝘁𝗵𝗶𝘀 𝗳𝗲𝗮𝘁𝘂𝗿𝗲.',
    admin: '⚠️ 𝘁𝗵𝗶𝘀 𝗰𝗼𝗺𝗺𝗮𝗻𝗱 𝗶𝘀 𝗿𝗲𝘀𝘁𝗿𝗶𝗰𝘁𝗲𝗱 𝘁𝗼 𝗴𝗿𝗼𝘂𝗽 𝗮𝗱𝗺𝗶𝗻𝘀 𝗼𝗻𝗹𝘆.',
    BotAdmin: '⚠️ 𝗶 𝗻𝗲𝗲𝗱 𝘁𝗼 𝗯𝗲 𝗮𝗻 𝗮𝗱𝗺𝗶𝗻 𝘁𝗼 𝗽𝗲𝗿𝗳𝗼𝗿𝗺 𝘁𝗵𝗶𝘀 𝗮𝗰𝘁𝗶𝗼𝗻.',
    group: '❌ 𝘁𝗵𝗶𝘀 𝗳𝗲𝗮𝘁𝘂𝗿𝗲 𝗰𝗮𝗻 𝗼𝗻𝗹𝘆 𝗯𝗲 𝘂𝘀𝗲𝗱 𝗶𝗻 𝗴𝗿𝗼𝘂𝗽𝘀.',
    private: '❌ 𝘁𝗵𝗶𝘀 𝗳𝗲𝗮𝘁𝘂𝗿𝗲 𝗰𝗮𝗻 𝗼𝗻𝗹𝘆 𝗯𝗲 𝘂𝘀𝗲𝗱 𝗶𝗻 𝗽𝗿𝗶𝘃𝗮𝘁𝗲 𝗰𝗵𝗮𝘁.',
    bot: '🤖 𝘁𝗵𝗶𝘀 𝗰𝗼𝗺𝗺𝗮𝗻𝗱 𝗶𝘀 𝗳𝗼𝗿 𝗯𝗼𝘁 𝘂𝘀𝗲 𝗼𝗻𝗹𝘆.',
    wait: '⏳ 𝗽𝗿𝗼𝗰𝗲𝘀𝘀𝗶𝗻𝗴 𝘆𝗼𝘂𝗿 𝗿𝗲𝗾𝘂𝗲𝘀𝘁, 𝗽𝗹𝗲𝗮𝘀𝗲 𝘄𝗮𝗶𝘁...',
    ban: '🚫 𝘆𝗼𝘂 𝗮𝗿𝗲 𝗯𝗮𝗻𝗻𝗲𝗱 𝗳𝗿𝗼𝗺 𝘂𝘀𝗶𝗻𝗴 𝗰𝗼𝗺𝗺𝗮𝗻𝗱𝘀. 𝗰𝗼𝗻𝘁𝗮𝗰𝘁 𝘁𝗵𝗲 𝗼𝘄𝗻𝗲𝗿 𝘁𝗼 𝗹𝗶𝗳𝘁 𝘁𝗵𝗲 𝗯𝗮𝗻.',
    baileys: '⚠️ 𝗱𝘂𝗲 𝘁𝗼 𝗮 𝗿𝗲𝗰𝗲𝗻𝘁 𝗕𝗮𝗶𝗹𝗲𝘆𝘀 𝘂𝗽𝗱𝗮𝘁𝗲, 𝘁𝗵𝗶𝘀 𝗰𝗼𝗺𝗺𝗮𝗻𝗱 𝗰𝗮𝗻 𝗼𝗻𝗹𝘆 𝗯𝗲 𝘂𝘀𝗲𝗱 𝗶𝗻 𝗽𝗿𝗶𝘃𝗮𝘁𝗲 𝗰𝗵𝗮𝘁.',
    gcban: '🚫 𝘁𝗵𝗶𝘀 𝗴𝗿𝗼𝘂𝗽 𝗶𝘀 𝗯𝗮𝗻𝗻𝗲𝗱 𝗳𝗿𝗼𝗺 𝘂𝘀𝗶𝗻𝗴 𝗯𝗼𝘁 𝗰𝗼𝗺𝗺𝗮𝗻𝗱𝘀.'
};

////======= MOD & SUDO SESSION GUARD =======\\
// Restart (files kept)                    -> mods & sudo are KEPT
// Files deleted + deployed again          -> mods & sudo are CLEARED
// New SESSION_ID or changed RESET_TOKEN   -> mods & sudo are CLEARED
// After a clear, only MOD_NUMBERS / SUDO from .env remain (nobody else).
(function startSessionGuard() {
  if (global.__sessionGuardStarted) return;
  global.__sessionGuardStarted = true;

  const fs = require("fs");
  const path = require("path");
  const crypto = require("crypto");
  const MARKER = path.join(process.cwd(), ".modsudo-marker.json");

  const toJids = (v) => [...new Set(
    String(v || "")
      .split(/[,\s]+/)
      .map((n) => n.replace(/\D/g, ""))
      .filter((n) => n.length >= 7)
      .map((n) => n + "@s.whatsapp.net")
  )];

  const currentFp = () =>
    crypto
      .createHash("sha256")
      .update(`${process.env.SESSION_ID || global.session || ""}::${process.env.RESET_TOKEN || ""}`)
      .digest("hex")
      .slice(0, 32);

  // marker file lives next to the bot files: deleted files = marker gone = fresh deploy
  const loadMarker = () => {
    const fp = currentFp();
    try {
      const m = JSON.parse(fs.readFileSync(MARKER, "utf8"));
      if (m && m.id && m.fp === fp) return m;
    } catch {}
    const fresh = { id: crypto.randomBytes(8).toString("hex"), fp };
    try { fs.writeFileSync(MARKER, JSON.stringify(fresh)); } catch {}
    return fresh;
  };

  // true once the real database has been loaded (not just the empty startup stub)
  const dbLoaded = () =>
    ["users", "database", "groups", "warns", "sticker", "plugins"].some((k) => {
      const v = global.db[k];
      return v && typeof v === "object" && Object.keys(v).length > 0;
    });

  let marker = null;

  const check = () => {
    try {
      if (!global.db) return;
      if (!global.db.settings) global.db.settings = {};
      if (!marker) marker = loadMarker();

      // already stamped by this deploy -> keep the lists
      if (global.db.settings.modSudoId === marker.id) return;

      global.db.setmod = toJids(process.env.MOD_NUMBERS);
      global.db.setsudo = toJids(process.env.SUDO);
      global.db.settings.modSudoId = marker.id;

      if (dbLoaded()) Promise.resolve(global.flushDB?.()).catch(() => {});
    } catch {}
  };

  setInterval(check, 1000).unref?.();
})();
