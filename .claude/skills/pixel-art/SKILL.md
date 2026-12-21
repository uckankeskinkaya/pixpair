---
name: pixel-art
description: Draw pixel art sprites (characters, items, tiles, icons, animations) with code using Pixpair, look at the result, fix it, and export PNG or sprite sheets for games. Use when the user asks for a sprite, pixel art, game asset, tile or icon in pixel style.
---

# Pixel art with Pixpair

Read `AGENTS.md` at the repo root for the format, all ops and the drawing rules. The short loop:

1. If the user wants to watch:
   - Agent on the user's own computer: run `npx pixpair serve --open` in the background; the app opens beside you.
   - Agent in a cloud sandbox, or user on a phone elsewhere: run `npx pixpair cloud` and give the user the room code
     (app: 🤖 Live mode → Cloud room). Everything you draw then appears live in their app.
2. `pixel_new` (or `npx pixpair new <name> <size> --empty`), then set a small palette.
3. Draw in passes with `pixel_draw` / `npx pixpair ops`: silhouette + outline, base colors, shading, highlights.
4. After each pass, LOOK: `pixel_view`, or `npx pixpair preview <name>` and open the PNG it prints.
   Write down what is wrong (proportions, stray pixels, jaggies, unreadable face) and fix it with small ops.
5. When it looks right, export: `npx pixpair export <name> --scale 1 -o <game assets path>`.
   Also give the user an enlarged copy (`--scale 8`) to look at.

Keep token use low: prefer ops over rewriting whole sprites, and read `show` (text) instead of the PNG
when you only need to check exact pixels.
