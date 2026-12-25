// plugins/EmmyFrosh/chattheme.js
// ================================================================
// 🎨 .theme — shared chat theme for EVERYONE in the chat (owner only)
//
//   .theme                       → shows the colour list
//   .theme <colour|schemeId>     → colour scheme            e.g. .theme green
//   .theme <colour> minimal      → "Minimal" bubble style   e.g. .theme red minimal
//   .theme <colour> <stockId> [dim]   → stock wallpaper     e.g. .theme blue 12 0.4
//   (reply to / send an image or video with) .theme [colour] [dim]  → custom wallpaper
//   .theme off                   → back to default
//
// ⚠️ This REPLACES the `theme` command in theme.js — load only one of them
//    (or delete the 'theme' entry from theme.js).
// ================================================================

// plain replies — no boxes
const UI = (title, text = '') => `*${title}*\n\n${text}`;

const baileys = () => require('@whiskeysockets/baileys');

const silentLogger = {
  level: 'silent',
  trace() {}, debug() {}, info() {}, warn() {}, error() {},
  child() { return silentLogger; }
};

const COLORS = {
  blue:         'Default-Blue@Minimal',
  royal:        'Royal-Blue@Tonal',
  'royal-blue': 'Royal-Blue@Tonal',
  green:        'WhatsApp-Green@Tonal',
  emerald:      'Emerald@Tonal',
  pink:         'Pink@Tonal',
  red:          'Red@Tonal',
  purple:       'Tyrian-Purple@Tonal'
};

const CHAT_THEME_SETTING = (() => {
  try { return baileys().proto?.Message?.ProtocolMessage?.Type?.CHAT_THEME_SETTING ?? 34; }
  catch { return 34; }
})();

