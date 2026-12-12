// plugins/EmmyFrosh/chreact.js
// EMMYFROSH-AI — React to a WhatsApp channel post (OmegaTech API, no key)

const axios = require('axios');
const https = require('https');

// Both are official mirrors of the same API; the second is used if the first fails.
const API_URLS = process.env.CHREACT_API_URL
    ? [process.env.CHREACT_API_URL]
    : [
        'https://api.omegatech.app/api/Fun/Rch',
        'https://omegatech-api.dixonomega.tech/api/Fun/Rch'
    ];
const API_VERSION = process.env.CHREACT_API_VERSION || 'v1';
const DEFAULT_EMOJIS = ['❤️', '👍', '🔥'];
const MAX_EMOJIS = 10;

const http = axios.create({
    httpsAgent: new https.Agent({ family: 4, keepAlive: false })
});

const USAGE = (prefix) => `🎯 *ᴄʜʀᴇᴀᴄᴛ ᴜꜱᴀɢᴇ*

▸ ${prefix}ᴄʜʀᴇᴀᴄᴛ <ᴜʀʟ> [ᴇᴍᴏᴊɪꜱ]

📌 *ᴇxᴀᴍᴘʟᴇꜱ:*

▸ ${prefix}ᴄʜʀᴇᴀᴄᴛ <ᴜʀʟ> ❤️,🔥
▸ ${prefix}ᴄʜʀᴇᴀᴄᴛ <ᴜʀʟ>`;

// lowercase letters -> small caps (digits/emojis untouched)
const SC = { a:'ᴀ',b:'ʙ',c:'ᴄ',d:'ᴅ',e:'ᴇ',f:'ꜰ',g:'ɢ',h:'ʜ',i:'ɪ',j:'ᴊ',k:'ᴋ',l:'ʟ',m:'ᴍ',n:'ɴ',o:'ᴏ',p:'ᴘ',q:'ǫ',r:'ʀ',s:'ꜱ',t:'ᴛ',u:'ᴜ',v:'ᴠ',w:'ᴡ',x:'x',y:'ʏ',z:'ᴢ' };
const smallCaps = (str) => String(str).toLowerCase().replace(/[a-z]/g, (c) => SC[c]);

// string or object -> readable text
const txt = (v) => (v === undefined || v === null || v === '') ? undefined : (typeof v === 'string' ? v : JSON.stringify(v).slice(0, 300));

const isValidChannelPostUrl = (url) =>
    /^https?:\/\/(?:www\.)?whatsapp\.com\/channel\/[a-zA-Z0-9]+\/\d+$/.test(url);

const extractIds = (url) => {
    const match = url.match(/\/channel\/([a-zA-Z0-9]+)\/(\d+)/);
    return match ? { channelId: match[1], postId: match[2] } : null;
};

// "❤️,🔥, 😂" -> single emojis; { error: true } if emojis are stuck together
const parseEmojis = (input) => {
    const seg = new Intl.Segmenter();
    const emojis = [];
    for (const part of input.split(',').map((p) => p.trim()).filter(Boolean)) {
        if (!/\p{Extended_Pictographic}/u.test(part)) continue;
        if ([...seg.segment(part)].length > 1) return { error: true };
        emojis.push(part);
    }
    return { emojis };
};

// Tries each mirror (2 attempts each) until one answers.
async function callApi(url, emojiStr) {
    let lastErr;
    for (const base of API_URLS) {
        for (let attempt = 0; attempt < 2; attempt++) {
            try {
                return await http.get(base, {
                    params: { action: 'react', url, emoji: emojiStr, version: API_VERSION },
                    timeout: 60000
                });
            } catch (e) {
                lastErr = e;
                // API answered with an error (4xx) -> no point retrying
                if (e.response && e.response.status < 500 && e.response.status !== 429) throw e;
                await new Promise((r) => setTimeout(r, 800));
            }
        }
    }
    throw lastErr;
}

module.exports = [
    {
        command: ["chreact"],
        alias: ["channelreact"],
        description: "React to a WhatsApp channel post with custom emojis",
        category: "group",
        use: "<channel_post_url> [emojis]",
        filename: __filename,

        execute: async (m, { ednut, reply, args = [], prefix: pfx }) => {
            const prefix = Array.isArray(pfx) ? (pfx.find(Boolean) || '.') : (pfx || '.');
            const react = (text) => ednut.sendMessage(m.chat, { react: { text, key: m.key } }).catch(() => {});

            try {
                if (!args[0]) return reply(USAGE(prefix));

                const url = args[0];
                if (!isValidChannelPostUrl(url)) return reply(USAGE(prefix));
                const ids = extractIds(url);

                // everything after the link = emojis (comma separated)
                let emojis = [];
                if (args.length > 1) {
                    const parsed = parseEmojis(args.slice(1).join(','));
                    if (parsed.error || !parsed.emojis.length) return reply(USAGE(prefix));
                    emojis = parsed.emojis.slice(0, MAX_EMOJIS);
                }
                if (!emojis.length) emojis = [...DEFAULT_EMOJIS];

                await react('⏳');

                // response: { success, data: { emojis: [..], reaction, status, message, workers: {total,success,queued,failed}, delivered, success } }
                const { data } = await callApi(url, emojis.join(','));

                const r = data?.data || {};
                const ok = data?.success !== false && r.success !== false && r.delivered !== false;
                if (!ok) {
                    await react('❌');
                    return reply(`❌ *Reaction failed!*\n\n${txt(r.message || data?.message || data?.error) || 'Unknown error'}`);
                }

                const shownEmojis = (Array.isArray(r.emojis) && r.emojis.length ? r.emojis : emojis).join(' ');
                const w = r.workers || {};
                const workers = w.total !== undefined ? `${w.total}` : '-';
                const state = txt(r.status) || 'Sent';

                await Promise.all([react(''), reply(`╭━━━〘 *ᴇᴍᴍʏꜰʀᴏꜱʜ-ᴀɪ* 〙━━━━❒
┃▸  *ꜱᴜᴄᴄᴇꜱꜱ!* ʀᴇᴀᴄᴛɪᴏɴ ${smallCaps(state)}
┃▸ 🎯 *ᴄʜᴀɴɴᴇʟ:* ${smallCaps(ids.channelId)}
┃▸ 📝 *ᴘᴏꜱᴛ:* ${ids.postId}
┃▸ 😊*ʀᴇᴀᴄᴛɪᴏɴ:* ${shownEmojis}
┃▸ 🖥️ *ꜱᴇʀᴠᴇʀꜱ ᴜꜱᴇᴅ:* ${workers}
╰───────────╯
> *𝛯⁠𝛭⁠𝛭⁠𝑌⁠𝐹⁠𝑅⁠𝛩⁠𝑆⁠𝛨⁠ ⁠⁩💔*`)]);
            } catch (error) {
                const status = error.response?.status;
                const d = error.response?.data;
                const apiMsg = txt(d?.data?.message || d?.message || d?.error);
                console.error('[CHREACT] Error:', status || '', apiMsg || error.message);
                await react('❌');
                await reply(`❌ *Error processing request!*\n\n*Error:* ${apiMsg || error.message}${status ? ` (HTTP ${status})` : ''}`);
            }
        }
    }
];
