// Draws the app icon with pixpair itself and writes PNG icons.
import fs from "node:fs";
import { parsePxl, frameToRGBA } from "../web/pxl.js";
import { encodePNG } from "../cli/png.mjs";

const ICON = parsePxl(`
b=#16141f
y=#ffcd4a
o=#f08a3c
w=#fff6d8
p=#ff5c8a
c=#41a6f6
g=#38b764
bbbbbbbbbbbbbbbb
bbbbbbbbbbbbbbbb
bbbbbbbbbbbwwbbb
bbbbbbbbbbwyywbb
bbbbbbbbbwyyowbb
bbbbbbbbwyyowbbb
bbbbbbbwyyowbbbb
bbbbbbwyyowbbbbb
bbbbbwyyowbbbbbb
bbbbwyyowbbbbbbb
bbbwwyowbbbbbbbb
bbbwwwwbbbbbbbbb
bbpbwwbbbbbbbbbb
bppbbbbbbcbbgbbb
bbbbbbbbbbbbbbbb
bbbbbbbbbbbbbbbb
`);
function icon(size, pad, h = size) {
  const W = size;
  const out = new Uint8ClampedArray(W * h * 4);
  const src = frameToRGBA(ICON, 0);
  const inner = Math.min(W, h) - pad * 2, s = inner / 16;
  const ox = Math.floor((W - inner) / 2), oy = Math.floor((h - inner) / 2);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const sx = Math.floor((x - ox) / s), sy = Math.floor((y - oy) / s);
      let c = [22, 20, 31];
      if (sx >= 0 && sy >= 0 && sx < 16 && sy < 16) { const j = (sy * 16 + sx) * 4; c = [src[j], src[j + 1], src[j + 2]]; }
      out.set([...c, 255], i);
    }
  return encodePNG(out, W, h);
}
fs.writeFileSync("web/icons/icon-192.png", icon(192, 0));
fs.writeFileSync("web/icons/icon-512.png", icon(512, 0));
fs.writeFileSync("web/icons/maskable-512.png", icon(512, 64));
// Android launcher icons + splash screens (only if the Capacitor project exists)
const RES = "mobile/android/app/src/main/res";
if (fs.existsSync(RES)) {
  const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  for (const [d, k] of Object.entries(dens)) {
    const dir = `${RES}/mipmap-${d}`;
    fs.writeFileSync(`${dir}/ic_launcher.png`, icon(48 * k, 0));
    fs.writeFileSync(`${dir}/ic_launcher_round.png`, icon(48 * k, Math.round(6 * k)));
    fs.writeFileSync(`${dir}/ic_launcher_foreground.png`, icon(108 * k, Math.round(22 * k)));
  }
  for (const d of fs.readdirSync(RES).filter((d) => d.startsWith("drawable"))) {
    const f = `${RES}/${d}/splash.png`;
    if (!fs.existsSync(f)) continue;
    const b = fs.readFileSync(f);
    const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
    const sz = Math.round(Math.min(w, h) * 0.3);
    fs.writeFileSync(f, icon(w, Math.round((Math.min(w, h) - sz) / 2), h));
  }
  const bg = `${RES}/values/ic_launcher_background.xml`;
  fs.writeFileSync(bg, '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#16141F</color>\n</resources>\n');
  console.log("android icons ok");
}
console.log("icons ok");
