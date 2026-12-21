#!/usr/bin/env node
// pixpair CLI — for humans and AI agents.
// Talks to a running `pixpair serve` (so the editor shows drawing live);
// falls back to editing the .pxl.json files directly when no server is running.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { parsePxl, serializePxl, serializeText, applyOps, newDoc, PALETTES, OPS_HELP } from "../web/pxl.js";
import { exportPNG, previewPNG } from "./render.mjs";
import { startServer, VERSION } from "./server.mjs";
import { makeClient, roomConfig, ROOM_FILE } from "./client.mjs";
import { newRoomCode, normRoom, DEFAULT_RELAY } from "../web/relay.js";

const argv = process.argv.slice(2);
const flags = {};
const pos = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a.startsWith("--")) {
    const [k, v] = a.slice(2).split("=");
    if (v !== undefined) flags[k] = v;
    else if (argv[i + 1] && !argv[i + 1].startsWith("-")) flags[k] = argv[++i];
    else flags[k] = true;
  } else if (a === "-o") flags.out = argv[++i];
  else if (a === "-f") flags.file = argv[++i];
  else pos.push(a);
}
const cmd = pos.shift();
const DIR = path.resolve(flags.dir || process.env.PIXPAIR_DIR || "sprites");
const PORT = +(flags.port || process.env.PIXPAIR_PORT || 4747);
const BASE = flags.server || process.env.PIXPAIR_URL || `http://127.0.0.1:${PORT}`;

const die = (m) => { console.error("hata: " + m); process.exit(1); };
const client = makeClient({ dir: DIR, base: BASE });
async function readInput() {
  if (flags.file) return fs.readFileSync(flags.file, "utf8");
  if (pos.length) return pos.join(" ");
  if (!process.stdin.isTTY) { let s = ""; for await (const c of process.stdin) s += c; return s; }
  die("girdi yok");
}
const getDoc = (n) => client.get(n);
const putDoc = (n, d) => client.put(n, d);
const runOps = (n, o) => client.ops(n, o);
function palByName(n) {
  if (!n) return PALETTES["Sweetie 16"];
  const k = Object.keys(PALETTES).find((p) => p.toLowerCase().replace(/[^a-z0-9]/g, "") === String(n).toLowerCase().replace(/[^a-z0-9]/g, ""));
  if (!k) die("palet yok. Seçenekler: " + Object.keys(PALETTES).join(", "));
  return PALETTES[k];
}
function openBrowser(url) {
  const c = process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  try { spawn(c[0], c[1], { stdio: "ignore", detached: true }).unref(); } catch {}
}

const HELP = `pixpair ${VERSION} — AI agent'lar için pixel art

  pixpair serve [--lan] [--open] [--port 4747] [--dir sprites]
      Editörü ve canlı API'yi başlatır. Tarayıcıda http://localhost:4747
      --lan: telefondan aynı Wi-Fi ile bağlanmak için ağa açar

  pixpair new <ad> <genişlik> [yükseklik] [--palette "Sweetie 16"] [--empty]
  pixpair ops <ad> '<json op dizisi>'      (veya -f ops.json, veya stdin)
  pixpair set <ad> -f sprite.txt           metin/JSON ile tüm sprite'ı yaz
  pixpair show <ad>                        sprite'ı metin olarak yazdır
  pixpair preview <ad> [-o dosya.png] [--frame 0] [--scale N]
      Agent'ın bakması için büyütülmüş, ızgaralı, koordinatlı önizleme
  pixpair export <ad> [-o dosya.png] [--scale 1] [--sheet] [--frame 0]
  pixpair list
  pixpair ops-help                         tüm çizim komutları
  pixpair mcp                              MCP sunucusu (Claude Desktop, Cursor vs. için)
  pixpair cloud [KOD] [--new] [--off]      bulut odası: agent nerede çalışırsa çalışsın
                                            uygulamadan canlı izle (telefon, başka ağ)

Paletler: ${Object.keys(PALETTES).join(", ")}
`;

