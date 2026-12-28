const os = require("os");
const moment = require("moment-timezone");
const { sizeFormatter } = require("human-readable");
const fs = require("fs");
const path = require("path");

// all built-in fonts live in fonts.js
const FONT_LIST = require("../../lib/fonts");

// ================= MENU STORAGE =================
const menuFile = path.join(__dirname, "menu.json");

function loadMenu() {
  try {
    if (!fs.existsSync(menuFile)) {
      fs.writeFileSync(menuFile, JSON.stringify({ menuImage: null, fontIndex: 1, customFonts: {}, menuStyle: null }, null, 2));
    }
    return JSON.parse(fs.readFileSync(menuFile));
  } catch (e) {
    return { menuImage: null, fontIndex: 1, customFonts: {}, menuStyle: null };
  }
}

function saveMenu(data) {
  fs.writeFileSync(menuFile, JSON.stringify(data, null, 2));
}

// ================= BOT VERSION (from package.json) =================
// Walks upward from this file until it finds package.json, so it keeps
// working even if this command file gets moved to a different folder depth.
function getBotVersion() {
  try {
    let dir = __dirname;
    for (let i = 0; i < 8; i++) {
      const pkgPath = path.join(dir, "package.json");
      if (fs.existsSync(pkgPath)) {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
        return pkg.version || "";
      }
      const parent = path.join(dir, "..");
      if (parent === dir) break; // reached filesystem root
      dir = parent;
    }
    return global.version || "";
  } catch (e) {
    return global.version || "";
  }
}

// ================= HOSTING PLATFORM DETECTION =================
// Detects where the bot is running: Pterodactyl panel, Heroku, Railway,
// Render, Replit, Koyeb, Fly.io, Termux, Docker, VPS, Windows, etc.
function getPlatform() {
  try {
    const env = process.env;
    const cwd = process.cwd();

    // Pterodactyl / Pelican panel (most free & paid bot hosts use this)
    if (
      env.P_SERVER_UUID || env.P_SERVER_LOCATION || env.P_SERVER_ALLOCATION_LIMIT ||
      (env.STARTUP && env.SERVER_IP) ||
      cwd === "/home/container" || env.HOME === "/home/container"
    ) return "Pterodactyl (Panel)";

    if (env.DYNO || env.HEROKU_APP_NAME || (env.PATH && env.PATH.includes("/app/.heroku"))) return "Heroku";
    if (env.RAILWAY_ENVIRONMENT || env.RAILWAY_STATIC_URL || env.RAILWAY_PROJECT_ID || env.RAILWAY_SERVICE_ID) return "Railway";
    if (env.RENDER || env.RENDER_SERVICE_ID || env.RENDER_EXTERNAL_URL) return "Render";
    if (env.KOYEB_APP_NAME || env.KOYEB_SERVICE_NAME) return "Koyeb";
    if (env.FLY_APP_NAME || env.FLY_ALLOC_ID) return "Fly.io";
    if (env.REPL_ID || env.REPL_SLUG || env.REPLIT_DB_URL) return "Replit";
    if (env.VERCEL || env.VERCEL_ENV) return "Vercel";
    if (env.CODESPACES || env.CODESPACE_NAME) return "GitHub Codespaces";
    if (env.GITPOD_WORKSPACE_ID) return "Gitpod";
    if (env.GLITCH_PROJECT_NAME || env.PROJECT_DOMAIN) return "Glitch";
    if (env.NORTHFLANK_PROJECT_ID) return "Northflank";
    if (env.SCALINGO_APP || env.CONTAINER_VERSION) return "Scalingo";
    if (env.SHARD_PLATFORM || env.WEBSITE_SITE_NAME) return "Azure";
    if (env.AWS_EXECUTION_ENV || env.AWS_LAMBDA_FUNCTION_NAME) return "AWS";
    if (env.TERMUX_VERSION || (env.PREFIX && env.PREFIX.includes("com.termux"))) return "Termux (Android)";

    const plat = os.platform();
    if (plat === "android") return "Android";
    if (plat === "win32") return "Windows";
    if (plat === "darwin") return "macOS";

    if (plat === "linux") {
      let docker = false;
      try { docker = fs.existsSync("/.dockerenv"); } catch (e) {}
      if (docker) return "Docker (Linux)";
      return "Linux (VPS)";
    }
    return plat;
  } catch (e) {
    return os.platform();
  }
}

// message ping in ms (messageTimestamp can be a number, string or Long object)
// (kept for collected .menustyle templates that still use {PING})
function getPing(m) {
  try {
    let ts = m.messageTimestamp;
    if (ts && typeof ts.toNumber === "function") ts = ts.toNumber();
    ts = Number(ts);
    if (!ts) return 0;
    const ping = Date.now() - ts * 1000;
    return ping < 0 ? 0 : ping;
  } catch (e) {
    return 0;
  }
}

