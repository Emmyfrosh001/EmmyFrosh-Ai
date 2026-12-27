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

function buildExif(pack = "Emmyfrosh", author = "") {
  const json = Buffer.from(JSON.stringify({
    "sticker-pack-id": "",
    "sticker-pack-name": pack,
    "sticker-pack-publisher": author,
    emojis: ["✨"],
  }));
  const header = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
  header.writeUInt32LE(json.length, 14);
  return Buffer.concat([header, json]);
}

async function brand(webp, pack, author) {
  try {
    const { Image } = require("node-webpmux");
    const img = new Image();
    await img.load(webp);
    img.exif = buildExif(pack, author);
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

// ---- reading sound from incoming stickers ----
const sounds = new Map(); // sticker hash -> audioMessage
const soundKey = (node) => Buffer.from(node?.fileSha256 || []).toString("base64");

// returns the bytes of one protobuf field as a decoded message
function readField(Reader, bytes, field, type) {
  const r = Reader.create(bytes);
  while (r.pos < r.len) {
    const tag = r.uint32();
    if (tag >>> 3 === field && (tag & 7) === 2) return type.decode(r, r.uint32());
    r.skipType(tag & 7);
  }
}

function patchDecoder() {
  const { proto } = require("@whiskeysockets/baileys");
  const { Message } = proto;
  const { StickerMessage, AudioMessage, FutureProofMessage } = Message;
  if (StickerMessage.soundPatched) return;
  StickerMessage.soundPatched = true;

  const wrap = (Type, after) => {
    const original = Type.decode;
    Type.decode = function (input, length, ...rest) {
      const Reader = require("protobufjs/minimal").Reader;
      const reader = input instanceof Reader ? input : Reader.create(input);
      const start = reader.pos;
      const msg = original.call(this, reader, length, ...rest);
      try { after(Reader, reader.buf.subarray(start, reader.pos), msg); } catch {}
      return msg;
    };
  };

  wrap(StickerMessage, (Reader, bytes, msg) => {
    const audio = readField(Reader, bytes, 26, AudioMessage);
    if (!audio) return;
    msg.audioMessage = audio;
    sounds.set(soundKey(msg), audio);
    if (sounds.size > 200) sounds.delete(sounds.keys().next().value);
  });

  wrap(Message, (Reader, bytes, msg) => {
    if (msg.stickerMessage) return;
    const inner = readField(Reader, bytes, 134, FutureProofMessage);
    if (inner?.message?.stickerMessage) msg.stickerMessage = inner.message.stickerMessage;
  });
}

try { patchDecoder(); } catch (e) { console.log("[SOUND STICKER] decoder patch failed:", e.message); }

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
  {
    command: ["take"],
    alias: ["steal", "stickersteal", "stickertake", "wm"],
    description: "Rename a sticker's pack and author, keeping its sound",
    category: "Converter",
    ban: true,
    gcban: true,
    async execute(m, { ednut, args, quoted, isOwner, reply }) {
      try {
        if (!isOwner) return reply("❌ Only the bot owner can use this command.");
        const raw = m.message?.extendedTextMessage?.contextInfo?.quotedMessage?.stickerMessage;
        const node = raw || (quoted?.mtype === "stickerMessage" ? quoted.msg || quoted : null);
        if (!node?.mediaKey) return reply("Reply to a sticker");

        const [pack, author] = args.join(" ").split("|").map((v) => v.trim());
        const { downloadContentFromMessage } = require("@whiskeysockets/baileys");
        const download = async (item, type) => {
          const chunks = [];
          for await (const chunk of await downloadContentFromMessage(item, type)) chunks.push(chunk);
          return Buffer.concat(chunks);
        };

        const webp = await brand(await download(node, "sticker"), pack || "Emmyfrosh", author || "");
        const sound = node.audioMessage || sounds.get(soundKey(node));
        if (sound) {
          await sendSoundSticker(ednut, m.chat, webp, await download(sound, "audio"), sound.seconds || 1, m);
        } else {
          await ednut.sendMessage(m.chat, { sticker: webp }, { quoted: m });
        }
      } catch (e) {
        await fail("take", e, reply);
      }
    },
  },
];
