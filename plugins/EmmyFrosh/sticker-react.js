// .setsticker  .liststickers  .delsticker  .stickreact  .vvt   (owner only)
const crypto = require("crypto");

const MAX_SAVED = 50;
const MAX_QTY = 30;

const baileys = () => import("@whiskeysockets/baileys");
const silentLogger = { level: "silent", trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {}, child() { return this; } };

const getStickers = () => (Array.isArray(global.db.stickerReactions) ? global.db.stickerReactions : []);
const saveStickers = async (list) => {
  global.db.stickerReactions = list;
  try { await global.flushDB?.(); } catch (e) { console.log("[STICKER] save failed:", e.message); }
};

const context = (m) => {
  const msg = m.message?.ephemeralMessage?.message || m.message;
  return msg?.extendedTextMessage?.contextInfo || m.msg?.contextInfo;
};

const owner = (fn) => async (m, extra) => {
  if (!extra.isOwner && !extra.isStrictOwner) return extra.reply("❌ Owner only.");
  try {
    await fn(m, extra);
  } catch (e) {
    console.log("[STICKER ERROR]", e);
    await extra.reply(`❌ Failed: ${e.message}`);
  }
};

module.exports = [
  {
    command: ["setsticker"],
    description: "Save the replied sticker",
    category: "Owner",
    execute: owner(async (m, { ednut, reply }) => {
      const ctx = context(m);
      const sticker = ctx?.quotedMessage?.stickerMessage;
      if (!sticker) return reply("Reply to a sticker with .setsticker");

      const { downloadMediaMessage } = await baileys();
      const quoted = {
        key: { remoteJid: m.chat, id: ctx.stanzaId, participant: ctx.participant },
        message: ctx.quotedMessage,
      };
      const buf = await downloadMediaMessage(quoted, "buffer", {}, { logger: silentLogger, reuploadRequest: ednut.updateMediaMessage });
      if (!buf.length) return reply("Sticker download failed.");

      const b64 = buf.toString("base64");
      const list = getStickers();
      if (list.some((s) => s.buffer === b64)) return reply("Already saved.");
      list.push({ id: crypto.randomBytes(6).toString("hex"), buffer: b64, isAnimated: !!sticker.isAnimated, savedAt: Date.now() });
      if (list.length > MAX_SAVED) list.shift();
      await saveStickers(list);
      return reply(`Sticker saved. Total: ${list.length}`);
    }),
  },

  {
    command: ["liststickers"],
    description: "List saved stickers",
    category: "Owner",
    execute: owner(async (m, { reply }) => {
      const list = getStickers();
      if (!list.length) return reply("No stickers saved.");
      const lines = list.map((s, i) => `${i + 1}. ${s.id} ${s.isAnimated ? "animated" : "static"}`);
      return reply(`Saved stickers: ${list.length}\n\n${lines.join("\n")}`);
    }),
  },

  {
    command: ["delsticker"],
    description: "Delete the last saved sticker",
    category: "Owner",
    execute: owner(async (m, { reply }) => {
      const list = getStickers();
      if (!list.length) return reply("No stickers saved.");
      list.pop();
      await saveStickers(list);
      return reply(`Deleted. Remaining: ${list.length}`);
    }),
  },

  {
    command: ["stickreact"],
    description: "Sticker reaction: reply with .stickreact 5",
    category: "Owner",
    execute: owner(async (m, { ednut, text, reply }) => {
      const { generateWAMessageContent, generateWAMessageFromContent, jidNormalizedUser } = await baileys();
      const input = String(text || "").trim();

      // .stickreact on / off : random saved sticker on every message you send
      if (/^(on|off)$/i.test(input)) {
        const on = input.toLowerCase() === "on";
        if (on && !getStickers().length) return reply("No saved stickers. Use .setsticker first.");
        global.db.autoReact = on ? { ids: [m.sender, m.senderAlt, m.key?.participantAlt, m.key?.remoteJidAlt].filter(Boolean), sticker: true } : null;
        try { await global.flushDB?.(); } catch (e) {}
        return reply(on ? `Sticker react is on: random from ${getStickers().length} saved` : "Sticker react is off.");
      }

      let target = m.chat;
      let parent;
      let qty;

      const link = input.match(/(?:https?:\/\/)?(?:www\.)?whatsapp\.com\/channel\/([^\/\s]+)\/(\d+)/);
      if (link) {
        target = `${link[1]}@newsletter`;
        parent = { remoteJid: target, fromMe: false, id: link[2] };
        qty = parseInt(input.replace(link[0], ""), 10) || 1;
      } else {
        const ctx = context(m);
        qty = parseInt(input, 10) || 1;
        if (!ctx?.stanzaId) return reply("Reply to a message with .stickreact 5");
        const mine = [ednut.user?.id, ednut.user?.lid].filter(Boolean).map((j) => jidNormalizedUser(j));
        const fromMe = m.chat.endsWith("@g.us") && mine.includes(jidNormalizedUser(ctx.participant));
        parent = { remoteJid: m.chat, fromMe, id: ctx.stanzaId };
        if (ctx.participant) parent.participant = ctx.participant;
      }

      const list = getStickers();
      if (!list.length) return reply("No saved stickers. Use .setsticker first.");
      qty = Math.min(Math.max(qty, 1), MAX_QTY);

      let done = 0;
      for (let i = 0; i < qty; i++) {
        const sticker = Buffer.from(list[i % list.length].buffer, "base64");
        const content = await generateWAMessageContent({ sticker }, { upload: ednut.waUploadToServer });
        content.messageContextInfo = { messageAssociation: { associationType: 11, parentMessageKey: parent } };
        const msg = generateWAMessageFromContent(target, content, { userJid: ednut.user.id });
        await ednut.relayMessage(target, msg.message, { messageId: msg.key.id });
        done++;
        if (i < qty - 1) await new Promise((r) => setTimeout(r, 1000));
      }
      return reply(`Sticker reaction sent: ${done}`);
    }),
  },

  {
    command: ["vvt"],
    alias: ["viewoncetext"],
    description: "Send a view-once text: .vvt text number",
    category: "Owner",
    execute: owner(async (m, { ednut, text, reply }) => {
      const { proto, generateWAMessageFromContent } = await baileys();
      let body = String(text || "").trim();
      let target = m.chat;

      const cut = body.lastIndexOf(" ");
      if (cut > 0) {
        const last = body.slice(cut + 1);
        if (/^[0-9]{8,15}$/.test(last)) target = `${last}@s.whatsapp.net`;
        else if (/@(s\.whatsapp\.net|g\.us|lid)$/.test(last)) target = last;
        if (target !== m.chat) body = body.slice(0, cut).trim();
      }
      if (!body) return reply("Usage: .vvt text number");

      const payload = proto.Message.fromObject({
        extendedTextMessage: { text: body, viewOnce: true, contextInfo: { mentionedJid: [] } },
      });
      const msg = generateWAMessageFromContent(target, payload, { userJid: ednut.user.id });
      await ednut.relayMessage(target, msg.message, { messageId: msg.key.id });
      if (target !== m.chat) return reply("View once text sent.");
    }),
  },
];

