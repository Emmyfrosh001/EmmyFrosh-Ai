const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const axios = require("axios");
const FormData = require("form-data");
const crypto = require("crypto");

const CLOUD_NAME = "dngglzkrl";
const UPLOAD_PRESET = "emmyfrosh"; // must be an UNSIGNED preset
const BRAND = "Emmyfrosh";
const DEFAULT_STICKER_NAME = "𝛯𝛭𝛭𝑌𝐹𝑅𝛩𝑆𝛨 💔";

// use the first ffmpeg that actually exists on this server
function findFfmpeg() {
  const found = [];
  try { found.push(require("@ffmpeg-installer/ffmpeg").path); } catch (e) { console.log("[STICKER] @ffmpeg-installer:", e.message); }
  try { found.push(require("ffmpeg-static")); } catch (e) { console.log("[STICKER] ffmpeg-static:", e.message); }

  for (const file of found) {
    if (!file || !fs.existsSync(file)) continue;
    try { fs.chmodSync(file, 0o755); } catch {}
    return file;
  }
  return "ffmpeg";
}
const FFMPEG = findFfmpeg();

const run = (args) => new Promise((resolve, reject) =>
  execFile(FFMPEG, args, { timeout: 60000 }, (err, _out, stderr) =>
    err ? reject(new Error(err.code === "ENOENT" ? "ffmpeg is not installed" : String(stderr).slice(-300) || err.message)) : resolve()));

// fill the 512x512 square (the longer sides are trimmed equally)
const FIT = "scale=512:512:force_original_aspect_ratio=increase,crop=512:512,format=rgba";

async function toSticker(buffer, animated) {
  const id = crypto.randomBytes(6).toString("hex");
  const input = path.join(os.tmpdir(), `${id}.in`);
  const output = path.join(os.tmpdir(), `${id}.webp`);
  try {
    fs.writeFileSync(input, buffer);
    // videos: try again at lower quality until the sticker is under 1MB
    const tries = animated ? [[50, 12, 6], [30, 10, 6], [20, 8, 5], [10, 8, 3]] : [[80]];
    let result;
    for (const [quality, fps, seconds] of tries) {
      await run([
        "-y", "-i", input,
        ...(animated ? ["-t", String(seconds), "-an", "-loop", "0"] : ["-frames:v", "1"]),
        "-vf", animated ? `fps=${fps},${FIT}` : FIT,
        "-c:v", "libwebp", "-q:v", String(quality),
        output
      ]);
      result = fs.readFileSync(output);
      if (result.length <= 1000 * 1000) return result;
    }
    if (animated) throw new Error("Video is too detailed. Send a shorter clip.");
    return result;
  } finally {
    for (const f of [input, output]) fs.rmSync(f, { force: true });
  }
}

// write the sticker's name into the WebP file
function setStickerName(webp, name) {
  const chunk = (type, data) => {
    const size = Buffer.alloc(4);
    size.writeUInt32LE(data.length);
    return Buffer.concat([Buffer.from(type), size, data, Buffer.alloc(data.length % 2)]);
  };

  const json = Buffer.from(JSON.stringify({
    "sticker-pack-id": crypto.randomBytes(8).toString("hex"),
    "sticker-pack-name": name,
    "sticker-pack-publisher": "",
    "emojis": ["💔"]
  }));
  const head = Buffer.from([0x49, 0x49, 0x2a, 0x00, 8, 0, 0, 0, 1, 0, 0x41, 0x57, 7, 0, 0, 0, 0, 0, 22, 0, 0, 0]);
  head.writeUInt32LE(json.length, 14);

  const chunks = [];
  for (let i = 12; i + 8 <= webp.length;) {
    const type = webp.toString("ascii", i, i + 4);
    const size = webp.readUInt32LE(i + 4);
    if (type !== "EXIF") chunks.push({ type, data: Buffer.from(webp.subarray(i + 8, i + 8 + size)) });
    i += 8 + size + (size % 2);
  }

  let info = chunks.find((c) => c.type === "VP8X");
  if (!info) {
    const data = Buffer.alloc(10);
    data[0] = 0x10;              // has transparency
    data.writeUIntLE(511, 4, 3); // width - 1
    data.writeUIntLE(511, 7, 3); // height - 1
    info = { type: "VP8X", data };
    chunks.unshift(info);
  }
  info.data[0] |= 0x08;          // has EXIF

  const body = Buffer.concat([
    Buffer.from("WEBP"),
    ...chunks.map((c) => chunk(c.type, c.data)),
    chunk("EXIF", Buffer.concat([head, json]))
  ]);
  return chunk("RIFF", body);
}


