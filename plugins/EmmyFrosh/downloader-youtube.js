const yts = require("youtube-yts");
const axios = require("axios");

// ============================================================
// YOUTUBE DOWNLOADER (.yta  .ytv  .video)
//
// Why .video said "download service is currently unavailable":
// the 3 download servers it used (cypherxbot.space etc.) are dead, so
// every attempt failed. This version:
//   - asks the 2 best APIs AT THE SAME TIME (fastest wins), remembers which
//     ones work, skips dead ones for 10 minutes, and reuses links for the
//     same video (a repeat download is instant)
//   - understands lots of different API response shapes (it hunts for
//     the download link instead of expecting one exact format)
//   - lets YOU add a working API without editing code or redeploying:
//         .addytapi video|https://host/path?url={url}
//         .addytapi audio|https://host/path?url={url}
//     ({url} = the YouTube link. No "video|"/"audio|" prefix = used for both)
//   - .testapi shows which APIs work right now and why the others fail
//
// Optional: put extra APIs in .env as YT_APIS (comma separated).
// ============================================================

const CONFIG = {
  MAX_FILE_SIZE: 100 * 1024 * 1024, // 100MB
  TIMEOUT: 15000,                   // per API
  CACHE_TTL: 30 * 60 * 1000,        // search results are remembered 30 minutes
  LINK_TTL: 10 * 60 * 1000,         // a download link is reused for 10 minutes (same video = instant)
  HEAD_TIMEOUT: 2500,               // size check never delays a download more than this
  SEARCH_TIMEOUT: 10000,
  LOCK_TTL: 10 * 60 * 1000,         // a stuck download lock frees itself after 10 min
  UA: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
};

// Built-in APIs. Only servers that passed your .testapi are kept here.
// Add more with .addytapi - the bot tests them first and tries them first.
const DEFAULT_APIS = [
  "video|https://apis.davidcyril.name.ng/download/ytmp4?url={url}",
  "audio|https://apis.davidcyril.name.ng/download/ytmp3?url={url}",
];

const TEST_URL = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";

// ─── State ──────────────────────────────────────────────────────
const searchCache = new Map();
const linkCache = new Map();      // "audio:VIDEOID" -> { url, title, time }
const apiHealth = new Map();      // api.tpl -> { lastOk, badUntil }
const activeDownloads = new Map();

// ─── Small helpers ──────────────────────────────────────────────

const formatViews = (num) => {
  if (!num || isNaN(num)) return "n/a";
  return Number(num).toLocaleString();
};

const react = (ednut, m, emoji) => {
  ednut.sendMessage(m.chat, { react: { text: emoji, key: m.key } }).catch(() => {});
};

const extractVideoId = (url) => {
  if (!url) return null;
  const match = String(url).match(/(?:v=|\/)([0-9A-Za-z_-]{11})(?:\?|&|$)/);
  return match ? match[1] : null;
};

const isValidYoutubeUrl = (url) => {
  if (!url) return false;
  return /^(https?:\/\/)?([\w-]+\.)?(youtube\.com|youtu\.be)\/.+$/i.test(url);
};

const cleanYoutubeUrl = (url) => {
  const id = extractVideoId(url);
  return id ? `https://www.youtube.com/watch?v=${id}` : url;
};

