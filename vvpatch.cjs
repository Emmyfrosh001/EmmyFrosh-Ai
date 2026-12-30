// vvpatch.cjs — makes the MAIN bot connect with the Android identity (no second device, no linking)
// and ALWAYS remembers view-once messages so .vv works even when antiviewonce is off.
// That includes view-once sent by the bot owner from the bot's own number.
//
// WhatsApp only hands view-once media to a linked device that logs in as Android. This file runs
// BEFORE the bot and wraps Baileys' makeWASocket: when the bot opens its connection with an
// already-linked session, the browser setting is swapped to Browsers.android.
// Load it with require('./vvpatch.cjs') at the top of main.js.
//
// Nothing is sent anywhere: media is saved into ./viewonce-saved for .vv, and when
// someone replies to a view-once the media details are put back into the quoted message.
//
// Turn the Android identity off with VV_ANDROID=off in .env. Business account? Use VV_ANDROID=smb.
// VV_KEEP_DAYS=7 changes how long view-once messages are remembered.

const Module = require('module');
const fs = require('fs');
const path = require('path');

const MODE = () => String(process.env.VV_ANDROID || 'on').toLowerCase();
const wrappedFns = new WeakMap();   // original makeWASocket -> wrapped (stable identity)
const proxies = new WeakMap();      // original exports object -> proxy
const hooked = new WeakSet();       // sockets that already have the cache listener
let warnedOld = false;

// ───────────── view-once cache (independent of the antiviewonce on/off switch) ─────────────
const CACHE_FILE = path.join(process.cwd(), 'vv-cache.json');
const KEEP_MS = (Number(process.env.VV_KEEP_DAYS) || 7) * 24 * 60 * 60 * 1000;
const MAX_ITEMS = 500;
let cache = new Map();              // message id -> { t, data (base64 protobuf) }

