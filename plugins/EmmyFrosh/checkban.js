// =====================================================
// 🔎 CHECKBAN  (plugins/EmmyFrosh/checkban.js)
// =====================================================
// .checkban 2349012345678
// .checkban 09012345678 09098765432      (up to 5 numbers, spaces / commas / new lines)
// or tag / reply to a person
//
// Order of checking:
//   1) Venom  : https://api.venomtechwrld.name.ng/check/status   (no key needed)
//   2) baron0 : https://baron0.com/api/v2/check                  (needs BARON_API_KEY)
//   3) last resort: is the number registered on WhatsApp (clearly marked as fallback)
//
// baron0 key: set BARON_API_KEY on your host (Katabump / Render),
// or paste it into HARDCODED_KEY below. Never upload this file to GitHub if you do.
// =====================================================

const axios = require('axios');

const VENOM_URL     = process.env.VENOM_API_URL || 'https://api.venomtechwrld.name.ng/check/status';
const API_URL       = process.env.BARON_API_URL || 'https://baron0.com/api/v2/check';
const HARDCODED_KEY = 'bk_v1_0DlvWLF5QZ0Glsx7SPYED1mbhdnJgNSUASGGYAROnv0XQaNr_fdXnH_5X4QL4RamUHU0MEiYRNzUdhZZMWxxlr-Jc2mXzo967anjvIzTa7v01H52f4hYkNF3jfK5P4gazT7XnNwMkLnDX_PfQOW6kLIpC2MFxJQ11rwdRow87s390S0RwNxnHI1whBF9_8RQ8dTtSbpoIozDWKG8liVoi5xI7COx8SxJNKiKkHXx46B1kFXg4EEz-qaKZxePpMN-LWzPy7FOS7IZGJjtCWi5UnaEHovKNXGz-Orim5d0BZ0gVkKnTACUmaB4qss6Jp38FoG9diCUhhg9C_gaXIZg7jGq0i23Lwpv5EbZrYBvA0pw9vGGzJ-mGn5-8IjoNN_rnQJgqIiaSlGy7EP-Om9B7AQjd-m9WwVAwxLCe05PC8ITN3qIbEVZjiA5zu_-f_nqRqfVI0AkC2di0RQbtnzdtfw5VfOLH17KKFlpcOAaUF3JVMIx8FeIgQIPL384AHbtfGMSiLhuqrRdgfb3yZl_b0PdskFUb_osebrm5bMf99xTlAkyuO4_ZrwbHy1XJ8vvQ1gu6Qk';
const MAX_NUMBERS   = 5;
const FOOTER        = '> ᴇᴍᴍʏꜰʀᴏꜱʜ-ᴀɪ';

const withTimeout = (p, ms) =>
  Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

// 0803... -> 234803... (Nigeria), otherwise digits only
function normalize(raw) {
  let n = String(raw || '').replace(/[^0-9]/g, '');
  if (/^0\d{10}$/.test(n)) n = '234' + n.slice(1);
  return /^\d{7,15}$/.test(n) ? n : null;
}

const safeJson = (s) => { try { return JSON.parse(s); } catch { return null; } };

// ── 1) Venom ───────────────────────────────────────────
async function venomCheck(number) {
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
  const good = (d) => {
    if (typeof d === 'string') d = safeJson(d);
    return d && typeof d === 'object' && (typeof d.isBanned === 'boolean' || d.banStatus !== undefined) ? d : null;
  };
  let last = 'network';
  // POST first, then GET if POST did not give a usable answer
  try {
    const r = await axios.post(VENOM_URL, { number: `+${number}` }, { headers, timeout: 25000, validateStatus: () => true });
    const d = r.status < 400 && good(r.data);
    if (d) return { ok: true, data: d, source: 'venom' };
    last = r.status >= 400 ? `http ${r.status}` : 'bad answer';
  } catch (e) { last = e.message; }
  try {
    const r = await axios.get(VENOM_URL, { params: { number: `+${number}` }, headers, timeout: 25000, validateStatus: () => true });
    const d = r.status < 400 && good(r.data);
    if (d) return { ok: true, data: d, source: 'venom' };
    last = r.status >= 400 ? `http ${r.status}` : 'bad answer';
  } catch (e) { last = e.message; }
  return { ok: false, reason: 'venom_failed', message: last };
}