// ── helpers ──────────────────────────────────────────────────────────────────
function padNum(n) { return String(n).padStart(2, "0"); }

/**
 * Get all fonts: built-in FONT_LIST + custom fonts from menu.json.
 * Custom fonts are appended after the built-in ones.
 * Returns an array where index 0 = font #1.
 */
function getAllFonts() {
  const data = loadMenu();
  const customs = data.customFonts || {};
  const customEntries = Object.entries(customs)
    .sort((a, b) => a[1].index - b[1].index)
    .map(([, v]) => ({
      name: v.name,
      sample: v.sample || v.name,
      convert: (() => {
        // Build a converter from the stored charMap
        const map = v.charMap || {};
        return (t) => t.split("").map(c => map[c] || map[c.toLowerCase()] || c).join("");
      })()
    }));
  return [...FONT_LIST, ...customEntries];
}

function applyFontByIndex(text, index, allFonts) {
  const fonts = allFonts || getAllFonts();
  const entry = fonts[index - 1];
  return entry ? entry.convert(text) : text;
}

// worked out each time, so the date stays correct after midnight
const getDate = () => moment.tz(global.timezone).format("DD/MM/YYYY");
const getTime = () => moment.tz(global.timezone).format("HH:mm:ss");
const formatp = sizeFormatter({ std: "JEDEC", decimalPlaces: 2, render: (l, s) => `${l} ${s}B` });
const run = (s) => {
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = Math.floor(s % 60);
  return [d && `${d}d`, h && `${h}h`, m && `${m}m`, sec && `${sec}s`].filter(Boolean).join(" ");
};

const ALL_CATEGORIES = [
  "EnvManager","Info","Fun","Ai","Group","Owner","Other","Logo",
  "Search","Converter","Maker","Game","Tool","Downloader", "Economy","Sport","Wa","External","Nsfw","Settings","Privacy"
];
const CATEGORY_SET = new Set(ALL_CATEGORIES.map(c => c.toLowerCase()));

// lowercase → proper name, so "group", "GROUP" and "Group" all become "Group"
// (plugins can write their category in any letter case and still land in ONE section)
const CATEGORY_MAP = new Map(ALL_CATEGORIES.map(c => [c.toLowerCase(), c]));
function normCat(c) {
  return CATEGORY_MAP.get(String(c || "Info").trim().toLowerCase());
}

// ================= MENU STYLE (collected from a replied menu) =================
// .menustyle  → reply to any menu message, bot reads its layout/decoration and saves it
// .delstyle   → go back to the default menu design
//
// Placeholders used in the saved template:
// {BOTNAME} {USER} {PING} {TIME} {DATE} {COMMANDS} {MEMORY} {UPTIME}
// {VERSION} {PREFIX} {PLATFORM} {OWNER}  and  {CAT} (category title)

const ALNUM     = "\\p{L}\\p{N}\\p{M}";
const HAS_ALNUM = new RegExp(`[${ALNUM}]`, "u");
// a command line = decoration + prefix char + one word + decoration  (e.g. "┃ ➥ .ping")
const CMD_RE    = new RegExp(`^([^${ALNUM}]*?)([.!#$/,;+?~])(\\S*?[${ALNUM}])([^${ALNUM}]*)$`, "u");

// fallback: command lines with NO prefix char (e.g. "┃ ➥ ᴘɪɴɢ") or a custom/unknown prefix
const LOOSE_RE  = new RegExp(`^([^${ALNUM}]*?)(\\S*?[${ALNUM}])([^${ALNUM}]*)$`, "u");

// Reverse lookup (fancy letter → plain letter) built from the font list,
// so fancy labels like "ᴜsᴇʀ" can still be recognised as "user".
const REVERSE_MAP = (() => {
  const map = {};
  const abc = "abcdefghijklmnopqrstuvwxyz";
  for (const f of FONT_LIST) {
    if (f.name === "Inverted") continue; // reverses order, would corrupt the map
    try {
      const out = Array.from(f.convert(abc));
      if (out.length !== 26) continue;
      out.forEach((ch, i) => {
        if (ch.charCodeAt(0) > 127 && !(ch in map)) map[ch] = abc[i];
      });
    } catch (e) {}
  }
  return map;
})();

function plain(s) {
  return Array.from(String(s))
    .map(ch => REVERSE_MAP[ch] || ch)
    .join("")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f\u20d0-\u20ff]/g, "")
    .toLowerCase();
}

