const axios = require("axios");

module.exports = [
  {
    command: ["npm"],
    alias: ["npmsearch", "npmsearcher"],
    description: "Look up an npm package, or list its published versions with '.npm list <package>'.",
    category: "Tool",
    filename: __filename,
    use: "<package-name> | list <package-name>",
    ban: true,
    gcban: true,
    execute: async (m, { ednut, args, reply }) => {
      try {
        if (!args || !args.length) {
          return reply(
            "❎ Please provide a package name.\n" +
            "Example: .npm express\n" +
            "Or: .npm list @whiskeysockets/baileys  (shows published versions)"
          );
        }

        // ✅ FIX: ".npm list <pkg>" was being treated as a search for a
        // package literally named "list <pkg>", which always 404'd.
        // "list" (or "versions") is now a real subcommand.
        const sub = args[0].toLowerCase();
        const isListMode = sub === "list" || sub === "versions";
        const packageName = (isListMode ? args.slice(1) : args).join(" ").trim();

        if (!packageName) {
          return reply("❎ Please provide the package name after 'list'.\nExample: .npm list @whiskeysockets/baileys");
        }

        const apiUrl = `https://registry.npmjs.org/${encodeURIComponent(packageName)}`;
        const { data: packageData } = await axios.get(apiUrl, { timeout: 15000 });

        if (isListMode) {
          const versions = Object.keys(packageData.versions || {});
          if (!versions.length) {
            return reply(`❎ No published versions found for "${packageName}".`);
          }
          const latest = packageData["dist-tags"]?.latest || "N/A";
          const recent = versions.slice(-20).reverse(); // newest 20 first
          const message =
            `*NPM VERSIONS*\n\n` +
            `📦 *Package:* ${packageName}\n` +
            `🏷️ *Latest (dist-tag):* ${latest}\n` +
            `📊 *Total published versions:* ${versions.length}\n\n` +
            `*Most recent ${recent.length}:*\n` +
            recent.map((v) => `• ${v}`).join("\n");

          return ednut.sendMessage(m.chat, { text: message }, { quoted: m });
        }

        const latestVersion = packageData["dist-tags"]?.latest || "N/A";
        const description = packageData.description || "No description available.";
        const npmUrl = `https://www.npmjs.com/package/${packageName}`;
        const license = packageData.license || "Unknown";
        const repository = packageData.repository?.url || "Not available";

        const message = `
*NPM PACKAGE SEARCH*

*🔰 NPM PACKAGE:* ${packageName}
*📄 DESCRIPTION:* ${description}
*⏸️ LATEST VERSION:* ${latestVersion}
*🪪 LICENSE:* ${license}
*🪩 REPOSITORY:* ${repository}
*🔗 NPM URL:* ${npmUrl}
`;

        await ednut.sendMessage(m.chat, { text: message }, { quoted: m });

      } catch (error) {
        console.error("NPM Command Error:", error);

        // ✅ FIX: no longer dumps the full stack trace into the chat - that
        // leaked internals and was unreadable. A 404 (package not found,
        // the most common failure) now gets a clear, specific message.
        if (error.response?.status === 404) {
          return reply(`❎ No npm package found with that name. Check the spelling (scoped packages need the "@scope/" prefix).`);
        }

        reply(`❎ Could not fetch npm data: ${error.message}`);
      }
    }
  }
];
