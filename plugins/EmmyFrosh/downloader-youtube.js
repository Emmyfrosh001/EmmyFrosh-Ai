const yts = require("youtube-yts");
const axios = require("axios");
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const { pipeline } = require("stream/promises");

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
// Optional: put extra APIs in .env as YT_APIS (comma separated).
//
// FALLBACK: if every API fails, the bot downloads with yt-dlp itself.
// Needs on your server: yt-dlp (latest), ffmpeg, Node 22+.
// .env (optional): YTDLP_PATH=/path/to/yt-dlp  YTDLP_COOKIES=/path/cookies.txt
// ============================================================

// Panel hosts often give /tmp very little space, so keep temp files in the bot folder.
const TMP_DIR = path.join(process.cwd(), "tmp");
fs.mkdirSync(TMP_DIR, { recursive: true });
process.env.TMPDIR = TMP_DIR;

// The Pakidev key lives in lib/emmykey.txt (or lib/emmykey) inside the bot folder.
for (const name of ["lib/emmykey.txt", "lib/emmykey"]) {
  if (process.env.PAKIDEV_API_KEY) break;
  try { process.env.PAKIDEV_API_KEY = fs.readFileSync(path.join(process.cwd(), name), "utf8").trim(); } catch (e) {}
}

const CONFIG = {
  MAX_FILE_SIZE: 100 * 1024 * 1024, // 100MB
  TIMEOUT: 45000,                   // per API
  CACHE_TTL: 30 * 60 * 1000,        // search results are remembered 30 minutes
  LINK_TTL: 10 * 60 * 1000,         // a download link is reused for 10 minutes (same video = instant)
  SEARCH_TIMEOUT: 10000,
  LOCK_TTL: 10 * 60 * 1000,         // a stuck download lock frees itself after 10 min
  UA: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
};

// Built-in APIs.
const DEFAULT_APIS = [
  "both|https://api.omegatech.app/api/download/all?action=resolve&url={url}&engine=auto",
  "both|https://api.pakidev.com/v1/youtube?url={url}", // key comes from lib/emmykey.txt
  "video|https://apis.davidcyril.name.ng/download/ytmp4?url={url}",
  "audio|https://apis.davidcyril.name.ng/download/ytmp3?url={url}",
];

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

const finish = (ednut, m) => {
  react(ednut, m, "✅");
  setTimeout(() => react(ednut, m, ""), 2000); // empty text removes the reaction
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

// Look up duration, views and upload date (a link alone doesn't carry them).
const getDetails = async (url) => {
  const videoId = extractVideoId(url);
  if (!videoId) return { url };
  let timer;
  const limit = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("timed out")), CONFIG.SEARCH_TIMEOUT); });
  try {
    const info = await Promise.race([
      (async () => {
        try {
          return await yts({ videoId });
        } catch (e) {
          const found = (await yts(videoId)).videos?.find((v) => v.videoId === videoId);
          if (!found) throw e;
          return found;
        }
      })(),
      limit,
    ]);
    return { ...info, url };
  } catch (e) {
    console.log("[YT] could not get video details:", e.message);
    return { url };
  } finally {
    clearTimeout(timer);
  }
};