const LABEL_RULES = [
  ["BOTNAME",  /\bbot\s*name\b|\bbotname\b|^\s*bot\s*$/],
  ["OWNER",    /\bowner\b|\bcreator\b|\bdeveloper\b|\bdev\b/],
  ["PREFIX",   /\bprefix\b|\bpref\b/],
  ["PING",     /\bping\b|\bspeed\b|\blatency\b|\bresponse\b/],
  ["UPTIME",   /\buptime\b|\bruntime\b|\brun\s*time\b/],
  ["VERSION",  /\bversion\b|\bver\b|^\s*v\s*$/],
  ["MEMORY",   /\bmemory\b|\bram\b|\bmem\b|\bstorage\b/],
  ["COMMANDS", /\bcommands?\b|\bcmds?\b|\bfeatures?\b/],
  ["PLATFORM", /\bplatform\b|\bhost\b|\bserver\b|^\s*os\s*$/],
  ["DATE",     /\bdate\b/],
  ["TIME",     /\btime\b|\bclock\b/],
  ["USER",     /\buser\b|\bname\b|\bplayer\b|\bhello\b|^\s*hi\s*$/]
];

// split "❃ ➤ User: John" → { label: "❃ ➤ User", sep: ":", rest: " John" }
function splitLabel(line) {
  const chars = Array.from(line);
  let seen = false;
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (HAS_ALNUM.test(ch)) seen = true;
    else if (seen && ":：»→➜⇒=".includes(ch)) {
      return { label: chars.slice(0, i).join(""), sep: ch, rest: chars.slice(i + 1).join("") };
    }
  }
  return null;
}

// replace everything from the first to the last letter/digit with a token
function replaceCore(str, token) {
  const chars = Array.from(str);
  let a = -1, b = -1;
  chars.forEach((ch, i) => { if (HAS_ALNUM.test(ch)) { if (a < 0) a = i; b = i; } });
  if (a < 0) return null;
  return chars.slice(0, a).join("") + token + chars.slice(b + 1).join("");
}

function templateHeader(lines) {
  let nameDone = false;
  return lines.map(line => {
    if (!HAS_ALNUM.test(line)) return line;
    const sp = splitLabel(line);
    if (sp) {
      nameDone = true;
      const key  = plain(sp.label).replace(/[^a-z\s]/g, " ");
      const rule = LABEL_RULES.find(([, re]) => re.test(key));
      if (rule) {
        const core = replaceCore(sp.rest, `{${rule[0]}}`);
        if (core !== null) return sp.label + sp.sep + core;
      }
      return line;
    }
    if (!nameDone) {
      nameDone = true;
      const t = replaceCore(line, "{BOTNAME}");
      if (t !== null) return t;
    }
    return line;
  });
}

// Clean text that comes from a WhatsApp quoted message:
// removes invisible chars, odd spaces, quote markers and *bold* / _italic_ / ~strike~ / `mono` wrappers
function cleanMenuText(raw) {
  return String(raw || "")
    .replace(/\r/g, "")
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, "")   // invisible chars
    .replace(/[\u00A0\u2007\u202F]/g, " ")                       // odd spaces
    .replace(/\t/g, " ")
    .split("\n")
    .map(l => l
      .replace(/\s+$/, "")
      .replace(/^>\s?/, "")                                      // WhatsApp quote marker
      .replace(/^(\s*)[*_~`]+(?=\S)/, "$1")                      // leading markers
      .replace(/(?<=\S)[*_~`]+$/, ""));                          // trailing markers
}

/**
 * Read a menu message and turn it into a reusable template.
 * Returns { ok:true, style, stats } or { ok:false, error }.
 */