const safeName = (s) => String(s || "YouTube").replace(/[\\/:*?"<>|]+/g, "").trim().slice(0, 60) || "YouTube";

const lock = {
  has: (id) => {
    const t = activeDownloads.get(id);
    if (!t) return false;
    if (Date.now() - t > CONFIG.LOCK_TTL) { activeDownloads.delete(id); return false; }
    return true;
  },
  set: (id) => activeDownloads.set(id, Date.now()),
  del: (id) => activeDownloads.delete(id),
};

const buildCaption = (result, title, videoUrl) => {
  const t = title || result?.title || "unknown title";
  const duration = result?.duration?.timestamp || result?.timestamp || "n/a";
  const views = formatViews(result?.views);
  const description = (result?.description || "").slice(0, 100);
  const uploaded = result?.ago || "n/a";
  const url = videoUrl || result?.url || "";

  return (
    `❦ ᴠɪᴅᴇᴏ ᴅᴇᴛᴀɪʟꜱ ❦\n\n` +
    `➟ ᴠɪᴅᴇᴏ ᴜʀʟ: ${url}\n` +
    `➟ ᴛɪᴛʟᴇ: ${String(t).toLowerCase()}\n` +
    (description ? `➟ ᴅᴇꜱᴄʀɪᴘᴛɪᴏɴ: ${description.toLowerCase()}...\n` : "") +
    `➟ ᴅᴜʀᴀᴛɪᴏɴ: ${duration}\n` +
    `➟ ᴠɪᴇᴡꜱ: ${views}\n` +
    `➟ ᴅᴀᴛᴇ ᴜᴘʟᴏᴀᴅᴇᴅ: ${uploaded}`
  );
};

const getFileSize = async (url) => {
  try {
    const head = await axios.head(url, { timeout: CONFIG.HEAD_TIMEOUT, headers: { "User-Agent": CONFIG.UA } });
    return parseInt(head.headers["content-length"] || 0) || 0;
  } catch {
    return 0; // many servers don't answer HEAD - that's fine, carry on
  }
};

// ─── API list ───────────────────────────────────────────────────

function parseApiEntry(entry) {
  const s = String(entry || "").trim();
  if (!s) return null;
  const m = s.match(/^(video|audio|both)\|(.+)$/i);
  const kind = m ? m[1].toLowerCase() : "both";
  const tpl = (m ? m[2] : s).trim();
  if (!/^https?:\/\/.+/i.test(tpl) || !tpl.includes("{url}")) return null;
  let name = tpl;
  try { name = new URL(tpl.replace("{url}", "x")).hostname; } catch (e) {}
  return { kind, tpl, name };
}

function customApis() {
  return Array.isArray(global.db?.ytApis) ? global.db.ytApis : [];
}

function getApis(kind) {
  const env = String(process.env.YT_APIS || "").split(",").map((s) => s.trim()).filter(Boolean);
  const seen = new Set();
  const out = [];
  for (const e of [...customApis(), ...env, ...DEFAULT_APIS]) {
    const api = parseApiEntry(e);
    if (!api || seen.has(api.kind + api.tpl)) continue;
    seen.add(api.kind + api.tpl);
    if (api.kind === "both" || api.kind === kind) out.push(api);
  }
  return out;
}

// ─── Speed: remember which APIs work, skip the ones that are down ─
function markOk(api) {
  apiHealth.set(api.tpl, { lastOk: Date.now(), badUntil: 0 });
}
function markFail(api, err) {
  const msg = String((err && err.message) || err);
  const dead = /ENOTFOUND|ECONNREFUSED|ECONNRESET|HTTP (401|403|404|5\d\d)|not JSON/i.test(msg);
  const prev = apiHealth.get(api.tpl) || {};
  apiHealth.set(api.tpl, { lastOk: prev.lastOk || 0, badUntil: Date.now() + (dead ? 10 * 60 * 1000 : 60 * 1000) });
}
// working-recently first, never-tried next, in-cooldown last (still tried if nothing else is left)
function orderApis(apis) {
  const now = Date.now();
  const rank = (a) => {
    const h = apiHealth.get(a.tpl);
    if (!h) return 1;
    if (h.badUntil > now) return 2;
    return 0;
  };
  return [...apis].sort((x, y) => {
    const rx = rank(x), ry = rank(y);
    if (rx !== ry) return rx - ry;
    return ((apiHealth.get(y.tpl) || {}).lastOk || 0) - ((apiHealth.get(x.tpl) || {}).lastOk || 0);
  });
}

// ─── Reading API answers (many different shapes) ────────────────

const BAD_KEY = /thumb|image|cover|poster|icon|avatar|channel|banner|logo|preview|author|profile/i;
const KEY_SCORES = [
  [/^download_?url$/i, 100],
  [/^dl$/i, 90],
  [/^download$/i, 80],
  [/^(mp4|mp3|audio|video)$/i, 70],
  [/url$/i, 50],
  [/link$/i, 50],
];

function walk(o, key, out, depth) {
  if (depth > 7) return;
  if (typeof o === "string") {
    if (/^https?:\/\//i.test(o)) out.push({ key, val: o });
    return;
  }
  if (Array.isArray(o)) { o.forEach((v) => walk(v, key, out, depth + 1)); return; }
  if (o && typeof o === "object") {
    for (const [k, v] of Object.entries(o)) walk(v, k, out, depth + 1);
  }
}

function pickUrl(data, kind) {
  const found = [];
  walk(data, "", found, 0);
  let best = null;
  for (const c of found) {
    if (BAD_KEY.test(c.key)) continue;
    if (/youtube\.com\/watch|youtu\.be\//i.test(c.val)) continue;
    if (/\.(jpe?g|png|webp|gif)(\?|$)/i.test(c.val)) continue;
    let score = 0;
    for (const [re, s] of KEY_SCORES) if (re.test(c.key)) score = Math.max(score, s);
    if (!score) continue;
    const hint = c.key + " " + c.val;
    if (kind === "audio" && /mp3|audio|m4a/i.test(hint)) score += 5;
    if (kind === "video" && /mp4|video/i.test(hint)) score += 5;
    if (!best || score > best.score) best = { score, val: c.val };
  }
  return best ? best.val : null;
}

function pickTitle(data) {
  const cands = [data?.title, data?.result?.title, data?.data?.title, data?.result?.metadata?.title, data?.data?.result?.title];
  return cands.find((t) => typeof t === "string" && t.trim()) || "";
}

function readStream(stream, cap = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    stream.on("data", (c) => {
      size += c.length;
      if (size > cap) { stream.destroy(); return resolve(Buffer.concat(chunks).toString("utf8")); }
      chunks.push(c);
    });
    stream.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    stream.on("error", reject);
    stream.on("close", () => resolve(Buffer.concat(chunks).toString("utf8")));
  });
}

// Ask ONE api for a download link. Throws a short readable reason if it can't.
async function fetchLink(api, videoUrl, kind, signal) {
  const apiUrl = api.tpl
    .replace("{url}", encodeURIComponent(videoUrl))
    .replace("{type}", kind)
    .replace("{ext}", kind === "audio" ? "mp3" : "mp4");

  const res = await axios.get(apiUrl, {
    timeout: CONFIG.TIMEOUT,
    responseType: "stream",
    validateStatus: () => true,
    signal,
    headers: { "User-Agent": CONFIG.UA, Accept: "application/json, */*" },
  });

  const ctype = String(res.headers["content-type"] || "");

  // The API answered with the file itself
  if (res.status < 400 && /^(audio|video)\//i.test(ctype)) {
    res.data.destroy();
    return { url: apiUrl, title: "" };
  }

  const body = await readStream(res.data);
  if (res.status >= 400) throw new Error(`HTTP ${res.status}`);

  let json;
  try { json = JSON.parse(body); } catch (e) { throw new Error("not JSON (site error page?)"); }

  if (json?.success === false || json?.status === false || json?.ok === false) {
    const why = json?.message || json?.error || json?.msg || "API said failed";
    throw new Error(String(why).slice(0, 80));
  }

  const url = pickUrl(json, kind);
  if (!url) throw new Error("no download link in answer");
  return { url, title: pickTitle(json) };
}

// ─── Sending ────────────────────────────────────────────────────

async function sendMedia(ednut, m, kind, url, caption, fileName) {
  const asUrl =
    kind === "audio"
      ? { audio: { url }, mimetype: "audio/mpeg", fileName, ptt: false }
      : { video: { url }, mimetype: "video/mp4", caption };

  try {
    await ednut.sendMessage(m.chat, asUrl, { quoted: m });
    return;
  } catch (e) {
    console.log("[YT] sending by link failed, downloading the file first:", e.message);
  }

  // some servers only allow the bot to fetch the file itself with proper headers
  const { data } = await axios.get(url, {
    responseType: "arraybuffer",
    timeout: 180000,
    maxContentLength: CONFIG.MAX_FILE_SIZE,
    maxBodyLength: CONFIG.MAX_FILE_SIZE,
    headers: { "User-Agent": CONFIG.UA },
  });
  const buf = Buffer.from(data);
  if (buf.length < 10000) throw new Error("downloaded file is too small (not a real file)");

  const asBuffer =
    kind === "audio"
      ? { audio: buf, mimetype: "audio/mpeg", fileName, ptt: false }
      : { video: buf, mimetype: "video/mp4", caption };
  await ednut.sendMessage(m.chat, asBuffer, { quoted: m });
}

const isCancel = (e) => e && (e.code === "ERR_CANCELED" || e.name === "CanceledError" || e.name === "AbortError");

// Ask the best 2 APIs AT THE SAME TIME and take whichever answers first
// (the slower one is cancelled). If both fail, move on to the next 2.
async function resolveLink(apis, videoUrl, kind, errors) {
  const ordered = orderApis(apis);
  for (let i = 0; i < ordered.length; i += 2) {
    const batch = ordered.slice(i, i + 2);
    const ctrls = batch.map(() => new AbortController());
    try {
      const winner = await Promise.any(
        batch.map(async (api, idx) => {
          try {
            const link = await fetchLink(api, videoUrl, kind, ctrls[idx].signal);
            markOk(api);
            return { api, link };
          } catch (e) {
            if (!isCancel(e)) {
              markFail(api, e);
              errors.push(`${api.name}: ${e.message}`);
              console.log(`[YT] ${api.name}: ${e.message}`);
            }
            throw e;
          }
        })
      );
      ctrls.forEach((c) => c.abort());
      return winner;
    } catch (e) {
      // every API in this batch failed - next batch
    }
  }
  return null;
}

// Resolve a link (cache -> fastest API) and deliver the file.
async function downloadAndSend(ednut, m, kind, videoUrl, makeCaption, fileNameBase) {
  const apis = getApis(kind);
  const errors = [];
  const vid = extractVideoId(videoUrl) || videoUrl;
  const cacheKey = `${kind}:${vid}`;

  const deliver = async (link) => {
    const size = await getFileSize(link.url);
    if (size > CONFIG.MAX_FILE_SIZE) return { tooLarge: size };
    react(ednut, m, "⬇️");
    const title = link.title || fileNameBase || "YouTube";
    const fileName = `${safeName(title)}.${kind === "audio" ? "mp3" : "mp4"}`;
    await sendMedia(ednut, m, kind, link.url, makeCaption ? makeCaption(link) : "", fileName);
    return { ok: true };
  };

  // 1) same video asked recently -> reuse the link, no API call at all
  const cached = linkCache.get(cacheKey);
  if (cached && Date.now() - cached.time < CONFIG.LINK_TTL) {
    try {
      const r = await deliver(cached);
      if (r.tooLarge || r.ok) return r;
    } catch (e) {
      linkCache.delete(cacheKey);
      console.log("[YT] cached link failed, asking the APIs again:", e.message);
    }
  }

  // 2) ask the APIs (2 at a time, fastest wins); if a link won't send, try the rest
  let remaining = apis;
  while (remaining.length) {
    const won = await resolveLink(remaining, videoUrl, kind, errors);
    if (!won) break;
    try {
      const r = await deliver(won.link);
      if (r.ok) linkCache.set(cacheKey, { url: won.link.url, title: won.link.title, time: Date.now() });
      return r;
    } catch (e) {
      markFail(won.api, e);
      errors.push(`${won.api.name}: ${e.message}`);
      console.log(`[YT] ${won.api.name} link would not send: ${e.message}`);
      remaining = remaining.filter((a) => a !== won.api);
    }
  }

  const err = new Error("All download servers failed");
  err.details = errors;
  err.noApis = apis.length === 0;
  throw err;
}

// ─── Error text ─────────────────────────────────────────────────

const getUserFriendlyError = (err) => {
  if (err.noApis) return "❌ No download servers are set up. Owner: add one with .addytapi";
  if (err.details) {
    return (
      "❌ All download servers failed right now (they are free public servers and can go down).\n" +
      "Please try again in a bit.\n\nOwner: run .testapi to see which servers work, " +
      "or add a fresh one with .addytapi"
    );
  }
  if (/search timed out/i.test(err.message)) return "❌ YouTube search is slow right now. Please try again.";
  if (err.code === "ECONNABORTED") return "❌ Request timed out. The video might be too long or the server is slow.";
  if (err.code === "ENOTFOUND") return "❌ Network error. Please check your internet connection.";
  if (err.response?.status === 404) return "❌ Video not found or unavailable.";
  if (err.response?.status === 429) return "❌ Too many requests. Please try again in a few minutes.";
  if (err.response?.status === 403) return "❌ Access denied. The video might be age-restricted or private.";

  const errorId = Math.random().toString(36).substring(7);
  console.log(`[ERROR ID: ${errorId}]`, err);
  return `❌ An error occurred. [Error ID: ${errorId}]\nPlease try again later.`;
};

// ─── Commands ───────────────────────────────────────────────────

module.exports = [
  // .yta — YouTube Audio Download
  {
    command: ["yta"],
    alias: ["ytmp3", "ytaudio"],
    description: "Download YouTube audio (MP3)",
    category: "Downloader",
    ban: true,
    gcban: true,
    execute: async (m, { ednut, text, reply }) => {
      const link = String(text || "").trim().split(/\s+/)[0];
      if (!link) return reply("❌ please provide a youtube video link.");
      if (!isValidYoutubeUrl(link)) return reply("❌ invalid youtube link!");

      if (lock.has(m.sender)) return reply("⏳ You have an active download. Please wait.");
      lock.set(m.sender);
      react(ednut, m, "🔎");

      try {
        const cleanUrl = cleanYoutubeUrl(link);
        const r = await downloadAndSend(ednut, m, "audio", cleanUrl, null, "YouTube-Audio");
        if (r.tooLarge) {
          return reply(`❌ File too large (${(r.tooLarge / 1024 / 1024).toFixed(1)}MB). Maximum: ${CONFIG.MAX_FILE_SIZE / 1024 / 1024}MB`);
        }
        react(ednut, m, "✅");
      } catch (err) {
        console.log("[YTA ERROR]", err.message, err.details || "");
        react(ednut, m, "❌");
        reply(getUserFriendlyError(err));
      } finally {
        lock.del(m.sender);
      }
    },
  },

  // .ytv — YouTube Video Download
  {
    command: ["ytv"],
    alias: ["ytmp4", "ytvideo", "mp4"],
    description: "Download YouTube video as MP4",
    category: "Downloader",
    ban: true,
    gcban: true,
    async execute(m, { ednut, text, reply }) {
      const link = String(text || "").trim().split(/\s+/)[0];
      if (!link) return reply("❌ please provide a youtube video link.");
      if (!isValidYoutubeUrl(link)) return reply("❌ invalid youtube link!");

      if (lock.has(m.sender)) return reply("⏳ You have an active download. Please wait.");
      lock.set(m.sender);
      react(ednut, m, "🔎");

      try {
        const cleanUrl = cleanYoutubeUrl(link);
        const r = await downloadAndSend(
          ednut, m, "video", cleanUrl,
          (l) => buildCaption({ url: cleanUrl }, l.title, cleanUrl),
          "YouTube-Video"
        );
        if (r.tooLarge) {
          return reply(`❌ File too large (${(r.tooLarge / 1024 / 1024).toFixed(1)}MB). Maximum: ${CONFIG.MAX_FILE_SIZE / 1024 / 1024}MB`);
        }
        react(ednut, m, "✅");
      } catch (err) {
        console.log("[YTV ERROR]", err.message, err.details || "");
        react(ednut, m, "❌");
        reply(getUserFriendlyError(err));
      } finally {
        lock.del(m.sender);
      }
    },
  },

  // .video — Search + Download YouTube Video
  {
    command: ["video"],
    alias: ["ytgrab", "ytsearch"],
    description: "Search and download YouTube video",
    category: "Downloader",
    ban: true,
    gcban: true,
    async execute(m, { ednut, text, reply }) {
      if (!text) return reply("❌ please provide a video name to search.");

      if (lock.has(m.sender)) return reply("⏳ You have an active download. Please wait.");
      lock.set(m.sender);
      react(ednut, m, "🔎");

      try {
        // search (cached for 5 minutes)
        const cacheKey = String(text).toLowerCase();
        let found = null;

        // a YouTube link given to .video skips searching completely
        const direct = String(text).trim().split(/\s+/)[0];
        if (isValidYoutubeUrl(direct)) found = { title: "", url: cleanYoutubeUrl(direct) };

        const cached = found ? null : searchCache.get(cacheKey);
        if (found) {
          // direct link, nothing to search
        } else if (cached && Date.now() - cached.timestamp < CONFIG.CACHE_TTL) {
          found = cached.data;
        } else {
          searchCache.delete(cacheKey);
          const search = await Promise.race([
            yts(text),
            new Promise((_, rej) => setTimeout(() => rej(new Error("search timed out")), CONFIG.SEARCH_TIMEOUT)),
          ]);
          // first real VIDEO result (the first item can be a channel/playlist)
          found =
            search.videos?.[0] ||
            (search.all || []).find((r) => r.type === "video" || r.videoId) ||
            null;
          if (found) searchCache.set(cacheKey, { data: found, timestamp: Date.now() });
        }

        if (!found) return reply("❌ no video found for your search.");
        console.log("[SEARCH] Found:", found.title || found.url);

        react(ednut, m, "⏳");

        const cleanUrl = cleanYoutubeUrl(found.url);
        const r = await downloadAndSend(
          ednut, m, "video", cleanUrl,
          (l) => buildCaption(found, l.title || found.title, found.url),
          found.title || ""
        );
        if (r.tooLarge) {
          return reply(`❌ File too large (${(r.tooLarge / 1024 / 1024).toFixed(1)}MB). Maximum: ${CONFIG.MAX_FILE_SIZE / 1024 / 1024}MB`);
        }
        react(ednut, m, "✅");
      } catch (err) {
        console.log("[VIDEO ERROR]", err.message, err.details || "", err.response?.status || "");
        react(ednut, m, "❌");
        reply(getUserFriendlyError(err));
      } finally {
        lock.del(m.sender);
      }
    },
  },

  // .testapi — check every download API right now
  {
    command: ["testapi"],
    description: "Test which YouTube download APIs work right now",
    category: "Developer",
    async execute(m, { reply }) {
      await reply("🔧 Testing download APIs (up to 15s each)...");

      const all = [...getApis("video").map((a) => ({ a, kind: "video" })), ...getApis("audio").filter((a) => a.kind !== "both").map((a) => ({ a, kind: "audio" }))];
      const results = await Promise.all(
        all.map(async ({ a, kind }) => {
          const t0 = Date.now();
          try {
            const link = await fetchLink(a, TEST_URL, kind);
            markOk(a);
            return `✅ ${a.name} [${kind}] ${Date.now() - t0}ms${link.title ? ` - ${link.title.slice(0, 30)}` : ""}`;
          } catch (e) {
            markFail(a, e);
            return `❌ ${a.name} [${kind}] ${e.message}`;
          }
        })
      );

      const working = results.filter((r) => r.startsWith("✅")).length;
      reply(`🔧 *API TEST* (${working}/${results.length} working)\n\n${results.join("\n")}` +
        (working === 0 ? "\n\nNone work right now. Add a fresh one:\n.addytapi video|https://host/path?url={url}" : ""));
    },
  },

  // .addytapi — add a working API without touching code
  {
    command: ["addytapi"],
    description: "Add a YouTube download API: .addytapi video|https://host/path?url={url}",
    category: "Developer",
    async execute(m, { text, reply, isOwner, isStrictOwner }) {
      if (!isOwner && !isStrictOwner) return reply("❌ Owner only.");
      const api = parseApiEntry(String(text || "").trim());
      if (!api) {
        return reply(
          "❌ Usage:\n.addytapi video|https://host/path?url={url}\n.addytapi audio|https://host/path?url={url}\n" +
          ".addytapi https://host/path?url={url}   (used for both)\n\n{url} = where the YouTube link goes."
        );
      }

      await reply(`🔧 Testing ${api.name}...`);
      const kinds = api.kind === "both" ? ["video", "audio"] : [api.kind];
      const outcomes = [];
      for (const k of kinds) {
        try {
          const link = await fetchLink(api, TEST_URL, k);
          outcomes.push(`✅ ${k}: link found${link.title ? ` (${link.title.slice(0, 30)})` : ""}`);
        } catch (e) {
          outcomes.push(`❌ ${k}: ${e.message}`);
        }
      }

      if (!outcomes.some((o) => o.startsWith("✅"))) {
        return reply(`❌ Not added - it doesn't work:\n${outcomes.join("\n")}`);
      }

      if (!Array.isArray(global.db.ytApis)) global.db.ytApis = [];
      const entry = `${api.kind}|${api.tpl}`;
      if (!global.db.ytApis.includes(entry)) global.db.ytApis.unshift(entry); // your APIs go first
      global.db.ytApis = global.db.ytApis.slice(0, 20);
      try { global.flushDB?.()?.catch?.(() => {}); } catch (e) {}

      reply(`✅ Added *${api.name}* (tried first from now on)\n${outcomes.join("\n")}`);
    },
  },

  // .ytapis — list the APIs you added
  {
    command: ["ytapis"],
    description: "List the YouTube download APIs you added",
    category: "Developer",
    async execute(m, { reply, isOwner, isStrictOwner }) {
      if (!isOwner && !isStrictOwner) return reply("❌ Owner only.");
      const list = customApis();
      if (!list.length) return reply("📋 You haven't added any yet.\n\nAdd one: .addytapi video|https://host/path?url={url}\nTest all: .testapi");
      reply(`📋 *Your APIs (${list.length})*\n\n${list.map((e, i) => `${i + 1}. ${e}`).join("\n")}\n\nRemove one: .delytapi <number>`);
    },
  },

  // .delytapi — remove one you added
  {
    command: ["delytapi"],
    description: "Remove a YouTube download API you added (.delytapi <number>)",
    category: "Developer",
    async execute(m, { text, reply, isOwner, isStrictOwner }) {
      if (!isOwner && !isStrictOwner) return reply("❌ Owner only.");
      const list = customApis();
      const n = parseInt(String(text || "").trim(), 10);
      if (!n || n < 1 || n > list.length) return reply("❌ Give the number from .ytapis, e.g. .delytapi 1");
      const [gone] = list.splice(n - 1, 1);
      try { global.flushDB?.()?.catch?.(() => {}); } catch (e) {}
      reply(`🗑️ Removed:\n${gone}`);
    },
  },

  // .clear_cache — Clear Search Cache
  {
    command: ["clear_cache"],
    description: "Clear YouTube search cache",
    category: "Developer",
    async execute(m, { reply }) {
      const count = searchCache.size;
      searchCache.clear();
      reply(`✅ Cache cleared. Removed ${count} entries.`);
    },
  },
];