const buildCaption = (result, title, videoUrl) => {
  const t = title || result?.title || "unknown title";
  const duration = result?.duration?.timestamp || result?.timestamp || "n/a";
  const views = formatViews(result?.views);
  const description = (result?.description || "").slice(0, 100);
  const uploaded = result?.ago || result?.uploadDate || "n/a";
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

function getApis(kind) {
  const env = String(process.env.YT_APIS || "").split(",").map((s) => s.trim()).filter(Boolean);
  const seen = new Set();
  const out = [];
  for (const e of [...env, ...DEFAULT_APIS]) {
    const api = parseApiEntry(e);
    if (!api || seen.has(api.kind + api.tpl)) continue;
    if (api.name === "api.pakidev.com" && !process.env.PAKIDEV_API_KEY) continue;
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

const apiHeaders = (url) => {
  const headers = { "User-Agent": CONFIG.UA };
  try {
    const u = new URL(url);
    if (u.protocol === "https:" && u.hostname === "api.pakidev.com") headers["x-api-key"] = process.env.PAKIDEV_API_KEY || "";
  } catch (e) {}
  return headers;
};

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
  // Omegatech style: separate data.video / data.audio lists
  if (Array.isArray(data?.data?.video) || Array.isArray(data?.data?.audio)) {
    const list = (data.data[kind] || []).filter((x) => /^https?:\/\//i.test(x?.url));
    // best quality up to 720p (smaller, faster to send); otherwise the smallest offered
    const q = (x) => parseInt(x.quality, 10) || 0;
    const sorted = [...list].sort((a, b) => q(b) - q(a));
    const best = kind === "video" ? sorted.find((x) => q(x) <= 720) || sorted[sorted.length - 1] : sorted[0];
    return best ? best.url : null;
  }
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
    headers: { ...apiHeaders(apiUrl), Accept: "application/json, */*" },
    // a redirect to another site must not carry the key along
    beforeRedirect: (o) => { if (o.hostname !== "api.pakidev.com") delete o.headers["x-api-key"]; },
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
  if (!url) {
    console.log(`[YT] ${api.name} answered:`, body.slice(0, 800));
    throw new Error("no download link in answer");
  }
  return { url, title: pickTitle(json) };
}

// ─── Sending ────────────────────────────────────────────────────

// Never hand WhatsApp a link: save the file, check it's real, then send it.
async function sendMedia(ednut, m, kind, url, caption, fileName) {
  const dir = await fs.promises.mkdtemp(path.join(TMP_DIR, "api-"));
  const file = path.join(dir, "media");
  try {
    const signal = AbortSignal.timeout(180000);
    const res = await axios.get(url, { responseType: "stream", signal, headers: apiHeaders(url),
      beforeRedirect: (o) => { if (o.hostname !== "api.pakidev.com") delete o.headers["x-api-key"]; } });
    if (Number(res.headers?.["content-length"]) > CONFIG.MAX_FILE_SIZE) {
      res.data.destroy();
      throw new Error("file is over the size limit");
    }
    let size = 0;
    await pipeline(
      res.data,
      async function* (source) {
        for await (const chunk of source) {
          size += chunk.length;
          if (size > CONFIG.MAX_FILE_SIZE) throw new Error("file is over the size limit");
          yield chunk;
        }
      },
      fs.createWriteStream(file),
      { signal }
    );
    if (size < 10000) throw new Error(`server sent an empty or broken file (${size} bytes)`);

    const head = Buffer.alloc(12);
    const fd = await fs.promises.open(file, "r");
    try { await fd.read(head, 0, 12, 0); } finally { await fd.close(); }
    const isMp4 = head.toString("latin1", 4, 8) === "ftyp";
    const text = /^\s*[<{]/.test(head.toString("latin1"));
    // with ffmpeg, other containers (webm etc.) are fine: makePlayable converts them
    if (text || (kind === "video" && !isMp4 && !(await hasFfmpeg()))) {
      console.log("[YT] rejected file:", res.headers?.["content-type"], size, "bytes, starts:", JSON.stringify(head.toString("latin1")));
      throw new Error("server sent something that isn't a playable file");
    }

    let message;
    if (kind === "video") {
      let video = file;
      if (await hasFfmpeg()) video = await makePlayable(file, path.join(dir, "video.mp4"));
      else console.log("[YT] ffmpeg not found: sending video unconverted, it may not play");
      message = { video: { url: video }, mimetype: "video/mp4", caption };
    } else {
      let audio = file;
      let mimetype = "audio/mpeg";
      if (await hasFfmpeg()) {
        audio = path.join(dir, "audio.mp3");
        await toMp3(file, audio);
      } else {
        const isMp3 = head.toString("latin1", 0, 3) === "ID3" || (head[0] === 0xff && (head[1] & 0xe6) === 0xe2);
        if (!isMp4 && !isMp3) throw new Error("server sent audio WhatsApp can't play (ffmpeg needed)");
        if (isMp4) mimetype = "audio/mp4";
      }
      message = { audio: { url: audio }, mimetype, fileName, ptt: false };
    }
    await ednut.sendMessage(m.chat, message, { quoted: m });
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

const isCancel = (e) => e && (e.code === "ERR_CANCELED" || e.name === "CanceledError" || e.name === "AbortError");

// Ask the best 2 APIs AT THE SAME TIME and take whichever answers first
// (the slower one is cancelled). If both fail, move on to the next 2.
async function resolveLink(apis, videoUrl, kind, errors) {
  const ordered = orderApis(apis);
  // Omegatech often offers only 1080p video (can exceed the size limit): use it for video only if the rest fail
  const isBackup = (a) => kind === "video" && a.name === "api.omegatech.app";
  const batches = [];
  for (const tier of [ordered.filter((a) => !isBackup(a)), ordered.filter(isBackup)]) {
    for (let i = 0; i < tier.length; i += 2) batches.push(tier.slice(i, i + 2));
  }
  for (const batch of batches) {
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
    react(ednut, m, "⬇️");
    const title = link.title || fileNameBase || "YouTube";
    const fileName = `${safeName(title)}.${kind === "audio" ? "mp3" : "mp4"}`;
    await sendMedia(ednut, m, kind, link.url, makeCaption ? await makeCaption(link) : "", fileName);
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

  // 3) every API failed -> download it ourselves
  try {
    return await ytDlpSend(ednut, m, kind, videoUrl, makeCaption, fileNameBase);
  } catch (e) {
    errors.push(`yt-dlp: ${e.message}`);
    console.log(`[YT] yt-dlp: ${e.message}`);
  }

  const err = new Error("All download servers failed");
  err.details = errors;
  throw err;
}

// ─── yt-dlp fallback (no third-party API needed) ───────────────

// No root on a panel: fetch the official standalone yt-dlp into ./bin on first use.
const LOCAL_YTDLP = path.join(process.cwd(), "bin", "yt-dlp");
let installing = null;

function ensureYtDlp() {
  if (process.env.YTDLP_PATH) return Promise.resolve(process.env.YTDLP_PATH);
  if (fs.existsSync(LOCAL_YTDLP)) return Promise.resolve(LOCAL_YTDLP);
  if (!installing) {
    installing = (async () => {
      const asset = process.arch === "arm64" ? "yt-dlp_linux_aarch64" : "yt-dlp_linux";
      console.log("[YT] installing yt-dlp, first time only...");
      const res = await fetch(`https://github.com/yt-dlp/yt-dlp/releases/latest/download/${asset}`, {
        signal: AbortSignal.timeout(180000),
      });
      if (!res.ok) throw new Error(`could not download yt-dlp (HTTP ${res.status})`);
      await fs.promises.mkdir(path.dirname(LOCAL_YTDLP), { recursive: true });
      const part = LOCAL_YTDLP + ".part";
      await fs.promises.writeFile(part, Buffer.from(await res.arrayBuffer()), { mode: 0o755 });
      await fs.promises.rename(part, LOCAL_YTDLP);
      return LOCAL_YTDLP;
    })().finally(() => { installing = null; });
  }
  return installing;
}

// use whichever ffmpeg actually exists: FFMPEG_PATH, ffmpeg-static, @ffmpeg-installer, then the system one
function findFfmpeg() {
  const sources = [
    () => process.env.FFMPEG_PATH,
    () => require("ffmpeg-static"),
    () => require("@ffmpeg-installer/ffmpeg").path,
  ];
  for (const get of sources) {
    try {
      const bin = get();
      if (bin && fs.existsSync(bin)) {
        try { fs.chmodSync(bin, 0o755); } catch (e) {}
        console.log("[YT] using ffmpeg at", bin);
        return bin;
      }
    } catch (e) {
      console.log("[YT] ffmpeg source unavailable:", e.message.split("\n")[0]);
    }
  }
  return "ffmpeg";
}
const FFMPEG = findFfmpeg();
let ffmpegCheck = null; // checked once, then remembered
const hasFfmpeg = () =>
  (ffmpegCheck ||= new Promise((resolve) => execFile(FFMPEG, ["-version"], (e) => resolve(!e))));

// WhatsApp (especially iPhone) needs real audio: turn whatever arrived into a clean MP3.
const toMp3 = (input, output) =>
  new Promise((resolve, reject) => {
    execFile(
      FFMPEG,
      ["-y", "-v", "error", "-i", input, "-vn", "-map_metadata", "-1", "-ac", "2", "-ar", "44100", "-b:a", "128k", output],
      { timeout: 180000 },
      (e) => (e ? reject(new Error("audio from server could not be converted")) : resolve())
    );
  });

async function runYtDlp(args, timeout = 240000) {
  const bin = await ensureYtDlp();
  const base = ["--no-playlist", "--no-warnings", "-N", "4", "--js-runtimes", `node:${process.execPath}`];
  const cookies = process.env.YTDLP_COOKIES || path.join(process.cwd(), "cookies.txt");
  if (fs.existsSync(cookies)) base.push("--cookies", cookies);
  if (FFMPEG !== "ffmpeg") base.push("--ffmpeg-location", FFMPEG);
  return new Promise((resolve, reject) => {
    execFile(bin, [...base, ...args], { timeout, maxBuffer: 10 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (!error) return resolve(stdout);
      let why;
      if (error.code === "ENOENT") why = "yt-dlp is not installed";
      else if (error.killed) why = "timed out";
      else why = String(stderr).split("\n").find((l) => l.startsWith("ERROR:")) || String(stderr).trim().split("\n").pop() || error.message;
      reject(new Error(why.slice(0, 200)));
    });
  });
}

async function ytDlpSend(ednut, m, kind, videoUrl, makeCaption, fileNameBase) {
  const dir = await fs.promises.mkdtemp(path.join(TMP_DIR, "yt-"));
  try {
    const ffmpeg = await hasFfmpeg();
    let format;
    if (kind === "audio") format = ffmpeg ? ["-f", "ba/b", "-x", "--audio-format", "mp3"] : ["-f", "ba[ext=m4a]"];
    else if (ffmpeg) format = ["-f", "bv*[height<=480][vcodec^=avc1]+ba[acodec^=mp4a]/b[height<=480][ext=mp4]/b[ext=mp4]", "--merge-output-format", "mp4"];
    else format = ["-f", "b[height<=480][ext=mp4]/b[ext=mp4]"]; // single file, nothing to merge
    react(ednut, m, "⬇️");
    await runYtDlp([
      ...format,
      "--max-filesize", String(CONFIG.MAX_FILE_SIZE),
      "-o", path.join(dir, `media.%(ext)s`),
      "--", videoUrl,
    ]);

    const ext = kind === "video" ? "mp4" : ffmpeg ? "mp3" : "m4a";
    const mime = ext === "mp3" ? "audio/mpeg" : "audio/mp4";
    let file = path.join(dir, `media.${ext}`);
    if (kind === "video" && ffmpeg && fs.existsSync(file)) file = await makePlayable(file, path.join(dir, "video.mp4"));
    const stat = await fs.promises.stat(file).catch(() => null);
    if (!stat) throw new Error("no file produced (video is probably over the size limit)");
    if (stat.size > CONFIG.MAX_FILE_SIZE) return { tooLarge: stat.size };

    const buf = await fs.promises.readFile(file);
    const title = fileNameBase || "YouTube";
    const message =
      kind === "audio"
        ? { audio: buf, mimetype: mime, fileName: `${safeName(title)}.${ext}`, ptt: false }
        : { video: buf, mimetype: "video/mp4", caption: makeCaption ? await makeCaption({ title: fileNameBase }) : "" };
    await ednut.sendMessage(m.chat, message, { quoted: m });
    return { ok: true };
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

// ─── Make videos playable on WhatsApp ───────────────────────────
// WhatsApp wants H.264 (yuv420p) video + AAC audio in an MP4 with the index at the front.
const probe = (file) =>
  new Promise((resolve) => execFile(FFMPEG, ["-hide_banner", "-i", file], (e, out, err) => resolve(String(err))));

async function makePlayable(input, output) {
  const info = await probe(input);
  const video = info.split("\n").find((l) => /Stream #.*Video:/.test(l) && !/attached pic/.test(l));
  if (!video) throw new Error("server sent a file with no video in it");
  const audio = info.split("\n").find((l) => /Stream #.*Audio:/.test(l));
  const videoOk = /Video: h264/.test(video) && /yuv420p[(,]/.test(video) && !/High (10|4:)/.test(video);
  const audioOk = !audio || /Audio: aac \(LC\)/.test(audio);

  const args = ["-y", "-v", "error", "-i", input, "-map", "0:V:0", "-map", "0:a:0?"];
  args.push(...(videoOk
    ? ["-c:v", "copy"]
    : ["-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-profile:v", "main", "-pix_fmt", "yuv420p",
       "-vf", "scale='min(854,iw)':-2"]));
  args.push(...(audioOk ? ["-c:a", "copy"] : ["-c:a", "aac", "-b:a", "128k", "-ac", "2"]));
  args.push("-movflags", "+faststart", output);

  console.log(`[YT] preparing video (video ${videoOk ? "copied" : "converted"}, audio ${audioOk ? "copied" : "converted"})`);
  await new Promise((resolve, reject) =>
    execFile(FFMPEG, args, { timeout: 600000, maxBuffer: 10 * 1024 * 1024 }, (e, out, err) =>
      e ? reject(new Error(`video could not be converted: ${String(err).trim().split("\n").pop() || e.message}`.slice(0, 200))) : resolve()
    )
  );
  if ((await fs.promises.stat(output)).size > CONFIG.MAX_FILE_SIZE) throw new Error("converted video is over the size limit");
  return output;
}

// ─── Error text ─────────────────────────────────────────────────

const getUserFriendlyError = (err) => {
  if (err.details) {
    return `❌ Download failed. Please try again in a bit.\n\n*Reason:*\n${err.details.slice(-4).join("\n").slice(0, 600)}`;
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
      react(ednut, m, "⏳");

      try {
        const cleanUrl = cleanYoutubeUrl(link);
        const r = await downloadAndSend(ednut, m, "audio", cleanUrl, null, "YouTube-Audio");
        if (r.tooLarge) {
          react(ednut, m, "❌");
          return reply(`❌ File too large (${(r.tooLarge / 1024 / 1024).toFixed(1)}MB). Maximum: ${CONFIG.MAX_FILE_SIZE / 1024 / 1024}MB`);
        }
        finish(ednut, m);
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
      react(ednut, m, "⏳");

      try {
        const cleanUrl = cleanYoutubeUrl(link);
        const details = getDetails(cleanUrl); // runs while the video downloads
        const r = await downloadAndSend(
          ednut, m, "video", cleanUrl,
          async (l) => { const info = await details; return buildCaption(info, info.title || l.title, cleanUrl); },
          "YouTube-Video"
        );
        if (r.tooLarge) {
          react(ednut, m, "❌");
          return reply(`❌ File too large (${(r.tooLarge / 1024 / 1024).toFixed(1)}MB). Maximum: ${CONFIG.MAX_FILE_SIZE / 1024 / 1024}MB`);
        }
        finish(ednut, m);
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
      react(ednut, m, "⏳");

      try {
        // search (cached for 5 minutes)
        const cacheKey = String(text).toLowerCase();
        let found = null;

        // a YouTube link given to .video skips searching
        const direct = String(text).trim().split(/\s+/)[0];
        if (isValidYoutubeUrl(direct)) found = await getDetails(cleanYoutubeUrl(direct));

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

        if (!found) {
          react(ednut, m, "❌");
          return reply("❌ no video found for your search.");
        }
        console.log("[SEARCH] Found:", found.title || found.url);

        const cleanUrl = cleanYoutubeUrl(found.url);
        const r = await downloadAndSend(
          ednut, m, "video", cleanUrl,
          (l) => buildCaption(found, l.title || found.title, found.url),
          found.title || ""
        );
        if (r.tooLarge) {
          react(ednut, m, "❌");
          return reply(`❌ File too large (${(r.tooLarge / 1024 / 1024).toFixed(1)}MB). Maximum: ${CONFIG.MAX_FILE_SIZE / 1024 / 1024}MB`);
        }
        finish(ednut, m);
      } catch (err) {
        console.log("[VIDEO ERROR]", err.message, err.details || "", err.response?.status || "");
        react(ednut, m, "❌");
        reply(getUserFriendlyError(err));
      } finally {
        lock.del(m.sender);
      }
    },
  },
];
