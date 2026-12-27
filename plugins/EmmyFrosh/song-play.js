const axios = require("axios");
const yts = require("yt-search");

const API = "https://api-abztech.apps.mistral.run/download/ytmp3";
const YT_RE = /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/))([\w-]{11})/i;
const MAX_BYTES = 50 * 1024 * 1024;

async function findVideo(input) {
  const match = input.match(YT_RE);
  if (match) return { url: `https://youtu.be/${match[1]}` };
  const { videos } = await yts(input);
  // skip very long videos (over 15 minutes)
  return videos.find((v) => v.seconds && v.seconds <= 900);
}

async function getAudio(videoUrl) {
  const { data } = await axios.get(API, { params: { url: videoUrl }, timeout: 60000 });
  if (!data?.status || !data.downloadUrl) {
    throw new Error(data?.message || data?.error || "API returned no download link");
  }
  const file = await axios.get(data.downloadUrl, {
    responseType: "arraybuffer",
    timeout: 120000,
    maxContentLength: MAX_BYTES,
  });
  const buffer = Buffer.from(file.data);
  const type = String(file.headers["content-type"] || "");
  if (buffer.length < 1000 || /text|json|html/i.test(type)) {
    throw new Error("Download link did not return audio");
  }
  return { buffer, title: data.title || "song" };
}

module.exports = [
  {
    command: ["play"],
    alias: ["song"],
    description: "Search YouTube and send the song as MP3",
    category: "Downloader",
    filename: __filename,
    async execute(m, { ednut, text, reply }) {
      const react = (emoji) =>
        ednut.sendMessage(m.chat, { react: { text: emoji, key: m.key } }).catch(() => {});

      if (!text) return reply("❌ Please provide a song name or YouTube link.\nExample: .play alone alan walker");

      try {
        await react("🔎");
        const video = await findVideo(text.trim());
        if (!video) {
          await react("❌");
          return reply("❌ No song found.");
        }

        await react("⬇️");
        const { buffer, title } = await getAudio(video.url);
        const safe = title.replace(/[\\/:*?"<>|]/g, "").slice(0, 100);

        await ednut.sendMessage(
          m.chat,
          { audio: buffer, mimetype: "audio/mpeg", fileName: `${safe}.mp3`, ptt: false },
          { quoted: m }
        );
        await react("✅");
        setTimeout(() => react(""), 3000);
      } catch (e) {
        console.log("[PLAY ERROR]", e.response?.status || "", e.message);
        await react("❌");
        return reply(`❌ Download failed: ${e.message}`);
      }
    },
  },
];