// ─── Reactions ─────────────────────────────────────────────────
const ownReactions = new Set(); // ids of stickers we sent, so we never react to them

async function sendStickerReaction(ednut, chat, key) {
  const list = getStickers();
  if (!list.length) return;
  const picked = list[crypto.randomInt(list.length)];
  const { generateWAMessageContent, generateWAMessageFromContent } = await baileys();
  const content = await generateWAMessageContent({ sticker: Buffer.from(picked.buffer, "base64") }, { upload: ednut.waUploadToServer });
  const parent = { remoteJid: chat, fromMe: !!key.fromMe, id: key.id, ...(key.participant ? { participant: key.participant } : {}) };
  content.messageContextInfo = { messageAssociation: { associationType: 11, parentMessageKey: parent } };
  const msg = generateWAMessageFromContent(chat, content, { userJid: ednut.user.id });
  ownReactions.add(msg.key.id);
  global._botSentIds?.set(msg.key.id, true); // so messages.js ignores it
  if (ownReactions.size > 500) ownReactions.delete(ownReactions.values().next().value);
  await ednut.relayMessage(chat, msg.message, { messageId: msg.key.id });
}
// Call this from the handler for every incoming message.
global.autoReact = (ednut, m) => {
  const auto = global.db?.autoReact;
  if (!auto?.sticker) return;
  // you always; mods only while sticker react is on
  const ids = [m.sender, m.senderAlt, m.key?.participantAlt, m.key?.remoteJidAlt].filter(Boolean);
  const fromMe = !!m.key?.fromMe;
  // owner = the bot's own number, the OWNER_NUMBER setting, or whoever switched it on
  const owners = [process.env.OWNER_NUMBER, global.ownerNumber, global.owner]
    .flatMap((v) => String(v || "").split(/[,;\s]+/))
    .concat(auto.ids || [auto.sender])
    .map(digits)
    .filter((d) => d.length >= 8);
  const isMe = fromMe || ids.some((j) => owners.includes(digits(j)));
  // your bot's moderators (global.db.setmod) plus anyone added with .stickmod
  const staff = (Array.isArray(global.db.setmod) ? global.db.setmod : []).map(digits).filter(Boolean);
  const isMod = !fromMe && ids.some((j) => getMods().includes(bareJid(j)) || staff.includes(digits(j)));
  if (!isMe && !isMod) return;
  if (m.message?.reactionMessage || m.message?.protocolMessage) return;
  if (ownReactions.has(m.key.id) || m.message?.messageContextInfo?.messageAssociation?.associationType === 11) return;
  const react = () => sendStickerReaction(ednut, m.chat, m.key).catch((e) => console.log("[AUTOREACT]", e.message));
  if (!fromMe) return react();
  // wait a moment, then skip if this was the bot's own reply and not you typing
  setTimeout(() => { if (!global._botSentIds?.has(m.key.id)) react(); }, 1000);
};