// ── 2) baron0 ──────────────────────────────────────────
async function baronCheck(number) {
  const key = process.env.BARON_API_KEY || HARDCODED_KEY;
  if (!key) return { ok: false, reason: 'no_key' };
  try {
    const res = await axios.post(API_URL, { number: `+${number}` }, {
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      timeout: 25000,
      validateStatus: () => true
    });
    if (res.status === 401) return { ok: false, reason: 'bad_key' };
    if (res.status === 403) return { ok: false, reason: 'denied' };
    if (res.status === 429) return { ok: false, reason: 'rate' };
    if (res.status >= 400)  return { ok: false, reason: 'http', status: res.status, data: res.data };
    return { ok: true, data: res.data, source: 'baron0' };
  } catch (e) {
    return { ok: false, reason: 'network', message: e.message };
  }
}

// ── understand whatever shape the answer has ───────────
function flatten(obj, out = {}, prefix = '') {
  if (obj === null || obj === undefined) return out;
  if (typeof obj !== 'object') { out[prefix || 'value'] = obj; return out; }
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object') flatten(v, out, key);
    else out[key] = v;
  }
  return out;
}

function interpret(data) {
  if (typeof data === 'string') data = safeJson(data) || { message: data };
  const flat = flatten(data);
  const text = Object.entries(flat).map(([k, v]) => `${k} ${v}`).join(' ').toLowerCase();

  for (const [k, v] of Object.entries(flat)) {
    const key = k.toLowerCase();
    if (/(^|\.)(is_?)?banned$/.test(key) && typeof v === 'boolean') return v ? 'banned' : 'ok';
    if (/(^|\.)(is_?)?(active|registered|exists)$/.test(key) && v === false) return 'none';
  }
  if (/not\s*(registered|on whatsapp|found)|invalid number|does not exist/.test(text)) return 'none';
  if (/temporar|temp[_ -]?ban|restrict|limited|cooldown|review/.test(text)) return 'temp';
  if (/not\s*banned|unbanned|no\s*ban|clean|\bok\b|\bactive\b|working|normal/.test(text)) return 'ok';
  if (/perm|banned|blocked|suspended/.test(text)) return 'banned';
  return 'unknown';
}

// Venom has clear fields, so read those first
function interpretVenom(d) {
  const type = String(d.banType || '').toLowerCase();
  if (/not\s*(registered|on whatsapp|found)|invalid|does not exist|unregistered/i.test(String(d.banStatus || ''))) return 'none';
  if (d.isBanned === true) return /temp|limit|restrict/.test(type) ? 'temp' : 'banned';
  if (d.isBanned === false) return 'ok';
  return interpret(d);
}

function details(data) {
  if (typeof data === 'string') data = safeJson(data) || { message: data };
  const flat = flatten(data);
  const skip = /token|key|secret|cookie|authorization|turnstile|signature/i;
  return Object.entries(flat)
    .filter(([k, v]) => v !== '' && v !== null && !skip.test(k) && String(v).length <= 120)
    .slice(0, 8)
    .map(([k, v]) => `   • ${k}: ${v}`)
    .join('\n');
}

// DD-MM-YYYY and time (Nigeria time). A date with no time shows only the date.
function fmtDateTime(v) {
  const raw = String(v).trim();
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(raw);
  const dt = new Date(/^\d{9,13}$/.test(raw) ? Number(raw) * (raw.length <= 10 ? 1000 : 1) : raw);
  if (isNaN(dt)) return { date: raw, time: '' };
  const tz = 'Africa/Lagos';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: '2-digit', month: '2-digit', year: 'numeric' })
    .formatToParts(dt).map(x => [x.type, x.value]));
  const date = `${p.day}-${p.month}-${p.year}`;
  if (dateOnly) return { date, time: '' };
  const time = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: true }).format(dt);
  return { date, time };
}

// country code (ZA) -> full name (South Africa)
function countryName(c) {
  const v = String(c || '').trim();
  if (/^[A-Za-z]{2}$/.test(v)) {
    try { const n = new Intl.DisplayNames(['en'], { type: 'region' }).of(v.toUpperCase()); if (n && n !== v.toUpperCase()) return n; } catch {}
  }
  return v;
}

