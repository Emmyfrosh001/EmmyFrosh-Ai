// plugins/EmmyFrosh/tools-vv.js
//   .vv (reply to a view-once) -> sends the pic/video/voice note in the same chat
const { downloadMediaMessage, downloadContentFromMessage } = require('@whiskeysockets/baileys');
const fs = require('fs');
const path = require('path');

const SAVE_DIR = path.join(process.cwd(), 'viewonce-saved');   // filled by antiviewonce.js

const unwrap = (message) => {
  let cur = message || {};
  for (let i = 0; i < 6; i++) {
    const inner = cur.ephemeralMessage?.message || cur.viewOnceMessage?.message ||
      cur.viewOnceMessageV2?.message || cur.viewOnceMessageV2Extension?.message ||
      cur.documentWithCaptionMessage?.message;
    if (!inner) break;
    cur = inner;
  }
  return cur;
};

// what the command is replying to
const replyInfo = (m) => {
  const ci = m.msg?.contextInfo ||
    Object.values(unwrap(m.message)).find((n) => n?.contextInfo?.stanzaId)?.contextInfo;
  const id = ci?.stanzaId || m.quoted?.id;
  if (!id) return null;
  return { id, participant: ci?.participant || m.quoted?.sender, quoted: ci?.quotedMessage };
};

// returns { kind, buffer, caption, mimetype, ptt } or null
async function getMedia(m, ednut) {
  const info = replyInfo(m);
  if (!info) return null;

  // 1) copy already saved by antiviewonce
  const name = String(info.id).replace(/[^A-Za-z0-9_-]/g, '');
  try {
    const item = JSON.parse(fs.readFileSync(path.join(SAVE_DIR, `${name}.json`), 'utf8'));
    return { ...item, buffer: fs.readFileSync(path.join(SAVE_DIR, `${name}.bin`)) };
  } catch {}

  // 2) download from the replied message
  const inner = unwrap(info.quoted);
  const kind = inner.imageMessage ? 'image' : inner.videoMessage ? 'video' : inner.audioMessage ? 'audio' : null;
  const node = kind && inner[`${kind}Message`];

  let buffer;
  if (node?.mediaKey) {
    try {
      const key = { remoteJid: m.chat, id: info.id, participant: info.participant };
      buffer = await downloadMediaMessage({ key, message: inner }, 'buffer', {},
        { logger: console, reuploadRequest: (x) => ednut.updateMediaMessage(x) });
    } catch {
      const chunks = [];
      for await (const c of await downloadContentFromMessage(node, kind)) chunks.push(c);
      buffer = Buffer.concat(chunks);
    }
    return { kind, buffer, caption: node.caption || '', mimetype: node.mimetype, ptt: !!node.ptt };
  }

  // 3) last try: the bot's own download helper
  if (m.quoted?.download) {
    const mimetype = (m.quoted.msg || m.quoted).mimetype || '';
    const type = ['image', 'video', 'audio'].find((t) => mimetype.startsWith(t));
    if (type) return { kind: type, buffer: await m.quoted.download(), caption: '', mimetype, ptt: type === 'audio' };
  }
  return null;
}

const sendMedia = (ednut, dest, media, quoted) => {
  const content =
    media.kind === 'image' ? { image: media.buffer, caption: media.caption || '' } :
    media.kind === 'video' ? { video: media.buffer, caption: media.caption || '' } :
    { audio: media.buffer, mimetype: media.mimetype || 'audio/ogg; codecs=opus', ptt: !!media.ptt };
  return ednut.sendMessage(dest, content, { quoted });
};

module.exports = {
  command: ["vv", "readviewonce"],
  alias: ["retrieve"],
  description: "Reply to a view-once to open it here",
  category: "Tool",

  async execute(m, { ednut, reply, isOwner, isSudo, isModerator, isHighStaff }) {
    try {
      if (!(m.key?.fromMe || isOwner || isSudo || isModerator || isHighStaff || m.isModerator)) {
        return reply('❌ Only the owner, a sudo or a moderator can use this.');
      }
      if (!replyInfo(m)) return reply('❌ Reply to a view-once picture, video or voice note with *.vv*');

      const media = await getMedia(m, ednut);
      if (!media) return reply('❌ I could not get the media from that message.');
      await sendMedia(ednut, m.chat, media, m);
    } catch (err) {
      console.error('[vv]', err);
      reply(`❌ Failed: ${err.message}`);
    }
  }
};

module.exports.replyInfo = replyInfo;
module.exports.getMedia = getMedia;
module.exports.sendMedia = sendMedia;
