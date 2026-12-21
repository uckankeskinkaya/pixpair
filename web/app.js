import {
  PALETTES, MAX_COLORS, newDoc, parsePxl, serializePxl, serializeText, resize,
  frameToRGBA, docFromRGBA, normHex, ensureKeys, cloneDoc,
  linePts, rectPts, ellipsePts, floodFill as flood,
} from "./pxl.js";
import { makeRelay, normRoom, DEFAULT_RELAY } from "./relay.js";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const STORE = "pixpair.autosave.v1";

// ---------------- state ----------------
const S = {
  doc: newDoc(16, 16),
  name: "sprite",
  frame: 0,
  tool: "pencil",
  color: 1,          // palette index, 0 = transparent
  brush: 1,
  filled: false,
  mirror: false,
  grid: true,
  onion: false,
  playing: false,
  fps: 8,
  zoom: 16, panX: 0, panY: 0,
  undo: [], redo: [],
  preview: null,     // Uint8Array overlay for line/rect/ellipse while dragging
};

// ---------------- canvas ----------------
const stage = $("#stage");
const cv = $("#cv");
const ctx = cv.getContext("2d");
const off = document.createElement("canvas");
const offCtx = off.getContext("2d");
let dpr = 1;

function resizeCanvas() {
  dpr = window.devicePixelRatio || 1;
  const r = stage.getBoundingClientRect();
  cv.width = Math.round(r.width * dpr);
  cv.height = Math.round(r.height * dpr);
  draw();
}

function fit() {
  S.viewTouched = false;
  const r = stage.getBoundingClientRect();
  const z = Math.max(1, Math.floor(Math.min((r.width - 24) / S.doc.w, (r.height - 24) / S.doc.h)));
  S.zoom = z;
  S.panX = Math.round((r.width - S.doc.w * z) / 2);
  S.panY = Math.round((r.height - S.doc.h * z) / 2);
  draw();
}

function blit(px, alpha = 1) {
  const { w, h } = S.doc;
  if (off.width !== w || off.height !== h) { off.width = w; off.height = h; }
  const tmp = { ...S.doc, frames: [px] };
  offCtx.putImageData(new ImageData(frameToRGBA(tmp, 0), w, h), 0, 0);
  ctx.globalAlpha = alpha;
  ctx.drawImage(off, 0, 0, w, h, S.panX * dpr, S.panY * dpr, w * S.zoom * dpr, h * S.zoom * dpr);
  ctx.globalAlpha = 1;
}

function draw() {
  const { w, h } = S.doc;
  const z = S.zoom * dpr, ox = S.panX * dpr, oy = S.panY * dpr;
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = "#0f0e16";
  ctx.fillRect(0, 0, cv.width, cv.height);
  // checkerboard: one checker cell per pixel, or 2 per pixel when zoomed in
  const cells = S.zoom >= 12 ? 2 : 1;
  const cs = z / cells;
  ctx.fillStyle = "#4a4858";
  ctx.fillRect(ox, oy, w * z, h * z);
  ctx.fillStyle = "#5c5a6c";
  for (let y = 0; y < h * cells; y++)
    for (let x = (y % 2); x < w * cells; x += 2) ctx.fillRect(ox + x * cs, oy + y * cs, Math.ceil(cs), Math.ceil(cs));

  if (S.onion && S.frame > 0 && !S.playing) blit(S.doc.frames[S.frame - 1], 0.3);
  blit(S.preview || S.doc.frames[S.frame]);

  if (S.grid && S.zoom >= 6 && !S.playing) {
    ctx.strokeStyle = "rgba(0,0,0,.28)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= w; x++) { const X = Math.round(ox + x * z) + 0.5; ctx.moveTo(X, oy); ctx.lineTo(X, oy + h * z); }
    for (let y = 0; y <= h; y++) { const Y = Math.round(oy + y * z) + 0.5; ctx.moveTo(ox, Y); ctx.lineTo(ox + w * z, Y); }
    ctx.stroke();
    // 8px guides
    if (w > 8 || h > 8) {
      ctx.strokeStyle = "rgba(255,205,74,.25)";
      ctx.beginPath();
      for (let x = 8; x < w; x += 8) { const X = Math.round(ox + x * z) + 0.5; ctx.moveTo(X, oy); ctx.lineTo(X, oy + h * z); }
      for (let y = 8; y < h; y += 8) { const Y = Math.round(oy + y * z) + 0.5; ctx.moveTo(ox, Y); ctx.lineTo(ox + w * z, Y); }
      ctx.stroke();
    }
  }
  if (S.mirror) {
    ctx.strokeStyle = "rgba(255,205,74,.8)";
    ctx.setLineDash([6 * dpr, 4 * dpr]);
    ctx.beginPath();
    const X = Math.round(ox + (w / 2) * z) + 0.5;
    ctx.moveTo(X, oy - 6 * dpr); ctx.lineTo(X, oy + h * z + 6 * dpr);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (anim && anim.cursor != null) {
    const cx = anim.cursor % w, cy = Math.floor(anim.cursor / w);
    ctx.strokeStyle = "#ffcd4a"; ctx.lineWidth = 2 * dpr;
    ctx.strokeRect(ox + cx * z, oy + cy * z, z, z);
    ctx.lineWidth = 1;
  }
  if (hover && !S.playing && ["pencil", "eraser"].includes(S.tool)) {
    ctx.strokeStyle = "rgba(255,255,255,.7)";
    const b = S.brush, o = Math.floor((b - 1) / 2);
    ctx.strokeRect(ox + (hover.x - o) * z + 0.5, oy + (hover.y - o) * z + 0.5, b * z - 1, b * z - 1);
  }
  $("#zoominfo").textContent = `${S.zoom * 100}%` + (hover ? `  ·  ${hover.x}, ${hover.y}` : "");
}

// ---------------- history ----------------
function snapshot() {
  return { ...cloneDoc(S.doc), frame: S.frame };
}
function restore(s) {
  S.doc = cloneDoc(s);
  S.frame = Math.min(s.frame, S.doc.frames.length - 1);
}
function pushUndo() {
  S.undo.push(snapshot());
  if (S.undo.length > 150) S.undo.shift();
  S.redo.length = 0;
  updateUndoBtns();
}
function undo() {
  if (!S.undo.length) return;
  S.redo.push(snapshot());
  restore(S.undo.pop());
  changed("local");
}
function redo() {
  if (!S.redo.length) return;
  S.undo.push(snapshot());
  restore(S.redo.pop());
  changed("local");
}
function updateUndoBtns() {
  $('[data-act="undo"]').disabled = !S.undo.length;
  $('[data-act="redo"]').disabled = !S.redo.length;
}

// ---------------- drawing primitives ----------------
const cur = () => S.doc.frames[S.frame];
function plot(px, x, y, v) {
  const { w, h } = S.doc;
  const b = S.brush, o = Math.floor((b - 1) / 2);
  for (let dy = 0; dy < b; dy++)
    for (let dx = 0; dx < b; dx++) {
      const X = x - o + dx, Y = y - o + dy;
      if (X >= 0 && Y >= 0 && X < w && Y < h) {
        px[Y * w + X] = v;
        if (S.mirror) px[Y * w + (w - 1 - X)] = v;
      }
    }
}
function floodFill(px, x, y, v) { flood(px, S.doc.w, S.doc.h, x, y, v); }

// ---------------- pointer input ----------------
const pointers = new Map();
let stroke = null;   // active drawing gesture
let pinch = null;
let hover = null;
let spaceDown = false;

function toPixel(e) {
  const r = cv.getBoundingClientRect();
  return { x: Math.floor((e.clientX - r.left - S.panX) / S.zoom), y: Math.floor((e.clientY - r.top - S.panY) / S.zoom) };
}
const inBounds = (p) => p.x >= 0 && p.y >= 0 && p.x < S.doc.w && p.y < S.doc.h;

function cancelStroke() {
  if (!stroke) return;
  if (stroke.before) { S.doc.frames[S.frame] = stroke.before; }
  S.preview = null;
  stroke = null;
  draw();
}

cv.addEventListener("pointerdown", (e) => {
  cv.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (S.playing) togglePlay();

  if (pointers.size === 2) { // second finger: switch to pinch, undo the stroke started by first finger
    cancelStroke();
    const [a, b] = [...pointers.values()];
    pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, zoom: S.zoom, panX: S.panX, panY: S.panY };
    return;
  }
  if (pointers.size > 2) return;

  finishAnim();
  const panning = S.tool === "hand" || spaceDown || e.button === 1 || e.button === 2;
  if (panning) { stroke = { kind: "pan", sx: e.clientX, sy: e.clientY, px: S.panX, py: S.panY }; return; }

  const p = toPixel(e);
  const v = S.tool === "eraser" ? 0 : S.color;
  if (S.tool === "picker") {
    if (inBounds(p)) selectColor(cur()[p.y * S.doc.w + p.x]);
    return;
  }
  if (S.tool === "fill") {
    if (!inBounds(p)) return;
    pushUndo();
    floodFill(cur(), p.x, p.y, S.color);
    if (S.mirror) floodFill(cur(), S.doc.w - 1 - p.x, p.y, S.color);
    changed();
    return;
  }
  stroke = { kind: S.tool, start: p, last: p, v, before: cur().slice(), moved: false };
  if (S.tool === "pencil" || S.tool === "eraser") { plot(cur(), p.x, p.y, v); draw(); }
  else updateShapePreview(p);
});

