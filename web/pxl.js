// PXL format: shared by the editor (browser) and the CLI (Node).
// A sprite is a palette of single-character keys plus rows of text.
// "." is always transparent. Every frame has the same width/height.
//
// JSON form:
//   { "width":16, "height":16,
//     "palette": { "k":"#181425", "r":"#be2832" },
//     "frames": [ { "rows": ["....kk....", ...] } ] }
//   (a single top-level "rows" array is also accepted)
//
// Plain text form (handy for agents):
//   k=#181425
//   r=#be2832
//   ....kk....
//   ...krrk...
//   ---            <- separates animation frames

export const KEYS =
  "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#$%&*+=?@";
export const MAX_COLORS = KEYS.length;

export const PALETTES = {
  "PICO-8": ["#000000","#1d2b53","#7e2553","#008751","#ab5236","#5f574f","#c2c3c7","#fff1e8","#ff004d","#ffa300","#ffec27","#00e436","#29adff","#83769c","#ff77a8","#ffccaa"],
  "Sweetie 16": ["#1a1c2c","#5d275d","#b13e53","#ef7d57","#ffcd75","#a7f070","#38b764","#257179","#29366f","#3b5dc9","#41a6f6","#73eff7","#f4f4f4","#94b0c2","#566c86","#333c57"],
  "Endesga 32": ["#be4a2f","#d77643","#ead4aa","#e4a672","#b86f50","#733e39","#3e2731","#a22633","#e43b44","#f77622","#feae34","#fee761","#63c74d","#3e8948","#265c42","#193c3e","#124e89","#0099db","#2ce8f5","#ffffff","#c0cbdc","#8b9bb4","#5a6988","#3a4466","#262b44","#181425","#ff0044","#68386c","#b55088","#f6757a","#e8b796","#c28569"],
  "Game Boy": ["#0f380f","#306230","#8bac0f","#9bbc0f"],
  "1-bit": ["#000000","#ffffff"],
};

export function normHex(c) {
  c = String(c).trim().toLowerCase();
  if (!c.startsWith("#")) c = "#" + c;
  if (/^#[0-9a-f]{3}$/.test(c)) c = "#" + c.slice(1).split("").map((x) => x + x).join("");
  if (/^#[0-9a-f]{8}$/.test(c)) c = c.slice(0, 7); // drop alpha
  if (!/^#[0-9a-f]{6}$/.test(c)) throw new Error("Geçersiz renk: " + c);
  return c;
}

export function hexToRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(r, g, b) {
  return "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
}

// Internal document: pixel value 0 = transparent, v>0 = colors[v-1]
export function newDoc(w = 16, h = 16, colors = PALETTES["Sweetie 16"]) {
  return { w, h, colors: colors.slice(), keys: KEYS.slice(0, colors.length).split(""), frames: [new Uint8Array(w * h)] };
}

// keys[i] is the text character for colors[i]; kept so agent-chosen letters survive round trips
export function ensureKeys(doc) {
  if (!doc.keys) doc.keys = [];
  const used = new Set();
  for (let i = 0; i < doc.colors.length; i++) {
    let k = doc.keys[i];
    if (!k || k.length !== 1 || k === "." || used.has(k)) k = [...KEYS].find((c) => !used.has(c) && !doc.keys.slice(i + 1).includes(c));
    doc.keys[i] = k;
    used.add(k);
  }
  doc.keys.length = doc.colors.length;
  return doc;
}

function buildDoc(paletteMap, framesRows) {
  const keys = Object.keys(paletteMap);
  if (keys.length > MAX_COLORS) throw new Error("En fazla " + MAX_COLORS + " renk olabilir.");
  const colors = [];
  const docKeys = [];
  const keyToIdx = { ".": 0, " ": 0 };
  keys.forEach((k) => {
    if (k.length !== 1) throw new Error('Palet anahtarı tek karakter olmalı: "' + k + '"');
    if (k === "." || k === " ") return;
    colors.push(normHex(paletteMap[k]));
    docKeys.push(k);
    keyToIdx[k] = colors.length;
  });
  if (!framesRows.length) throw new Error("Hiç satır bulunamadı.");
  const h = Math.max(...framesRows.map((r) => r.length));
  const w = Math.max(...framesRows.flat().map((r) => r.length));
  if (!w || !h) throw new Error("Boş sprite.");
  if (w > 512 || h > 512) throw new Error("En fazla 512x512.");
  const frames = framesRows.map((rows) => {
    const px = new Uint8Array(w * h);
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        const v = keyToIdx[row[x]];
        if (v === undefined) throw new Error(`Palette olmayan karakter "${row[x]}" (satır ${y + 1})`);
        px[y * w + x] = v;
      }
    });
    return px;
  });
  return { w, h, colors, keys: docKeys, frames };
}

