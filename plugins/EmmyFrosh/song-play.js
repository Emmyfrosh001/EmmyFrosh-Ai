const axios = require("axios");
const fs = require("fs");
const os = require("os");
const path = require("path");
const https = require("https");
const crypto = require("crypto");
const { execFile } = require("child_process");

let FFMPEG_PATH = "ffmpeg";
try { FFMPEG_PATH = require("@ffmpeg-installer/ffmpeg").path; } catch (e) {}

// ==========================================
// .music — Apple Music search + download via OmegaTech API (no key)
//   GET /api/Search/Applemusic?action=search&query=...
//   GET /api/Search/Applemusic?action=download&url=<apple music song url>
// Usage: .music alone alan walker
// ==========================================

const HOSTS = ["https://api.omegatech.app", "https://omegatech-api.dixonomega.tech"]; // both are official mirrors
const ENDPOINT = "/api/Search/Applemusic";
const MAX_CANDIDATES = 3;      // search results to try if a download fails
const API_TIMEOUT = 60000;
const DOWNLOAD_TIMEOUT = 120000;
const RETRIES = 3;
const CACHE_TTL = 30 * 60 * 1000;
const TMP = os.tmpdir();
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

const http = axios.create({
  httpsAgent: new https.Agent({ family: 4, minVersion: "TLSv1.2", keepAlive: false }),
  headers: { "User-Agent": UA, Accept: "application/json,*/*" },
});

const log = (...a) => (typeof global.log === "function" ? global.log(...a) : console.log(...a));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- tiny cache ----------
const cache = new Map(); // appleUrl -> { out, mimetype, ts }
function cacheGet(k) { const e = cache.get(k); if (!e) return null; if (Date.now() - e.ts > CACHE_TTL) { cache.delete(k); return null; } return e; }
function cacheSet(k, v) { cache.set(k, { ...v, ts: Date.now() }); while (cache.size > 6) cache.delete(cache.keys().next().value); }

// ---------- retry ----------
const NET_RE = /socket disconnected|secure TLS|ECONNRESET|ETIMEDOUT|ECONNABORTED|ECONNREFUSED|EAI_AGAIN|ENOTFOUND|ENETUNREACH|EHOSTUNREACH|EPIPE|socket hang up|timeout/i;
const isNetworkError = (e) => !e?.response && NET_RE.test(`${e?.code || ""} ${e?.message || ""}`);

function errText(err) {
  const d = err.response?.data;
  const status = err.response?.status ? `HTTP ${err.response.status}: ` : "";
  let body = null;
  if (Buffer.isBuffer(d)) body = d.toString("utf8", 0, 150);
  else if (typeof d === "string") body = d.slice(0, 150);
  else if (d) body = d.message || d.error || JSON.stringify(d).slice(0, 150);
  return status + (body || err.message);
}

async function withRetry(fn, tries = RETRIES) {
  let last;
  for (let i = 0; i < tries; i++) {
    try { return await fn(); }
    catch (e) {
      last = e;
      const st = e.response?.status;
      const retryable = isNetworkError(e) || st === 429 || (st >= 500 && st < 600);
      if (!retryable || i === tries - 1) break;
      await sleep(800 * 2 ** i + Math.random() * 300);
    }
  }
  throw last;
}

/** Calls the API on each mirror until one answers. */
async function omega(params, responseType = "json") {
  let lastErr;
  for (const host of HOSTS) {
    try {
      return await withRetry(() => http.get(host + ENDPOINT, { params, timeout: API_TIMEOUT, responseType }));
    } catch (e) { lastErr = e; log("ERROR", `music: ${host} failed: ${errText(e)}`); }
  }
  throw lastErr;
}