cv.addEventListener("pointermove", (e) => {
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (e.pointerType === "mouse") { const p = toPixel(e); hover = inBounds(p) ? p : null; }

  if (pinch && pointers.size >= 2) {
    const [a, b] = [...pointers.values()];
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const r = cv.getBoundingClientRect();
    const nz = clampZoom(Math.round(pinch.zoom * dist / pinch.dist));
    // keep the point under the pinch centre fixed
    const wx = (pinch.mx - r.left - pinch.panX) / pinch.zoom;
    const wy = (pinch.my - r.top - pinch.panY) / pinch.zoom;
    S.zoom = nz; S.viewTouched = true;
    S.panX = mx - r.left - wx * nz;
    S.panY = my - r.top - wy * nz;
    draw();
    return;
  }
  if (!stroke) { if (e.pointerType === "mouse") draw(); return; }
  if (stroke.kind === "pan") {
    S.viewTouched = true;
    S.panX = stroke.px + e.clientX - stroke.sx;
    S.panY = stroke.py + e.clientY - stroke.sy;
    draw();
    return;
  }
  const p = toPixel(e);
  if (p.x === stroke.last.x && p.y === stroke.last.y) return;
  stroke.moved = true;
  if (stroke.kind === "pencil" || stroke.kind === "eraser") {
    linePts(stroke.last.x, stroke.last.y, p.x, p.y, (x, y) => plot(cur(), x, y, stroke.v));
    stroke.last = p;
    draw();
  } else if (stroke.kind === "move") {
    const { w, h } = S.doc;
    const dx = p.x - stroke.start.x, dy = p.y - stroke.start.y;
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const sx = x - dx, sy = y - dy;
        if (sx >= 0 && sy >= 0 && sx < w && sy < h) out[y * w + x] = stroke.before[sy * w + sx];
      }
    S.doc.frames[S.frame] = out;
    stroke.last = p;
    draw();
  } else {
    stroke.last = p;
    updateShapePreview(p);
  }
});

function updateShapePreview(p) {
  const px = stroke.before.slice();
  const put = (x, y) => plot(px, x, y, stroke.v);
  const { start } = stroke;
  if (stroke.kind === "line") linePts(start.x, start.y, p.x, p.y, put);
  else if (stroke.kind === "rect") rectPts(start.x, start.y, p.x, p.y, S.filled, put);
  else if (stroke.kind === "ellipse") ellipsePts(start.x, start.y, p.x, p.y, S.filled, put);
  else return;
  S.preview = px;
  draw();
}

function endPointer(e) {
  pointers.delete(e.pointerId);
  if (pendingRemote && !stroke) { const p = pendingRemote; pendingRemote = null; applyRemote(...p); }
  if (pinch) { if (pointers.size < 2) pinch = null; return; }
  if (!stroke) return;
  const s = stroke;
  stroke = null;
  if (s.kind === "pan") return;
  if (S.preview) { S.doc.frames[S.frame] = S.preview; S.preview = null; }
  const after = cur();
  let diff = false;
  for (let i = 0; i < after.length; i++) if (after[i] !== s.before[i]) { diff = true; break; }
  if (!diff) { draw(); flushRemote(); return; }
  // history entry holds the state *before* the stroke
  S.undo.push({ ...snapshot(), frames: S.doc.frames.map((f, i) => (i === S.frame ? s.before.slice() : f.slice())) });
  if (S.undo.length > 150) S.undo.shift();
  S.redo.length = 0;
  changed();
  flushRemote();
}
function flushRemote() { if (pendingRemote) { const p = pendingRemote; pendingRemote = null; applyRemote(...p); } }
cv.addEventListener("pointerup", endPointer);
cv.addEventListener("pointercancel", (e) => { pointers.delete(e.pointerId); cancelStroke(); pinch = null; });
cv.addEventListener("pointerleave", () => { hover = null; draw(); });
cv.addEventListener("contextmenu", (e) => e.preventDefault());

