// plugins/EmmyFrosh/tool-vv2.js
//   .vvd (reply to a view-once) -> sends it to your DM
const { replyInfo, getMedia, sendMedia } = require('./tools-vv');

module.exports = {
  command: ["vvd"],
  alias: ["todm"],
  description: "Resend view-once image/video/audio to the sender (owner-only)",
  category: "Owner",

  async execute(m, { ednut, msg, prefix, command, isOwner }) {
    try {
      if (!isOwner && !m.key?.fromMe) return m.reply(msg.owner);
      if (!replyInfo(m)) {
        return m.reply(`*Reply to an image, video, or audio with the caption ${prefix + command}*`);
      }

      const media = await getMedia(m, ednut);
      if (!media) return m.reply('❌ I could not get the media from that message.');

      // to the person who typed the command (their number, not the bot's)
      const me = m.key?.fromMe ? ednut.user.id : (m.senderAlt || m.key?.participantAlt || m.sender);
      await sendMedia(ednut, `${me.split('@')[0].split(':')[0]}@${me.split('@')[1] || 's.whatsapp.net'}`, media, m);
    } catch (err) {
      console.error('[vvd]', err);
      m.reply('❌ Failed to process media. Please try again.');
    }
  }
};