try { cache = new Map(JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'))); } catch { /* first run */ }

function saveCache() {
    const now = Date.now();
    for (const [id, v] of cache) if (now - v.t > KEEP_MS) cache.delete(id);
    while (cache.size > MAX_ITEMS) cache.delete(cache.keys().next().value);
    try { fs.writeFileSync(CACHE_FILE, JSON.stringify([...cache])); }
    catch (e) { console.log('[VVPATCH] could not save cache:', e?.message || e); }
}

const unwrap = (message) => {
    let cur = message || {};
    for (let i = 0; i < 6; i++) {
        const inner = cur.ephemeralMessage?.message || cur.viewOnceMessage?.message ||
            cur.viewOnceMessageV2?.message || cur.viewOnceMessageV2Extension?.message ||
            cur.documentWithCaptionMessage?.message || cur.deviceSentMessage?.message;
        if (!inner) break;
        cur = inner;
    }
    return cur;
};
const MEDIA = ['imageMessage', 'videoMessage', 'audioMessage'];

// returns { imageMessage: {...} } (etc.) if this is a view-once WITH downloadable media, else null
function viewOnceMedia(raw) {
    if (!raw) return null;
    let cur = raw, wrapped = false;
    for (let i = 0; i < 6 && cur; i++) {
        if (cur.viewOnceMessage || cur.viewOnceMessageV2 || cur.viewOnceMessageV2Extension) wrapped = true;
        cur = (cur.ephemeralMessage || cur.viewOnceMessage || cur.viewOnceMessageV2 ||
            cur.viewOnceMessageV2Extension || cur.deviceSentMessage)?.message;
    }
    const m = unwrap(raw);
    const type = MEDIA.find((k) => m[k]);
    if (!type || !(wrapped || m[type].viewOnce)) return null;
    if (!m[type].mediaKey?.length) return null;     // empty placeholder, nothing to keep
    m[type].viewOnce = true;
    return { [type]: m[type] };
}

function findContextInfo(message) {
    for (const node of Object.values(unwrap(message))) {
        if (node?.contextInfo?.stanzaId) return node.contextInfo;
    }
    return null;
}

// ───────────── save the media itself where .vv looks (tools-vv.js) ─────────────
const SAVE_DIR = path.join(process.cwd(), 'viewonce-saved');
const MAX_SAVED = 200;
const saving = new Set();

// only removes files this patch wrote; anything saved by the rest of the bot is left alone
function pruneSaved() {
    try {
        const mine = fs.readdirSync(SAVE_DIR).filter((f) => f.endsWith('.json')).map((f) => {
            try { return { f, ...JSON.parse(fs.readFileSync(path.join(SAVE_DIR, f), 'utf8')) }; } catch { return null; }
        }).filter((x) => x?.by === 'vvpatch').sort((a, b) => b.at - a.at);
        mine.forEach((x, i) => {
            if (i < MAX_SAVED && Date.now() - x.at <= KEEP_MS) return;
            for (const f of [x.f, x.f.replace(/\.json$/, '.bin')]) fs.rmSync(path.join(SAVE_DIR, f), { force: true });
        });
    } catch { /* nothing saved yet */ }
}

async function saveMedia(baileys, sock, mek, media) {
    const chat = String(mek.key.remoteJid);
    // the owner's own view-once (fromMe) is saved too
    if (chat === 'status@broadcast' || chat.endsWith('@newsletter')) return;
    const id = String(mek.key.id).replace(/[^A-Za-z0-9_-]/g, '');
    const meta = path.join(SAVE_DIR, `${id}.json`);
    if (!id || saving.has(id) || fs.existsSync(meta)) return;
    saving.add(id);
    try {
        const type = Object.keys(media)[0];
        const node = media[type];
        const kind = type.replace('Message', '');
        let buffer;
        try {
            buffer = await baileys.downloadMediaMessage({ key: mek.key, message: media }, 'buffer', {},
                { logger: console, reuploadRequest: (x) => sock.updateMediaMessage(x) });
        } catch {
            const chunks = [];
            for await (const c of await baileys.downloadContentFromMessage(node, kind)) chunks.push(c);
            buffer = Buffer.concat(chunks);
        }
        if (!buffer?.length) throw new Error('empty download');
        fs.mkdirSync(SAVE_DIR, { recursive: true });
        fs.writeFileSync(path.join(SAVE_DIR, `${id}.bin`), buffer);
        fs.writeFileSync(meta, JSON.stringify({
            id: mek.key.id, kind, caption: node.caption || '', mimetype: node.mimetype, ptt: !!node.ptt,
            sender: mek.key.fromMe ? sock.user?.id
                : mek.key.participantAlt || mek.key.remoteJidAlt || mek.key.participant || chat,
            chat, at: Date.now(), by: 'vvpatch'
        }));
        console.log(`[VVPATCH] saved ${mek.key.fromMe ? 'your own ' : ''}view-once ${kind} for .vv`);
        pruneSaved();
    } catch (e) {
        console.log('[VVPATCH] could not save view-once media:', e?.message || e);
    } finally {
        saving.delete(id);
    }
}

function handleMessages(baileys, sock, messages) {
    let changed = false;
    for (const mek of messages || []) {
        try {
            if (!mek?.key?.id) continue;
            if (!mek.message) {
                if (mek.key.isViewOnce) console.log('[VVPATCH] a view-once arrived WITHOUT media from WhatsApp');
                continue;
            }

            // 1) remember every view-once
            const media = viewOnceMedia(mek.message);
            if (media) {
                const bytes = baileys.proto.Message.encode(baileys.proto.Message.fromObject(media)).finish();
                cache.set(mek.key.id, { t: Date.now(), data: Buffer.from(bytes).toString('base64') });
                changed = true;
                saveMedia(baileys, sock, mek, media);       // runs whether antiviewonce is on or off
            } else if (mek.message.viewOnceMessage || mek.message.viewOnceMessageV2 || mek.message.viewOnceMessageV2Extension) {
                console.log('[VVPATCH] a view-once arrived WITHOUT media from WhatsApp');
            }

            // 2) a reply to a remembered view-once: give the bot the full media back
            const ctx = findContextInfo(mek.message);
            const hit = ctx && cache.get(ctx.stanzaId);
            if (hit) ctx.quotedMessage = baileys.proto.Message.decode(Buffer.from(hit.data, 'base64'));
        } catch (e) {
            console.log('[VVPATCH] cache error:', e?.message || e);
        }
    }
    if (changed) saveCache();
}

function hookSocket(baileys, sock) {
    if (!sock?.ev?.on || hooked.has(sock)) return sock;
    hooked.add(sock);
    // registered before the bot's own listeners, so the bot sees the restored message
    sock.ev.on('messages.upsert', ({ messages }) => handleMessages(baileys, sock, messages));
    console.log('[VVPATCH] view-once cache active');
    return sock;
}

// ───────────── Android identity ─────────────
function patchConfig(baileys, config) {
    try {
        if (MODE() === 'off' || !config || typeof config !== 'object') return config;
        const creds = config.auth?.creds;
        // QR-made sessions keep registered=false, so also accept a paired account
        if (!creds?.registered && !creds?.account) return config;        // still pairing: leave it alone
        const Browsers = baileys.Browsers;
        const make = MODE() === 'smb' ? Browsers?.SMB_ANDROID : Browsers?.android;
        if (typeof make !== 'function') {
            if (!warnedOld) { warnedOld = true; console.log('[VVPATCH] This Baileys has no Browsers.android, so the identity was NOT changed. Update with: npm i @whiskeysockets/baileys@latest'); }
            return config;
        }
        global.__vvAndroidPatched = true;
        console.log('[VVPATCH] Connecting with the Android identity (view-once enabled)');
        return { ...config, browser: make('13') };
    } catch (e) {
        console.log('[VVPATCH] skipped:', e?.message || e);
        return config;
    }
}

function wrapMake(baileys, fn) {
    if (wrappedFns.has(fn)) return wrappedFns.get(fn);
    const wrapped = function (config, ...rest) {
        return hookSocket(baileys, fn.call(this, patchConfig(baileys, config), ...rest));
    };
    Object.setPrototypeOf(wrapped, fn);
    for (const k of Object.getOwnPropertyNames(fn)) {
        if (['length', 'name', 'prototype', 'caller', 'arguments'].includes(k)) continue;
        try { Object.defineProperty(wrapped, k, Object.getOwnPropertyDescriptor(fn, k)); } catch { /* ignore */ }
    }
    wrappedFns.set(fn, wrapped);
    return wrapped;
}

function wrapExports(exp) {
    if (!exp || (typeof exp !== 'object' && typeof exp !== 'function')) return exp;
    if (proxies.has(exp)) return proxies.get(exp);
    const base = exp.default && typeof exp.default === 'object' && exp.Browsers === undefined ? exp.default : exp;
    const proxy = new Proxy(exp, {
        get(target, prop) {
            const value = Reflect.get(target, prop, target);
            if ((prop === 'default' || prop === 'makeWASocket') && typeof value === 'function') return wrapMake(base, value);
            return value;
        },
        apply(target, thisArg, args) {          // in case the module itself is the function
            return typeof target === 'function' ? wrapMake(base, target).apply(thisArg, args) : undefined;
        }
    });
    proxies.set(exp, proxy);
    return proxy;
}

const origLoad = Module._load;
Module._load = function (request) {
    const result = origLoad.apply(this, arguments);
    if (request === '@whiskeysockets/baileys' || request === 'baileys') {
        try { return wrapExports(result); } catch { return result; }
    }
    return result;
};

// if the bot starts a child process, load this patch there too
if (!String(process.env.NODE_OPTIONS || '').includes('vvpatch.cjs')) {
    process.env.NODE_OPTIONS = `${process.env.NODE_OPTIONS || ''} --require "${__filename.replace(/\\/g, '/')}"`.trim();
}

console.log('[VVPATCH] loaded');
