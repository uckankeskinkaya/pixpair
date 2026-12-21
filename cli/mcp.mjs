// Minimal MCP server over stdio (JSON-RPC 2.0, newline-delimited), no dependencies.
// Gives agents tools to create, draw, LOOK AT (image result) and export sprites.
// If `pixpair serve` is running, every change shows up live in the editor.
import fs from "node:fs";
import path from "node:path";
import { newDoc, parsePxl, serializeText, PALETTES, OPS_HELP } from "../web/pxl.js";
import { previewPNG, exportPNG } from "./render.mjs";
import { makeClient } from "./client.mjs";
import { VERSION } from "./server.mjs";

const TOOLS = [
  {
    name: "pixel_new",
    description: "Create a new blank sprite. Returns its palette letters. Keep sprites small (16x16 or 32x32) for best results.",
    inputSchema: { type: "object", properties: {
      name: { type: "string", description: "sprite name, e.g. 'hero_idle'" },
      width: { type: "integer", minimum: 1, maximum: 512 },
      height: { type: "integer", minimum: 1, maximum: 512 },
      palette: { description: `Preset name (${Object.keys(PALETTES).join(", ")}) or an object of single-letter keys to hex colors, e.g. {"k":"#181425","r":"#be2832"}` },
    }, required: ["name", "width"] },
  },
  {
    name: "pixel_draw",
    description: "Apply drawing operations to a sprite, in order. Colors are palette letters, '.' for transparent, or a hex code (auto-added).\n" + OPS_HELP,
    inputSchema: { type: "object", properties: {
      name: { type: "string" },
      ops: { type: "array", items: { type: "object" }, description: "list of ops like {\"op\":\"rect\",\"x\":2,\"y\":2,\"w\":4,\"h\":3,\"c\":\"k\",\"fill\":true}" },
    }, required: ["name", "ops"] },
  },
  {
    name: "pixel_set",
    description: "Replace a whole sprite with text: palette lines like 'k=#181425', then one text row per pixel row ('.' = transparent). Separate animation frames with a line '---'.",
    inputSchema: { type: "object", properties: { name: { type: "string" }, text: { type: "string" } }, required: ["name", "text"] },
  },
  {
    name: "pixel_view",
    description: "LOOK at a sprite: returns an enlarged PNG with a pixel grid and x/y rulers, plus the sprite as text. Use it after drawing to check proportions, outlines and mistakes, then fix them.",
    inputSchema: { type: "object", properties: { name: { type: "string" }, frame: { type: "integer", minimum: 0 } }, required: ["name"] },
  },
  {
    name: "pixel_export",
    description: "Export a sprite as a PNG file for games (scale 1 = real size) or a horizontal sprite sheet of all frames.",
    inputSchema: { type: "object", properties: {
      name: { type: "string" }, path: { type: "string", description: "output file path (.png)" },
      scale: { type: "integer", minimum: 1, maximum: 64 }, sheet: { type: "boolean" }, frame: { type: "integer", minimum: 0 },
    }, required: ["name"] },
  },
  {
    name: "pixel_list",
    description: "List sprites in the workspace.",
    inputSchema: { type: "object", properties: {} },
  },
];

