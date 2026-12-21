// Copies the shared editor (web/) and server (cli/) into desktop/bundle so electron-builder can pack them.
import fs from "node:fs";
fs.rmSync("bundle", { recursive: true, force: true });
fs.mkdirSync("bundle");
fs.cpSync("../web", "bundle/web", { recursive: true });
fs.cpSync("../cli", "bundle/cli", { recursive: true });
fs.writeFileSync("bundle/package.json", JSON.stringify({ type: "module" }));
console.log("bundle hazır");
