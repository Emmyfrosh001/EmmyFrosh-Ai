const axios = require("axios")

// =========================
// CONFIG
// =========================
const MONEYBLINK_KEY = "524de9dbd18357810a9e6b76810ace32d81a7d5f" // regenerate this if the file was shared publicly
const TIKTOK_API = "https://api-abztech.apps.mistral.run/download/ttdnl"
const TIMEOUT = 15000

// =========================
// HELPERS
// =========================

// TikTok info: { success, title, author, video, audio, images, ... }
async function fetchTikTok(url) {
  const { data } = await axios.get(`${TIKTOK_API}?url=${encodeURIComponent(url)}`, { timeout: 30000 })
  if (!data?.success) throw new Error("TikTok API could not read that link")
  return data
}

// Send media by URL; if that fails, download it first and send the file
async function sendFromUrl(ednut, chat, type, url, extra, quoted) {
  try {
    return await ednut.sendMessage(chat, { [type]: { url }, ...extra }, { quoted })
  } catch {
    const { data } = await axios.get(url, {
      responseType: "arraybuffer",
      timeout: 60000,
      headers: { "User-Agent": "Mozilla/5.0", Referer: "https://www.tiktok.com/" }
    })
    return ednut.sendMessage(chat, { [type]: Buffer.from(data), ...extra }, { quoted })
  }
}