export async function runMcp({ dir, base }) {
  const client = makeClient({ dir, base });
  const out = (msg) => process.stdout.write(JSON.stringify(msg) + "\n");
  const text = (t) => ({ content: [{ type: "text", text: t }] });
  const live = async () => ((await client.server()) ? ` (canlı: ${client.base})` : "");

  async function call(name, a) {
    switch (name) {
      case "pixel_new": {
        let pal = a.palette;
        let doc;
        if (pal && typeof pal === "object") {
          doc = newDoc(a.width, a.height || a.width, []);
          await client.put(a.name, doc);
          await client.ops(a.name, [{ op: "palette", set: pal }]);
          doc = await client.get(a.name);
        } else {
          const key = pal && Object.keys(PALETTES).find((p) => p.toLowerCase().replace(/[^a-z0-9]/g, "") === String(pal).toLowerCase().replace(/[^a-z0-9]/g, ""));
          if (pal && !key) throw new Error("Bilinmeyen palet. Seçenekler: " + Object.keys(PALETTES).join(", "));
          doc = newDoc(a.width, a.height || a.width, PALETTES[key || "Sweetie 16"]);
          await client.put(a.name, doc);
        }
        return text(`Oluşturuldu ${a.name} ${doc.w}x${doc.h}${await live()}\nPalet: ${doc.keys.map((k, i) => `${k}=${doc.colors[i]}`).join(" ")}`);
      }
      case "pixel_draw": {
        const r = await client.ops(a.name, a.ops);
        return text(`Tamam: ${r.changed} piksel değişti, ${r.w}x${r.h}, ${r.frames} kare (aktif kare ${r.frame})${await live()}\nPalet: ${Object.entries(r.palette).map(([k, v]) => `${k}=${v}`).join(" ")}`);
      }
      case "pixel_set": {
        const doc = parsePxl(a.text);
        await client.put(a.name, doc);
        return text(`Yazıldı ${a.name} ${doc.w}x${doc.h}, ${doc.frames.length} kare${await live()}`);
      }
      case "pixel_view": {
        const doc = await client.get(a.name);
        const frame = Math.min(a.frame || 0, doc.frames.length - 1);
        const png = previewPNG(doc, { frame });
        const one = { ...doc, frames: [doc.frames[frame]] };
        return { content: [
          { type: "image", data: png.toString("base64"), mimeType: "image/png" },
          { type: "text", text: `${a.name} ${doc.w}x${doc.h}, kare ${frame + 1}/${doc.frames.length}\n${serializeText(one)}` },
        ] };
      }
      case "pixel_export": {
        const doc = await client.get(a.name);
        const scale = a.scale || 1;
        const p = path.resolve(a.path || `${a.name}${a.sheet ? "_sheet" : ""}${scale > 1 ? "_x" + scale : ""}.png`);
        fs.mkdirSync(path.dirname(p), { recursive: true });
        fs.writeFileSync(p, exportPNG(doc, { scale, sheet: !!a.sheet, frame: a.frame || 0 }));
        return text("Kaydedildi: " + p);
      }
      case "pixel_list": {
        const l = await client.list();
        return text(l.length ? l.map((s) => `${s.name} ${s.w}x${s.h} ${s.frames} kare`).join("\n") : "(boş)");
      }
      default: throw new Error("bilinmeyen araç " + name);
    }
  }

  let buf = "";
  let chain = Promise.resolve(); // handle requests one at a time, in order
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", async (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      chain = chain.then(() => handle(msg));
    }
  });
  async function handle(msg) {
    const { id, method, params } = msg;
    if (id === undefined) return; // notification
    try {
      if (method === "initialize")
        return out({ jsonrpc: "2.0", id, result: { protocolVersion: params?.protocolVersion || "2024-11-05", capabilities: { tools: {} },
          serverInfo: { name: "pixpair", version: VERSION },
          instructions: "Pixel art tools. Workflow: pixel_new -> pixel_draw (outline first, then fills, then shading) -> pixel_view to look -> fix with pixel_draw -> pixel_export. Use few colors and keep a dark outline. If `pixpair serve` runs, the user watches you draw live and may fix pixels too, so always pixel_view before continuing." } });
      if (method === "ping") return out({ jsonrpc: "2.0", id, result: {} });
      if (method === "tools/list") return out({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
      if (method === "tools/call") {
        try { return out({ jsonrpc: "2.0", id, result: await call(params.name, params.arguments || {}) }); }
        catch (e) { return out({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: "Hata: " + e.message }], isError: true } }); }
      }
      out({ jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found: " + method } });
    } catch (e) {
      out({ jsonrpc: "2.0", id, error: { code: -32603, message: e.message } });
    }
  }
  await new Promise((r) => process.stdin.on("end", r));
  await chain;
}