// ─── Mods who also get sticker reactions ───────────────────────
const bareJid = (j) => String(j || "").replace(/:\d+(?=@)/, "");
const digits = (j) => String(j || "").split("@")[0].split(":")[0].replace(/\D/g, "");
const getMods = () => (Array.isArray(global.db?.stickerMods) ? global.db.stickerMods : []);

// .stickmod add / del (reply to or tag the person), .stickmod list
module.exports.push({
  command: ["stickmod"],
  description: "Choose mods who get sticker reactions",
  category: "Owner",
  execute: owner(async (m, { text, reply }) => {
    const input = String(text || "").trim().toLowerCase();
    const action = /^(del|remove)\b/.test(input) ? "del" : input.startsWith("list") ? "list" : "add"; // plain .stickmod adds
    const mods = getMods();
    if (action === "list") {
      return reply(mods.length ? `Sticker mods:\n${mods.map((j) => j.split("@")[0]).join("\n")}` : "No sticker mods yet.");
    }
    const ctx = context(m);
    const number = input.replace(/^(add|del|remove)/, "").replace(/[^0-9]/g, "");
    const who = bareJid(
      m.mentionedJid?.[0] || ctx?.mentionedJid?.[0] || m.quoted?.sender || ctx?.participant ||
      (number.length >= 8 ? `${number}@s.whatsapp.net` : "")
    );
    if (!who) return reply("Reply to or tag the person: .stickmod add  /  .stickmod del");
    const next = mods.filter((j) => j !== who);
    if (action === "add") next.push(who);
    global.db.stickerMods = next;
    try { await global.flushDB?.(); } catch (e) {}
    return reply(action === "add" ? "Mod added." : "Mod removed.");
  }),
});
