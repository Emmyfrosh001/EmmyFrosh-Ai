const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { execFile } = require("child_process");
const { promisify } = require("util");

const run = promisify(execFile);
// use the first ffmpeg binary that actually exists
function findFfmpeg() {
  for (const load of [() => require("@ffmpeg-installer/ffmpeg").path, () => require("ffmpeg-static")]) {
    try {
      const file = load();
      if (file && fs.existsSync(file)) return file;
    } catch {}
  }
  return "ffmpeg"; // system install
}
const FFMPEG = findFfmpeg();
const SECONDS = 30; // sound sticker length

// Returns the replied (or current) media if its type matches
function getMedia(m, type) {
  const target = m.quoted || m;
  const msg = target.msg || target;
  if (msg.viewOnce || target.viewOnce) return null; // leave view-once media alone
  const mtype = target.mtype || "";
  const mime = msg.mimetype || target.mimetype || "";
  return mtype !== "stickerMessage" && mime.startsWith(`${type}/`) ? target : null;
}

function buildExif() {
  const json = Buffer.from(JSON.stringify({
    "sticker-pack-id": "",
    "sticker-pack-name": "𝛯𝛭𝛭𝑌𝐹𝑅𝛩𝑆𝛨 💔",
    "sticker-pack-publisher": "",
    emojis: ["✨"],
  }));
  const header = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
  header.writeUInt32LE(json.length, 14);
  return Buffer.concat([header, json]);
}

async function brand(webp) {
  try {
    const { Image } = require("node-webpmux");
    const img = new Image();
    await img.load(webp);
    img.exif = buildExif();
    return await img.save(null);
  } catch {
    return webp;
  }
}

// ---- sound sticker (one message) ----
// Wire format adapted from github.com/hhellll/wa-sound-sticker (MIT, (c) hhelll),
// first published by github.com/LucasInstra/passticker
const WRAP = Symbol("soundStickerWrap");
let patched = false;

function patchProto(proto) {
  if (patched) return;
  patched = true;
  const { Message } = proto;
  const { StickerMessage, AudioMessage, FutureProofMessage } = Message;

  const encodeMessage = Message.encode;
  Message.encode = function (m, w) {
    w = encodeMessage.call(this, m, w);
    if (m && m[WRAP]) {
      w.uint32(134 * 8 + 2).fork();
      FutureProofMessage.encode({ message: m[WRAP] }, w);
      w.ldelim();
    }
    return w;
  };

  const encodeSticker = StickerMessage.encode;
  StickerMessage.encode = function (m, w) {
    w = encodeSticker.call(this, m, w);
    if (m && m.audioMessage != null) {
      w.uint32(24 * 8).uint32(0);
      w.uint32(25 * 8 + 2).uint32(0);
      w.uint32(26 * 8 + 2).fork();
      AudioMessage.encode(m.audioMessage, w);
      w.ldelim();
    }
    return w;
  };
}

// size of the webp before its EXIF chunk
function lengthBeforeExif(buf) {
  let p = 12;
  while (p + 8 <= buf.length) {
    if (buf.toString("latin1", p, p + 4) === "EXIF") return p;
    const n = buf.readUInt32LE(p + 4);
    p += 8 + n + (n & 1);
  }
  return buf.length;
}

async function sendSoundSticker(sock, jid, webp, audio, seconds, quoted) {
  const { proto, prepareWAMessageMedia, generateWAMessageFromContent } = require("@whiskeysockets/baileys");
  patchProto(proto);
  const opts = { upload: sock.waUploadToServer };
  const sticker = await prepareWAMessageMedia({ sticker: webp }, opts);
  const sound = await prepareWAMessageMedia({ audio, mimetype: "audio/ogg; codecs=opus", seconds }, opts);
  delete sound.audioMessage.ptt;

  Object.assign(sticker.stickerMessage, {
    audioMessage: sound.audioMessage,
    isAnimated: webp.subarray(0, 64).includes("ANIM"),
    firstFrameLength: lengthBeforeExif(webp),
    stickerSentTs: Date.now(),
    isLottie: false,
  });
  const msg = generateWAMessageFromContent(jid, sticker, { userJid: sock.user.id, quoted: quoted?.key ? quoted : undefined });

  // wrap in the field 134 envelope
  const view = Object.create(proto.Message.prototype);
  view.stickerMessage = msg.message.stickerMessage;
  const outer = Object.create(view);
  outer[WRAP] = msg.message;
  await sock.relayMessage(jid, outer, { messageId: msg.key.id });
}

async function fail(name, e, reply) {
  console.log(`[${name} ERROR]`, e);
  await reply(`❌ ${name} failed: ${e.message}`);
}

module.exports = [
  {
    command: ["audiosticker"],
    alias: ["sta"],
    description: "Video to sound sticker",
    category: "Tools",
    filename: __filename,
    async execute(m, { ednut, reply }) {
      try {
      const media = getMedia(m, "video");
      if (!media) return reply("Send or reply to a video with .audiosticker");

      const base = path.join(os.tmpdir(), `st_${crypto.randomBytes(8).toString("hex")}`);
      const [input, webpPath, audioPath] = [`${base}.mp4`, `${base}.webp`, `${base}.ogg`];
      try {
        await fs.promises.writeFile(input, await media.download());
        // try best quality first, compress harder if the file is too big
        for (const [fps, quality] of [[10, 40], [8, 20], [6, 10], [4, 5], [3, 1]]) {
          await run(FFMPEG, ["-y", "-i", input, "-t", String(SECONDS), "-vf",
            `fps=${fps},scale=512:512:force_original_aspect_ratio=increase,crop=512:512,format=rgba`,
            "-loop", "0", "-an", "-c:v", "libwebp", "-q:v", String(quality), webpPath], { timeout: 120000 });
          if ((await fs.promises.stat(webpPath)).size <= 900 * 1024) break;
        }
        const webp = await brand(await fs.promises.readFile(webpPath));

        let audio = null;
        try {
          await run(FFMPEG, ["-y", "-i", input, "-t", String(SECONDS), "-vn", "-c:a", "libopus", "-b:a", "64k", "-ar", "48000", "-ac", "1", audioPath], { timeout: 30000 });
          audio = await fs.promises.readFile(audioPath);
        } catch (e) {
          console.log("[AUDIOSTICKER] no audio track:", e.message);
        }

        if (audio) await sendSoundSticker(ednut, m.chat, webp, audio, Math.min(SECONDS, Math.ceil(audio.length / 8000)), m);
        else await ednut.sendMessage(m.chat, { sticker: webp }, { quoted: m });
      } finally {
        for (const file of [input, webpPath, audioPath]) fs.promises.unlink(file).catch(() => {});
      }
      } catch (e) {
        await fail("audiosticker", e, reply);
      }
    },
  },
];