function parseMenuStyle(raw) {
  const lines = cleanMenuText(raw);

  // 1) find command lines (most common "shape" wins)
  const keyOf = i => `${i.left}\u0000${i.pre}\u0000${i.right}`;
  const detect = (re, withPrefix) => {
    const arr = lines.map(l => {
      const mt = l.match(re);
      if (!mt) return null;
      return withPrefix
        ? { left: mt[1], pre: mt[2], right: mt[4].replace(/\s+$/, "") }
        : { left: mt[1], pre: "",    right: mt[3].replace(/\s+$/, "") };
    });
    const counts = new Map();
    arr.forEach(i => { if (i) counts.set(keyOf(i), (counts.get(keyOf(i)) || 0) + 1); });
    const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    return { arr, best };
  };

  let usePrefix = true;
  let { arr: info, best } = detect(CMD_RE, true);
  if (!best || best[1] < 2) {
    usePrefix = false;
    ({ arr: info, best } = detect(LOOSE_RE, false));
  }
  if (!best || best[1] < 2) return { ok: false, error: "I couldn't find a repeating list of command lines in that message." };
  const [bestKey] = best;

  const isCmd = info.map(i => !!i && keyOf(i) === bestKey);
  const first = info.find(i => i && keyOf(i) === bestKey);

  // 2) group command lines into blocks (categories)
  const blocks = [];
  let cur = null;
  lines.forEach((_, i) => {
    if (!isCmd[i]) return;
    if (cur && cur.end === i - 1) cur.end = i;
    else { cur = { start: i, end: i }; blocks.push(cur); }
  });

  // 3) category title = lines right above the first block
  let t = 0, ti = blocks[0].start - 1;
  while (ti >= 0 && t < 3 && lines[ti].trim() && !isCmd[ti] && !splitLabel(lines[ti])) { t++; ti--; }
  if (t === 0) return { ok: false, error: "I couldn't find category titles above the command lists." };
  const titleStart = blocks[0].start - t;
  const titleRaw   = lines.slice(titleStart, blocks[0].start);
  let   catDone    = false;
  const title      = titleRaw.map(l => {
    if (catDone || !HAS_ALNUM.test(l)) return l;
    catDone = true;
    return replaceCore(l, "{CAT}") || l;
  });

  // 4) header = everything above the first title
  let h = titleStart - 1;
  while (h >= 0 && !lines[h].trim()) h--;
  const blanksBefore = titleStart - 1 - h;
  let header = lines.slice(0, h + 1);
  while (header.length && !header[0].trim()) header.shift();
  const headerGap = header.length ? "\n".repeat(blanksBefore + 1) : "";
  header = templateHeader(header);

  // 5) closing line(s) + gap between blocks
  let closeLines = [], blankCount = 1;
  if (blocks.length >= 2) {
    const region = lines.slice(blocks[0].end + 1, blocks[1].start);
    const before = region.slice(0, Math.max(0, region.length - t));
    let c = 0;
    while (c < before.length && before[c].trim()) c++;
    closeLines = before.slice(0, c);
    blankCount = before.slice(c).filter(l => !l.trim()).length;
  } else {
    const after = lines.slice(blocks[0].end + 1);
    let c = 0;
    while (c < after.length && c < 2 && after[c].trim() && !HAS_ALNUM.test(after[c])) c++;
    closeLines = after.slice(0, c);
  }
  const blockGap = "\n".repeat(blankCount + 1);

  // 6) footer (decoration only — text like "powered by X" is skipped)
  const lastBlock = blocks[blocks.length - 1];
  let after = lines.slice(lastBlock.end + 1);
  if (closeLines.length && after.slice(0, closeLines.length).every(l => l.trim())) after = after.slice(closeLines.length);
  let lead = 0;
  while (lead < after.length && !after[lead].trim()) lead++;
  const footerAll   = after.filter(l => l.trim());
  const footer      = footerAll.filter(l => !HAS_ALNUM.test(l));
  const footerGap   = "\n".repeat(lead + 1);
  const skippedText = footerAll.length - footer.length;

  const cmdCount = blocks.reduce((n, b) => n + (b.end - b.start + 1), 0);

  return {
    ok: true,
    style: {
      header, headerGap,
      title,
      cmdLeft: first.left, cmdRight: first.right, usePrefix,
      close: closeLines, blockGap,
      footer, footerGap,
      savedAt: Date.now()
    },
    stats: { categories: blocks.length, commands: cmdCount, skippedText }
  };
}

// Walk a message object and return the longest text/caption found.
// Used as a fallback when the quoted message wrapper has an unusual shape
// (public/private bot setups, ephemeral/view-once wrappers, forwarded menus, etc.)
function deepFindText(obj, depth = 0, seen = new Set()) {
  try {
    if (!obj || typeof obj !== "object" || depth > 7 || seen.has(obj)) return "";
    if (Buffer.isBuffer(obj) || ArrayBuffer.isView(obj)) return "";
    seen.add(obj);
    let best = "";
    for (const k of ["conversation", "text", "caption", "body"]) {
      const v = obj[k];
      if (typeof v === "string" && v.length > best.length) best = v;
    }
    for (const k of Object.keys(obj)) {
      if (k === "contextInfo" || k === "key" || k === "jpegThumbnail") continue;
      const v = obj[k];
      if (v && typeof v === "object") {
        const found = deepFindText(v, depth + 1, seen);
        if (found.length > best.length) best = found;
      }
    }
    return best;
  } catch (e) {
    return "";
  }
}