const clampZoom = (z) => Math.max(1, Math.min(96, z));
cv.addEventListener("wheel", (e) => {
  e.preventDefault();
  S.viewTouched = true;
  if (e.ctrlKey || !e.shiftKey) {
    const r = cv.getBoundingClientRect();
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    const wx = (mx - S.panX) / S.zoom, wy = (my - S.panY) / S.zoom;
    const step = S.zoom < 4 ? 1 : Math.max(1, Math.round(S.zoom * 0.15));
    S.zoom = clampZoom(S.zoom + (e.deltaY < 0 ? step : -step));
    S.panX = mx - wx * S.zoom;
    S.panY = my - wy * S.zoom;
  } else {
    S.panX -= e.deltaY;
  }
  draw();
}, { passive: false });

// ---------------- palette ----------------
function selectColor(i) {
  S.color = i;
  if (S.tool === "eraser" || S.tool === "picker" || S.tool === "hand") setTool("pencil");
  renderPalette();
}

let lpTimer = null;
function renderPalette() {
  const box = $("#swatches");
  box.innerHTML = "";
  const mk = (i) => {
    const b = document.createElement("button");
    b.className = "sw" + (i === S.color ? " on" : "") + (i === 0 ? " clear" : "");
    if (i) b.style.background = S.doc.colors[i - 1];
    b.title = i ? S.doc.colors[i - 1] + " — uzun bas / çift tıkla: düzenle" : "Şeffaf";
    b.onclick = () => selectColor(i);
    if (i) {
      b.ondblclick = () => editColor(i);
      b.onpointerdown = () => { lpTimer = setTimeout(() => { lpTimer = null; editColor(i); }, 550); };
      b.onpointerup = b.onpointerleave = () => clearTimeout(lpTimer);
      b.oncontextmenu = (e) => { e.preventDefault(); editColor(i); };
    }
    box.appendChild(b);
  };
  mk(0);
  S.doc.colors.forEach((_, i) => mk(i + 1));
  $("#cur").style.setProperty("--c", S.color ? S.doc.colors[S.color - 1] : "transparent");
  box.querySelector(".sw.on")?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function editColor(i) {
  const c = S.doc.colors[i - 1];
  showDialog(`
    <h3>Rengi düzenle</h3>
    <div class="row"><input type="color" id="ec" value="${c}" style="height:56px;border:0;background:none;padding:0"></div>
    <label>Hex kodu<input type="text" id="ehex" value="${c}"></label>
    <p class="muted" style="margin:0">Bu rengi kullanan bütün pikseller birlikte değişir.</p>
    <div class="err" id="eerr"></div>
    <div class="row"><button class="btn" value="del">Rengi sil</button><button class="btn" value="cancel">Vazgeç</button><button class="btn primary" value="ok">Kaydet</button></div>`,
    (v, f) => {
      if (v === "ok") {
        let hex;
        try { hex = normHex($("#ehex", f).value); } catch (e) { $("#eerr", f).textContent = e.message; return false; }
        pushUndo();
        S.doc.colors[i - 1] = hex;
        changed();
      } else if (v === "del") deleteColor(i);
    },
    (f) => {
      $("#ec", f).oninput = () => { $("#ehex", f).value = $("#ec", f).value; };
      $("#ehex", f).oninput = () => { try { $("#ec", f).value = normHex($("#ehex", f).value); } catch {} };
    });
}

function deleteColor(i) {
  pushUndo();
  S.doc.colors.splice(i - 1, 1);
  S.doc.keys.splice(i - 1, 1);
  for (const f of S.doc.frames)
    for (let k = 0; k < f.length; k++) {
      if (f[k] === i) f[k] = 0;
      else if (f[k] > i) f[k]--;
    }
  if (S.color >= i) S.color = Math.max(0, S.color - 1);
  changed();
}

function addColor() {
  if (S.doc.colors.length >= MAX_COLORS) return toast(`En fazla ${MAX_COLORS} renk.`);
  const inp = $("#colorinput");
  inp.value = S.color ? S.doc.colors[S.color - 1] : "#ffffff";
  inp.onchange = () => {
    pushUndo();
    S.doc.colors.push(inp.value.toLowerCase());
    S.doc.keys.push("");
    ensureKeys(S.doc);
    S.color = S.doc.colors.length;
    changed();
  };
  inp.click();
}

function choosePalette() {
  const rows = Object.entries(PALETTES).map(([n, cs]) =>
    `<button class="palrow" value="${n}"><b>${n}</b><span class="strip">${cs.map((c) => `<i style="background:${c}"></i>`).join("")}</span></button>`).join("");
  showDialog(`<h3>Hazır paletler</h3>
    <p class="muted" style="margin:0">Renkler sırayla değiştirilir, çizimin yeni paletle yeniden boyanır (palet değişimi). Fazla renkler korunur.</p>
    ${rows}<div class="row"><button class="btn" value="cancel">Kapat</button></div>`,
    (v) => {
      if (!PALETTES[v]) return;
      pushUndo();
      const p = PALETTES[v];
      S.doc.colors = p.concat(S.doc.colors.slice(p.length));
      ensureKeys(S.doc);
      changed();
      toast(v + " yüklendi");
    });
}

// ---------------- frames ----------------
function renderFrames() {
  const box = $("#framelist");
  box.innerHTML = "";
  S.doc.frames.forEach((f, i) => {
    const b = document.createElement("button");
    b.className = "fr" + (i === S.frame ? " on" : "");
    const c = document.createElement("canvas");
    c.width = S.doc.w; c.height = S.doc.h;
    c.getContext("2d").putImageData(new ImageData(frameToRGBA(S.doc, i), S.doc.w, S.doc.h), 0, 0);
    b.appendChild(c);
    const n = document.createElement("i"); n.textContent = i + 1; b.appendChild(n);
    b.onclick = () => { if (S.playing) togglePlay(); S.frame = i; renderFrames(); draw(); };
    box.appendChild(b);
  });
  $('[data-act="delframe"]').disabled = S.doc.frames.length < 2;
  box.querySelector(".fr.on")?.scrollIntoView({ block: "nearest", inline: "nearest" });
}
function addFrame(dup) {
  pushUndo();
  const f = dup ? cur().slice() : new Uint8Array(S.doc.w * S.doc.h);
  S.doc.frames.splice(S.frame + 1, 0, f);
  S.frame++;
  changed();
}
function delFrame() {
  if (S.doc.frames.length < 2) return;
  pushUndo();
  S.doc.frames.splice(S.frame, 1);
  S.frame = Math.min(S.frame, S.doc.frames.length - 1);
  changed();
}
let playTimer = null;
function togglePlay() {
  S.playing = !S.playing;
  $("#playicon").innerHTML = S.playing ? '<path d="M7 4h4v16H7zM14 4h4v16h-4z"/>' : '<path d="M7 4v16l13-8z"/>';
  $('[data-act="play"]').classList.toggle("on", S.playing);
  clearInterval(playTimer);
  if (S.playing) {
    if (S.doc.frames.length < 2) toast("Animasyon için en az 2 kare ekle (+)");
    playTimer = setInterval(() => { S.frame = (S.frame + 1) % S.doc.frames.length; draw(); }, 1000 / S.fps);
  } else renderFrames();
  draw();
}

// ---------------- tools & toggles ----------------
function setTool(t) {
  S.tool = t;
  $$(".tool").forEach((b) => b.classList.toggle("on", b.dataset.tool === t));
  cv.style.cursor = t === "hand" ? "grab" : t === "move" ? "move" : "crosshair";
}
function syncToggles() {
  $('[data-act="grid"]').classList.toggle("on", S.grid);
  $('[data-act="mirror"]').classList.toggle("on", S.mirror);
  $('[data-act="onion"]').classList.toggle("on", S.onion);
  $('[data-act="filled"]').classList.toggle("on", S.filled);
  $("#brushlbl").textContent = S.brush;
}

// ---------------- change / autosave ----------------
let saveT = null;
function changed(full) {
  ensureKeys(S.doc);
  if (S.color > S.doc.colors.length) S.color = S.doc.colors.length;
  $("#docname").textContent = S.name;
  $("#docsize").textContent = `${S.doc.w}×${S.doc.h} · ${S.doc.frames.length} kare`;
  renderPalette();
  renderFrames();
  updateUndoBtns();
  draw();
  clearTimeout(saveT);
  saveT = setTimeout(save, 400);
  if (!full || full === "local") live.push();
}
function save() {
  try { localStorage.setItem(STORE, JSON.stringify({ name: S.name, pxl: serializePxl(S.doc), frame: S.frame, color: S.color })); } catch {}
}
function load() {
  try {
    const j = JSON.parse(localStorage.getItem(STORE));
    if (!j) return false;
    S.doc = parsePxl(j.pxl);
    S.name = j.name || "sprite";
    S.frame = Math.min(j.frame || 0, S.doc.frames.length - 1);
    S.color = j.color ?? 1;
    return true;
  } catch { return false; }
}
function setDoc(doc, name) {
  pushUndo();
  S.doc = doc;
  if (name) S.name = name;
  S.frame = 0;
  S.color = Math.min(Math.max(1, S.color), doc.colors.length);
  changed();
  fit();
}

// ---------------- dialogs ----------------
function showDialog(html, onClose, onOpen) {
  const dlg = $("#dlg"), form = $("#dlgform");
  form.innerHTML = html;
  form.onsubmit = (e) => {
    e.preventDefault();
    const v = e.submitter?.value ?? "ok";
    if (v !== "cancel" && onClose && onClose(v, form) === false) return;
    dlg.close();
  };
  onOpen && onOpen(form);
  dlg.showModal();
}
let toastT = null;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => (t.hidden = true), 2200);
}