// ---------- audio helpers ----------
function sniffAudio(b) {
  if (b.length > 12 && b.toString("ascii", 4, 8) === "ftyp") return b.toString("ascii", 8, 12) === "M4A " ? "m4a" : "mp4";
  if (b.toString("ascii", 0, 3) === "ID3") return "mp3";
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return (b[1] & 0xf6) === 0xf0 ? "aac" : "mp3";
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "webm";
  if (b.toString("ascii", 0, 4) === "OggS") return "ogg";
  if (b.toString("ascii", 0, 4) === "RIFF") return "wav";
  if (b.toString("ascii", 0, 4) === "fLaC") return "flac";
  const head = b.toString("utf8", 0, 200).trim().toLowerCase();
  if (head.startsWith("<") || head.startsWith("{") || head.startsWith("[") || /^[\x20-\x7e\s]{40,}$/.test(head)) return "text";
  return "other";
}

async function transcodeToMp3(buf, ext) {
  const id = crypto.randomBytes(6).toString("hex");
  const inFile = path.join(TMP, `music_${id}.${ext}`);
  const outFile = path.join(TMP, `music_${id}.mp3`);
  await fs.promises.writeFile(inFile, buf);
  try {
    await new Promise((resolve, reject) => {
      execFile(FFMPEG_PATH,
        ["-y", "-hide_banner", "-loglevel", "error", "-i", inFile, "-vn", "-c:a", "libmp3lame", "-b:a", "192k", outFile],
        { timeout: 90000 },
        (err, _o, stderr) => (err ? reject(new Error("ffmpeg: " + (stderr || err.message).toString().slice(0, 200))) : resolve()));
    });
    return await fs.promises.readFile(outFile);
  } finally {
    fs.promises.unlink(inFile).catch(() => {});
    fs.promises.unlink(outFile).catch(() => {});
  }
}

async function toPlayable(buffer, contentType = "") {
  if (!buffer || buffer.length < 1000) throw new Error("downloaded file is empty/too small");
  const kind = sniffAudio(buffer);
  if (kind === "text" || (kind === "other" && /text\/|json|html/i.test(contentType))) {
    throw new Error(`link returned text, not audio: ${buffer.toString("utf8", 0, 100).replace(/\s+/g, " ")}`);
  }
  if (kind === "mp3") return { out: buffer, mimetype: "audio/mpeg" };
  if (kind === "m4a") return { out: buffer, mimetype: "audio/mp4" };
  return { out: await transcodeToMp3(buffer, kind === "other" ? "bin" : kind), mimetype: "audio/mpeg" };
}

/** The download response shape isn't documented, so find the most likely audio link anywhere in the JSON. */
function pickAudioUrl(obj) {
  const found = [];
  (function walk(v, key) {
    if (typeof v === "string" && /^https?:\/\//i.test(v)) found.push({ url: v, key: key || "" });
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, k);
  })(obj, "");
  const score = (f) =>
    (/\.(mp3|m4a|aac|ogg|opus)(\?|$)/i.test(f.url) ? 3 : 0) +
    (/(download|audio|stream|mp3|m4a|file|link|proxy)/i.test(f.key) ? 2 : 0) -
    ((/(cover|image|thumb|artwork|poster|photo|icon)/i.test(f.key) || /\.(jpe?g|png|webp|gif)(\?|$)/i.test(f.url)) ? 10 : 0) -
    (/music\.apple\.com/i.test(f.url) ? 10 : 0);
  found.sort((a, b) => score(b) - score(a));
  return found.length && score(found[0]) >= 0 ? found[0].url : null;
}

async function downloadBuffer(url) {
  const r = await withRetry(() =>
    http.get(url, { responseType: "arraybuffer", timeout: DOWNLOAD_TIMEOUT, maxContentLength: Infinity, maxBodyLength: Infinity, maxRedirects: 5, headers: { Accept: "audio/*,*/*;q=0.8" } })
  );
  return { buffer: Buffer.from(r.data), contentType: String(r.headers?.["content-type"] || "") };
}

// ---------- API flow ----------
async function search(query) {
  const res = await omega({ action: "search", query });
  const results = res.data?.data?.results;
  if (!res.data?.success || !Array.isArray(results)) throw new Error(`search failed: ${JSON.stringify(res.data).slice(0, 150)}`);
  return results.filter((r) => r.url);
}

