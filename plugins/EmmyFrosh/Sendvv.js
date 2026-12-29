// .sendvv @person (reply to a view-once) -> send it to their DM
const { downloadMediaMessage, downloadContentFromMessage } = require('@whiskeysockets/baileys');
const fs = require('fs');
const path = require('path');

const SAVE_DIR = path.join(process.cwd(), 'viewonce-saved');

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


module.exports = [
  {
    command: ["sendvv"],
    alias: ["viewonce", "vo"],
    description: "Forward a view-once message to a tagged person's DM",
    category: "Utility",
    execute: async (m, { ednut, reply, isHighStaff }) => {
      try {
        if (!isHighStaff) return reply("❌ Only owner or mod can use this command.");
        // Read the quoted message the same way .vv does
        const ci = Object.values(unwrap(m.message)).find((n) => n?.contextInfo?.stanzaId)?.contextInfo;
        if (!ci) return reply("❌ Reply to a view-once message.");

        // ── Get tagged person ──
        const targetJid = ci.mentionedJid?.[0] || m.mentionedJid?.[0];
        if (!targetJid) {
          return reply("❌ Tag someone to send to.\nExample: *.sendvv @person*");
        }

        // ── Get the media: saved copy first, then download (same as .vv) ──
        let media, buffer;
        const saved = savedList().find((x) => x.id === ci.stanzaId);
        if (saved) {
          media = saved;
          buffer = readSaved(saved);
        } else {
          const inner = unwrap(ci.quotedMessage);
          const kind = inner.imageMessage ? "image" : inner.videoMessage ? "video" : inner.audioMessage ? "audio" : null;
          const node = kind && inner[`${kind}Message`];
          if (!node?.mediaKey) return reply("❌ WhatsApp did not give the bot the media for that message, and no saved copy exists.");

          try {
            const key = { remoteJid: m.chat, id: ci.stanzaId, participant: ci.participant };
            buffer = await downloadMediaMessage({ key, message: inner }, "buffer", {},
              { logger: console, reuploadRequest: (x) => ednut.updateMediaMessage(x) });
          } catch {
            const chunks = [];
            for await (const c of await downloadContentFromMessage(node, kind)) chunks.push(c);
            buffer = Buffer.concat(chunks);
          }
          media = { kind, caption: node.caption || "", mimetype: node.mimetype, ptt: !!node.ptt };
        }

        if (!buffer?.length) return reply("❌ Download returned an empty file.");

        // ── Send to DM silently — no confirmation reply ──
        if (media.kind === "image") {
          await ednut.sendMessage(targetJid, { image: buffer, caption: media.caption || "" });
        } else if (media.kind === "video") {
          await ednut.sendMessage(targetJid, { video: buffer, caption: media.caption || "" });
        } else {
          await ednut.sendMessage(targetJid, { audio: buffer, mimetype: media.mimetype || "audio/ogg; codecs=opus", ptt: !!media.ptt });
        }

        // ✅ Silent react instead of text reply — no number shown in chat
        await ednut.sendMessage(m.chat, {
          react: { text: "✅", key: m.key }
        }).catch(() => {});

      } catch (err) {
        console.error("[sendvv]", err);
        reply(`❌ Error: ${err.message || err}`);
      }
    }
  }
];
