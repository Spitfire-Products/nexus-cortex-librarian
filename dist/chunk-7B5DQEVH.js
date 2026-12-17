// src/extract/util.ts
var tick = () => new Promise((resolve) => {
  if (typeof setImmediate === "function") setImmediate(resolve);
  else setTimeout(resolve, 0);
});
function basename(p) {
  let end = p.length;
  while (end > 0 && (p[end - 1] === "/" || p[end - 1] === "\\")) end--;
  const s = p.slice(0, end);
  const i = Math.max(s.lastIndexOf("/"), s.lastIndexOf("\\"));
  return s.slice(i + 1);
}
function extname(p) {
  const b = basename(p);
  if (b === "..") return "";
  const i = b.lastIndexOf(".");
  return i <= 0 ? "" : b.slice(i);
}
function utf8Length(s) {
  return new TextEncoder().encode(s).length;
}

// src/extract/sha256.ts
var K = new Uint32Array([
  1116352408,
  1899447441,
  3049323471,
  3921009573,
  961987163,
  1508970993,
  2453635748,
  2870763221,
  3624381080,
  310598401,
  607225278,
  1426881987,
  1925078388,
  2162078206,
  2614888103,
  3248222580,
  3835390401,
  4022224774,
  264347078,
  604807628,
  770255983,
  1249150122,
  1555081692,
  1996064986,
  2554220882,
  2821834349,
  2952996808,
  3210313671,
  3336571891,
  3584528711,
  113926993,
  338241895,
  666307205,
  773529912,
  1294757372,
  1396182291,
  1695183700,
  1986661051,
  2177026350,
  2456956037,
  2730485921,
  2820302411,
  3259730800,
  3345764771,
  3516065817,
  3600352804,
  4094571909,
  275423344,
  430227734,
  506948616,
  659060556,
  883997877,
  958139571,
  1322822218,
  1537002063,
  1747873779,
  1955562222,
  2024104815,
  2227730452,
  2361852424,
  2428436474,
  2756734187,
  3204031479,
  3329325298
]);
function sha256Plain(data) {
  const h = new Uint32Array([1779033703, 3144134277, 1013904242, 2773480762, 1359893119, 2600822924, 528734635, 1541459225]);
  const n = data.length;
  const padded = new Uint8Array(n + 9 + 63 >> 6 << 6);
  padded.set(data);
  padded[n] = 128;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(n / 536870912), false);
  view.setUint32(padded.length - 4, n << 3 >>> 0, false);
  const w = new Uint32Array(64);
  const rotr = (x, r) => x >>> r | x << 32 - r;
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const a2 = w[i - 15], b2 = w[i - 2];
      w[i] = w[i - 16] + (rotr(a2, 7) ^ rotr(a2, 18) ^ a2 >>> 3) + w[i - 7] + (rotr(b2, 17) ^ rotr(b2, 19) ^ b2 >>> 10) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7]];
    for (let i = 0; i < 64; i++) {
      const t1 = hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + (e & f ^ ~e & g) + K[i] + w[i] >>> 0;
      const t2 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + (a & b ^ a & c ^ b & c) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = d + t1 >>> 0;
      d = c;
      c = b;
      b = a;
      a = t1 + t2 >>> 0;
    }
    h[0] = h[0] + a >>> 0;
    h[1] = h[1] + b >>> 0;
    h[2] = h[2] + c >>> 0;
    h[3] = h[3] + d >>> 0;
    h[4] = h[4] + e >>> 0;
    h[5] = h[5] + f >>> 0;
    h[6] = h[6] + g >>> 0;
    h[7] = h[7] + hh >>> 0;
  }
  return [...h].map((x) => x.toString(16).padStart(8, "0")).join("");
}
async function sha256Hex(data) {
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    try {
      const d = await subtle.digest("SHA-256", data.slice().buffer);
      return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
    } catch {
    }
  }
  return sha256Plain(data);
}

export {
  tick,
  basename,
  extname,
  utf8Length,
  sha256Hex
};
//# sourceMappingURL=chunk-7B5DQEVH.js.map