module.exports = [
  {
    command: ["url"],
    alias: ["mediaurl", "tourl"],
    category: "tools",
    description: "Upload replied media and get direct URL",

    execute: async (m, { ednut, reply }) => {
      try {
        const quoted = m.quoted;

        if (!quoted) return reply("❌ Reply to image, video, or audio.");
        if (!quoted.download) return reply("❌ Cannot download this media.");
        if (quoted.viewOnce || quoted.msg?.viewOnce) return reply("❌ View-once media can't be uploaded.");

        const mimeType = quoted.mimetype || quoted.msg?.mimetype || "";

        if (!/^(image|video|audio)\//.test(mimeType)) return reply("❌ Unsupported media.");

        let buffer;
        try {
          buffer = await quoted.download();
        } catch (e) {
          console.log("DOWNLOAD ERROR:", e);
          return reply("❌ Failed to download media.");
        }

        if (!buffer || !buffer.length) return reply("❌ Empty media buffer.");
        if (buffer.length > 40 * 1024 * 1024) return reply("❌ File is bigger than 40MB.");

        // Cloudinary handles audio under "video"
        const type = mimeType.startsWith("image/") ? "image" : "video";

        const form = new FormData();
        form.append("file", buffer, { filename: "upload", contentType: mimeType });
        form.append("upload_preset", UPLOAD_PRESET);
        form.append("public_id", `${BRAND}/${BRAND}-${crypto.randomBytes(4).toString("hex")}`);

        let url;
        try {
          const res = await axios.post(
            `https://api.cloudinary.com/v1_1/${CLOUD_NAME}/${type}/upload`,
            form,
            { headers: form.getHeaders(), maxBodyLength: Infinity, timeout: 120000 }
          );
          url = res.data.secure_url;
          if (!url) throw new Error("No URL returned");
        } catch (e) {
          const why = e.response?.data?.error?.message || e.message;
          console.log("UPLOAD ERROR:", why);
          return reply(`❌ Failed to upload media: ${why}`);
        }

        await ednut.sendMessage(m.chat, { text: url }, { quoted: m });
      } catch (e) {
        console.log("URL ERROR:", e);
        reply(`❌ ${e.message}`);
      }
    }
  },

  {
    command: ["shorturl"],
    alias: ["shortlink", "shorten", "tinyurl"],
    category: "tools",
    description: "Shorten a replied URL or typed URL",

    execute: async (m, { ednut, text, reply }) => {
      try {
        let url = text;

        if (!url && m.quoted) url = m.quoted.text || m.quoted.caption || "";

        if (!url) {
          return reply("❌ Reply to a message containing a URL\nor type:\nshorturl https://google.com");
        }

        const match = url.match(/(https?:\/\/[^\s]+)/i);
        if (!match) return reply("❌ No valid URL found.");

        const res = await axios.get(
          "https://tinyurl.com/api-create.php?url=" + encodeURIComponent(match[0])
        );

        await ednut.sendMessage(m.chat, { text: res.data.toString() }, { quoted: m });
      } catch (e) {
        console.log("SHORTURL ERROR:", e);
        reply("❌ Failed to shorten URL.");
      }
    }
  },

  {
    command: ["sticker"],
    alias: ["s"],
    category: "tools",
    description: "Make a sticker: .sticker <name>",

    execute: async (m, { ednut, text, reply }) => {
      try {
        const q = m.quoted || m;
        const mimeType = q.mimetype || q.msg?.mimetype || "";

        if (!q.download || !/^(image|video)\//.test(mimeType)) return reply("❌ Reply to a photo, video or sticker with .sticker <name>");
        if (q.viewOnce || q.msg?.viewOnce) return reply("❌ View-once media can't be used.");

        const buffer = await q.download();
        if (!buffer?.length) return reply("❌ Failed to download media.");
        if (buffer.length > 15 * 1024 * 1024) return reply("❌ File is bigger than 15MB.");

        const animated = mimeType.startsWith("video/") || mimeType === "image/gif";
        // an existing sticker is only renamed, so it isn't converted again
        const webp = mimeType === "image/webp" ? buffer : await toSticker(buffer, animated);
        const name = (text || "").trim().slice(0, 60) || DEFAULT_STICKER_NAME;
        const sticker = setStickerName(webp, name);

        await ednut.sendMessage(m.chat, { sticker }, { quoted: m });
      } catch (e) {
        console.log("STICKER ERROR:", e.message);
        reply(`❌ Sticker failed: ${e.message.split("\n").pop().slice(0, 150)}`);
      }
    }
  }
];
