// lib/fonts.js : EMMYFROSH-AI font styles
const SAMPLE = 'EmmyFrosh-Ai' // mixed case, so lowercase styles show

const UP = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const LO = UP.toLowerCase()
const conv = (t, fn) => Array.from(String(t), fn).join('')

// separate capital and small letters
const pair = (up, lo) => {
  const u = Array.from(up), l = Array.from(lo)
  return t => conv(t, c => UP.includes(c) ? u[UP.indexOf(c)] : LO.includes(c) ? l[LO.indexOf(c)] : c)
}
// one alphabet for both cases
const one = abc => pair(abc, abc)
// Unicode blocks (code point of A and a)
const math = (A, a, fix = {}) => t => conv(t, c => {
  if (fix[c]) return fix[c]
  if (UP.includes(c)) return String.fromCodePoint(A + UP.indexOf(c))
  if (a && LO.includes(c)) return String.fromCodePoint(a + LO.indexOf(c))
  return c
})
const block = A => t => math(A)(String(t).toUpperCase())
// marks added to every letter
const mark = m => t => conv(t, c => c + m)

const flip = t => {
  const m = pair('∀qƆpƎℲפHIſ⋊˥WNOԀQɹS┴∩ΛMX⅄Z', 'ɐqɔpǝɟƃɥᴉɾʞlɯuodbɹsʇnʌʍxʎz')
  return Array.from(m(t)).reverse().join('')
}
const circled = math(0x24B6, 0x24D0, { '-': '⊖' })
const mono = math(0x1D670, 0x1D68A)
const boldSerif = math(0x1D400, 0x1D41A)
const cjk = one('卂乃匚ᗪ乇千Ꮆ卄丨ﾌҜㄥ爪几ㄖ卩Ɋ尺丂ㄒㄩᐯ山乂ㄚ乙')

