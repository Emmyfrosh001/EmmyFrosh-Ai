// plugins/EmmyFrosh/tools-vv.js
//   .vv (reply to a view-once)  -> open it in this chat
//   .vv                         -> list the saved view-once (sent to your DM)
//   .vv 2                       -> send saved number 2 to your DM
const { downloadMediaMessage, downloadContentFromMessage } = require('@whiskeysockets/baileys');
const fs = require('fs');
const path = require('path');

const SAVE_DIR = path.join(process.cwd(), 'viewonce-saved');
const digits = (j) => String(j || '').split(':')[0].split('@')[0].replace(/\D/g, '');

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

const savedList = () => {
  try {
    return fs.readdirSync(SAVE_DIR).filter((f) => f.endsWith('.json'))
      .map((f) => JSON.parse(fs.readFileSync(path.join(SAVE_DIR, f), 'utf8')))
      .sort((a, b) => b.at - a.at);
  } catch { return []; }
};

const readSaved = (item) =>
  fs.readFileSync(path.join(SAVE_DIR, `${String(item.id).replace(/[^A-Za-z0-9_-]/g, '')}.bin`));

const send = async (ednut, dest, item, buffer, quoted) => {
  const opts = quoted ? { quoted } : {};
  if (item.kind === 'image') await ednut.sendMessage(dest, { image: buffer, caption: item.caption }, opts);
  else if (item.kind === 'video') await ednut.sendMessage(dest, { video: buffer, caption: item.caption }, opts);
  else await ednut.sendMessage(dest, { audio: buffer, mimetype: item.mimetype || 'audio/ogg; codecs=opus', ptt: item.ptt }, opts);
};

module.exports = {
  command: ["vv", "readviewonce"],
  alias: ["retrieve"],
  description: "Open a view-once, or review the saved ones",
  category: "Tool",

  async execute(m, { ednut, args = [], reply, isOwner, isSudo, isModerator, isHighStaff }) {
    try {
      if (!(m.key?.fromMe || isOwner || isSudo || isModerator || isHighStaff || m.isModerator)) {
        return reply('❌ Only the owner, a sudo or a moderator can use this.');
      }

      const me = digits(m.key?.fromMe ? (process.env.OWNER_NUMBER || ednut.user?.id).split(',')[0]
        : (m.senderAlt || m.key?.participantAlt || m.sender));
      const myDm = `${me}@s.whatsapp.net`;

      const ci = Object.values(unwrap(m.message)).find((n) => n?.contextInfo?.stanzaId)?.contextInfo;

      // 1) reply to a view-once / media
      if (ci) {
        const saved = savedList().find((s) => s.id === ci.stanzaId);
        if (saved) return await send(ednut, m.chat, saved, readSaved(saved), m);

        const inner = unwrap(ci.quotedMessage);
        const kind = inner.imageMessage ? 'image' : inner.videoMessage ? 'video' : inner.audioMessage ? 'audio' : null;
        const node = kind && inner[`${kind}Message`];
        if (!node?.mediaKey) return reply('❌ WhatsApp did not give the bot the media for that message, and no saved copy exists.');

        let buffer;
        try {
          const key = { remoteJid: m.chat, id: ci.stanzaId, participant: ci.participant };
          buffer = await downloadMediaMessage({ key, message: inner }, 'buffer', {},
            { logger: console, reuploadRequest: (x) => ednut.updateMediaMessage(x) });
        } catch {
          const chunks = [];
          for await (const c of await downloadContentFromMessage(node, kind)) chunks.push(c);
          buffer = Buffer.concat(chunks);
        }
        return await send(ednut, m.chat, { kind, caption: node.caption || '', mimetype: node.mimetype, ptt: !!node.ptt }, buffer, m);
      }

      // 2) review saved ones (always to your own DM, so private ones never show in groups)
      const list = savedList();
      if (!list.length) return reply('📭 No saved view-once yet.');

      const n = parseInt(args[0], 10);
      if (n) {
        const item = list[n - 1];
        if (!item) return reply(`❌ Pick a number from 1 to ${list.length}.`);
        await send(ednut, myDm, item, readSaved(item));
        return;
      }

      const lines = list.map((s, i) =>
        `${i + 1}. ${s.kind} from +${digits(s.sender)}${String(s.chat).endsWith('@g.us') ? ' (group)' : ''} - ${new Date(s.at).toLocaleString('en-GB', { timeZone: process.env.TIME_ZONE || 'Africa/Lagos' })}`);
      await ednut.sendMessage(myDm, { text: `👁 *Saved view-once*\n\n${lines.join('\n')}\n\nSend *.vv 1* to open one.` });
    } catch (err) {
      console.error('[vv]', err);
      reply(`❌ Failed: ${err.message}`);
    }
  }
};
