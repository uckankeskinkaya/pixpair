// Read/write sprites through a running `pixpair serve` (live) or straight from the folder.
import fs from "node:fs";
import path from "node:path";
import { parsePxl, serializePxl, applyOps, newDoc } from "../web/pxl.js";
import { safeName } from "./server.mjs";
import { makeRelay, DEFAULT_RELAY } from "../web/relay.js";

export const ROOM_FILE = ".pixpair-room";
// Room comes from PIXPAIR_ROOM or a .pixpair-room file (written by `pixpair cloud`) in the cwd.
export function roomConfig(cwd = process.cwd()) {
  let room = process.env.PIXPAIR_ROOM || null;
  let url = process.env.PIXPAIR_RELAY_URL || DEFAULT_RELAY.url;
  let key = process.env.PIXPAIR_RELAY_KEY || DEFAULT_RELAY.key;
  const f = path.join(cwd, ROOM_FILE);
  if (!room && fs.existsSync(f)) {
    try { const j = JSON.parse(fs.readFileSync(f, "utf8")); room = j.room; url = j.url || url; key = j.key || key; } catch {}
  }
  return room ? { room, url, key } : null;
}

export function makeClient({ dir = "sprites", base = "http://127.0.0.1:4747", cloud = roomConfig() } = {}) {
  dir = path.resolve(dir);
  if (cloud) return makeCloudClient({ dir, ...cloud });
  const fileOf = (n) => path.join(dir, safeName(n) + ".pxl.json");
  let alive = null, checked = 0;

  async function server() {
    if (Date.now() - checked < 3000) return alive;
    checked = Date.now();
    try {
      const r = await fetch(base + "/api/hello", { signal: AbortSignal.timeout(600) });
      alive = r.ok && (await r.json()).app === "pixpair" ? base : null;
    } catch { alive = null; }
    return alive;
  }
  async function api(method, p, body) {
    const r = await fetch(base + p, { method, body, headers: { "content-type": "application/json" } });
    const t = await r.text();
    if (!r.ok) { let m = t; try { m = JSON.parse(t).error; } catch {} throw new Error(m); }
    return t;
  }
  const enc = encodeURIComponent;

  return {
    dir, base, server,
    async get(name) {
      if (await server()) return parsePxl(await api("GET", `/api/sprites/${enc(safeName(name))}`));
      const f = fileOf(name);
      if (!fs.existsSync(f)) throw new Error(`"${name}" yok. Önce oluştur (new).`);
      return parsePxl(fs.readFileSync(f, "utf8"));
    },
    async put(name, doc) {
      if (await server()) return void (await api("PUT", `/api/sprites/${enc(safeName(name))}`, serializePxl(doc)));
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(fileOf(name), serializePxl(doc));
    },
    async ops(name, ops) {
      if (await server()) return JSON.parse(await api("POST", `/api/sprites/${enc(safeName(name))}/ops`, JSON.stringify({ ops })));
      const f = fileOf(name);
      const doc = fs.existsSync(f) ? parsePxl(fs.readFileSync(f, "utf8")) : newDoc(16, 16, []);
      const r = applyOps(doc, ops);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(f, serializePxl(r.doc));
      return { ok: true, name, w: r.doc.w, h: r.doc.h, frames: r.doc.frames.length, frame: r.frame, changed: r.order.length,
        palette: Object.fromEntries(r.doc.keys.map((k, i) => [k, r.doc.colors[i]])) };
    },
    async list() {
      if (await server()) return JSON.parse(await api("GET", "/api/sprites")).sprites;
      if (!fs.existsSync(dir)) return [];
      return fs.readdirSync(dir).filter((f) => f.endsWith(".pxl.json")).map((f) => {
        const name = f.slice(0, -9);
        try { const d = parsePxl(fs.readFileSync(path.join(dir, f), "utf8")); return { name, w: d.w, h: d.h, frames: d.frames.length }; }
        catch { return { name }; }
      });
    },
  };
}

// Cloud room: sprites live in the relay (so the app can watch from anywhere); a copy is kept
// in the local folder so preview/export keep working.
function makeCloudClient({ dir, room, url, key }) {
  const relay = makeRelay({ room, url, key });
  const local = (n) => path.join(dir, safeName(n) + ".pxl.json");
  const mirror = (n, text) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(local(n), text); };
  const meta = (d) => ({ w: d.w, h: d.h, frames: d.frames.length });
  async function load(name) {
    const row = await relay.get(safeName(name));
    if (!row) return null;
    mirror(name, row.pxl);
    return parsePxl(row.pxl);
  }
  return {
    dir, base: `bulut odası ${relay.room}`, room: relay.room,
    server: async () => `bulut odası ${relay.room}`,
    async get(name) {
      const d = await load(name);
      if (!d) throw new Error(`"${name}" bu odada yok. Önce oluştur (new).`);
      return d;
    },
    async put(name, doc) {
      const text = serializePxl(doc);
      mirror(name, text);
      await relay.put(safeName(name), text, meta(doc), { source: "agent" });
    },
    async ops(name, ops) {
      // always start from the latest cloud state: it includes the user's own fixes
      const doc = (await load(name)) || newDoc(16, 16, []);
      const r = applyOps(doc, ops);
      const text = serializePxl(r.doc);
      mirror(name, text);
      await relay.put(safeName(name), text, meta(r.doc), { source: "agent", order: r.order, frame: r.frame });
      return { ok: true, name, w: r.doc.w, h: r.doc.h, frames: r.doc.frames.length, frame: r.frame, changed: r.order.length,
        palette: Object.fromEntries(r.doc.keys.map((k, i) => [k, r.doc.colors[i]])) };
    },
    async list() { return relay.list(); },
  };
}