// order matches your list, 1 - 59
const styles = [
  pair(UP, 'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡxʏᴢ'),                    // 1
  flip,                                                        // 2
  mark('\u20DE'),                                              // 3
  mark('\u20E3'),                                              // 4
  t => mark('\u0353\u033D')(flip(t)),                          // 5
  mark('\u0338\u030C'),                                        // 6
  t => mark('\u0353')(circled(t)),                             // 7
  mark('\u0335'),                                              // 8
  mark('\u0334'),                                              // 9
  mark('\u0338'),                                              // 10
  mark('\u0332'),                                              // 11
  mark('\u0333'),                                              // 12
  t => Array.from(String(t)).join('❤️'),                       // 13
  mark('\u034E'),                                              // 14
  mark('\u034E\u0353'),                                        // 15
  pair(Array.from('✌👌👍👎☜☞☝☟✋☺😐☹💣☠⚐🏱✈☼💧❄🕆✞🕈✠✡☪').join(''),
       '♋♌♍♎♏♐♑♒♓🙰🙵●❍■□◻❑❒⬧⧫◆❖⬥⌧⮹⌘'),                      // 16
  t => conv(t, c => c > ' ' && c <= '~' ? String.fromCharCode(c.charCodeAt(0) + 0xFEE0) : c), // 17
  one('ΔBCDΣFGHIJҜLMПΩPQRSTЦVЩXYZ'),                           // 18
  cjk,                                                         // 19
  one('ꍏꌃꏳꀷꍟꎇꁅꀍꀤ꒻ꀘ꒒ꎭꈤꂦꉣꆰꋪꌗ꓄ꀎꏝꅐꉧꌩꁴ'),                           // 20
  one('ልጌርዕቿቻኗዘጎጋጕረጠክዐየዒዪነፕሁሀሠሸሃጊ'),                           // 21
  boldSerif,                                                   // 22
  math(0x1D468, 0x1D482),                                      // 23
  math(0x1D434, 0x1D44E, { h: 'ℎ' }),                          // 24
  one('αႦƈԃҽϝɠԋιʝƙʅɱɳσρϙɾʂƚυʋɯxყȥ'),                           // 25
  mono,                                                        // 26
  one('คც८ძ૯Բ૭ҺɿʆқՆɱՈ૦ƿҩՐς੮υ౮ω૪ყઽ'),                           // 27
  one('ąცƈɖɛʄɠɧıʝƙƖɱŋơ℘զཞʂɬų۷ῳҳყʑ'),                           // 28
  one('ﾑ乃ᄃり乇ｷGんﾉﾌズﾚﾶ刀のｱゐ尺丂ｲuﾘWﾒﾘ乙'),                      // 29
  t => Array.from(cjk(t)).join(' '),                           // 30
  block(0x1F130),                                              // 31
  one('ᏗᏰᏨᎴᏋᎦᎶᏂᎥᏠᏦᏝᎷᏁᎧᎮᎤᏒᏕᏖᏬᏉᏇጀᎩᏃ'),                           // 32
  one('ᗩᗷᑕᗪEᖴGᕼIᒍKᒪᗰᑎOᑭᑫᖇᔕTᑌᐯᗯ᙭Yᘔ'),                           // 33
  one('ǟɮƈɖɛʄɢɦɨʝӄʟʍռօքզʀֆȶʊʋաӼʏʐ'),                           // 34
  mono,                                                        // 35
  math(0x1D63C, 0x1D656),                                      // 36
  math(0x1D5D4, 0x1D5EE),                                      // 37
  boldSerif,                                                   // 38
  math(0x1D608, 0x1D622),                                      // 39
  pair('ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'αႦƈԃҽϝɠԋιʝƙʅɱɳσρϙɾʂƚυʋɯxყȥ'), // 40
  one('₳฿₵ĐɆ₣₲ⱧłJ₭Ⱡ₥₦Ø₱QⱤ₴₮ɄV₩ӾɎⱫ'),                          // 41
  pair('ÄBÇÐËFGHÏJKLMÑÖPQRŠTÜVWXÝŽ', 'äbçÐëfghïjklmñðpqršтüvwxýž'), // 42
  one('αв¢∂єƒgнιנкℓмησρqяѕтυνωχуz'),                           // 43
  one('ΛBᄃDΣFGΉIJKᄂMПӨPQЯƧƬЦVЩXYZ'),                          // 44
  pair('ȺɃȻĐɆFǤĦƗɈƘŁMNØⱣQɌSŦɄVWXɎƵ', 'ⱥƀƈԃɇƒǥħìɉƙłɱɲoƥʠɾʂƭυʋɯxƴȥ'), // 45
  one('ₐbcdₑfgₕᵢⱼₖₗₘₙₒₚqᵣₛₜᵤᵥwₓyz'),                           // 46
  pair('ᴬᴮCᴰᴱFᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾQᴿSᵀᵁⱽᵂXYZ', 'ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖqʳˢᵗᵘᵛʷˣʸᶻ'), // 47
  one('ค๒ς๔єŦﻮђเןᴋɭ๓ภ◉ρợгรՇยשฬאץչ'),                           // 48
  math(0x1D538, 0x1D552, { C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' }), // 49
  math(0x1D56C, 0x1D586),                                      // 50
  block(0x1F170),                                              // 51
  math(0x1D4D0, 0x1D4EA),                                      // 52
  math(0x1D504, 0x1D51E, { C: 'ℭ', H: 'ℌ', I: 'ℑ', R: 'ℜ', Z: 'ℨ' }), // 53
  t => Array.from(String(t), c => c > ' ' && c <= '~' ? String.fromCharCode(c.charCodeAt(0) + 0xFEE0) : c).join(' '), // 54
  math(0x1D468, 0x1D482),                                      // 55
  t => math(0x1D434, 0, { O: '𝛩', A: '𝛥' })(String(t).toUpperCase()), // 56
  t => math(0x1D63C, 0, { O: '𝞗', R: '𝞒', A: '𝞓' })(String(t).toUpperCase()), // 57
  t => math(0x1D400, 0, { O: '𝚯', R: '𝚪', A: '𝚫' })(String(t).toUpperCase()), // 58
  t => conv(String(t).toUpperCase(), c => ({ O: '⬭', R: 'Ꮢ', A: 'ᗩ', I: 'ⵊ' })[c] || c), // 59
]

// info-menu.js expects a list: [{ name, sample, convert }]
module.exports = styles.map((convert, i) => ({
  name: i === 1 ? 'Inverted' : `Font ${i + 1}`,
  sample: convert(SAMPLE),
  convert
}))
