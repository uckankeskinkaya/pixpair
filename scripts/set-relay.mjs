// Usage: node scripts/set-relay.mjs <supabase-url> <publishable-key>
import fs from "node:fs";
const [url, key] = process.argv.slice(2);
if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url || "") || !key) { console.error("kullanım: node scripts/set-relay.mjs https://xxxx.supabase.co <key>"); process.exit(1); }
const f = new URL("../web/relay.js", import.meta.url);
let s = fs.readFileSync(f, "utf8");
s = s.replace(/url: ".*?",/, `url: ${JSON.stringify(url)},`).replace(/key: ".*?",/, `key: ${JSON.stringify(key)},`);
fs.writeFileSync(f, s);
console.log("relay ayarlandı:", url);