function newDialog() {
  const sizes = [8, 16, 24, 32, 48, 64, 128];
  showDialog(`<h3>Yeni sprite</h3>
    <label>Ad<input type="text" id="nname" value="sprite"></label>
    <div class="chips" id="nchips">${sizes.map((s) => `<button type="button" class="chip${s === 16 ? " on" : ""}" data-s="${s}">${s}×${s}</button>`).join("")}</div>
    <div class="row"><label>Genişlik<input type="number" id="nw" value="16" min="1" max="512"></label><label>Yükseklik<input type="number" id="nh" value="16" min="1" max="512"></label></div>
    <label>Palet<select id="npal">${Object.keys(PALETTES).map((n) => `<option${n === "Sweetie 16" ? " selected" : ""}>${n}</option>`).join("")}</select></label>
    <div class="row"><button class="btn" value="cancel">Vazgeç</button><button class="btn primary" value="ok">Oluştur</button></div>`,
    (v, f) => {
      const w = clampInt($("#nw", f).value, 1, 512), h = clampInt($("#nh", f).value, 1, 512);
      S.undo.length = 0; S.redo.length = 0;
      live.unbind();
      setDoc(newDoc(w, h, PALETTES[$("#npal", f).value]), $("#nname", f).value.trim() || "sprite");
      S.color = 1; renderPalette();
    },
    (f) => $$(".chip", f).forEach((c) => (c.onclick = () => {
      $$(".chip", f).forEach((x) => x.classList.remove("on")); c.classList.add("on");
      $("#nw", f).value = $("#nh", f).value = c.dataset.s;
    })));
}
const clampInt = (v, a, b) => Math.max(a, Math.min(b, parseInt(v, 10) || a));

function resizeDialog() {
  showDialog(`<h3>Tuval boyutu</h3>
    <div class="row"><label>Genişlik<input type="number" id="rw" value="${S.doc.w}" min="1" max="512"></label><label>Yükseklik<input type="number" id="rh" value="${S.doc.h}" min="1" max="512"></label></div>
    <label>Hizalama<select id="ra"><option value="c">Ortala</option><option value="tl">Sol üst</option></select></label>
    <div class="row"><button class="btn" value="cancel">Vazgeç</button><button class="btn primary" value="ok">Uygula</button></div>`,
    (v, f) => {
      pushUndo();
      S.doc = resize(S.doc, clampInt($("#rw", f).value, 1, 512), clampInt($("#rh", f).value, 1, 512), $("#ra", f).value);
      changed(); fit();
    });
}

