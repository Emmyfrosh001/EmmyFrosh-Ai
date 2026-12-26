// Named notes - saves ANYTHING exactly as typed (spaces, blank lines, 10,000 lines...)
//
// THE NAME IS ALWAYS AT THE END:
//   .addnote <your note> | love        -> saved as "love"
//   .addnote <your note>, love         -> saved as "love"   (anything after the last comma)
//   .addnote <your note> / love        -> saved as "love"
//   .addnote <your note> love          -> last word is the name -> "love"
//   .addnote hello                     -> one word: name "hello", note "hello"
//   (reply to a message) .addnote boy  -> saves the replied text as "boy"
//   (reply to a message) .addnote | boy  /  .addnote , boy   -> same thing
//
// Read it back:   .note love      (multi-word names work too: .note my deploy)
// List / delete:  .notes    .delnote love    .delnote all
//
// Spacing: the bot's command parser squashes every space and new line into
// one space, so this plugin re-reads the ORIGINAL message instead - what you
// type is exactly what is saved and what you get back.
//
// Notes live in global.db.notes (saved with the rest of the bot database).

const MAX_NOTES = 100
const MAX_LEN = 2000000          // characters per note (~10,000+ lines) - practically no limit
const MAX_NAME = 30
const CHUNK = 30000              // WhatsApp message size when sending a very long note back

const ownerKey = (m) => String(m.sender || "").replace(/:\d+@/, "@")
const save = () => { try { global.flushDB?.()?.catch?.(() => {}) } catch (e) {} }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function getNotes(m) {
  if (!global.db.notes || typeof global.db.notes !== "object") global.db.notes = {}
  const key = ownerKey(m)
  if (!Array.isArray(global.db.notes[key])) global.db.notes[key] = []
  return global.db.notes[key]
}