// Get the text of the message that was replied to (works with most Baileys wrappers)
function getQuotedText(m) {
  const q = m.quoted || m.quotedMsg;
  if (!q) return "";
  if (typeof q === "string") return q;
  const pick = [
    q.text, q.body, q.caption, q.conversation,
    q.msg?.text, q.msg?.caption, q.msg?.conversation, q.msg?.extendedTextMessage?.text,
    q.message?.conversation, q.message?.extendedTextMessage?.text,
    q.message?.imageMessage?.caption, q.message?.videoMessage?.caption,
    q.fakeObj?.message?.conversation, q.fakeObj?.message?.extendedTextMessage?.text,
    q.fakeObj?.message?.imageMessage?.caption, q.fakeObj?.message?.videoMessage?.caption
  ];
  const direct = pick.find(v => typeof v === "string" && v.trim());
  if (direct) return direct;

  // Last resort: search the whole quoted object for text
  for (const src of [q.msg, q.message, q.fakeObj, q]) {
    const found = deepFindText(src);
    if (found && found.trim()) return found;
  }
  return "";
}

function getOwnerName() {
  return global.ownername || global.ownerName || global.owner_name || "EMMYFROSH";
}

function makeValues(m, count, F, pfx) {
  return {
    BOTNAME:  F(global.botname || "EMMYFROSH-AI"),
    USER:     m.pushName || "User",
    PING:     `${getPing(m)} ms`,
    TIME:     getTime(),
    DATE:     getDate(),
    COMMANDS: String(count),
    MEMORY:   formatp(os.totalmem() - os.freemem()),
    UPTIME:   run(process.uptime()) || "0s",
    VERSION:  String(getBotVersion()),
    PREFIX:   pfx,
    PLATFORM: getPlatform(),
    OWNER:    getOwnerName()
  };
}

// cats = [ [categoryName, [cmd, cmd, ...]], ... ]
function renderStyledMenu(style, { F, pfx, vals, cats }) {
  // font only touches plain A-Z words, placeholders like {USER} are left alone
  const styleText = s => s.replace(/\{[A-Z]+\}|[A-Za-z]+/g, w => (w[0] === "{" ? w : F(w)));
  const fill = (s, extra = {}) => s.replace(/\{([A-Z]+)\}/g, (w, k) => (k in extra ? extra[k] : (k in vals ? vals[k] : w)));

  const header = (style.header || []).map(l => fill(styleText(l))).join("\n");

  const blocks = cats.map(([cat, cmds]) => {
    const out = (style.title || []).map(l => fill(styleText(l), { CAT: F(cat) }));
    cmds.forEach(c => out.push(`${style.cmdLeft || ""}${style.usePrefix === false ? "" : pfx}${F(c)}${style.cmdRight || ""}`));
    (style.close || []).forEach(l => out.push(styleText(l)));
    return out.join("\n");
  });

  let msg = "";
  if (header) msg += header + (style.headerGap || "\n\n");
  msg += blocks.join(style.blockGap || "\n\n");
  const footer = (style.footer || []).join("\n");
  if (footer) msg += (style.footerGap || "\n\n") + footer;
  return msg;
}