// extra Venom lines (country, ban type, appeal, date)
function venomExtras(d) {
  const rows = [];
  if (d.isBanned && d.banType) rows.push(['📌', 'Type', d.banType]);
  if (d.isBanned) rows.push(['📝', 'Can appeal', d.canAppeal === true ? 'Yes' : 'No']);
  if (d.isBanned) {
    const st = d.appealStatus;
    rows.push(['📨', 'Appeal status', st === undefined || st === null || st === '' ? 'Not provided' : String(st)]);
    const ac = d.appealCreated;
    let acText = 'Not provided';
    if (ac === true) acText = 'Yes';
    else if (ac === false) acText = 'No';
    else if (ac) {
      const { date, time } = fmtDateTime(ac);
      acText = time ? `${date} ${time}` : date;
    }
    rows.push(['🗓️', 'Appeal created', acText]);
  }
  if (d.isBanned) {
    // look for the ban date/time in the usual fields, then in any ban/date/time-like field
    let when = d.bannedOn || d.bannedAt || d.banDate || d.banTime || d.bannedTime || d.since || d.timestamp;
    if (!when) {
      for (const [k, v] of Object.entries(flatten(d))) {
        if ((typeof v === 'string' || typeof v === 'number') && String(v).length >= 8 && /\d/.test(String(v)) && !/appeal|isbanned|bantype|banstatus|canappeal|official/i.test(k) && /(ban|restrict|since|date|time|created)/i.test(k) && !isNaN(new Date(v))) { when = v; break; }
      }
    }
    const { date, time } = when ? fmtDateTime(when) : { date: '', time: '' };
    rows.push(['📅', 'Banned on', date || 'Not provided']);
    rows.push(['🕒', 'Ban time', time || 'Not provided']);
  }
  return rows;
}

// ── last resort: is the number registered on WhatsApp? ─
async function waRegistered(ednut, number) {
  try {
    const [info] = await withTimeout(ednut.onWhatsApp(`${number}@s.whatsapp.net`), 10000);
    return info && info.exists ? 'active' : 'none';
  } catch { return 'error'; }
}

// ── small-caps text ────────────────────────────────────
const SC = {a:'ᴀ',b:'ʙ',c:'ᴄ',d:'ᴅ',e:'ᴇ',f:'ꜰ',g:'ɢ',h:'ʜ',i:'ɪ',j:'ᴊ',k:'ᴋ',l:'ʟ',m:'ᴍ',n:'ɴ',o:'ᴏ',p:'ᴘ',q:'ǫ',r:'ʀ',s:'ꜱ',t:'ᴛ',u:'ᴜ',v:'ᴠ',w:'ᴡ',x:'x',y:'ʏ',z:'ᴢ'};
const sc = (s) => String(s).toLowerCase().replace(/[a-z]/g, c => SC[c]);

// ── the Emmy box ───────────────────────────────────────
function box(rows, resultIcon, result) {
  const lines = rows.map(([icon, label, val]) => `│ ${icon} *${sc(label)}*: ${sc(val)}`).join('\n');
  return `╭──❏〘 *${sc('Emmy check ban')}* 〙❒\n│\n${lines}\n│\n│ ${resultIcon} *${sc('Result')}*: ${sc(result)}\n╰────────────╯`;
}

// ── build one result block ─────────────────────────────
async function checkOne(ednut, number) {
  const num = ['📞', 'Number', `_+${number}_`];

  // 1st: Venom, 2nd: baron0
  let r = await venomCheck(number);
  const venomFailed = !r.ok;
  if (!r.ok) r = await baronCheck(number);

  if (r.ok) {
    const isVenom = r.source === 'venom';
    const state = isVenom ? interpretVenom(r.data) : interpret(r.data);
    const extra = isVenom ? venomExtras(r.data) : [];
    const ctry = isVenom && r.data.country ? [['🌍', 'Country', countryName(r.data.country)]] : [];

    if (state === 'ok') return box([num, ...ctry,
      ['🟢', 'Status', 'Active'],
      ['✅', 'Banned', 'False'],
      ['💼', 'Account', 'Working'],
      ...extra
    ], '✅', 'No ban detected');

    if (state === 'banned') return box([num, ...ctry,
      ['🔴', 'Status', 'Banned'],
      ['⛔', 'Banned', 'True'],
      ['🔒', 'Account', 'Restricted'],
      ...extra
    ], '❌', 'Ban detected');

    if (state === 'temp') return box([num, ...ctry,
      ['🟠', 'Status', 'Limited'],
      ['⏳', 'Banned', 'Temporary'],
      ['🔒', 'Account', 'Restricted'],
      ...extra
    ], '⚠️', 'Temporary restriction');

    if (state === 'none') return box([num, ...ctry,
      ['⚪', 'Status', 'Not found'],
      ['❓', 'Account', 'Not registered'],
      ...extra
    ], '❌', 'Not on WhatsApp');

    return box([num, ...ctry,
      ['🟡', 'Status', 'Unknown'],
      ['❔', 'Account', 'Could not tell']
    ], '⚠️', 'Unclear answer') + `\n${details(r.data)}`;
  }

  // both APIs failed: say why, then use the WhatsApp registration check
  const why = {
    no_key:  'Venom down, baron0 key not set',
    bad_key: 'Venom down, baron0 key refused (401)',
    denied:  'Venom down, baron0 refused (403)',
    rate:    'Venom down, baron0 busy (429)',
    http:    `Venom down, baron0 error (HTTP ${r.status})`,
    network: 'Could not reach Venom or baron0'
  }[r.reason] || 'Both checkers did not answer';

  const wa = await waRegistered(ednut, number);
  const status = wa === 'active' ? ['🟢', 'Status', 'Registered (not verified)']
               : wa === 'none'   ? ['⚪', 'Status', 'Not on WhatsApp']
               :                   ['🟡', 'Status', 'Could not check'];

  return box([num, status, ['⚠️', 'Issue', why]], '⚠️', 'Fallback only');
}