export function parsePxl(text) {
  text = String(text).replace(/^\uFEFF/, "");
  const t = text.trim();
  // allow ```fenced``` blocks pasted straight from a chat
  const fenced = t.match(/^```[a-z]*\n([\s\S]*?)\n```$/i);
  if (fenced) return parsePxl(fenced[1]);
  if (t.startsWith("{")) {
    const j = JSON.parse(t);
    const frames = j.frames ? j.frames.map((f) => (Array.isArray(f) ? f : f.rows)) : [j.rows];
    const doc = buildDoc(j.palette || {}, frames);
    if (j.width && j.height) return resize(doc, j.width, j.height);
    return doc;
  }
  const palette = {};
  const frames = [[]];
  for (const raw of t.split(/\r?\n/)) {
    const line = raw.replace(/\s+$/, "");
    const m = line.match(/^\s*(\S)\s*[=:]\s*(#?[0-9a-fA-F]{3,8})\s*$/);
    if (m) { palette[m[1]] = m[2]; continue; }
    if (/^\s*(---+|===+)\s*$/.test(line) || (line.trim() === "" && frames.at(-1).length)) {
      if (frames.at(-1).length) frames.push([]);
      continue;
    }
    if (line.trim() === "") continue;
    frames.at(-1).push(line);
  }
  if (!frames.at(-1).length) frames.pop();
  return buildDoc(palette, frames);
}

export function usedColorIndices(doc) {
  const used = new Set();
  for (const f of doc.frames) for (const v of f) if (v) used.add(v);
  return used;
}

export function toPxlObject(doc, { compact = false } = {}) {
  // compact: only export colors that are actually used
  let idxs = doc.colors.map((_, i) => i + 1);
  if (compact) {
    const used = usedColorIndices(doc);
    idxs = idxs.filter((i) => used.has(i));
  }
  ensureKeys(doc);
  const map = { 0: "." };
  const palette = {};
  idxs.forEach((idx) => { const k = doc.keys[idx - 1]; map[idx] = k; palette[k] = doc.colors[idx - 1]; });
  const frames = doc.frames.map((px) => {
    const rows = [];
    for (let y = 0; y < doc.h; y++) {
      let s = "";
      for (let x = 0; x < doc.w; x++) s += map[px[y * doc.w + x]] ?? ".";
      rows.push(s);
    }
    return { rows };
  });
  return { width: doc.w, height: doc.h, palette, frames };
}

export function serializePxl(doc, opts) {
  const o = toPxlObject(doc, opts);
  // one row per line keeps it readable for humans and agents
  const pal = Object.entries(o.palette).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(",\n");
  const frames = o.frames
    .map((f) => '    { "rows": [\n' + f.rows.map((r) => "      " + JSON.stringify(r)).join(",\n") + "\n    ] }")
    .join(",\n");
  return `{\n  "width": ${o.width},\n  "height": ${o.height},\n  "palette": {\n${pal}\n  },\n  "frames": [\n${frames}\n  ]\n}\n`;
}

export function serializeText(doc) {
  const o = toPxlObject(doc, { compact: true });
  const pal = Object.entries(o.palette).map(([k, v]) => `${k}=${v}`).join("\n");
  return pal + "\n" + o.frames.map((f) => f.rows.join("\n")).join("\n---\n") + "\n";
}

export function resize(doc, w, h, anchor = "tl") {
  const ox = anchor === "c" ? Math.floor((w - doc.w) / 2) : 0;
  const oy = anchor === "c" ? Math.floor((h - doc.h) / 2) : 0;
  const frames = doc.frames.map((src) => {
    const dst = new Uint8Array(w * h);
    for (let y = 0; y < doc.h; y++)
      for (let x = 0; x < doc.w; x++) {
        const nx = x + ox, ny = y + oy;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h) dst[ny * w + nx] = src[y * doc.w + x];
      }
    return dst;
  });
  return { ...doc, w, h, frames };
}

// RGBA buffer (Uint8ClampedArray / Uint8Array) for one frame
export function frameToRGBA(doc, frameIdx = 0) {
  const px = doc.frames[frameIdx];
  const out = new Uint8ClampedArray(doc.w * doc.h * 4);
  const rgb = doc.colors.map(hexToRgb);
  for (let i = 0; i < px.length; i++) {
    const v = px[i];
    if (!v) continue;
    const c = rgb[v - 1];
    if (!c) continue;
    out[i * 4] = c[0]; out[i * 4 + 1] = c[1]; out[i * 4 + 2] = c[2]; out[i * 4 + 3] = 255;
  }
  return out;
}

// Build a doc from RGBA pixels (PNG import). Detects upscaled pixel art.
export function docFromRGBA(rgba, w, h) {
  let f = 1;
  for (let s = Math.min(64, w, h); s >= 2; s--) {
    if (w % s || h % s) continue;
    let ok = true;
    outer: for (let by = 0; by < h; by += s)
      for (let bx = 0; bx < w; bx += s) {
        const i0 = (by * w + bx) * 4;
        for (let y = by; y < by + s; y++)
          for (let x = bx; x < bx + s; x++) {
            const i = (y * w + x) * 4;
            if (rgba[i] !== rgba[i0] || rgba[i + 1] !== rgba[i0 + 1] || rgba[i + 2] !== rgba[i0 + 2] || rgba[i + 3] !== rgba[i0 + 3]) { ok = false; break outer; }
          }
      }
    if (ok) { f = s; break; }
  }
  const W = w / f, H = h / f;
  if (W > 512 || H > 512) throw new Error(`Resim çok büyük (${W}x${H}). En fazla 512x512.`);
  const colors = [];
  const idx = new Map();
  const px = new Uint8Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * f * w + x * f) * 4;
      if (rgba[i + 3] < 128) continue;
      const hex = rgbToHex(rgba[i], rgba[i + 1], rgba[i + 2]);
      let v = idx.get(hex);
      if (v === undefined) {
        if (colors.length >= MAX_COLORS) throw new Error(`Resimde ${MAX_COLORS}'den fazla renk var, pixel art gibi görünmüyor.`);
        colors.push(hex);
        v = colors.length;
        idx.set(hex, v);
      }
      px[y * W + x] = v;
    }
  return { doc: ensureKeys({ w: W, h: H, colors, frames: [px] }), scale: f };
}