async function getAudio(track) {
  const hit = cacheGet(track.url);
  if (hit) return hit;

  const res = await omega({ action: "download", url: track.url }, "arraybuffer");
  const ctype = String(res.headers?.["content-type"] || "");
  const raw = Buffer.from(res.data);

  let playable;
  if (/json|text/i.test(ctype) || sniffAudio(raw) === "text") {
    // JSON that points to the file
    let json;
    try { json = JSON.parse(raw.toString("utf8")); } catch { throw new Error(`download returned unreadable text: ${raw.toString("utf8", 0, 120)}`); }
    if (json.success === false || (json.statusCode && json.statusCode >= 400)) {
      throw new Error(`download API error: ${json.message || json.error || JSON.stringify(json).slice(0, 150)}`);
    }
    const link = pickAudioUrl(json);
    if (!link) throw new Error(`no audio link found in response: ${JSON.stringify(json).slice(0, 300)}`);
    log("INFO", `music: audio link -> ${link.slice(0, 120)}`);
    const { buffer, contentType } = await downloadBuffer(link);
    playable = await toPlayable(buffer, contentType);
  } else {
    // the API streamed the audio file directly
    playable = await toPlayable(raw, ctype);
  }
  cacheSet(track.url, playable);
  return playable;
}

function explain(err) {
  const msg = errText(err);
  if (isNetworkError(err)) return `${msg}\n\nCan't reach api.omegatech.app from this server (network/TLS). Check the server's internet/DNS/firewall.`;
  if (/HTTP 429/.test(msg)) return `${msg}\n\nThe API's fair-use rate limit was hit. Wait a minute and try again.`;
  if (/ffmpeg/i.test(msg)) return `${msg}\n\nffmpeg is missing. Run: npm i @ffmpeg-installer/ffmpeg`;
  return msg;
}

// ---------- command ----------
module.exports = [
  {
    command: ["play"],
    alias: ["song"],
    description: "Search and download a song from Apple Music",
    category: "Downloader",
    filename: __filename,
    async execute(m, { ednut, text, reply }) {
      const react = (emoji) => ednut.sendMessage(m.chat, { react: { text: emoji, key: m.key } }).catch(() => {});
      const clearReactionLater = () => setTimeout(() => react(""), 3000);

      try {
        if (!text) return reply("❌ Please provide a song name.\nExample: .music alone alan walker");
        react("🔍");

        let tracks;
        try { tracks = await search(text.trim()); }
        catch (e) { react("❌"); clearReactionLater(); return reply(`❌ Search failed.\n\n${explain(e)}`); }
        if (!tracks.length) { react("❌"); clearReactionLater(); return reply("❌ No song found."); }

        react("📥");
        let track = null, audio = null, lastErr = null;
        for (const t of tracks.slice(0, MAX_CANDIDATES)) {
          try { audio = await getAudio(t); track = t; break; }
          catch (e) { lastErr = e; log("ERROR", `music: "${t.title} - ${t.artist}" failed: ${errText(e)}`); }
        }
        if (!audio) {
          react("❌"); clearReactionLater();
          return reply(`❌ Download failed for ${Math.min(tracks.length, MAX_CANDIDATES)} result(s).\n\n${explain(lastErr)}`);
        }

        const safe = `${track.title} - ${track.artist}`.replace(/[\\/:*?"<>|]/g, "").slice(0, 100);
        await ednut.sendMessage(
          m.chat,
          { audio: audio.out, mimetype: audio.mimetype, fileName: `${safe}.${audio.mimetype === "audio/mp4" ? "m4a" : "mp3"}`, ptt: false },
          { quoted: m }
        );
        react("🎧");
        clearReactionLater();
      } catch (err) {
        console.log(err);
        react("❌");
        clearReactionLater();
        reply(`❌ Error: ${err.message || err}`);
      }
    },
  },
];