// wallpaper colour that goes with each name (change the hex codes if you want other shades)
const BG_HEX = {
  // colours that have their own bubble scheme
  blue: '1565C0', royal: '4169E1', 'royal-blue': '4169E1', green: '1FA855',
  emerald: '009B77', pink: 'E75480', red: 'E53935', purple: '6A1B9A',
  // extra colours: background in that colour, bubbles use EXTRA_SCHEME
  black: '000000', white: 'FFFFFF', sky: '87CEEB', orange: 'F57C00', yellow: 'FDD835',
  gold: 'FFD700', brown: '6D4C41', grey: '757575', gray: '757575', silver: 'C0C0C0',
  cyan: '00BCD4', teal: '008080', navy: '0B1F5C', maroon: '800000', magenta: 'D500F9',
  violet: '8A2BE2', indigo: '4B0082', lime: '7CB342', mint: '98FF98', coral: 'FF7F50',
  lavender: 'E6E6FA', crimson: 'DC143C', peach: 'FFDAB9', turquoise: '40E0D0'
};
const EXTRA_SCHEME = 'Default-Blue@Minimal';
const isHex = (s) => /^#?[0-9a-f]{6}$/i.test(String(s || ''));
const toArgb = (hex) => (0xFF000000 | parseInt(String(hex).replace(/^#/, ''), 16)) >>> 0;

// ── bot-admin check (LID or phone JID — compare every form) ─────
const bareId = (jid) => String(jid || '').split('@')[0].split(':')[0];

async function botGroupStatus(ednut, groupJid) {
  const md = await ednut.groupMetadata(groupJid);          // throws if not a group
  const me = ednut.user || {};
  const mine = new Set([me.id, me.lid, me.phoneNumber].filter(Boolean).map(bareId));
  const p = (md.participants || []).find(x =>
    [x.id, x.lid, x.phoneNumber].filter(Boolean).map(bareId).some(k => mine.has(k)));
  return { restrict: !!md.restrict, found: !!p, isAdmin: !!p?.admin };
}

// ── image / video the owner sent or replied to → { buffer, isVideo } ──
async function getPic(m, ednut) {
  const own = m.message?.imageMessage || m.message?.videoMessage;
  const ctx = m.message?.extendedTextMessage?.contextInfo
    || m.message?.imageMessage?.contextInfo
    || m.message?.videoMessage?.contextInfo
    || m.msg?.contextInfo;
  const qm  = ctx?.quotedMessage;
  const quotedMedia = qm?.imageMessage || qm?.videoMessage;

  // the handler's own download helper, when it has one
  for (const c of [m, m.quoted]) {
    if (!c || typeof c.download !== 'function') continue;
    const mime = String(c.mimetype || c.msg?.mimetype || c.mtype || '');
    if (!/image|video/i.test(mime)) continue;
    try {
      const b = await c.download();
      if (Buffer.isBuffer(b) && b.length) return { buffer: b, isVideo: /video/i.test(mime) };
    } catch {}
  }

  // raw message fallback
  let fake = null, isVideo = false;
  if (own) {
    fake = { key: m.key, message: m.message };
    isVideo = !!m.message?.videoMessage;
  } else if (quotedMedia) {
    fake = {
      key: { remoteJid: m.chat, id: ctx.stanzaId, ...(ctx.participant ? { participant: ctx.participant } : {}) },
      message: qm
    };
    isVideo = !!qm.videoMessage;
  }
  if (!fake) return null;
  const buf = await baileys().downloadMediaMessage(fake, 'buffer', {}, {
    logger: silentLogger,
    reuploadRequest: ednut.updateMediaMessage
  });
  return Buffer.isBuffer(buf) && buf.length ? { buffer: buf, isVideo } : null;
}

// ── upload as an encrypted chat-wallpaper media ─────────────────
async function uploadWallpaper(ednut, buffer) {
  const b = baileys();
  try {
    if (b.MEDIA_HKDF_KEY_MAPPING && b.MEDIA_HKDF_KEY_MAPPING['chat-wallpaper-image'] == null)
      b.MEDIA_HKDF_KEY_MAPPING['chat-wallpaper-image'] = 'Chat Wallpaper';
    if (b.MEDIA_PATH_MAP && b.MEDIA_PATH_MAP['chat-wallpaper-image'] == null)
      b.MEDIA_PATH_MAP['chat-wallpaper-image'] = '/mms/image';
  } catch {}
  if (typeof b.encryptedStream !== 'function') throw new Error('This Baileys version has no encryptedStream.');

  const enc = await b.encryptedStream(buffer, 'chat-wallpaper-image', { logger: ednut.logger });
  let directPath = null;
  try {
    const up = await ednut.waUploadToServer(enc.encFilePath, {
      mediaType: 'chat-wallpaper-image',
      fileEncSha256B64: enc.fileEncSha256.toString('base64')
    });
    directPath = up?.directPath;
  } finally {
    await require('fs').promises.unlink(enc.encFilePath).catch(() => {});
  }
  if (!directPath) throw new Error('WhatsApp did not return a file path.');
  return { directPath, mediaKey: enc.mediaKey, fileEncSha256: enc.fileEncSha256, fileSha256: enc.fileSha256 };
}

// ================================================================
module.exports = [
  {
    command:     ['theme'],
    alias:       ['chattheme', 'sharedtheme'],
    category:    'tools',
    description: 'Set the shared chat theme for everyone: theme <colour> [stockImageId] [dim] (owner only)',
    owner:       true,
    execute: async (m, { reply, args, ednut }) => {
      args = (args || []).map(String).filter(Boolean);
      const first = (args[0] || '').toLowerCase();
      const pic = await getPic(m, ednut).catch(() => null);

      // 🎨 .theme list → ONLY the colour list
      if (['list', 'colors', 'colours'].includes(first) && !pic) {
        const names = Object.keys(BG_HEX).filter(k => k !== 'gray' && k !== 'royal-blue');
        return reply(`🎨 *Colour list*\n\n${names.join(', ')}`);
      }

      // 📋 menu
      if ((!args.length && !pic) || first === 'help') {
        return reply(UI('🎨 CHAT THEME',
          `Sets the theme for everyone in this chat.\n\n` +
          `📌 *.theme list* — see all colours\n` +
          `📌 *.theme <colour>*  — bubbles + background in that colour\n` +
          `📌 *.theme <hex>*  — any colour, e.g. *.theme FF0000*\n\n` +
          `📌 *.theme <colour> minimal* — minimal bubbles\n` +
          `📌 *.theme <colour> <stockImageId> [dim]* — stock wallpaper\n` +
          `📌 Reply to an image/video with *.theme [colour] [dim]* — custom wallpaper\n` +
          `📌 *.theme off* — back to default\n\n` +
          `_In a group I must be admin (or "Edit group info" = All members)._`));
      }

      // WhatsApp silently ignores the change when the sender may not edit group info
      try {
        const { restrict, found, isAdmin } = await botGroupStatus(ednut, m.chat);
        if (restrict && !isAdmin)
          return reply(UI('❌ NOT ADMIN', found
            ? 'I must be a group admin to change the theme.\n\nMake me admin, or set "Edit group info" to *All members*.'
            : 'I could not confirm that I am in this group.'));
      } catch { /* not a group → let WhatsApp decide */ }

      let setting;
      let label;

      if (['off', 'clear', 'default', 'reset'].includes(first) && !pic) {
        setting = { settingTimestampMs: Date.now(), clearTheme: true };
        label = 'default theme restored';
      } else {
        // colour scheme
        let scheme = args[0] && !/^[\d.]+$/.test(args[0]) ? args[0] : 'Royal-Blue@Tonal';
        const hadColour = scheme === args[0];
        let bgHex = null;                                   // wallpaper colour that matches the theme
        if (hadColour && isHex(scheme)) { bgHex = scheme; scheme = 'Royal-Blue@Tonal'; }   // .theme FF0000
        else if (BG_HEX[scheme.toLowerCase()]) { bgHex = BG_HEX[scheme.toLowerCase()]; scheme = COLORS[scheme.toLowerCase()] || EXTRA_SCHEME; }
        else if (!scheme.includes('@'))
          return;   // not a colour (e.g. ".theme ronaldo") → stay silent, do nothing

        const rest = hadColour ? args.slice(1) : args.slice(0);   // ".theme 0.3" with a picture = dim only
        if ((rest[0] || '').toLowerCase() === 'minimal') {
          if (!scheme.endsWith('@Minimal')) scheme = scheme.replace('@Tonal', '') + '@Minimal';
          rest.shift();
        }

        setting = { settingTimestampMs: Date.now(), colorSchemeId: scheme };
        label = scheme;

        if (pic) {
          try {
            const up = await uploadWallpaper(ednut, pic.buffer);
            setting.customImage = { ...up, dimLevel: parseFloat(rest[0]) || 0.5 };
            label += ' / custom wallpaper';
          } catch (e) {
            return reply(UI('❌ UPLOAD FAILED', e?.message || String(e)));
          }
        } else if (rest[0]) {
          setting.stockImage = { stockImageId: rest[0], dimLevel: parseFloat(rest[1]) || 0.5 };
          label += ' / stock ' + rest[0];
        } else if (bgHex) {
          // no picture / stock wallpaper given → paint the background the same colour
          const argb = toArgb(bgHex);
          setting.solidColor = { backgroundLightArgb: argb, backgroundDarkArgb: argb, isDoodleEnabled: false };
          label += ' + ' + (isHex(args[0]) ? '#' + bgHex.toUpperCase() : args[0].toLowerCase()) + ' background';
        }
      }

      try {
        await ednut.relayMessage(m.chat, {
          protocolMessage: { type: CHAT_THEME_SETTING, chatThemeSetting: setting },
          messageContextInfo: { messageSecret: require('crypto').randomBytes(32) }
        }, {
          additionalAttributes: { type: 'media' },
          encMediaType: 'chat_theme'
        });
      } catch (e) {
        return reply(UI('❌ FAILED', e?.message || String(e)));
      }
      return reply('ꜱᴜᴄᴄᴇꜱꜱꜰᴜʟʟʏ ✔️');
    }
  }
];