// ---------------- shared drawing primitives ----------------
export function linePts(x0, y0, x1, y1, cb) {
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (let guard = 0; guard < 100000; guard++) {
    cb(x0, y0);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}
export function rectPts(x0, y0, x1, y1, filled, cb) {
  const [ax, bx] = [Math.min(x0, x1), Math.max(x0, x1)];
  const [ay, by] = [Math.min(y0, y1), Math.max(y0, y1)];
  for (let y = ay; y <= by; y++)
    for (let x = ax; x <= bx; x++)
      if (filled || x === ax || x === bx || y === ay || y === by) cb(x, y);
}
export function ellipsePts(x0, y0, x1, y1, filled, cb) {
  const [ax, bx] = [Math.min(x0, x1), Math.max(x0, x1)];
  const [ay, by] = [Math.min(y0, y1), Math.max(y0, y1)];
  const cx = (ax + bx) / 2, cy = (ay + by) / 2;
  const rx = (bx - ax) / 2 + 0.5, ry = (by - ay) / 2 + 0.5;
  const inside = (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
  for (let y = ay; y <= by; y++)
    for (let x = ax; x <= bx; x++) {
      if (!inside(x, y)) continue;
      if (filled || !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1)) cb(x, y);
    }
}
export function floodFill(px, w, h, x, y, v, onSet) {
  if (x < 0 || y < 0 || x >= w || y >= h) return;
  const target = px[y * w + x];
  if (target === v) return;
  const stack = [[x, y]];
  while (stack.length) {
    const [cx, cy] = stack.pop();
    if (cx < 0 || cy < 0 || cx >= w || cy >= h || px[cy * w + cx] !== target) continue;
    px[cy * w + cx] = v;
    onSet && onSet(cy * w + cx);
    stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
  }
}

export function cloneDoc(d) {
  return { w: d.w, h: d.h, colors: d.colors.slice(), keys: (d.keys || []).slice(), frames: d.frames.map((f) => f.slice()) };
}

// ---------------- agent operations ----------------
// ops: array of objects, applied in order. Colors are palette letters ("k"), "." for transparent,
// or a hex code ("#ff0044") which is added to the palette automatically.
// Returns { doc, order } where order lists [frame, pixelIndex] in the order pixels were painted
// (the app replays them so you can watch the drawing happen).
export const OPS_HELP = `
{"op":"new","w":16,"h":16,"palette":{"k":"#181425","r":"#be2832"}}   new blank sprite
{"op":"palette","set":{"k":"#181425","s":"#94a0b0"}}                   add / change colors
{"op":"pixel","x":3,"y":4,"c":"k"}                                      one pixel
{"op":"pixels","c":"k","pts":[[1,2],[3,4]]}                             many pixels, one color
{"op":"line","x0":0,"y0":0,"x1":7,"y1":3,"c":"k"}
{"op":"rect","x":2,"y":2,"w":5,"h":4,"c":"r","fill":true}
{"op":"ellipse","x":2,"y":2,"w":9,"h":7,"c":"g","fill":false}
{"op":"fill","x":5,"y":5,"c":"g"}                                       bucket fill
{"op":"rows","x":0,"y":3,"rows":["..kk..",".krrk."]}                   paint text rows ("." clears, " " skips)
{"op":"mirror","axis":"x"}                                              copy left half onto right half (axis "y": top onto bottom)
{"op":"replace","from":"r","to":"b"}                                    swap a color everywhere in the frame
{"op":"clear"}                                                          clear the frame
{"op":"frame","i":1}                                                    select (or create) frame i for the next ops
{"op":"addframe","copy":true}                                           add a frame after the current one and select it
{"op":"resize","w":32,"h":32,"anchor":"c"}
Every op also accepts "frame": n to target a specific frame.`.trim();

export function applyOps(doc0, ops, { frame = 0 } = {}) {
  let doc = cloneDoc(doc0);
  ensureKeys(doc);
  const order = [];
  let F = Math.min(frame, doc.frames.length - 1);
  if (!Array.isArray(ops)) ops = [ops];

  const colorIdx = (c) => {
    if (c === undefined || c === null || c === "." || c === "" || c === 0) return 0;
    c = String(c);
    if (c.length === 1) {
      const i = doc.keys.indexOf(c);
      if (i < 0) throw new Error(`Palette olmayan renk "${c}". Önce {"op":"palette","set":{"${c}":"#rrggbb"}} ekle.`);
      return i + 1;
    }
    const hex = normHex(c);
    let i = doc.colors.indexOf(hex);
    if (i < 0) {
      if (doc.colors.length >= MAX_COLORS) throw new Error("Palet dolu.");
      doc.colors.push(hex); doc.keys.push(""); ensureKeys(doc);
      i = doc.colors.length - 1;
    }
    return i + 1;
  };

  ops.forEach((op, n) => {
    const where = `op #${n + 1} (${op && op.op})`;
    try {
      const f = op.frame !== undefined ? op.frame : F;
      if (op.op !== "new" && op.op !== "frame" && op.op !== "resize" && op.op !== "palette" && op.op !== "addframe" && (f < 0 || f >= doc.frames.length))
        throw new Error(`kare ${f} yok`);
      const px = doc.frames[f];
      const { w, h } = doc;
      const set = (x, y, v) => {
        x = Math.round(x); y = Math.round(y);
        if (x < 0 || y < 0 || x >= w || y >= h) return;
        const i = y * w + x;
        if (px[i] !== v) { px[i] = v; order.push([f, i]); }
      };
      const num = (k, d) => { const v = op[k] ?? d; if (typeof v !== "number" || !isFinite(v)) throw new Error(`"${k}" sayı olmalı`); return Math.round(v); };
      switch (op.op) {
        case "new": {
          const W = num("w", 16), H = num("h", W);
          if (W < 1 || H < 1 || W > 512 || H > 512) throw new Error("boyut 1-512 arası olmalı");
          doc = { w: W, h: H, colors: [], keys: [], frames: [new Uint8Array(W * H)] };
          F = 0;
          for (const [k, v] of Object.entries(op.palette || {})) { doc.colors.push(normHex(v)); doc.keys.push(k); }
          ensureKeys(doc);
          break;
        }
        case "palette":
          for (const [k, v] of Object.entries(op.set || {})) {
            if (k.length !== 1 || k === "." || k === " ") throw new Error(`palet anahtarı tek karakter olmalı: "${k}"`);
            const i = doc.keys.indexOf(k);
            if (i >= 0) doc.colors[i] = normHex(v);
            else {
              if (doc.colors.length >= MAX_COLORS) throw new Error("Palet dolu.");
              doc.colors.push(normHex(v)); doc.keys.push(k);
            }
          }
          break;
        case "pixel": set(num("x"), num("y"), colorIdx(op.c)); break;
        case "pixels": { const v = colorIdx(op.c); for (const [x, y] of op.pts || []) set(x, y, v); break; }
        case "line": { const v = colorIdx(op.c); linePts(num("x0"), num("y0"), num("x1"), num("y1"), (x, y) => set(x, y, v)); break; }
        case "rect": case "ellipse": {
          const v = colorIdx(op.c);
          const x = num("x"), y = num("y"), W = num("w"), H = num("h");
          if (W < 1 || H < 1) break;
          (op.op === "rect" ? rectPts : ellipsePts)(x, y, x + W - 1, y + H - 1, !!op.fill, (a, b) => set(a, b, v));
          break;
        }
        case "fill": floodFill(px, w, h, num("x"), num("y"), colorIdx(op.c), (i) => order.push([f, i])); break;
        case "rows": {
          const x0 = num("x", 0), y0 = num("y", 0);
          (op.rows || []).forEach((row, dy) => {
            for (let dx = 0; dx < row.length; dx++) {
              const ch = row[dx];
              if (ch === " ") continue;
              set(x0 + dx, y0 + dy, colorIdx(ch));
            }
          });
          break;
        }
        case "mirror":
          if ((op.axis || "x") === "x") { for (let y = 0; y < h; y++) for (let x = 0; x < Math.floor(w / 2); x++) set(w - 1 - x, y, px[y * w + x]); }
          else { for (let y = 0; y < Math.floor(h / 2); y++) for (let x = 0; x < w; x++) set(x, h - 1 - y, px[y * w + x]); }
          break;
        case "replace": { const a = colorIdx(op.from), b = colorIdx(op.to); for (let i = 0; i < px.length; i++) if (px[i] === a && a !== b) { px[i] = b; order.push([f, i]); } break; }
        case "clear": for (let i = 0; i < px.length; i++) if (px[i]) { px[i] = 0; order.push([f, i]); } break;
        case "frame": {
          const i = num("i");
          if (i < 0 || i > doc.frames.length) throw new Error(`kare ${i} yok (en fazla ${doc.frames.length})`);
          if (i === doc.frames.length) doc.frames.push(new Uint8Array(w * h));
          F = i;
          break;
        }
        case "addframe":
          doc.frames.splice(F + 1, 0, op.copy ? doc.frames[F].slice() : new Uint8Array(w * h));
          F++;
          break;
        case "resize": {
          const W = num("w"), H = num("h", W);
          if (W < 1 || H < 1 || W > 512 || H > 512) throw new Error("boyut 1-512 arası olmalı");
          doc = resize(doc, W, H, op.anchor === "c" ? "c" : "tl");
          break;
        }
        default: throw new Error("bilinmeyen op");
      }
    } catch (e) {
      throw new Error(`${where}: ${e.message}`);
    }
  });
  return { doc, order, frame: F };
}

// Pixels that differ between two docs of equal size (row-major), for replaying file edits
export function diffOrder(a, b) {
  const order = [];
  if (!a || a.w !== b.w || a.h !== b.h) {
    b.frames.forEach((f, fi) => f.forEach((v, i) => v && order.push([fi, i])));
    return order;
  }
  b.frames.forEach((f, fi) => {
    const o = a.frames[fi];
    for (let i = 0; i < f.length; i++) if (!o || o[i] !== f[i]) order.push([fi, i]);
  });
  return order;
}
