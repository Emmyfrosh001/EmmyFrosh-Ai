// .membertag: the admin badge is only requested when the bot really is an admin.
const DEFAULT_LABEL = " 𝛯𝛭𝛭𝑌𝐹𝑅𝛩𝑆𝛨 ";
let busy = false; // the encoder patch is global, so one run at a time

const bare = (jid) => String(jid || "").replace(/:\d+(?=@)/, "");

async function isBotAdmin(ednut, chat) {
  const me = [ednut.user?.id, ednut.user?.lid].filter(Boolean).map(bare);
  const { participants } = await ednut.groupMetadata(chat);
  return participants.some(
    (p) => p.admin && [p.id, p.lid, p.jid, p.phoneNumber].some((j) => j && me.includes(bare(j)))
  );
}

async function setMemberTag(ednut, chat, label, badge) {
  const { proto } = await import("@whiskeysockets/baileys");
  const orig = proto.MemberLabel.encode;
  // older Baileys builds don't know showAdminBadge (field 3), so write it by hand
  if (!orig.toString().includes("showAdminBadge")) {
    proto.MemberLabel.encode = function (msg, writer) {
      const w = orig(msg, writer);
      if (msg?.showAdminBadge === true) w.uint32(24).bool(true);
      return w;
    };
  }
  try {
    await ednut.relayMessage(
      chat,
      {
        protocolMessage: {
          type: 30,
          memberLabel: {
            label,
            labelTimestamp: Math.floor(Date.now() / 1000),
            showAdminBadge: badge,
          },
        },
      },
      { additionalNodes: [{ tag: "meta", attrs: { tag_reason: "user_update", appdata: "member_tag" } }] }
    );
  } finally {
    proto.MemberLabel.encode = orig;
  }
}