function pasteDialog() {
  showDialog(`<h3>Agent çıktısını yapıştır</h3>
    <p class="muted" style="margin:0">Agent'ın yazdığı .pxl.json'u ya da metin formatını (<code>k=#181425</code> satırları + piksel satırları) buraya yapıştır. Kod bloğu işaretleri (\`\`\`) sorun değil.</p>
    <textarea id="ptext" placeholder="k=#181425&#10;r=#be2832&#10;..kk..&#10;.krrk.&#10;..kk.."></textarea>
    <div class="err" id="perr"></div>
    <div class="row"><button class="btn" value="cancel">Vazgeç</button><button class="btn primary" value="ok">Aç</button></div>`,
    (v, f) => {
      try { setDoc(parsePxl($("#ptext", f).value), S.name); toast("Yüklendi, istediğin gibi düzelt ✏️"); }
      catch (e) { $("#perr", f).textContent = e.message; return false; }
    },
    async (f) => { try { const t = await navigator.clipboard.readText(); if (t && /[=.#]/.test(t)) $("#ptext", f).value = t; } catch {} });
}

function helpDialog() {
  showDialog(`<h3>Kısayollar</h3>
    <table class="help">
      <tr><td><kbd>B</kbd></td><td>Kalem</td></tr><tr><td><kbd>E</kbd></td><td>Silgi</td></tr>
      <tr><td><kbd>G</kbd></td><td>Doldur</td></tr><tr><td><kbd>L</kbd> <kbd>U</kbd> <kbd>O</kbd></td><td>Çizgi / Kare / Daire</td></tr>
      <tr><td><kbd>I</kbd></td><td>Renk seçici (Alt basılı tutunca da)</td></tr><tr><td><kbd>M</kbd></td><td>Taşı</td></tr>
      <tr><td><kbd>H</kbd> / <kbd>Boşluk</kbd></td><td>Kaydır (orta tuş / sağ tuş da)</td></tr>
      <tr><td><kbd>Ctrl Z</kbd> / <kbd>Ctrl Y</kbd></td><td>Geri al / Yinele</td></tr>
      <tr><td><kbd>[</kbd> <kbd>]</kbd></td><td>Fırça küçült / büyüt</td></tr>
      <tr><td><kbd>,</kbd> <kbd>.</kbd></td><td>Önceki / sonraki kare</td></tr>
      <tr><td><kbd>#</kbd> <kbd>0</kbd></td><td>Izgara / Sığdır</td></tr>
      <tr><td><kbd>1</kbd>–<kbd>9</kbd></td><td>Paletten renk seç</td></tr>
    </table>
    <p class="muted" style="margin:0">Telefonda: iki parmakla yakınlaştır ve kaydır. Renge uzun bas: düzenle.</p>
    <div class="row"><button class="btn primary" value="ok">Tamam</button></div>`);
}

// ---------------- import / export ----------------
async function openFile(file) {
  live.unbind();
  try {
    if (file.type === "image/png" || /\.png$/i.test(file.name)) {
      const bmp = await createImageBitmap(file);
      const c = document.createElement("canvas");
      c.width = bmp.width; c.height = bmp.height;
      const g = c.getContext("2d");
      g.drawImage(bmp, 0, 0);
      const { doc, scale } = docFromRGBA(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
      setDoc(doc, file.name.replace(/(_x\d+)?\.png$/i, ""));
      toast(scale > 1 ? `Büyütülmüş resim algılandı, ${scale}x küçültüldü` : "PNG açıldı");
    } else {
      setDoc(parsePxl(await file.text()), file.name.replace(/\.(pxl\.)?(json|txt)$/i, ""));
      toast("Açıldı");
    }
  } catch (e) { toast("Açılamadı: " + e.message); }
}

function frameCanvas(i, scale) {
  const c = document.createElement("canvas");
  c.width = S.doc.w * scale; c.height = S.doc.h * scale;
  const g = c.getContext("2d");
  g.imageSmoothingEnabled = false;
  off.width = S.doc.w; off.height = S.doc.h;
  offCtx.putImageData(new ImageData(frameToRGBA(S.doc, i), S.doc.w, S.doc.h), 0, 0);
  g.drawImage(off, 0, 0, c.width, c.height);
  return c;
}
function sheetCanvas(scale, cols) {
  const n = S.doc.frames.length;
  cols = Math.min(cols || n, n);
  const rows = Math.ceil(n / cols);
  const c = document.createElement("canvas");
  c.width = S.doc.w * scale * cols; c.height = S.doc.h * scale * rows;
  const g = c.getContext("2d");
  g.imageSmoothingEnabled = false;
  S.doc.frames.forEach((_, i) => g.drawImage(frameCanvas(i, scale), (i % cols) * S.doc.w * scale, Math.floor(i / cols) * S.doc.h * scale));
  return c;
}
const toBlob = (c) => new Promise((r) => c.toBlob(r, "image/png"));

async function deliver(blob, filename, share) {
  if (share && navigator.canShare) {
    const file = new File([blob], filename, { type: blob.type });
    if (navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: filename }); return; } catch (e) { if (e.name === "AbortError") return; }
    }
  }
  // Android app (Capacitor): write to the app cache, then open the system share sheet
  // so the user can save to Files, Drive, Gallery or send it anywhere.
  const Cap = window.Capacitor;
  if (Cap?.isNativePlatform?.() && Cap.Plugins?.Filesystem) {
    const buf = new Uint8Array(await blob.arrayBuffer());
    let bin = ""; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    try {
      const r = await Cap.Plugins.Filesystem.writeFile({ path: filename, data: btoa(bin), directory: "CACHE" });
      await Cap.Plugins.Share.share({ title: filename, files: [r.uri] });
    } catch (e) { if (!/cancel/i.test(e.message)) toast("Kaydedilemedi: " + e.message); }
    return;
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast("İndirildi: " + filename);
}

function exportDialog() {
  const multi = S.doc.frames.length > 1;
  const canShare = !!navigator.canShare;
  showDialog(`<h3>Dışa aktar</h3>
    <label>Dosya adı<input type="text" id="xname" value="${S.name}"></label>
    <label>Büyütme (oyun için 1x, paylaşmak için 8x-16x)</label>
    <div class="chips" id="xs">${[1, 2, 4, 8, 16, 32].map((s) => `<button type="button" class="chip${s === 1 ? " on" : ""}" data-s="${s}">${s}x</button>`).join("")}</div>
    ${multi ? `<label>Ne aktarılsın?<select id="xwhat"><option value="sheet">Sprite sheet (tüm kareler yan yana)</option><option value="frame">Sadece bu kare</option><option value="all">Her kare ayrı PNG</option></select></label>` : ""}
    <div class="row">
      <button class="btn primary" value="png">PNG kaydet</button>
      ${canShare ? `<button class="btn" value="share">Paylaş</button>` : ""}
    </div>
    <div class="row">
      <button class="btn" value="pxl">.pxl.json kaydet</button>
      <button class="btn" value="copy">Agent için kopyala</button>
    </div>
    <div class="row"><button class="btn" value="cancel">Kapat</button></div>`,
    (v, f) => {
      const name = ($("#xname", f).value.trim() || "sprite").replace(/[\\/:*?"<>|]/g, "_");
      const scale = +$(".chip.on", f).dataset.s;
      const what = $("#xwhat", f)?.value || "frame";
      const sfx = scale > 1 ? `_x${scale}` : "";
      S.name = name; save(); $("#docname").textContent = name;
      (async () => {
        if (v === "png" || v === "share") {
          if (what === "all") {
            for (let i = 0; i < S.doc.frames.length; i++) await deliver(await toBlob(frameCanvas(i, scale)), `${name}_${i + 1}${sfx}.png`, false);
          } else {
            const c = what === "sheet" ? sheetCanvas(scale) : frameCanvas(S.frame, scale);
            await deliver(await toBlob(c), `${name}${what === "sheet" ? "_sheet" : ""}${sfx}.png`, v === "share");
          }
        } else if (v === "pxl") {
          await deliver(new Blob([serializePxl(S.doc)], { type: "application/json" }), `${name}.pxl.json`, false);
        } else if (v === "copy") copyText();
      })();
    },
    (f) => $$(".chip", f).forEach((c) => (c.onclick = () => { $$(".chip", f).forEach((x) => x.classList.remove("on")); c.classList.add("on"); })));
}

async function copyText() {
  const t = serializeText(S.doc);
  try { await navigator.clipboard.writeText(t); toast("Kopyalandı! Agent'a yapıştırabilirsin 🤖"); }
  catch {
    showDialog(`<h3>Agent için metin</h3><textarea readonly>${t}</textarea><div class="row"><button class="btn primary" value="ok">Tamam</button></div>`);
  }
}

function flip(axis) {
  pushUndo();
  const { w, h } = S.doc;
  S.doc.frames = S.doc.frames.map((src) => {
    const d = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
      d[y * w + x] = axis === "x" ? src[y * w + (w - 1 - x)] : src[(h - 1 - y) * w + x];
    return d;
  });
  changed();
}


// ---------------- live link to `pixpair serve` ----------------
// Watches the agent draw (pixel-by-pixel replay) and sends your own fixes back.
const CLIENT = Math.random().toString(36).slice(2, 10);
const LIVE_KEY = "pixpair.server";
const ROOM_KEY = "pixpair.room";
let anim = null;
let pendingRemote = null;

const live = {
  base: null, es: null, relay: null, unsub: null, bound: null, follow: true, sprites: [], active: null, status: "off", pushT: null,

  async detect() {
    try { const r = localStorage.getItem(ROOM_KEY); if (r && await this.joinRoom(r, true)) return; } catch {}
    const cands = [];
    if (location.protocol.startsWith("http")) cands.push(location.origin);
    try { const s = localStorage.getItem(LIVE_KEY); if (s) cands.push(s); } catch {}
    for (const c of cands) if (await this.connect(c, true)) return;
    this.render();
  },
  async connect(base, quiet) {
    base = base.trim().replace(/\/+$/, "");
    if (!/^https?:\/\//.test(base)) base = "http://" + base;
    if (!/:\d+$/.test(base.replace(/^https?:\/\//, ""))) base += ":4747";
    try {
      const r = await fetch(base + "/api/hello", { signal: AbortSignal.timeout(2500) });
      const j = await r.json();
      if (j.app !== "pixpair") throw new Error("pixpair değil");
    } catch (e) {
      if (!quiet) toast("Bağlanılamadı: " + base);
      return false;
    }
    this.disconnect(true);
    this.base = base;
    try { localStorage.setItem(LIVE_KEY, base); } catch {}
    this.es = new EventSource(base + "/events");
    this.es.onopen = () => { this.status = "on"; this.render(); };
    this.es.onerror = () => { this.status = "retry"; this.render(); };
    this.es.onmessage = (e) => { try { this.handle(JSON.parse(e.data)); } catch (err) { console.error(err); } };
    this.status = "on";
    this.render();
    if (!quiet) toast("Canlı bağlantı kuruldu 🟢");
    return true;
  },
  // cloud room: agent anywhere (even a cloud sandbox) -> relay -> this app
  async joinRoom(code, quiet) {
    let relay;
    try {
      relay = makeRelay({ room: normRoom(code) });
      this.sprites = await relay.list();
    } catch (e) { if (!quiet) toast("Odaya bağlanılamadı: " + e.message); return false; }
    this.disconnect(true);
    this.relay = relay;
    this.base = "☁️ " + relay.room;
    try { localStorage.setItem(ROOM_KEY, relay.room); } catch {}
    this.status = "retry";
    this.unsub = relay.subscribe(
      (p) => { this.handle({ type: "update", ...p }); this.refreshList(); },
      (st) => { this.status = st; this.render(); });
    const latest = this.sprites.find((s) => s.source === "agent") || this.sprites[0];
    this.active = latest?.name || null;
    if (this.follow && latest) this.open(latest.name);
    this.render();
    if (!quiet) toast(`Bulut odasına bağlandın: ${relay.room} ☁️`);
    return true;
  },
  refreshList() {
    clearTimeout(this.listT);
    this.listT = setTimeout(async () => {
      if (!this.relay) return;
      try { this.sprites = await this.relay.list(); if ($("#dlg").open && $("#livelist")) renderLiveList(); } catch {}
    }, 800);
  },
  disconnect(silent) {
    if (this.es) this.es.close();
    if (this.unsub) this.unsub();
    if (this.relay) { try { localStorage.removeItem(ROOM_KEY); } catch {} }
    this.es = null; this.unsub = null; this.relay = null; this.base = null; this.bound = null; this.status = "off";
    this.render();
    if (!silent) toast("Canlı bağlantı kapatıldı");
  },
  handle(m) {
    if (m.type === "list") {
      this.sprites = m.sprites; this.active = m.active;
      if (!this.bound && this.follow && m.active) this.open(m.active);
      if ($("#dlg").open && $("#livelist")) renderLiveList();
      this.render();
    } else if (m.type === "update") {
      if (m.client === CLIENT) return;
      if (m.source !== "app") this.active = m.name;
      if (m.name !== this.bound) {
        if (!(this.follow && m.source !== "app")) return;
        this.bound = m.name;
      }
      applyRemote(m.name, m.pxl, m.order || [], m.frame || 0);
    } else if (m.type === "error") toast(`${m.name}: ${m.message}`);
  },
  async open(name) {
    if (!this.base) return;
    try {
      let text;
      if (this.relay) {
        const row = await this.relay.get(name);
        if (!row) throw new Error("odada yok");
        text = row.pxl;
      } else {
        const r = await fetch(`${this.base}/api/sprites/${encodeURIComponent(name)}`);
        if (!r.ok) throw new Error((await r.json()).error);
        text = await r.text();
      }
      this.bound = name;
      const doc = parsePxl(text);
      applyRemote(name, null, [], 0, doc);
      this.render();
    } catch (e) { toast("Açılamadı: " + e.message); }
  },
  async saveAs(name) {
    this.bound = name;
    S.name = name;
    await this.pushNow();
    toast(`Sunucuya kaydedildi: ${name}`);
  },
  push() {
    if (!this.base || !this.bound || anim) return;
    clearTimeout(this.pushT);
    this.pushT = setTimeout(() => this.pushNow(), this.relay ? 700 : 250);
  },
  async pushNow() {
    if (!this.base || !this.bound) return;
    try {
      if (this.relay) {
        await this.relay.put(this.bound, serializePxl(S.doc), { w: S.doc.w, h: S.doc.h, frames: S.doc.frames.length }, { source: "app", client: CLIENT });
        return;
      }
      const r = await fetch(`${this.base}/api/sprites/${encodeURIComponent(this.bound)}`, {
        method: "PUT", headers: { "content-type": "application/json", "x-client": CLIENT }, body: serializePxl(S.doc) });
      if (!r.ok) throw new Error((await r.json()).error);
    } catch (e) { toast("Sunucuya gönderilemedi: " + e.message); }
  },
  unbind() { this.bound = null; this.render(); },
  render() {
    const b = $('[data-act="live"]');
    if (!b) return;
    b.dataset.status = this.status;
    b.title = this.status === "off" ? "Canlı mod (agent'ı izle)" : `Canlı: ${this.base}${this.bound ? " · " + this.bound : ""}`;
    $("#livetag").hidden = !(this.base && this.bound);
    $("#livetag").textContent = this.follow ? "CANLI · takip" : "CANLI";
  },
};

function applyRemote(name, text, order, frame, docIn) {
  const target = docIn || parsePxl(text);
  if (stroke) { pendingRemote = [name, text, order, frame, docIn]; return; }
  finishAnim();
  pushUndo();
  const fShow = live.follow && frame < target.frames.length ? frame : Math.min(S.frame, target.frames.length - 1);
  const same = S.doc.w === target.w && S.doc.h === target.h && S.doc.frames[fShow];
  const ord = order.filter(([f]) => f === fShow).map(([, i]) => i);
  S.name = name;
  if (!same || !ord.length) {
    S.doc = target; S.frame = fShow;
    changed("remote");
    if (!same) fit();
    return;
  }
  const disp = cloneDoc(target);
  disp.frames[fShow] = S.doc.frames[fShow].slice();
  S.doc = disp; S.frame = fShow;
  changed("remote");
  const dur = Math.max(150, Math.min(2500, ord.length * 16));
  anim = { target, ord, i: 0, f: fShow, per: Math.max(1, Math.ceil(ord.length / (dur / 16))), cursor: null };
  const step = () => {
    if (!anim) return;
    for (let k = 0; k < anim.per && anim.i < anim.ord.length; k++) {
      const idx = anim.ord[anim.i++];
      S.doc.frames[anim.f][idx] = anim.target.frames[anim.f][idx];
      anim.cursor = idx;
    }
    draw();
    if (anim.i < anim.ord.length) requestAnimationFrame(step);
    else finishAnim();
  };
  requestAnimationFrame(step);
}
function finishAnim() {
  if (!anim) return;
  const a = anim;
  anim = null;
  S.doc = a.target;
  changed("remote");
}

function liveDialog() {
  const on = !!live.base;
  showDialog(`<h3>Canlı mod 🤖</h3>
    <p class="muted" style="margin:0">Bilgisayarda <code>npx pixpair serve</code> çalıştır. Agent çizdikçe burada piksel piksel görürsün, senin düzeltmelerin de agent'a gider.
    Telefondan bağlanmak için <code>--lan</code> ekle ve yazan adresi gir.</p>
    ${on ? `<p style="margin:0">Bağlı: <b>${esc(live.base)}</b></p>` : ""}
    ${DEFAULT_RELAY.url ? `<label>☁️ Bulut odası (agent bulutta ya da başka ağda çalışıyorsa)<input type="text" id="lroom" placeholder="K7P2X-M9QAB" autocapitalize="characters" value="${live.relay ? live.relay.room : ""}"></label>
    <div class="row"><button class="btn primary" value="room">Odaya katıl</button></div>
    <p class="muted" style="margin:0">Agent'a <code>pixpair cloud</code> çalıştırmasını söyle, verdiği kodu buraya yaz.</p>` : ""}
    <label>🖥️ Yerel sunucu adresi (aynı bilgisayar / Wi-Fi)<input type="text" id="lurl" value="${live.relay ? "" : live.base || (location.protocol.startsWith("http") ? location.origin : "http://192.168.1.?:4747")}" inputmode="url"></label>
    <div class="row">${on ? `<button class="btn" value="off">Bağlantıyı kes</button>` : ""}<button class="btn" value="connect">${on && !live.relay ? "Yeniden bağlan" : "Bağlan"}</button></div>
    ${on ? `<label class="check"><input type="checkbox" id="lfollow" ${live.follow ? "checked" : ""}> Agent'ı takip et (çizdiği sprite'a otomatik geç)</label>
    <label>Sunucudaki sprite'lar</label><div id="livelist"></div>
    <div class="row"><input type="text" id="lsave" placeholder="ad" value="${S.name}"><button class="btn" value="saveas">Bu çizimi sunucuya kaydet</button></div>` : ""}
    <div class="row"><button class="btn" value="cancel">Kapat</button></div>`,
    (v, f) => {
      if (v === "connect") { live.connect($("#lurl", f).value); }
      else if (v === "room") { live.joinRoom($("#lroom", f).value); }
      else if (v === "off") live.disconnect();
      else if (v === "saveas") {
        const n = $("#lsave", f).value.trim();
        if (!/^[\p{L}\p{N}_\- .]{1,64}$/u.test(n)) { toast("Geçersiz ad"); return false; }
        live.saveAs(n);
      }
    },
    (f) => {
      const fo = $("#lfollow", f);
      if (fo) fo.onchange = () => { live.follow = fo.checked; live.render(); };
      renderLiveList();
    });
}
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
function renderLiveList() {
  const box = $("#livelist");
  if (!box) return;
  box.innerHTML = live.sprites.length ? "" : '<p class="muted" style="margin:0">Henüz sprite yok. Agent çizmeye başlayınca burada görünür.</p>';
  for (const sp of live.sprites) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "palrow" + (sp.name === live.bound ? " on" : "");
    b.innerHTML = `<b></b><span class="muted" style="margin:0">${sp.w}×${sp.h} · ${sp.frames} kare${sp.name === live.active ? " · 🤖 son" : ""}</span>`;
    b.querySelector("b").textContent = sp.name;
    b.onclick = () => { live.open(sp.name); $("#dlg").close(); };
    box.appendChild(b);
  }
}

// ---------------- actions ----------------
const menu = $("#menu");
const actions = {
  menu: () => (menu.hidden = false),
  undo, redo,
  grid: () => { S.grid = !S.grid; syncToggles(); draw(); },
  mirror: () => { S.mirror = !S.mirror; syncToggles(); draw(); toast(S.mirror ? "Ayna açık: sol-sağ simetrik çizer" : "Ayna kapalı"); },
  onion: () => { S.onion = !S.onion; syncToggles(); draw(); },
  filled: () => { S.filled = !S.filled; syncToggles(); },
  brush: () => { S.brush = S.brush >= 4 ? 1 : S.brush + 1; syncToggles(); },
  fit, export: exportDialog,
  addcolor: addColor, palettes: choosePalette,
  play: togglePlay, addframe: () => addFrame(false), dupframe: () => addFrame(true), delframe: delFrame,
  new: newDialog, open: () => $("#fileinput").click(), paste: pasteDialog, copytext: copyText,
  resize: resizeDialog, flipx: () => flip("x"), flipy: () => flip("y"),
  clear: () => { pushUndo(); S.doc.frames[S.frame] = new Uint8Array(S.doc.w * S.doc.h); changed(); },
  help: helpDialog,
  live: liveDialog,
};
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (b && actions[b.dataset.act]) {
    if (b.closest("#menu")) menu.hidden = true;
    actions[b.dataset.act]();
  }
  const t = e.target.closest("[data-tool]");
  if (t) setTool(t.dataset.tool);
});
menu.addEventListener("click", (e) => { if (e.target === menu) menu.hidden = true; });
$("#fileinput").onchange = (e) => { const f = e.target.files[0]; if (f) openFile(f); e.target.value = ""; };

// drag & drop (PC)
stage.addEventListener("dragover", (e) => e.preventDefault());
stage.addEventListener("drop", (e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) openFile(f); });
// paste PNG or text with Ctrl+V
document.addEventListener("paste", (e) => {
  if ($("#dlg").open) return;
  const item = [...(e.clipboardData?.items || [])].find((i) => i.type === "image/png");
  if (item) { openFile(new File([item.getAsFile()], "yapistirilan.png", { type: "image/png" })); return; }
  const t = e.clipboardData?.getData("text");
  if (t) { try { setDoc(parsePxl(t), S.name); toast("Yapıştırıldı"); } catch {} }
});

// keyboard
const keyTools = { b: "pencil", p: "pencil", e: "eraser", g: "fill", l: "line", u: "rect", r: "rect", o: "ellipse", i: "picker", m: "move", h: "hand" };
let altPrev = null;
document.addEventListener("keydown", (e) => {
  if ($("#dlg").open || /input|textarea|select/i.test(e.target.tagName)) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if ((e.ctrlKey || e.metaKey) && k === "y") { e.preventDefault(); redo(); return; }
  if ((e.ctrlKey || e.metaKey) && k === "s") { e.preventDefault(); exportDialog(); return; }
  if (e.ctrlKey || e.metaKey) return;
  if (k === " ") { spaceDown = true; cv.style.cursor = "grab"; e.preventDefault(); return; }
  if (e.key === "Alt" && !altPrev) { altPrev = S.tool; setTool("picker"); e.preventDefault(); return; }
  if (keyTools[k]) return setTool(keyTools[k]);
  if (k === "#" ) return actions.grid();
  if (k === "0") return fit();
  if (k === "[") { S.brush = Math.max(1, S.brush - 1); return syncToggles(); }
  if (k === "]") { S.brush = Math.min(4, S.brush + 1); return syncToggles(); }
  if (k === "," && S.frame > 0) { S.frame--; renderFrames(); return draw(); }
  if (k === "." && S.frame < S.doc.frames.length - 1) { S.frame++; renderFrames(); return draw(); }
  if (/^[1-9]$/.test(k) && +k <= S.doc.colors.length) return selectColor(+k);
  if (k === "+" || k === "=") { S.zoom = clampZoom(S.zoom + 2); return draw(); }
  if (k === "-") { S.zoom = clampZoom(S.zoom - 2); return draw(); }
});
document.addEventListener("keyup", (e) => {
  if (e.key === " ") { spaceDown = false; setTool(S.tool); }
  if (e.key === "Alt" && altPrev) { setTool(altPrev); altPrev = null; }
});

// ---------------- boot ----------------
window.addEventListener("resize", () => { resizeCanvas(); });
new ResizeObserver(() => { resizeCanvas(); if (!S.viewTouched) fit(); }).observe(stage);
if (!load()) S.name = "sprite";
setTool("pencil");
syncToggles();
changed();
resizeCanvas();
fit();

live.detect();

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

// handy for testing & for agents driving the app in a browser
window.pixpair = {
  load: (text) => setDoc(parsePxl(text)),
  text: () => serializeText(S.doc),
  json: () => serializePxl(S.doc),
  state: S,
};
