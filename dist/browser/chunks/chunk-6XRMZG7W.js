// src/extract/imageInfo.ts
var DISPLAYABLE_IMAGE_TYPES = /* @__PURE__ */ new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/bmp", "image/svg+xml"]);
var eq = (b, at, s) => {
  if (b.length < at + s.length) return false;
  for (let i = 0; i < s.length; i++) if (b[at + i] !== s.charCodeAt(i)) return false;
  return true;
};
var u16le = (b, o) => b[o] | b[o + 1] << 8;
var u16be = (b, o) => b[o] << 8 | b[o + 1];
var u32be = (b, o) => (b[o] << 24 | b[o + 1] << 16 | b[o + 2] << 8 | b[o + 3]) >>> 0;
var i32le = (b, o) => b[o] | b[o + 1] << 8 | b[o + 2] << 16 | b[o + 3] << 24 | 0;
var size = (width, height) => width > 0 && height > 0 && width < 1e6 && height < 1e6 ? { width, height } : {};
function sniffImage(b) {
  if (b.length >= 24 && b[0] === 137 && eq(b, 1, "PNG") && eq(b, 12, "IHDR")) return { mediaType: "image/png", ...size(u32be(b, 16), u32be(b, 20)) };
  if (b.length >= 3 && b[0] === 255 && b[1] === 216 && b[2] === 255) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 255) {
        i++;
        continue;
      }
      const m = b[i + 1];
      if (m === 255) {
        i++;
        continue;
      }
      if (m === 216 || m === 1 || m >= 208 && m <= 215) {
        i += 2;
        continue;
      }
      if (m === 217 || m === 218) break;
      const len = u16be(b, i + 2);
      if (m >= 192 && m <= 207 && m !== 196 && m !== 200 && m !== 204) return { mediaType: "image/jpeg", ...size(u16be(b, i + 7), u16be(b, i + 5)) };
      i += 2 + Math.max(2, len);
    }
    return { mediaType: "image/jpeg" };
  }
  if (b.length >= 10 && (eq(b, 0, "GIF87a") || eq(b, 0, "GIF89a"))) return { mediaType: "image/gif", ...size(u16le(b, 6), u16le(b, 8)) };
  if (b.length >= 16 && eq(b, 0, "RIFF") && eq(b, 8, "WEBP")) {
    if (eq(b, 12, "VP8X") && b.length >= 30) return { mediaType: "image/webp", ...size(1 + (b[24] | b[25] << 8 | b[26] << 16), 1 + (b[27] | b[28] << 8 | b[29] << 16)) };
    if (eq(b, 12, "VP8L") && b.length >= 25 && b[20] === 47) {
      const v = (b[21] | b[22] << 8 | b[23] << 16 | b[24] << 24) >>> 0;
      return { mediaType: "image/webp", ...size(1 + (v & 16383), 1 + (v >>> 14 & 16383)) };
    }
    if (eq(b, 12, "VP8 ") && b.length >= 30 && b[23] === 157 && b[24] === 1 && b[25] === 42) return { mediaType: "image/webp", ...size(u16le(b, 26) & 16383, u16le(b, 28) & 16383) };
    return { mediaType: "image/webp" };
  }
  if (b.length >= 26 && b[0] === 66 && b[1] === 77) return { mediaType: "image/bmp", ...size(Math.abs(i32le(b, 18)), Math.abs(i32le(b, 22))) };
  const head = new TextDecoder("utf-8").decode(b.subarray(0, 512)).replace(/^\uFEFF/, "");
  if (/<svg[\s>]/i.test(head)) return { mediaType: "image/svg+xml" };
  return {};
}

export {
  DISPLAYABLE_IMAGE_TYPES,
  sniffImage
};