(async () => {
  switch (cmd) {
    case "serve": {
      const host = flags.lan ? "0.0.0.0" : (flags.host || "127.0.0.1");
      let s;
      try { s = await startServer({ dir: DIR, port: PORT, host }); }
      catch (e) { die(e.code === "EADDRINUSE" ? `${PORT} portu kullanımda (zaten açık bir pixpair olabilir). --port ile başka port seç.` : e.message); }
      const url = `http://localhost:${s.port}`;
      console.log(`\n  🎨 Pixpair çalışıyor\n\n  Bilgisayar:  ${url}`);
      if (flags.lan) s.lan.forEach((ip) => console.log(`  Telefon:     http://${ip}:${s.port}`));
      else console.log(`  Telefon için: pixpair serve --lan`);
      console.log(`  Sprite klasörü: ${s.dir}\n`);
      if (flags.open) openBrowser(url);
      break;
    }
    case "new": {
      const [name, w = "16", h] = pos;
      if (!name) die("kullanım: pixpair new <ad> <genişlik> [yükseklik]");
      const W = +w, H = +(h || w);
      const pal = flags.empty ? [] : palByName(flags.palette);
      const doc = newDoc(W, H, pal);
      await putDoc(name, doc);
      console.log(`oluşturuldu: ${name} ${W}x${H}`);
      console.log("palet: " + doc.keys.map((k, i) => `${k}=${doc.colors[i]}`).join(" "));
      break;
    }
    case "ops": case "draw": {
      const name = pos.shift();
      if (!name) die("kullanım: pixpair ops <ad> '<json>'");
      let t = (await readInput()).trim();
      const j = JSON.parse(t.startsWith("[") || t.startsWith("{") ? t : "[" + t + "]");
      const r = await runOps(name, Array.isArray(j) ? j : j.ops || [j]);
      console.log(`tamam: ${r.name} ${r.w}x${r.h}, ${r.frames} kare, ${r.changed} piksel değişti`);
      break;
    }
    case "set": {
      const name = pos.shift();
      if (!name) die("kullanım: pixpair set <ad> -f sprite.txt");
      const doc = parsePxl(await readInput());
      await putDoc(name, doc);
      console.log(`yazıldı: ${name} ${doc.w}x${doc.h}, ${doc.frames.length} kare`);
      break;
    }
    case "show": case "cat": {
      const doc = await getDoc(pos[0] || die("ad gerekli"));
      process.stdout.write(serializeText(doc));
      break;
    }
    case "preview": case "export": {
      const name = pos[0] || die("ad gerekli");
      const doc = await getDoc(name);
      const frame = +(flags.frame || 0);
      const png = cmd === "preview"
        ? previewPNG(doc, { frame, scale: flags.scale ? +flags.scale : undefined, grid: flags.grid !== "0" })
        : exportPNG(doc, { frame, scale: +(flags.scale || 1), sheet: !!flags.sheet });
      const out = flags.out || (cmd === "preview" ? path.join(DIR, ".preview", `${name}.png`) : `${name}${flags.sheet ? "_sheet" : ""}${+(flags.scale || 1) > 1 ? "_x" + flags.scale : ""}.png`);
      fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
      fs.writeFileSync(out, png);
      console.log(path.resolve(out));
      break;
    }
    case "list": case "ls": {
      const items = await client.list();
      if (!items.length) console.log("(boş)");
      items.forEach((i) => console.log(i.w ? `${i.name}  ${i.w}x${i.h}  ${i.frames} kare` : i.name));
      break;
    }
    case "mcp": {
      const { runMcp } = await import("./mcp.mjs");
      await runMcp({ dir: DIR, base: BASE });
      break;
    }
    case "cloud": {
      if (flags.off) {
        if (fs.existsSync(ROOM_FILE)) fs.unlinkSync(ROOM_FILE);
        console.log("Bulut odası kapatıldı. Çizimler artık sadece bu bilgisayarda.");
        break;
      }
      const cur = roomConfig();
      if (!DEFAULT_RELAY.url && !process.env.PIXPAIR_RELAY_URL && !cur?.url) die("Bulut sunucusu ayarlanmamış (PIXPAIR_RELAY_URL / PIXPAIR_RELAY_KEY).");
      const room = pos[0] ? normRoom(pos[0]) : cur && !flags.new ? cur.room : newRoomCode();
      fs.writeFileSync(ROOM_FILE, JSON.stringify({ room }, null, 2) + "\n");
      console.log(`\n  ☁️  Bulut odası: ${room}\n`);
      console.log("  Uygulamada: 🤖 Canlı mod → Bulut odası → bu kodu gir.");
      console.log("  Bu klasördeki pixpair komutları ve MCP artık her çizimi odaya gönderir.");
      console.log("  Kapatmak için: pixpair cloud --off\n");
      break;
    }
    case "ops-help": console.log(OPS_HELP); break;
    case "version": case "-v": console.log(VERSION); break;
    default: console.log(HELP); if (cmd && cmd !== "help") process.exit(1);
  }
})().catch((e) => die(e.message));