// Pulls the best video link out of any JSON shape (prefers HD)
function pickVideo(json) {
  const s = JSON.stringify(json).replace(/\\\//g, "/")
  const links = [...s.matchAll(/https?:\/\/[^"\s\\]+/g)].map(x => x[0])
  const videos = links.filter(l => /\.mp4|video|fbcdn|cdninstagram|download/i.test(l))
  return videos.find(l => /hd/i.test(l)) || videos[0] || null
}

// Runs every source in parallel, first success wins
function race(sources, url) {
  const tasks = sources.map(api =>
    axios.get(api(url), { timeout: TIMEOUT }).then(r => {
      const link = pickVideo(r.data)
      if (!link) throw new Error("no video")
      return link
    })
  )
  return Promise.any(tasks)
}

const FB_APIS = [
  u => `https://api.siputzx.my.id/api/d/facebook?url=${encodeURIComponent(u)}`,
  u => `https://api.vreden.my.id/api/fbdl?url=${encodeURIComponent(u)}`,
  u => `https://api.ryzendesu.vip/api/downloader/fbdl?url=${encodeURIComponent(u)}`
]

const IG_APIS = [
  u => `https://api.siputzx.my.id/api/d/igdl?url=${encodeURIComponent(u)}`,
  u => `https://api.vreden.my.id/api/igdl?url=${encodeURIComponent(u)}`,
  u => `https://api.ryzendesu.vip/api/downloader/igdl?url=${encodeURIComponent(u)}`
]

async function fetchFacebook(url) {
  const tasks = [race(FB_APIS, url)]
  // Optional extra source: npm i btch-downloader
  try {
    const { fbdown } = require("btch-downloader")
    tasks.push(
      fbdown(url).then(r => {
        const link = r?.HD || r?.Normal_video
        if (!link) throw new Error("no video")
        return link
      })
    )
  } catch {}
  return Promise.any(tasks)
}

async function fetchInstagram(url) {
  const tasks = [race(IG_APIS, url)]
  // Optional extra source: npm i btch-downloader
  try {
    const { igdl } = require("btch-downloader")
    tasks.push(
      igdl(url).then(r => {
        const link = pickVideo(r)
        if (!link) throw new Error("no video")
        return link
      })
    )
  } catch {}
  return Promise.any(tasks)
}

module.exports = [

  // ✅ INSTAGRAM
  {
    command: ["instagram"],
    alias: ["igdl", "ig", "insta"],
    description: "Download Instagram media",
    category: "Downloader",
    ban: true,
    gcban: true,
    execute: async (m, { ednut, text, reply }) => {
      if (!text) return reply("❎ Please input an Instagram link.")
      if (!text.includes("instagram.com")) return reply("❎ Invalid Instagram link!")

      try {
        const videoUrl = await fetchInstagram(text.trim())

        await ednut.sendMessage(
          m.chat,
          {
            video: { url: videoUrl },
            mimetype: "video/mp4",
            caption: `📸 *Instagram Video*\n\n${global.footer}`
          },
          { quoted: m }
        )
      } catch (err) {
        global.log("ERROR", err)
        reply("❎ Instagram download failed. The post may be private or unsupported.")
      }
    }
  },

  // ✅ FACEBOOK
  {
    command: ["facebook"],
    alias: ["fb", "fbvid", "fbvideo"],
    description: "Download Facebook media",
    category: "Downloader",
    ban: true,
    gcban: true,
    execute: async (m, { ednut, text, reply }) => {
      if (!text) return reply("❎ Provide a Facebook link.")
      if (!/(facebook\.com|fb\.watch|fb\.com)/i.test(text))
        return reply("❎ Invalid Facebook link!")

      try {
        const videoUrl = await fetchFacebook(text.trim())

        await ednut.sendMessage(
          m.chat,
          {
            video: { url: videoUrl },
            mimetype: "video/mp4",
            caption: `📘 *Facebook Video*\n\n${global.footer}`
          },
          { quoted: m }
        )
      } catch (err) {
        global.log("ERROR", err)
        reply("❌ Facebook download failed. The link may be private or unsupported.")
      }
    }
  },

  // ✅ TIKTOK
  {
    command: ["tiktok"],
    alias: ["tt", "ttvid"],
    description: "Download TikTok video",
    category: "Downloader",
    ban: false,
    execute: async (m, { ednut, text, reply }) => {
      if (!text) return reply("❎ Provide a TikTok link.")
      if (!text.includes("tiktok.com")) return reply("❎ Invalid TikTok link!")

      try {
        await reply("⏳ Downloading TikTok video...")

        const data = await fetchTikTok(text.trim())
        const caption = `🎵 *${data.title || "TikTok Video"}*\n\n👤 Author: ${data.author?.nickname || "Unknown"}\n\n${global.footer}`

        // only photo posts get pictures; a video post is always sent as video
        const isVideo = data.type === "video" && data.video
        if (!isVideo && data.images?.length) {
          for (const [i, img] of data.images.entries()) {
            const url = typeof img === "string" ? img : img.url
            await sendFromUrl(ednut, m.chat, "image", url, i === 0 ? { caption } : {}, m)
          }
          return
        }

        if (!data.video) return reply("⚠️ Could not fetch TikTok video.")

        await sendFromUrl(ednut, m.chat, "video", data.video,
          { mimetype: "video/mp4", fileName: "tiktok.mp4", caption }, m)
      } catch (err) {
        global.log("ERROR", err)
        reply("❌ TikTok download failed.")
      }
    }
  },

  // ✅ TIKTOK AUDIO
  {
    command: ["tiktoksound"],
    alias: ["ttmp3", "tiktokmp3"],
    description: "Download TikTok audio",
    category: "Downloader",
    ban: true,
    gcban: true,
    execute: async (m, { ednut, text, reply }) => {
      if (!text) return reply("❎ Provide a TikTok link.")
      if (!text.includes("tiktok.com")) return reply("❎ Invalid TikTok link!")

      try {
        const data = await fetchTikTok(text.trim())
        if (!data.audio) return reply("⚠️ Audio not found.")

        await sendFromUrl(ednut, m.chat, "audio", data.audio, { mimetype: "audio/mpeg" }, m)
      } catch (err) {
        global.log("ERROR", err)
        reply("❌ TikTok audio download failed.")
      }
    }
  },

  // ✅ SHORTLINK
  {
    command: ["shortlink-dl"],
    description: "Shorten a link",
    category: "Downloader",
    ban: true,
    gcban: true,
    execute: async (m, { ednut, text, isUrl, reply }) => {
      if (!text) return reply("❎ Provide a URL.")
      if (!isUrl(text)) return reply("❎ Invalid URL.")

      try {
        const { data } = await axios.get(
          `https://moneyblink.com/st/?api=${MONEYBLINK_KEY}&url=${encodeURIComponent(text.trim())}`,
          { timeout: TIMEOUT }
        )
        if (!data?.url) return reply("⚠️ Could not shorten the link.")

        await ednut.sendMessage(m.chat, { text: data.url }, { quoted: m })
      } catch (err) {
        global.log("ERROR", err)
        reply("❌ Failed to process shortlink.")
      }
    }
  }

]
