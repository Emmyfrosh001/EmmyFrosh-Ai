
const chalk = require('chalk');

async function LoadDataBase(conn, m) {
  try {
    if (!m?.sender) return;

    global.db ??= {};
    global.db.settings ??= {};
    global.db.groups ??= {};
    global.db.database ??= {};
    global.db.sticker ??= {};
    global.db.warns ??= {};
    global.db.plugins ??= {};
    global.db.setsudo ??= [];
    global.db.disabled ??= [];
    global.db.ban ??= [];
    global.db.gcban ??= [];
    global.db.reconnect ??= 0;
    global.db.loadedPlugins ??= false;

    // ---- clear mod & sudo when SESSION_ID (or RESET_TOKEN) changes ----
    {
      const fp = require('crypto')
        .createHash('sha256')
        .update(`${global.session || process.env.SESSION_ID || ''}::${process.env.RESET_TOKEN || ''}`)
        .digest('hex')
        .slice(0, 32);

      if (global.db.settings.modSudoFp !== fp) {
        const toJids = (v) => [...new Set(
          String(v || '')
            .split(/[,\s]+/)
            .map((n) => n.replace(/\D/g, ''))
            .filter((n) => n.length >= 7)
            .map((n) => n + '@s.whatsapp.net')
        )];

        global.db.setmod = toJids(process.env.MOD_NUMBERS);
        global.db.setsudo = toJids(process.env.SUDO);
        global.db.settings.modSudoFp = fp;
        global.flushDB?.()?.catch?.(() => {});
        console.log('🔄 New session: mod & sudo lists cleared.');
      }
    }

    // ✅ Default settings only once
    const defaults = {
      settings: {
        anticall: false,
        available: false,
        autoread: false,
        autorecording: false,
        autotyping: false,
        unavailable: false,
        readsw: false,
        mode: false,
        send: false

      },
      group: {
        antilink: false,
        antilink2: false,
        welcome: false,
        goodbye: false,
        antitag: false,
        banned: false
      }
    };

    // 🧠 Initialize global.db.settings
    for (const key in defaults.settings) {
      if (!(key in global.db.settings)) {
        global.db.settings[key] = defaults.settings[key];
      }
    }

    // 🧠 Initialize global.db.groups[chat]
    if (m.isGroup) {
      if (!global.db.groups[m.chat]) global.db.groups[m.chat] = {};
      for (const key in defaults.group) {
        if (!(key in global.db.groups[m.chat])) {
          global.db.groups[m.chat][key] = defaults.group[key];
        }
      }
    }

  } catch (e) {
    global.log("ERROR", `LoadDataBase error: ${e.message || e}`);
  }
}

module.exports = { LoadDataBase };
