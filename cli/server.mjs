// Pixpair live server: serves the editor, stores sprites as .pxl.json files in a folder,
// gives agents an HTTP API, and pushes every change to open editors (Server-Sent Events)
// so you can watch the agent draw and fix things yourself.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { parsePxl, serializePxl, serializeText, applyOps, diffOrder, newDoc, PALETTES, OPS_HELP } from "../web/pxl.js";
import { exportPNG, previewPNG } from "./render.mjs";

const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "web");
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml" };
export const VERSION = "0.1.0";

export function safeName(n) {
  n = decodeURIComponent(String(n)).replace(/\.pxl\.json$/i, "").trim();
  if (!/^[\p{L}\p{N}_\- .]{1,64}$/u.test(n) || n.startsWith(".")) throw Object.assign(new Error("Geçersiz sprite adı (harf, rakam, - _ . boşluk)"), { status: 400 });
  return n;
}

export function startServer({ dir = "sprites", port = 4747, host = "127.0.0.1", log = console.log } = {}) {
  dir = path.resolve(dir);
  fs.mkdirSync(dir, { recursive: true });
  const file = (name) => path.join(dir, name + ".pxl.json");
  const cache = new Map(); // name -> { text, doc }
  const clients = new Set();
  let active = null; // the sprite an agent touched last

  function read(name) {
    const f = file(name);
    if (!fs.existsSync(f)) return null;
    const text = fs.readFileSync(f, "utf8");
    const c = cache.get(name);
    if (c && c.text === text) return c.doc;
    const doc = parsePxl(text);
    cache.set(name, { text, doc });
    return doc;
  }
  function list() {
    return fs.readdirSync(dir).filter((f) => f.endsWith(".pxl.json")).map((f) => {
      const name = f.slice(0, -9);
      const st = fs.statSync(path.join(dir, f));
      let w = 0, h = 0, frames = 0;
      try { const d = read(name); w = d.w; h = d.h; frames = d.frames.length; } catch {}
      return { name, w, h, frames, mtime: st.mtimeMs };
    }).sort((a, b) => b.mtime - a.mtime);
  }
  function broadcast(msg) {
    const data = `data: ${JSON.stringify(msg)}\n\n`;
    for (const res of clients) res.write(data);
  }
  function write(name, doc, { source = "agent", client = null, order = null, frame = 0 } = {}) {
    const old = cache.get(name)?.doc || null;
    const text = serializePxl(doc);
    fs.writeFileSync(file(name), text);
    cache.set(name, { text, doc });
    if (source !== "app") active = name;
    if (!order) order = diffOrder(old, doc);
    if (order.length > 40000) order = order.slice(0, 40000);
    broadcast({ type: "update", name, pxl: text, order, frame, source, client });
    broadcast({ type: "list", sprites: list(), active });
  }

  // agents may also just write .pxl.json files directly: watch the folder
  const pending = new Map();
  try {
    fs.watch(dir, (ev, f) => {
      if (!f || !f.endsWith(".pxl.json")) return;
      clearTimeout(pending.get(f));
      pending.set(f, setTimeout(() => {
        const name = f.slice(0, -9);
        try {
          if (!fs.existsSync(file(name))) { cache.delete(name); broadcast({ type: "list", sprites: list(), active }); return; }
          const text = fs.readFileSync(file(name), "utf8");
          if (cache.get(name)?.text === text) return;
          const old = cache.get(name)?.doc || null;
          const doc = parsePxl(text);
          cache.set(name, { text, doc });
          active = name;
          broadcast({ type: "update", name, pxl: serializePxl(doc), order: diffOrder(old, doc).slice(0, 40000), frame: 0, source: "file" });
          broadcast({ type: "list", sprites: list(), active });
        } catch (e) { broadcast({ type: "error", name, message: e.message }); }
      }, 60));
    });
  } catch (e) { log("! klasör izlenemiyor: " + e.message); }

  const body = (req) => new Promise((ok, bad) => {
    let s = "";
    req.setEncoding("utf8");
    req.on("data", (c) => { s += c; if (s.length > 8e6) { bad(Object.assign(new Error("çok büyük"), { status: 413 })); req.destroy(); } });
    req.on("end", () => ok(s));
  });
  const send = (res, status, data, type = "application/json; charset=utf-8") => {
    res.writeHead(status, { "content-type": type, "access-control-allow-origin": "*", "cache-control": "no-store" });
    res.end(typeof data === "string" || Buffer.isBuffer(data) ? data : JSON.stringify(data));
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    const p = url.pathname;
    try {
      if (req.method === "OPTIONS") {
        res.writeHead(204, { "access-control-allow-origin": "*", "access-control-allow-methods": "GET,PUT,POST,DELETE", "access-control-allow-headers": "content-type,x-client" });
        return res.end();
      }
      if (p === "/api/hello") return send(res, 200, { app: "pixpair", version: VERSION, dir, active });
      if (p === "/api/help") return send(res, 200, OPS_HELP + "\n", "text/plain; charset=utf-8");
      if (p === "/events") {
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive", "access-control-allow-origin": "*" });
        res.write(`data: ${JSON.stringify({ type: "list", sprites: list(), active })}\n\n`);
        clients.add(res);
        const ka = setInterval(() => res.write(": ka\n\n"), 20000);
        req.on("close", () => { clients.delete(res); clearInterval(ka); });
        return;
      }
      if (p === "/api/sprites" && req.method === "GET") return send(res, 200, { sprites: list(), active });

      const m = p.match(/^\/api\/sprites\/([^/]+)(?:\/(ops|text|preview\.png|export\.png))?$/);
      if (m) {
        const name = safeName(m[1]);
        const sub = m[2];
        if (!sub && req.method === "GET") { const d = read(name); return d ? send(res, 200, serializePxl(d)) : send(res, 404, { error: "yok: " + name }); }
        if (!sub && req.method === "PUT") {
          const doc = parsePxl(await body(req));
          write(name, doc, { source: req.headers["x-client"] ? "app" : "agent", client: req.headers["x-client"] || null });
          return send(res, 200, { ok: true, name, w: doc.w, h: doc.h, frames: doc.frames.length });
        }
        if (!sub && req.method === "DELETE") {
          if (fs.existsSync(file(name))) fs.renameSync(file(name), file(name) + ".deleted");
          cache.delete(name);
          broadcast({ type: "list", sprites: list(), active });
          return send(res, 200, { ok: true });
        }
        if (sub === "ops" && req.method === "POST") {
          const j = JSON.parse(await body(req) || "{}");
          const ops = Array.isArray(j) ? j : j.ops;
          let doc = read(name);
          if (!doc) {
            if (!ops?.length || ops[0].op !== "new") doc = newDoc(16, 16, []);
            else doc = newDoc(1, 1, []);
          }
          const r = applyOps(doc, ops, { frame: j.frame || 0 });
          write(name, r.doc, { source: "agent", order: r.order, frame: r.frame });
          return send(res, 200, { ok: true, name, w: r.doc.w, h: r.doc.h, frames: r.doc.frames.length, frame: r.frame, changed: r.order.length,
            palette: Object.fromEntries(r.doc.keys.map((k, i) => [k, r.doc.colors[i]])) });
        }
        if (sub === "text") { const d = read(name); return d ? send(res, 200, serializeText(d), "text/plain; charset=utf-8") : send(res, 404, { error: "yok: " + name }); }
        if (sub === "preview.png" || sub === "export.png") {
          const d = read(name);
          if (!d) return send(res, 404, { error: "yok: " + name });
          const frame = Math.min(+url.searchParams.get("frame") || 0, d.frames.length - 1);
          const scale = +url.searchParams.get("scale") || undefined;
          const png = sub === "preview.png"
            ? previewPNG(d, { frame, scale, grid: url.searchParams.get("grid") !== "0", rulers: url.searchParams.get("rulers") !== "0" })
            : exportPNG(d, { frame, scale: scale || 1, sheet: url.searchParams.get("sheet") === "1" });
          return send(res, 200, png, "image/png");
        }
        return send(res, 405, { error: "desteklenmiyor" });
      }

      // static editor
      if (req.method !== "GET") return send(res, 405, { error: "desteklenmiyor" });
      const rel = p === "/" ? "index.html" : decodeURIComponent(p).replace(/^\/+/, "");
      const f = path.resolve(WEB, rel);
      if (!f.startsWith(WEB + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return send(res, 404, "bulunamadı", "text/plain");
      res.writeHead(200, { "content-type": MIME[path.extname(f)] || "application/octet-stream", "cache-control": "no-cache" });
      fs.createReadStream(f).pipe(res);
    } catch (e) {
      send(res, e.status || 400, { error: e.message });
    }
  });

  return new Promise((ok, bad) => {
    server.once("error", bad);
    server.listen(port, host, () => {
      const lan = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === "IPv4" && !i.internal).map((i) => i.address);
      ok({ server, port, dir, lan, close: () => { for (const c of clients) c.end(); server.close(); } });
    });
  });
}

export { PALETTES };
