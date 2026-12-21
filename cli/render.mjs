// Turn a PXL doc into PNG bytes: clean exports for games, and an annotated preview for agents
// (big pixels, grid, checkerboard for transparency, x/y rulers so the agent can locate pixels).
import { frameToRGBA } from "../web/pxl.js";
import { encodePNG } from "./png.mjs";

export function exportPNG(doc, { frame = 0, scale = 1, sheet = false } = {}) {
  const frames = sheet ? doc.frames.map((_, i) => i) : [frame];
  const W = doc.w * scale * frames.length, H = doc.h * scale;
  const out = new Uint8Array(W * H * 4);
  frames.forEach((fi, n) => {
    const src = frameToRGBA(doc, fi);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < doc.w * scale; x++) {
        const s = (Math.floor(y / scale) * doc.w + Math.floor(x / scale)) * 4;
        const d = (y * W + n * doc.w * scale + x) * 4;
        out[d] = src[s]; out[d + 1] = src[s + 1]; out[d + 2] = src[s + 2]; out[d + 3] = src[s + 3];
      }
  });
  return encodePNG(out, W, H);
}

// 3x5 digit font
const DIGITS = ["111101101101111", "010110010010111", "111001111100111", "111001111001111", "101101111001001",
  "111100111001111", "111100111101111", "111001001001001", "111101111101111", "111101111001111"];

export function previewPNG(doc, { frame = 0, scale, grid = true, rulers = true } = {}) {
  if (!scale) scale = Math.max(4, Math.min(32, Math.floor(640 / Math.max(doc.w, doc.h))));
  const fontS = Math.max(1, Math.min(3, Math.floor(scale / 5)));
  const M = rulers ? fontS * 5 * 2 + 8 : 0; // margin for labels
  const W = doc.w * scale + M, H = doc.h * scale + M;
  const out = new Uint8Array(W * H * 4);
  const put = (x, y, r, g, b) => { if (x < 0 || y < 0 || x >= W || y >= H) return; const i = (y * W + x) * 4; out[i] = r; out[i + 1] = g; out[i + 2] = b; out[i + 3] = 255; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) put(x, y, 22, 20, 31);
  const src = frameToRGBA(doc, frame);
  for (let y = 0; y < doc.h * scale; y++)
    for (let x = 0; x < doc.w * scale; x++) {
      const px = Math.floor(x / scale), py = Math.floor(y / scale);
      const s = (py * doc.w + px) * 4;
      let r, g, b;
      if (src[s + 3]) { r = src[s]; g = src[s + 1]; b = src[s + 2]; }
      else { const c = (Math.floor(x / Math.max(2, scale / 2)) + Math.floor(y / Math.max(2, scale / 2))) % 2 ? 92 : 74; r = g = c; b = c + 12; }
      if (grid && scale >= 4) {
        const edge = x % scale === 0 || y % scale === 0;
        const major = (x % (scale * 8) === 0) || (y % (scale * 8) === 0);
        if (major && (x % (scale * 8) === 0 || y % (scale * 8) === 0) && edge) { r = (r + 255) >> 1; g = (g + 205) >> 1; b = (b + 74) >> 1; }
        else if (edge) { r = r * 0.7 | 0; g = g * 0.7 | 0; b = b * 0.7 | 0; }
      }
      put(M + x, M + y, r, g, b);
    }
  if (rulers) {
    const text = (str, x, y) => {
      for (const ch of String(str)) {
        const d = DIGITS[+ch];
        for (let i = 0; i < 15; i++) if (d[i] === "1")
          for (let a = 0; a < fontS; a++) for (let b = 0; b < fontS; b++) put(x + (i % 3) * fontS + a, y + Math.floor(i / 3) * fontS + b, 200, 196, 220);
        x += 4 * fontS;
      }
    };
    const step = scale >= 16 ? 1 : scale >= 8 ? 2 : 4;
    for (let i = 0; i < Math.max(doc.w, doc.h); i += step) {
      const lw = String(i).length * 4 * fontS - fontS;
      if (i < doc.w) text(i, M + i * scale + Math.floor((scale - lw) / 2), 3 + (String(i).length > 1 && step === 1 && scale < 20 && i % 2 ? fontS * 6 : 0));
      if (i < doc.h) text(i, M - lw - 4, M + i * scale + Math.floor((scale - 5 * fontS) / 2));
    }
  }
  return encodePNG(out, W, H);
}
