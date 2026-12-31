const axios = require("axios");
const FormData = require("form-data");
const crypto = require("crypto");

const CLOUD_NAME = "dngglzkrl";
const UPLOAD_PRESET = "emmyfrosh"; // must be an UNSIGNED preset
const BRAND = "Emmyfrosh";

module.exports = [
  {
    command: ["url"],
    alias: ["mediaurl", "tourl"],
    category: "tools",
    description: "Upload replied media and get direct URL",

    execute: async (m, { ednut, reply }) => {
      try {
        const quoted = m.quoted;

        if (!quoted) return reply("❌ Reply to image, video, or audio.");
        if (!quoted.download) return reply("❌ Cannot download this media.");
        if (quoted.viewOnce || quoted.msg?.viewOnce) return reply("❌ View-once media can't be uploaded.");

        const mimeType = quoted.mimetype || quoted.msg?.mimetype || "";

        if (!/^(image|video|audio)\//.test(mimeType)) return reply("❌ Unsupported media.");

        let buffer;
        try {
          buffer = await quoted.download();
        } catch (e) {
          console.log("DOWNLOAD ERROR:", e);
          return reply("❌ Failed to download media.");
        }

        if (!buffer || !buffer.length) return reply("❌ Empty media buffer.");
        if (buffer.length > 40 * 1024 * 1024) return reply("❌ File is bigger than 40MB.");

        // Cloudinary handles audio under "video"
        const type = mimeType.startsWith("image/") ? "image" : "video";

        const form = new FormData();
        form.append("file", buffer, { filename: "upload", contentType: mimeType });
        form.append("upload_preset", UPLOAD_PRESET);
        form.append("public_id", `${BRAND}/${BRAND}-${crypto.randomBytes(4).toString("hex")}`);

        let url;
        try {
          const res = await axios.post(
            `https://api.cloudinary.com/v1_1/${CLOUD_NAME}/${type}/upload`,
            form,
            { headers: form.getHeaders(), maxBodyLength: Infinity, timeout: 120000 }
          );
          url = res.data.secure_url;
          if (!url) throw new Error("No URL returned");
        } catch (e) {
          const why = e.response?.data?.error?.message || e.message;
          console.log("UPLOAD ERROR:", why);
          return reply(`❌ Failed to upload media: ${why}`);
        }

        await ednut.sendMessage(m.chat, { text: url }, { quoted: m });
      } catch (e) {
        console.log("URL ERROR:", e);
        reply(`❌ ${e.message}`);
      }
    }
  },

  {
    command: ["shorturl"],
    alias: ["shortlink", "shorten", "tinyurl"],
    category: "tools",
    description: "Shorten a replied URL or typed URL",

    execute: async (m, { ednut, text, reply }) => {
      try {
        let url = text;

        if (!url && m.quoted) url = m.quoted.text || m.quoted.caption || "";

        if (!url) {
          return reply("❌ Reply to a message containing a URL\nor type:\nshorturl https://google.com");
        }

        const match = url.match(/(https?:\/\/[^\s]+)/i);
        if (!match) return reply("❌ No valid URL found.");

        const res = await axios.get(
          "https://tinyurl.com/api-create.php?url=" + encodeURIComponent(match[0])
        );

        await ednut.sendMessage(m.chat, { text: res.data.toString() }, { quoted: m });
      } catch (e) {
        console.log("SHORTURL ERROR:", e);
        reply("❌ Failed to shorten URL.");
      }
    }
  }
];