// names: lowercase, one-space-separated, edge punctuation removed, max 30 chars
const cleanName = (s) =>
  String(s || "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
    .replace(/^[.,!?;:"'`()\[\]{}<>|\/\\…-]+|[.,!?;:"'`()\[\]{}<>|\/\\…-]+$/g, "")
    .slice(0, MAX_NAME)
    .trim()

const find = (notes, name) => notes.find((n) => n.name === name)

const fmtDate = (t) =>
  new Date(t).toLocaleString("en-GB", { timeZone: "Africa/Lagos", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })

const preview = (s, n = 50) => {
  const one = String(s).replace(/\s+/g, " ").trim()
  return one.length > n ? one.slice(0, n) + "…" : one
}

const lineCount = (s) => String(s).split("\n").length

// The ORIGINAL text after the command, with spaces and new lines untouched.
// (`text` from the handler has them all squashed into single spaces.)
function getRawText(m, text) {
  const squash = (s) => String(s || "").replace(/\s+/g, " ").trim()
  const body = String(m.text ?? m.body ?? "")
  const rest = body
    .replace(/^\s*\S+/, "")            // the ".addnote" word
    .replace(/^[ \t]*\r?\n?/, "")      // the single space / line break after it
    .replace(/\s+$/, "")               // trailing whitespace only
  return squash(rest) === squash(text) ? rest : String(text || "").trim()
}

function autoName(notes) {
  let i = notes.length + 1
  while (find(notes, "note" + i)) i++
  return "note" + i
}

const nameOk = (n) => n && n !== "all" && n.length <= MAX_NAME

// Work out { name, content, auto } from what was typed (+ the replied-to text, if any)
function parseAdd(raw, quoted, notes) {
  // 1) a separator near the END:  |   ,   " / "   -> text after it is the name
  const cands = []
  const pipe = raw.lastIndexOf("|")
  if (pipe >= 0) cands.push({ pos: pipe, len: 1, max: 5 })
  const comma = raw.lastIndexOf(",")
  if (comma >= 0) cands.push({ pos: comma, len: 1, max: 4 })
  const slash = raw.search(/\s\/[^\/\n]*$/)          // needs a space before "/" so links stay safe
  if (slash >= 0) cands.push({ pos: slash, len: 2, max: 4 })

  let best = null
  for (const c of cands) {
    const tail = raw.slice(c.pos + c.len).trim()
    const name = cleanName(tail)
    const words = tail.split(/\s+/).filter(Boolean).length
    if (nameOk(name) && !tail.includes("\n") && tail.length <= MAX_NAME && words <= c.max) {
      if (!best || c.pos > best.pos) best = { ...c, name }
    }
  }
  if (best) {
    const head = raw.slice(0, best.pos).replace(/\s+$/, "")
    return { name: best.name, content: head || quoted, auto: false }
  }

  // 2) replying to a message and typed just a name
  if (quoted) {
    const name = cleanName(raw)
    if (nameOk(name)) return { name, content: quoted, auto: false }
    return { name: autoName(notes), content: quoted, auto: true }
  }

  // 3) no separator: the LAST word is the name
  const words = raw.match(/\S+/g) || []
  if (!words.length) return { name: "", content: "", auto: false }

  const last = words[words.length - 1]
  const name = cleanName(last)
  const urlLike = /:\/\//.test(last) || last.length > MAX_NAME
  if (nameOk(name) && !urlLike) {
    if (words.length === 1) return { name, content: raw, auto: false }
    const head = raw.slice(0, raw.lastIndexOf(last)).replace(/\s+$/, "")
    return { name, content: head, auto: false }
  }
  return { name: autoName(notes), content: raw, auto: true }
}

// Split a long note on line breaks so every WhatsApp message stays under the size limit
function chunkText(s, size = CHUNK) {
  if (s.length <= size) return [s]
  const out = []
  let cur = ""
  for (const line of s.split("\n")) {
    if (line.length > size) {                      // one giant line: cut it
      if (cur) { out.push(cur); cur = "" }
      for (let i = 0; i < line.length; i += size) out.push(line.slice(i, i + size))
      continue
    }
    if (cur.length + line.length + 1 > size) { out.push(cur); cur = line }
    else cur = cur ? cur + "\n" + line : line
  }
  if (cur) out.push(cur)
  return out
}

module.exports = [
  {
    command: ["addnote"],
    alias: ["savenote", "newnote"],
    description: "Save a note - the name goes at the end (| name, , name, or the last word)",
    category: "Tools",
    ban: true,
    gcban: true,
    execute: async (m, { text, reply }) => {
      const raw = getRawText(m, text)
      const quoted = m.quoted ? String(m.quoted.text || m.quoted.caption || "").trim() : ""

      if (!raw && !quoted) {
        return reply(
          "❎ How to use (the name goes at the END):\n\n" +
          ".addnote your note here | love\n" +
          ".addnote your note here, love\n" +
          ".addnote your note here love\n\n" +
          "Reply to a message:\n.addnote boy\n\n" +
          "Read it: .note love"
        )
      }

      const notes = getNotes(m)
      const { name, content, auto } = parseAdd(raw, quoted, notes)

      if (!name || !content) {
        return reply("❎ Nothing to save. Type your note and put the name at the end:\n.addnote your note | love\n\nOr reply to a message:\n.addnote love")
      }
      if (content.length > MAX_LEN) return reply(`❎ That is too long (max ${MAX_LEN.toLocaleString()} characters).`)

      const info = `${lineCount(content).toLocaleString()} line(s), ${content.length.toLocaleString()} characters`
      const autoMsg = auto ? "\n_(no name found, so I named it automatically)_" : ""

      const existing = find(notes, name)
      if (existing) {
        existing.text = content
        existing.time = Date.now()
        save()
        return reply(`✅ Note *${name}* updated (${info}).${autoMsg}\n\nRead it: .note ${name}`)
      }
      if (notes.length >= MAX_NOTES) return reply(`❎ You already have ${MAX_NOTES} notes. Delete some with .delnote <name>`)

      notes.push({ name, text: content, time: Date.now() })
      save()
      reply(`✅ Saved as *${name}* (${info}).${autoMsg}\n\nRead it: .note ${name}`)
    }
  },

  {
    command: ["note"],
    alias: ["getnote", "readnote", "shownote"],
    description: "Show a saved note by name",
    category: "Tools",
    ban: true,
    gcban: true,
    execute: async (m, { text, reply }) => {
      const notes = getNotes(m)
      const name = cleanName(text)

      if (!name) {
        if (!notes.length) return reply("📝 You have no notes yet.\n\nSave one: .addnote your note | name")
        return reply(`📝 *Your notes (${notes.length})*\n\n${notes.map((n) => `• ${n.name}`).join("\n")}\n\nRead one: .note <name>`)
      }

      const note = find(notes, name)
      if (!note) {
        const close = notes.filter((n) => n.name.includes(name)).map((n) => n.name)
        return reply(`❎ No note named *${name}*.` + (close.length ? `\n\nDid you mean: ${close.slice(0, 5).join(", ")}?` : "\n\nSee all: .notes"))
      }

      const parts = chunkText(note.text)
      if (parts.length > 1) await reply(`📄 *${note.name}* is long - sending it in ${parts.length} parts...`)
      for (let i = 0; i < parts.length; i++) {
        await reply(parts[i])
        if (i < parts.length - 1) await sleep(800)
      }
    }
  },

  {
    command: ["notes"],
    alias: ["mynotes", "listnotes"],
    description: "List your saved notes",
    category: "Tools",
    ban: true,
    gcban: true,
    execute: async (m, { reply }) => {
      const notes = getNotes(m)
      if (!notes.length) return reply("📝 You have no notes yet.\n\nSave one: .addnote your note | name")

      let out = `📝 *Your notes (${notes.length})*\n\n`
      notes.forEach((n) => { out += `*${n.name}* (${lineCount(n.text).toLocaleString()} lines)\n${preview(n.text)}\n_${fmtDate(n.time)}_\n\n` })
      out += "Read one: .note <name>\nDelete: .delnote <name>"
      reply(out.trim())
    }
  },

  {
    command: ["delnote"],
    alias: ["deletenote", "rmnote"],
    description: "Delete a note by name, or 'all'",
    category: "Tools",
    ban: true,
    gcban: true,
    execute: async (m, { text, reply }) => {
      const notes = getNotes(m)
      const name = cleanName(text)
      if (!name) return reply("❎ Which note? Example: .delnote love")
      if (!notes.length) return reply("🗑️ You have no notes to delete.")

      if (name === "all") {
        const count = notes.length
        notes.length = 0
        save()
        return reply(`🗑️ Deleted all ${count} notes.`)
      }

      const i = notes.findIndex((n) => n.name === name)
      if (i < 0) return reply(`❎ No note named *${name}*.`)
      notes.splice(i, 1)
      save()
      reply(`🗑️ Note *${name}* deleted.`)
    }
  }
]
