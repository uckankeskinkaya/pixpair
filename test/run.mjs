// Zero-dependency tests: node test/run.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { spawn } from "node:child_process";
import { parsePxl, serializePxl, serializeText, applyOps, newDoc, docFromRGBA, frameToRGBA, diffOrder } from "../web/pxl.js";
import { exportPNG, previewPNG } from "../cli/render.mjs";
import { startServer } from "../cli/server.mjs";

let n = 0, failed = 0;
async function t(name, fn) {
  try { await fn(); n++; console.log("  ✓ " + name); }
  catch (e) { failed++; console.log("  ✗ " + name + "\n    " + e.stack.split("\n").slice(0, 3).join("\n    ")); }
}
function readPNG(buf) {
  assert.deepEqual([...buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  let idat = [];
  for (let o = 8; o < buf.length;) {
    const len = buf.readUInt32BE(o), type = buf.toString("ascii", o + 4, o + 8);
    if (type === "IDAT") idat.push(buf.subarray(o + 8, o + 8 + len));
    o += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const px = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) raw.copy(px, y * w * 4, y * (w * 4 + 1) + 1, (y + 1) * (w * 4 + 1));
  return { w, h, px };
}

const HEART = `k=#1a1c2c\nr=#e43b44\n.kk.kk.\nkrrkrrk\n.krrrk.\n..krk..\n...k...`;

console.log("format");
await t("text format parses with custom letters", () => {
  const d = parsePxl(HEART);
  assert.equal(d.w, 7); assert.equal(d.h, 5);
  assert.deepEqual(d.keys, ["k", "r"]);
});
await t("JSON round trip keeps letters and pixels", () => {
  const d = parsePxl(HEART);
  const d2 = parsePxl(serializePxl(d));
  assert.equal(serializeText(d2), serializeText(d));
  assert.deepEqual(d2.keys, ["k", "r"]);
});
await t("frames split by ---", () => {
  const d = parsePxl("a=#ffffff\na.\n.a\n---\n.a\na.");
  assert.equal(d.frames.length, 2);
});
await t("chat code fences are accepted", () => {
  assert.equal(parsePxl("```\n" + HEART + "\n```").w, 7);
});
await t("unknown letter gives a clear error", () => {
  assert.throws(() => parsePxl("k=#000000\nkx"), /x/);
});

console.log("ops");
await t("ops draw shapes and record order", () => {
  const r = applyOps(newDoc(8, 8, []), [
    { op: "palette", set: { k: "#000000", g: "#00ff00" } },
    { op: "rect", x: 0, y: 0, w: 8, h: 8, c: "k" },
    { op: "fill", x: 4, y: 4, c: "g" },
    { op: "pixel", x: 1, y: 1, c: "#ff0000" },
  ]);
  const t = serializeText(r.doc).split("\n");
  assert.ok(t.includes("kkkkkkkk"));
  assert.equal(r.doc.colors.length, 3);
  assert.equal(r.order.length, 28 + 36 + 1);
});
await t("mirror copies left half", () => {
  const r = applyOps(newDoc(4, 1, ["#000000"]), [{ op: "rows", rows: ["a."] }, { op: "mirror" }]);
  assert.equal(serializeText(r.doc).trim().split("\n").pop(), "a..a");
});
await t("frames and addframe", () => {
  const r = applyOps(newDoc(2, 2, ["#000000"]), [{ op: "pixel", x: 0, y: 0, c: "a" }, { op: "addframe", copy: true }, { op: "pixel", x: 1, y: 1, c: "a" }]);
  assert.equal(r.doc.frames.length, 2);
  assert.equal(r.frame, 1);
  assert.equal(r.doc.frames[0][3], 0);
  assert.equal(r.doc.frames[1][3], 1);
});
await t("bad op fails atomically with op number", () => {
  const d = newDoc(4, 4, ["#000000"]);
  assert.throws(() => applyOps(d, [{ op: "pixel", x: 0, y: 0, c: "a" }, { op: "nope" }]), /op #2/);
  assert.equal(d.frames[0][0], 0);
});
await t("diffOrder lists changed pixels", () => {
  const a = parsePxl(HEART), b = applyOps(a, [{ op: "pixel", x: 0, y: 0, c: "r" }]).doc;
  assert.deepEqual(diffOrder(a, b), [[0, 0]]);
});

console.log("png");
await t("export PNG is valid and pixel exact", () => {
  const d = parsePxl(HEART);
  const { w, h, px } = readPNG(exportPNG(d, { scale: 3 }));
  assert.equal(w, 21); assert.equal(h, 15);
  assert.deepEqual([...px.subarray(((0 * w) + 3) * 4, ((0 * w) + 3) * 4 + 4)], [0x1a, 0x1c, 0x2c, 255]);
  assert.equal(px[3], 0); // transparent corner
});
await t("PNG import detects upscaling", () => {
  const d = parsePxl(HEART);
  const { w, h, px } = readPNG(exportPNG(d, { scale: 4 }));
  const { doc, scale } = docFromRGBA(px, w, h);
  assert.equal(scale, 4);
  assert.deepEqual([...frameToRGBA(doc)], [...frameToRGBA(d)]);
});
await t("preview PNG renders", () => {
  const { w } = readPNG(previewPNG(parsePxl(HEART)));
  assert.ok(w > 7 * 16);
});

console.log("server");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pixpair-"));
const port = 4800 + Math.floor(Math.random() * 500);
const srv = await startServer({ dir, port, log: () => {} });
const base = `http://127.0.0.1:${port}`;
await t("serves the editor", async () => {
  const r = await fetch(base + "/");
  assert.ok((await r.text()).includes("Pixpair"));
});
await t("ops over HTTP are pushed to live clients", async () => {
  const ctrl = new AbortController();
  const es = await fetch(base + "/events", { signal: ctrl.signal });
  const reader = es.body.getReader();
  const got = (async () => {
    let s = "";
    for (;;) { const { value } = await reader.read(); s += new TextDecoder().decode(value); if (s.includes('"type":"update"')) return s; }
  })();
  const r = await fetch(base + "/api/sprites/hero/ops", { method: "POST", body: JSON.stringify({ ops: [
    { op: "new", w: 4, h: 4, palette: { k: "#000000" } }, { op: "line", x0: 0, y0: 0, x1: 3, y1: 3, c: "k" }] }) });
  assert.equal((await r.json()).changed, 4);
  const s = await got;
  ctrl.abort();
  assert.ok(s.includes('"name":"hero"'));
  assert.ok(fs.existsSync(path.join(dir, "hero.pxl.json")));
});
await t("text and preview endpoints", async () => {
  assert.ok((await (await fetch(base + "/api/sprites/hero/text")).text()).includes("k..."));
  assert.equal((await fetch(base + "/api/sprites/hero/preview.png")).headers.get("content-type"), "image/png");
});
await t("rejects path tricks in names", async () => {
  const r = await fetch(base + "/api/sprites/..%2F..%2Fetc", { method: "PUT", body: HEART });
  assert.equal(r.status, 400);
});
await t("MCP: new, draw, view returns an image", async () => {
  const p = spawn(process.execPath, [path.resolve("cli/pxl.mjs"), "mcp", "--dir", dir, "--port", String(port)]);
  let out = "";
  p.stdout.on("data", (c) => (out += c));
  const msgs = [
    { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } },
    { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "pixel_new", arguments: { name: "m", width: 4, palette: { k: "#000000" } } } },
    { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "pixel_draw", arguments: { name: "m", ops: [{ op: "rect", x: 0, y: 0, w: 4, h: 4, c: "k" }] } } },
    { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "pixel_view", arguments: { name: "m" } } },
  ];
  p.stdin.end(msgs.map((m) => JSON.stringify(m)).join("\n") + "\n");
  await new Promise((r) => p.on("close", r));
  const res = out.trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(res.length, 4);
  assert.ok(!res[2].result.isError, JSON.stringify(res[2]));
  assert.equal(res[3].result.content[0].type, "image");
});
srv.close();
fs.rmSync(dir, { recursive: true, force: true });

console.log(`\n${n} geçti, ${failed} kaldı`);
process.exit(failed ? 1 : 0);
