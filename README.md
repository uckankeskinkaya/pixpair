<p align="center"><img src="web/icons/icon-192.png" width="96" alt="Pixpair"></p>

<h1 align="center">Pixpair</h1>
<p align="center"><b>AI agent'lar kodla pixel art çizer, sen canlı izler ve düzeltirsin. Bedava, yerel, açık kaynak.</b></p>
<p align="center">Claude Code · Cursor · Claude Desktop · herhangi bir MCP veya terminal kullanan agent</p>

<p align="center"><img src="docs/demo.gif" width="720" alt="Agent iksir şişesini katman katman çizerken uygulamada canlı görünüyor"></p>

---

- 🤖 **Agent kodla çizer:** Basit komutlar (`rect`, `line`, `fill`, `mirror`...) ya da metin satırları kullanıyor. Resim modeli yok, API anahtarı yok.
- 👀 **Agent kendine bakar:** Izgaralı ve koordinatlı büyük bir önizleme görüyor, hatasını kendisi düzeltiyor.
- 📺 **Sen canlı izlersin:** Uygulamayı yan pencerede açıyorsun, agent'ın koyduğu her piksel ekranında beliriyor.
- ✏️ **Sen de düzeltirsin, token harcamadan:** Tam bir pixel art editörü. Senin düzeltmelerin agent'a geri gidiyor.
- 🎮 **Oyuna hazır çıktı:** Gerçek boyutta PNG, sprite sheet, animasyon kareleri.
- 📱 **Her yerde:** Android APK, Windows uygulaması, ya da tarayıcı (PWA olarak kurulabilir).

## Hızlı başlangıç

```bash
npx pixpair serve --open        # editörü ve canlı sunucuyu açar: http://localhost:4747
```

Sonra agent'ına söyle: *"Pixpair ile 16x16 bir iksir şişesi çiz"*. Agent çizerken uygulamada izle.

> Henüz npm'de değilse repoyu klonla: `git clone … && cd pixpair && node cli/pxl.mjs serve --open`

### Agent'ı bağla

**Claude Code / Cursor (terminal):** Bu repo içinde çalışıyorsan agent `AGENTS.md`'yi ve `.claude/skills/pixel-art` skill'ini kendisi bulur.

**MCP (Claude Desktop, Cursor, Claude Code):**

```json
{
  "mcpServers": {
    "pixpair": { "command": "npx", "args": ["-y", "pixpair", "mcp"] }
  }
}
```

Claude Code için tek satır: `claude mcp add pixpair -- npx -y pixpair mcp`

MCP araçları: `pixel_new`, `pixel_draw`, `pixel_set`, `pixel_view` (agent'a resmi gösterir), `pixel_export`, `pixel_list`.

### ☁️ Bulut odası: her yerden izle

Agent bulutta çalışıyorsa (claude.ai/code, Codespaces...) ya da sen başka bir ağdaysan:

```bash
npx pixpair cloud        # oda kodu verir, ör. K7P2X-M9QAB
```

Uygulamada 🤖 **Canlı mod → Bulut odası**'na kodu yaz. Agent'ın çizdiği her şey telefonuna canlı gelir, senin düzeltmelerin agent'a geri gider.
Oda kodu şifre gibidir: kodu bilen odayı görebilir. Kendi sunucunu kurmak istersen `supabase/relay.sql`'i kendi Supabase projende çalıştır,
`PIXPAIR_RELAY_URL` ve `PIXPAIR_RELAY_KEY` değişkenlerini ayarla.

### Telefondan izle (aynı Wi-Fi)

```bash
npx pixpair serve --lan
```

Telefon ve bilgisayar aynı Wi-Fi'da olsun. Android uygulamasında 🤖 **Canlı mod**'a ekranda yazan `http://192.168.x.x:4747` adresini gir. Tarayıcıdan da açabilirsin.

## Uygulamalar

[Releases](../../releases) sayfasından:

| Platform | Dosya |
|---|---|
| Android | `Pixpair-android.apk` (kurarken "bilinmeyen kaynaklar" iznini aç) |
| Windows | `Pixpair-Setup-x.y.z.exe` veya kurulum gerektirmeyen `Pixpair-x.y.z-portable.exe` |
| Tarayıcı / PWA | `npx pixpair serve`, sonra Chrome'da "Uygulamayı yükle" |

Masaüstü uygulaması kendi canlı sunucusunu içinde çalıştırır. Sprite'lar `Belgeler/Pixpair/sprites` klasöründe durur.
**Görünüm → Yan panel** (`Ctrl+Shift+D`) seçeneği pencereyi ekranın sağına yaslar ve üstte tutar. Solda agent, sağda canlı tuval.

## Editör

Kalem, silgi, doldurma, çizgi, kare, daire, renk seçici, taşıma, ayna simetrisi, 1-4 piksel fırça, sınırsız geri alma, animasyon kareleri, soğan zarı, oynatma ve hazır paletler (PICO-8, Sweetie 16, Endesga 32, Game Boy, 1-bit).
PNG açarken büyütülmüş pixel art'ı otomatik küçültür. Telefonda iki parmakla yakınlaştırırsın, renge uzun basarak düzenlersin.
PC'de klavye kısayolları var, menüde **Kısayollar ve yardım** altında görebilirsin.

**Agent ile alışveriş:**
- **Menü → Agent çıktısını yapıştır:** Sohbette agent'ın yazdığı sprite metnini yapıştırırsın.
- **Agent için kopyala:** Çizimini metin olarak kopyalarsın, agent'a "bunu düzelt" diye verirsin.

## CLI

```
pixpair serve [--lan] [--open]        editör + canlı API
pixpair new <ad> <boyut> [--empty]    yeni sprite
pixpair ops <ad> '<json ops>'         çiz
pixpair set <ad> -f sprite.txt        tüm sprite'ı metinle yaz
pixpair show <ad>                     metin olarak göster
pixpair preview <ad>                  agent için büyük, ızgaralı PNG
pixpair export <ad> --scale 1 [--sheet] -o out.png
pixpair mcp                           MCP sunucusu
pixpair cloud [KOD] [--off]            bulut odası (her yerden canlı izleme)
```

## Format (`.pxl.json` / metin)

```
k=#181425
g=#38b764
....kkkk....
..kkggggkk..
---              ← sonraki animasyon karesi
```

Bir karakter bir renk, `.` şeffaf. Bu kadar. Agent'lar da insanlar da rahatça okuyup yazar.

## Geliştirme

```bash
npm test                         # sıfır bağımlılık, 18 test
node cli/pxl.mjs serve --open    # web/ klasörü derleme gerektirmez
cd desktop && npm i && npm start # Electron
cd mobile && npm i && npx cap sync android && npx cap open android   # Android Studio
```

`v*` etiketi atınca GitHub Actions APK ve Windows `.exe` dosyalarını derleyip Release'e ekler.

---

**English:** Pixpair lets AI coding agents draw pixel art with code (CLI or MCP), look at an annotated preview to fix their own mistakes, and lets you watch every pixel appear live in a cross-platform editor (Android, Windows, web) where you can fix things yourself without spending tokens. Exports game-ready PNGs and sprite sheets. Free, local, MIT.

MIT lisansı.
