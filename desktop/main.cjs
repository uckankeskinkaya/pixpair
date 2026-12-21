// Pixpair desktop: runs the live server inside the app (or joins one that is already running,
// e.g. started by an agent with `npx pixpair serve`) and shows the editor.
const { app, BrowserWindow, Menu, shell, screen, dialog } = require("electron");
const path = require("node:path");
const os = require("node:os");
const { pathToFileURL } = require("node:url");

const PORT = 4747;
let win = null;
let serverInfo = null;
let docked = false;

async function ensureServer() {
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}/api/hello`, { signal: AbortSignal.timeout(800) });
    if (r.ok && (await r.json()).app === "pixpair") return { external: true };
  } catch {}
  const { startServer } = await import(pathToFileURL(path.join(__dirname, "bundle", "cli", "server.mjs")).href);
  const dir = path.join(app.getPath("documents"), "Pixpair", "sprites");
  serverInfo = await startServer({ dir, port: PORT, host: "0.0.0.0" });
  return serverInfo;
}

function dockRight() {
  const wa = screen.getDisplayMatching(win.getBounds()).workArea;
  const w = Math.max(420, Math.round(wa.width / 3));
  win.setBounds({ x: wa.x + wa.width - w, y: wa.y, width: w, height: wa.height });
  win.setAlwaysOnTop(true, "floating");
  docked = true;
  buildMenu();
}
function undock() {
  win.setAlwaysOnTop(false);
  win.setSize(1280, 820);
  win.center();
  docked = false;
  buildMenu();
}

function buildMenu() {
  const lan = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === "IPv4" && !i.internal).map((i) => i.address);
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: "Pixpair", submenu: [
      { label: "Sprite klasörünü aç", enabled: !!serverInfo, click: () => shell.openPath(serverInfo.dir) },
      { label: "Telefondan bağlan…", click: () => dialog.showMessageBox(win, { type: "info", title: "Telefondan bağlan",
        message: "Telefon ve bilgisayar aynı Wi-Fi'da olsun. Android uygulamasında Canlı mod'a şu adresi yaz:",
        detail: (lan.length ? lan.map((ip) => `http://${ip}:${PORT}`).join("\n") : "Ağ adresi bulunamadı") + (serverInfo ? "" : "\n\n(Sunucu harici bir pixpair serve ile çalışıyor; telefon için onu --lan ile başlat.)") }) },
      { type: "separator" },
      { role: "quit", label: "Çıkış" },
    ] },
    { label: "Görünüm", submenu: [
      { label: "Yan panel: sağa yasla ve üstte tut", type: "checkbox", checked: docked, accelerator: "CmdOrCtrl+Shift+D", click: () => (docked ? undock() : dockRight()) },
      { label: "Her zaman üstte", type: "checkbox", checked: win?.isAlwaysOnTop() || false, click: (m) => win.setAlwaysOnTop(m.checked, "floating") },
      { type: "separator" },
      { role: "reload", label: "Yenile" },
      { role: "togglefullscreen", label: "Tam ekran" },
      { role: "toggleDevTools", label: "Geliştirici araçları" },
    ] },
  ]));
}

app.whenReady().then(async () => {
  let s;
  try { s = await ensureServer(); }
  catch (e) { dialog.showErrorBox("Pixpair", "Sunucu başlatılamadı: " + e.message); }
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 380, minHeight: 500, backgroundColor: "#16141f", title: "Pixpair",
    icon: path.join(__dirname, "bundle", "web", "icons", "icon-512.png"),
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: "deny" }; });
  buildMenu();
  if (s) win.loadURL(`http://127.0.0.1:${PORT}/`);
  else win.loadFile(path.join(__dirname, "bundle", "web", "index.html"));
  if (process.argv.includes("--dock")) win.once("ready-to-show", dockRight);
});
app.on("window-all-closed", () => { serverInfo?.close(); app.quit(); });