module.exports = [
  {
    command: ["promote"],
    description: "Promote a member to admin",
    category: "Group",
    ban: true,
    gcban: true,
    group: true,
    execute: async (m, { ednut, isBotAdmins, isAdmins, text, reply }) => {
      try {
        if (!isBotAdmins) return reply("I need to be an admin to use this command.");
        if (!isAdmins) return reply("You need to be an admin to use this command.");

        let users = m.mentionedJid[0] || (m.quoted ? m.quoted.sender : (text ? text.replace(/[^0-9]/g, '') + '@s.whatsapp.net' : false));
        if (!users) return reply("Please tag or reply to a user.");

        // Extract base JID to prevent raw LID numbers showing up
        let targetTag = users.split('@')[0].split(':')[0];

        const metadata = await ednut.groupMetadata(m.chat);
        const participant = metadata.participants.find(p => p.id.split('@')[0].split(':')[0] === targetTag);

        // Check if target is already an admin
        if (participant && (participant.admin === 'admin' || participant.admin === 'superadmin')) {
          return await ednut.sendMessage(m.chat, {
            text: `@${targetTag} is already an admin.`,
            mentions: [users]
          });
        }

        await ednut.groupParticipantsUpdate(m.chat, [users], 'promote');
        await ednut.sendMessage(m.chat, {
          text: `@${targetTag} has been promoted.`,
          mentions: [users]
        });
        await ednut.sendMessage(m.chat, { delete: m.key });
      } catch (err) {
        reply("Unable to promote member.");
        if (global.log) global.log("ERROR", `Promote Error: ${err.message || err}`);
      }
    }
  },

  {
    command: ["demote"],
    description: "Demote a group admin",
    category: "Group",
    ban: true,
    gcban: true,
    group: true,
    execute: async (m, { ednut, isBotAdmins, isAdmins, text, reply }) => {
      try {
        if (!isBotAdmins) return reply("I need to be an admin to use this command.");
        if (!isAdmins) return reply("You need to be an admin to use this command.");

        let users = m.mentionedJid[0] || (m.quoted ? m.quoted.sender : (text ? text.replace(/[^0-9]/g, '') + '@s.whatsapp.net' : false));
        if (!users) return reply("Please tag or reply to a user.");

        let targetTag = users.split('@')[0].split(':')[0];

        const metadata = await ednut.groupMetadata(m.chat);
        const groupOwner = metadata.owner || metadata.participants.find(p => p.admin === 'superadmin')?.id;

        // Prevent demoting group creator
        if (users === groupOwner || targetTag === groupOwner?.split('@')[0].split(':')[0]) {
          return reply("You can't demote the creator of the group.");
        }

        const participant = metadata.participants.find(p => p.id.split('@')[0].split(':')[0] === targetTag);
        if (participant && !participant.admin) {
          return await ednut.sendMessage(m.chat, {
            text: `@${targetTag} is not an admin.`,
            mentions: [users]
          });
        }

        await ednut.groupParticipantsUpdate(m.chat, [users], 'demote');
        await ednut.sendMessage(m.chat, {
          text: `@${targetTag} has been demoted.`,
          mentions: [users]
        });
        await ednut.sendMessage(m.chat, { delete: m.key });
      } catch (err) {
        reply("Unable to demote member.");
        if (global.log) global.log("ERROR", `Demote Error: ${err.message || err}`);
      }
    }
  },

  {
    command: ["kick"],
    alias: ["fling", "remove"],
    description: "Remove a user from the group",
    category: "Group",
    ban: true,
    gcban: true,
    group: true,
    execute: async (m, { ednut, isBotAdmins, isAdmins, text, reply }) => {
      try {
        if (!isBotAdmins) return reply("I need to be an admin to use this command.");
        if (!isAdmins) return reply("You need to be an admin to use this command.");

        let users = m.mentionedJid[0] || (m.quoted ? m.quoted.sender : (text ? text.replace(/[^0-9]/g, '') + '@s.whatsapp.net' : false));
        if (!users) return reply("Tag or reply to a user to kick.");

        let targetTag = users.split('@')[0].split(':')[0];

        const metadata = await ednut.groupMetadata(m.chat);
        const groupOwner = metadata.owner || metadata.participants.find(p => p.admin === 'superadmin')?.id;

        if (users === groupOwner || targetTag === groupOwner?.split('@')[0].split(':')[0]) {
          return reply("You can't kick the creator of the group.");
        }

        await ednut.groupParticipantsUpdate(m.chat, [users], 'remove');
        await ednut.sendMessage(m.chat, {
          text: `@${targetTag} has been removed from the group chat.`,
          mentions: [users]
        });
        await ednut.sendMessage(m.chat, { delete: m.key });
      } catch (err) {
        reply("Unable to kick member.");
        if (global.log) global.log("ERROR", `Kick Error: ${err.message || err}`);
      }
    }
  },

  {
    command: ["mute"],
    alias: ["close"],
    description: "Mute the group (only admins can send messages)",
    category: "Group",
    ban: true,
    gcban: true,
    group: true,
    execute: async (m, { ednut, isBotAdmins, isAdmins, reply }) => {
      try {
        if (!isBotAdmins) return reply("I need to be an admin to use this command.");
        if (!isAdmins) return reply("You need to be an admin to use this command.");

        const metadata = await ednut.groupMetadata(m.chat);

        if (!metadata.announce) {
          await ednut.groupSettingUpdate(m.chat, 'announcement');
          reply(`Group has been muted!`);
        } else {
          reply(`Group is already muted!`);
        }
      } catch (err) {
        reply("Failed to mute group.");
        if (global.log) global.log("ERROR", `Mute Error: ${err.message || err}`);
      }
    }
  },

  {
    command: ["unmute"],
    alias: ["open"],
    description: "Unmute the group (everyone can send messages)",
    category: "Group",
    ban: true,
    gcban: true,
    group: true,
    execute: async (m, { ednut, isBotAdmins, isAdmins, reply }) => {
      try {
        if (!isBotAdmins) return reply("I need to be an admin to use this command.");
        if (!isAdmins) return reply("You need to be an admin to use this command.");

        const metadata = await ednut.groupMetadata(m.chat);

        if (metadata.announce) {
          await ednut.groupSettingUpdate(m.chat, 'not_announcement');
          reply(`Group has been opened!`);
        } else {
          reply(`Group is already open!`);
        }
      } catch (err) {
        reply("Failed to unmute group.");
        if (global.log) global.log("ERROR", `Unmute Error: ${err.message || err}`);
      }
    }
  },

  {
    command: ["membertag"],
    alias: ["mtag","adminbadge"],
    description: "Set the bot's member tag in this group",
    category: "Group",
    ban: true,
    gcban: true,
    group: true,
    async execute(m, { ednut, text, reply, isOwner, isStrictOwner }) {
      if (!isOwner && !isStrictOwner) return reply("❌ Owner only.");
      if (!m.chat.endsWith("@g.us")) return reply("❌ Use this in a group.");

      const label = String(text || "").trim() || DEFAULT_LABEL;
      if (label.length > 30) return reply("❌ Keep the tag to 30 characters or fewer.");
      if (busy) return reply("⏳ Please wait, another tag is being set.");

      busy = true;
      try {
        const admin = await isBotAdmin(ednut, m.chat);
        await setMemberTag(ednut, m.chat, label, admin);
        await reply(`✅ Member tag set to *${label}*${admin ? "" : " (no admin badge: I'm not an admin here)"}`);
      } catch (e) {
        console.log("[MEMBERTAG ERROR]", e);
        await reply(`❌ Could not set the tag: ${e.message}`);
      } finally {
        busy = false;
      }
    },
  },

  {
    command: ["setgpp"],
    alias: ["setppgc", "setgcpp"],
    description: "Set the group's profile picture",
    category: "Group",
    ban: true,
    gcban: true,
    group: true,
    async execute(m, { ednut, isBotAdmins, isAdmins, reply }) {
      try {
        if (!m.chat.endsWith("@g.us")) return reply("❌ Use this in a group.");
        if (!isBotAdmins) return reply("I need to be an admin to use this command.");
        if (!isAdmins) return reply("You need to be an admin to use this command.");

        // the picture can be sent with .setgpp as its caption, or replied to
        const unwrap = (msg) =>
          msg?.ephemeralMessage?.message || msg?.viewOnceMessage?.message || msg?.viewOnceMessageV2?.message || msg;
        const own = unwrap(m.message);
        const context = own?.extendedTextMessage?.contextInfo || m.msg?.contextInfo;
        const image = own?.imageMessage || unwrap(context?.quotedMessage)?.imageMessage;
        if (!image) return reply("❌ Reply to a picture with .setgpp, or send a picture with .setgpp as the caption.");

        const { downloadContentFromMessage } = await import("@whiskeysockets/baileys");
        const chunks = [];
        for await (const chunk of await downloadContentFromMessage(image, "image")) chunks.push(chunk);

        await ednut.updateProfilePicture(m.chat, Buffer.concat(chunks));
        await reply("✅ Group profile picture updated!");
      } catch (e) {
        console.log("[SETGPP ERROR]", e);
        reply("❌ Could not set the group picture.");
      }
    },
  }
];