module.exports = [

  // ================= MENU =================
  {
    command: ["menu", "allmenu"],
    description: "Show bot menu or a specific category",
    category: "Info",
    execute: async (m, { ednut, commands, text }) => {
      const data     = loadMenu();
      const pfx      = Array.isArray(global.prefix) ? global.prefix[0] : global.prefix;
      const idx      = data.fontIndex || 1;
      const allFonts = getAllFonts();
      const F        = t => applyFontByIndex(t, idx, allFonts);
      const style    = data.menuStyle || null;
      const disabled = Array.isArray(global.db?.disabled) ? global.db.disabled.filter(Boolean).map(v => v.toLowerCase()) : [];

      // ── Category filter: .menu fun / .menu group / etc. ──────────────
      if (text) {
        const firstWord = text.trim().split(/\s+/)[0].toLowerCase();
        if (CATEGORY_SET.has(firstWord)) {
          const matchedCat = normCat(firstWord);
          const catCmds    = [];
          commands.forEach(cmd => {
            // group / Group / GROUP all count as the same category
            if (normCat(cmd.category) !== matchedCat) return;
            const cmds = Array.isArray(cmd.command) ? cmd.command : [cmd.command];
            if (!cmds.some(c => c && disabled.includes(c.toLowerCase())))
              cmds.filter(Boolean).forEach(c => { if (!catCmds.includes(c)) catCmds.push(c); });
          });

          // Collected style (.menustyle) → same design, single category
          if (style) {
            const sorted = [...new Set(catCmds)].sort();
            const out = renderStyledMenu(style, {
              F, pfx,
              vals: makeValues(m, sorted.length, F, pfx),
              cats: [[matchedCat, sorted]]
            });
            return await ednut.sendMessage(m.chat, { text: out }, { quoted: m });
          }

          let msg  = `┏━━{ *${F(global.botname || "EMMYFROSH-AI")}* }━━━\n`;
          msg     += `⚛ ⚙️ ${F("Commands")}: ${catCmds.length}\n`;
          msg     += `⚛ 📌 ${F("Prefix")}: ${pfx}\n`;
          msg     += `⚛ 📅 ${F("Date")}: ${getDate()}\n`;
          msg     += `┗━━━━━━━━━━━━━━━\n\n`;
          msg     += `╭─❏〘 ${F(matchedCat)} 〙━━━━❒\n`;
          [...new Set(catCmds)].sort().forEach(cmd => { msg += `│ ${pfx}${F(cmd)}\n`; });
          msg     += `╰───────────╯`;

          // Category view → TEXT ONLY, no menu image
          return await ednut.sendMessage(m.chat, { text: msg }, { quoted: m });
        }
        return;
      }

      // ── Full menu ────────────────────────────────────────────────────
      let totalEnabledCommands = 0;
      const categories = {};
      ALL_CATEGORIES.forEach(cat => categories[cat] = []);
      commands.forEach(cmd => {
        const cmds    = Array.isArray(cmd.command) ? cmd.command : [cmd.command];
        const catName = normCat(cmd.category); // "group" / "Group" / "GROUP" → "Group"
        if (catName && !cmds.some(c => c && disabled.includes(c.toLowerCase()))) {
          cmds.filter(Boolean).forEach(c => categories[catName].push(c));
          totalEnabledCommands += cmds.filter(Boolean).length;
        }
      });

      let menu;

      if (style) {
        // Collected style (.menustyle)
        const cats = Object.keys(categories)
          .filter(cat => categories[cat].length > 0)
          .map(cat => [cat, [...new Set(categories[cat])].sort()]);
        menu = renderStyledMenu(style, {
          F, pfx,
          vals: makeValues(m, totalEnabledCommands, F, pfx),
          cats
        });
      } else {
        // Default design  (Owner is now before User, Ping removed, Platform is the LAST line)
        menu = `┏━━━{ *${F(global.botname || "EMMYFROSH-AI")}* }━━━┓
    ❃ ➤ ${F("Owner")}: ${getOwnerName()}
    ❃ ➤ ${F("User")}: ${m.pushName || "User"}
    ❃ ➤ ${F("Time")}: ${getTime()}
    ❃ ➤ ${F("Date")}: ${getDate()}
    ❃ ➤ ${F("Commands")}: ${totalEnabledCommands}
    ❃ ➤ ${F("Memory")}: ${formatp(os.totalmem() - os.freemem())}
    ❃ ➤ ${F("Uptime")}: ${run(process.uptime())}
    ❃ ➤ ${F("Version")}: ${getBotVersion()}
    ❃ ➤ ${F("Platform")}: ${getPlatform()}
┗━━━━━━━━━━━━━━━┛\n\n`;

        Object.keys(categories).forEach(cat => {
          if (categories[cat].length > 0) {
            menu += `╭─❏〘 ${F(cat)} 〙━━━━❒\n`;
            [...new Set(categories[cat])].sort().forEach(cmd => { menu += `│ ${pfx}${F(cmd)}\n`; });
            menu += `╰───────────╯\n\n`;
          }
        });
      }

      // Full menu → show with menu image if set
      return await ednut.sendMessage(m.chat,
        data.menuImage
          ? { image: { url: data.menuImage }, caption: menu }
          : { text: menu },
        { quoted: m }
      );
    }
  },

  // ================= MENU STYLE (collect from replied menu) =================
  // Reply to any menu message with .menustyle
  {
    command: ["menustyle"],
    description: "Reply to a menu message to copy its design: .menustyle",
    category: "Settings",
    execute: async (m, { reply }) => {
      if (!m.quoted && !m.quotedMsg) {
        return reply("❌ Reply to a menu message with *.menustyle*\nI'll copy its design and use it for your menu.\n\nUse *.delstyle* to go back to the default.");
      }

      const raw = getQuotedText(m);
      if (!raw) return reply("❌ That message has no text I can read. Reply to the menu text/caption.");

      const parsed = parseMenuStyle(raw);
      if (!parsed.ok) {
        return reply(`❌ ${parsed.error}\n\nMake sure you reply to a full menu (with categories and commands like \`│ .ping\`).`);
      }

      const data     = loadMenu();
      data.menuStyle = parsed.style;
      saveMenu(data);

      return reply("Successfully ✔️");
    }
  },

  // ================= DELETE MENU STYLE =================
  {
    command: ["delstyle"],
    description: "Remove the collected menu style and use the default design",
    category: "Settings",
    execute: async (m, { reply }) => {
      const data     = loadMenu();
      data.menuStyle = null;
      saveMenu(data);
      return reply("ʀᴇᴍᴏᴠᴇᴅ ꜱᴜᴄᴄᴇꜱꜱꜰᴜʟʟʏ ✔️");
    }
  },

  // ================= .font — dual purpose =================
  // .font          → show full font list (built-in + custom)
  // .font <N> <text> → convert text with font N
  {
    command: ["font"],
    description: "Show font list or convert text: .font | .font <N> <text>",
    category: "Settings",
    execute: async (m, { text, ednut, reply }) => {
      const allFonts = getAllFonts();
      const total    = allFonts.length;
      const data     = loadMenu();
      const idx      = data.fontIndex || 1;

      // ── No args → show font list ──────────────────────────────────────
      if (!text || !text.trim()) {
        let msg = `╭─❏〘 🔤 ғᴏɴᴛ ʟɪsᴛ 〙━━━❒\n`;
        msg    += `┃ 📍 ᴄᴜʀʀᴇɴᴛ : #${padNum(idx)} ✅\n`;
        msg    += `┃ 📊 ᴛᴏᴛᴀʟ   : ${total} ғᴏɴᴛs\n`;
        msg    += `┗━━━━━━━━━━━━━━━━━━━\n\n`;
        msg    += `─❏〘  ᴀᴠᴀɪʟᴀʙʟᴇ ғᴏɴᴛs  〙━━❒\n`;

        allFonts.forEach((font, i) => {
          const isCustom = i >= FONT_LIST.length ? " 🆕" : "";
          msg += `│ ${padNum(i + 1)} • ${font.sample}${isCustom}\n`;
          if (i + 1 === 50) msg += `│\n`;
        });

        msg += `\n🎯 sᴇᴛ     : .setfont <1-${total}>\n`;
        msg += `✨ ᴄᴏɴᴠᴇʀᴛ : .font <1-${total}> <text>\n`;
        msg += `➕ ᴀᴅᴅ     : .addfont <name> | <charMap>\n`;
        msg += `🔄 ʀᴇsᴇᴛ   : .delfont\n`;
        msg += `❌ ʀᴇᴍᴏᴠᴇ  : .removefont <N>`;

        return await ednut.sendMessage(m.chat, { text: msg }, { quoted: m });
      }

      // ── Has args → try convert ────────────────────────────────────────
      const parts = text.trim().split(/\s+/);
      const num   = parseInt(parts[0], 10);
      const input = parts.slice(1).join(" ").trim();

      if (isNaN(num) || num < 1 || num > total || !input) {
        return reply(`❌ Usage: .font <1-${total}> <text>\nExample: .font 5 Hello World\n\nOr type *.font* alone to see all fonts.`);
      }

      return await ednut.sendMessage(m.chat,
        { text: allFonts[num - 1].convert(input) },
        { quoted: m }
      );
    }
  },

  // ================= ADD FONT =================
  // Usage: .addfont MyFont | a=ą b=ƀ c=ȼ ...
  // Or:    .addfont MyFont | a➜ą b➜ƀ c➜ȼ ...
  {
    command: ["addfont"],
    description: "Add a custom font: .addfont <name> | a=X b=Y c=Z ...",
    category: "Settings",
    execute: async (m, { text, reply }) => {
      if (!text || !text.includes("|")) {
        return reply(
          `❌ *Usage:* .addfont <FontName> | <charMap>\n\n` +
          `📝 *CharMap format:* use = or ➜ as separator\n` +
          `   a=ą b=ƀ c=ȼ d=ɖ e=ȩ ...\n\n` +
          `💡 *Example:*\n` +
          `.addfont MyFont | a=ą b=ƀ c=ȼ d=ɖ e=ȩ f=ƒ g=ɠ h=ħ i=ȉ j=ȷ`
        );
      }

      const [namePart, mapPart] = text.split("|").map(s => s.trim());
      const fontName = namePart.trim();
      if (!fontName) return reply("❌ Font name cannot be empty.");

      // Parse charMap — supports = or ➜ as separator, space-delimited pairs
      const charMap = {};
      const pairs   = mapPart.match(/\S+[=➜]\S+/g) || [];
      if (pairs.length === 0) return reply("❌ No valid character mappings found.\nFormat: a=ą b=ƀ c=ȼ");

      pairs.forEach(pair => {
        const sep = pair.includes("=") ? "=" : "➜";
        const [from, to] = pair.split(sep);
        if (from && to) {
          charMap[from] = to;
          // Also map uppercase if source is lowercase
          if (from === from.toLowerCase() && from !== from.toUpperCase()) {
            charMap[from.toUpperCase()] = to.toUpperCase ? to.toUpperCase() : to;
          }
        }
      });

      if (Object.keys(charMap).length === 0) return reply("❌ No valid mappings parsed. Check your format.");

      // Build a sample using EMMYFROSH-AI
      const sampleChars = "EMMYFROSH-AI".split("").map(c => charMap[c] || charMap[c.toLowerCase()] || c).join("");

      const data        = loadMenu();
      data.customFonts  = data.customFonts || {};

      // Assign next available custom index
      const existingCustom = Object.keys(data.customFonts).length;
      const newIndex        = FONT_LIST.length + existingCustom + 1;
      const key             = `custom_${Date.now()}`;

      data.customFonts[key] = {
        index:   newIndex,
        name:    fontName,
        sample:  sampleChars,
        charMap: charMap
      };

      saveMenu(data);

      return reply(
        `✅ *Custom font added!*\n` +
        `🔢 Font #: ${padNum(newIndex)}\n` +
        `📛 Name: ${fontName}\n` +
        `👀 Preview: ${sampleChars}\n` +
        `🔤 Mappings: ${Object.keys(charMap).length} chars\n\n` +
        `✏️ Use: .font ${newIndex} Your Text\n` +
        `⚙️ Set: .setfont ${newIndex}`
      );
    }
  },

  // ================= REMOVE CUSTOM FONT =================
  {
    command: ["removefont"],
    description: "Remove a custom font by number: .removefont <N>",
    category: "Settings",
    execute: async (m, { text, reply }) => {
      const data        = loadMenu();
      data.customFonts  = data.customFonts || {};
      const allFonts    = getAllFonts();
      const total       = allFonts.length;

      if (!text) return reply(`❌ Provide a font number (${FONT_LIST.length + 1}-${total}). Only custom fonts can be removed.`);
      const num = parseInt(text.trim(), 10);

      if (isNaN(num) || num <= FONT_LIST.length || num > total) {
        return reply(`❌ You can only remove custom fonts (numbers ${FONT_LIST.length + 1}–${total}).`);
      }

      // Find and delete the matching custom font
      const customArr = Object.entries(data.customFonts).sort((a, b) => a[1].index - b[1].index);
      const customPos = num - FONT_LIST.length - 1; // 0-based index in custom list
      if (customPos < 0 || customPos >= customArr.length) return reply("❌ Font not found.");

      const [keyToDelete, fontData] = customArr[customPos];
      delete data.customFonts[keyToDelete];

      // Re-index remaining custom fonts
      Object.entries(data.customFonts)
        .sort((a, b) => a[1].index - b[1].index)
        .forEach(([k], i) => { data.customFonts[k].index = FONT_LIST.length + i + 1; });

      // Reset fontIndex if it pointed to deleted font
      if (data.fontIndex === num) data.fontIndex = 1;

      saveMenu(data);
      return reply(`🗑️ Custom font #${padNum(num)} *${fontData.name}* removed successfully.`);
    }
  },

  // ================= SET FONT =================
  {
    command: ["setfont"],
    description: "Set menu font: .setfont <N>",
    category: "Settings",
    execute: async (m, { text, reply }) => {
      const data     = loadMenu();
      const allFonts = getAllFonts();
      const total    = allFonts.length;
      if (!text) return reply(`❌ Provide a font number (1-${total}). Use .font to see all.`);
      const num = parseInt(text.trim(), 10);
      if (isNaN(num) || num < 1 || num > total)
        return reply(`❌ Invalid. Choose between 1 and ${total}.`);
      data.fontIndex = num;
      saveMenu(data);
      return reply(`✅ Font set to #${padNum(num)} ${allFonts[num - 1].name}\n👀 Preview: ${allFonts[num - 1].sample}`);
    }
  },

  // ================= RESET FONT =================
  {
    command: ["delfont"],
    description: "Reset font to #01",
    category: "Settings",
    execute: async (m, { reply }) => {
      const data     = loadMenu();
      data.fontIndex = 1;
      saveMenu(data);
      return reply(`✅ Font reset to #01 Small Caps\n👀 Preview: ${FONT_LIST[0].sample}`);
    }
  },

  // ================= SET MENU IMAGE =================
  {
    command: ["setmenuimg"],
    description: "Set menu image via URL",
    category: "Settings",
    execute: async (m, { text, reply }) => {
      const imageUrl = (text || "").trim();
      if (!imageUrl)                    return reply("❌ Send an image URL\nExample: .setmenuimg https://example.com/image.jpg");
      if (!imageUrl.startsWith("http")) return reply("❌ Only a valid http/https URL is allowed.");
      const data     = loadMenu();
      data.menuImage = imageUrl;
      saveMenu(data);
      return reply(`✅ Menu image saved:\n${imageUrl}`);
    }
  },

  // ================= DELETE MENU IMAGE =================
  {
    command: ["delmenuimg"],
    description: "Remove menu image",
    category: "Settings",
    execute: async (m, { reply }) => {
      const data     = loadMenu();
      data.menuImage = null;
      saveMenu(data);
      return reply("🗑️ Menu image removed. Switched back to text layout.");
    }
  }
];
