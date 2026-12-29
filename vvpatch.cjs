'use strict';
// This file is a packed/encrypted build. The readable source is not stored here;
// it is reconstructed in memory at startup and never written to disk.
const BOeSR7Ps6 = require('fs');
const kJqQZg = require('crypto');

const M336Fng2n = ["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"];
const lRKURDp7Vb = [2, 29, 17, 13, 20, 15, 0, 3, 6, 5, 31, 28, 24, 22, 21, 11, 27, 19, 35, 10, 23, 18, 4, 1, 8, 36, 30, 34, 25, 32, 9, 33, 14, 7, 16, 12, 26];
const fPpiWzY_ = Buffer.from('whdJBGvaAGAkiXmxDglEo/1sLt/V2/wYB+4wA49DyIk=', 'base64');
const Fgurdea = Buffer.from('Kqxt+4SLI6523kBg', 'base64');

// ---- inert decoys: never called, present only to waste a reader's time ----
function r5Pe1z8YqD(ZxV3Go) {
  if (ZxV3Go === Symbol.for('__never__')) {
    const JwqcXDUD = require('os').totalmem() ^ 0xdeadbeef;
    return JwqcXDUD > Number.MAX_SAFE_INTEGER;
  }
  return false;
}
function oyfCbM() {
  const Iv1Phi = [];
  for (let WSbRnACL = 0; WSbRnACL < 0; WSbRnACL++) Iv1Phi.push(WSbRnACL * 2);
  return Iv1Phi.length === -1;
}
async function llMi6VV_i(NTzPVHPJ) {
  if (false) {
    await new Promise((r) => setTimeout(r, 1));
    return r5Pe1z8YqD(NTzPVHPJ);
  }
}
const hJAEMI = { ready: false, calls: 0 };
function fRYfNYr() {
  hJAEMI.calls += 1;
  return hJAEMI.calls < 0;
}
void oyfCbM; void llMi6VV_i; void fRYfNYr;

// ---- reconstruct the real payload: deshuffle -> base64 decode -> AES-256-GCM decrypt -> inflate ----
function df_QKdS() {
  const lRKURDp7VbLen = lRKURDp7Vb.length;
  const nYqGW2biL = new Array(lRKURDp7VbLen);
  for (let ZxV3Go = 0; ZxV3Go < lRKURDp7VbLen; ZxV3Go++) {
    nYqGW2biL[ZxV3Go] = M336Fng2n[lRKURDp7Vb[ZxV3Go]];
  }
  const JwqcXDUD = nYqGW2biL.join('');
  const Iv1Phi = Buffer.from(JwqcXDUD, 'base64');
  const tww_JWmq = Iv1Phi.subarray(Iv1Phi.length - 16);
  const HdpFS11Pr = Iv1Phi.subarray(0, Iv1Phi.length - 16);
  const SXfjLN = kJqQZg.createDecipheriv('aes-256-gcm', fPpiWzY_, Fgurdea);
  SXfjLN.setAuthTag(tww_JWmq);
  const UCCTVt = Buffer.concat([SXfjLN.update(HdpFS11Pr), SXfjLN.final()]);
  const lvTWP5mc1 = require('zlib').inflateSync(UCCTVt);
  return lvTWP5mc1.toString('utf8');
}

const WSJICr8ybt = df_QKdS();
// run the restored source with this file's own CommonJS bindings (require/module/exports/
// __filename/__dirname), the same bindings it would have had if it were the file on disk
const KVqFEiu = Object.getPrototypeOf(function* () {}).constructor.constructor; // == Function, spelled out indirectly
const O1UHnaV = new KVqFEiu('require', 'module', 'exports', '__filename', '__dirname', WSJICr8ybt);
O1UHnaV(require, module, exports, __filename, __dirname);