// turn a tagged / replied WhatsApp id into a phone number (also resolves hidden @lid ids in groups)
async function jidToNumber(ednut, m, id) {
  id = String(id || '');
  const bare = (x) => String(x || '').split('@')[0].split(':')[0];
  if (!id.endsWith('@lid')) return bare(id);
  try {
    if (m.isGroup || String(m.chat || '').endsWith('@g.us')) {
      const meta = await withTimeout(ednut.groupMetadata(m.chat), 8000);
      const p = (meta.participants || []).find(x => [x.id, x.lid, x.jid].some(v => v && bare(v) === bare(id)));
      const real = p && [p.phoneNumber, p.jid, p.id].find(v => v && String(v).endsWith('@s.whatsapp.net'));
      if (real) return bare(real);
    }
  } catch {}
  return null;
}

module.exports = [
  {
    command: ['checkban'],
    alias: ['cban', 'bancheck', 'isbanned', 'checknumber'],
    category: 'tools',
    description: 'Check if a WhatsApp number is banned (Venom, then baron0)',
    use: '.checkban 2349012345678',

    async execute(m, { ednut, text, reply }) {
      // .checkban raw <number> : show exactly what Venom sent (to see which fields it has)
      if (/^raw\s/i.test(String(text || '').trim())) {
        const n = normalize(String(text).trim().slice(4).trim());
        if (!n) return reply('Use: `.checkban raw 2349012345678`');
        const v = await venomCheck(n);
        return reply('```' + JSON.stringify(v.ok ? v.data : v, null, 1) + '```');
      }

      // typed numbers (ignore @tags). Handles "+27 73 980 6246", "0901..., 0909..." and "2349.. 2348.."
      const typed = String(text || '').replace(/@\S+/g, ' ');
      let raws = [];
      for (const chunk of typed.split(/[,;\n]+/).map(x => x.trim()).filter(Boolean)) {
        if (normalize(chunk)) raws.push(chunk);                    // whole chunk is one number (spaces allowed)
        else raws.push(...chunk.split(/\s+/).filter(Boolean));    // otherwise several numbers split by spaces
      }

      // nothing typed: use tagged people, or the person you replied to
      if (!raws.length) {
        const ids = [];
        if (Array.isArray(m.mentionedJid)) ids.push(...m.mentionedJid);
        if (m.quoted?.sender) ids.push(m.quoted.sender);
        for (const id of [...new Set(ids)]) {
          const n = await jidToNumber(ednut, m, id);
          if (n) raws.push(n);
        }
      }
      if (!raws.length) {
        return reply('🔎 *Check ban*\n\nSend a number:\n`.checkban 2349012345678`\n`.checkban +27 73 980 6246`\n\nor tag / reply to a person.');
      }

      const numbers = [];
      const invalid = [];
      for (const r of raws) {
        const n = normalize(r);
        if (!n) invalid.push(r);
        else if (!numbers.includes(n)) numbers.push(n);
      }
      if (!numbers.length) return reply('❎ Those are not valid phone numbers. Use the country code, e.g. *2349012345678*.');
      if (numbers.length > MAX_NUMBERS) return reply(`❎ Please check at most *${MAX_NUMBERS}* numbers at a time.`);

      await reply(`🔎 Checking ${numbers.length} number${numbers.length > 1 ? 's' : ''}…`);

      const blocks = [];
      for (let i = 0; i < numbers.length; i++) {
        blocks.push(await checkOne(ednut, numbers[i]));
        if (i < numbers.length - 1) await new Promise(r => setTimeout(r, 1500));
      }
      if (invalid.length) blocks.push(`🚫 Ignored (not a valid number): ${invalid.join(', ')}`);

      return reply(`${blocks.join('\n\n')}\n\n${FOOTER}`);
    }
  }
];
