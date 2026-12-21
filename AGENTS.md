# Pixpair: instructions for AI agents

You can draw pixel art with code here. The user may be watching you draw **live** in the Pixpair app
and may fix pixels by hand while you work, so always look at the current state before you continue.

## Tools

Prefer the MCP tools if they are connected (`pixel_new`, `pixel_draw`, `pixel_set`, `pixel_view`, `pixel_export`).
Otherwise use the CLI (`npx pixpair …`, or `node cli/pxl.mjs …` inside this repo):

```bash
npx pixpair new slime 16 --empty                                  # blank 16x16, no colors yet
npx pixpair ops slime '[{"op":"palette","set":{"k":"#181425","g":"#38b764"}}]'
npx pixpair ops slime '[{"op":"ellipse","x":1,"y":5,"w":14,"h":10,"c":"k","fill":true}]'
npx pixpair preview slime            # prints the path of an enlarged PNG with grid + x/y rulers: OPEN IT AND LOOK
npx pixpair show slime               # the sprite as text (cheap to read)
npx pixpair export slime --scale 1 -o assets/slime.png             # real size for games
npx pixpair export walk --sheet -o assets/walk_sheet.png           # all frames side by side
npx pixpair ops-help                 # every drawing op
```

If `npx pixpair serve` is running, the CLI and MCP send changes to it and the app shows them live.
Without a server they edit `sprites/<name>.pxl.json` directly.

**Running in a cloud sandbox, or the user is on another network/phone?** Use a cloud room:

```bash
npx pixpair cloud          # prints a room code like K7P2X-M9QAB and saves it to .pixpair-room
```

Give the code to the user: in the app, 🤖 Live mode → Cloud room → enter the code. From then on every
CLI/MCP command run in this folder goes through the room, the user watches live, and their fixes come back
to you (always re-read with `show`/`pixel_view` before continuing). `npx pixpair cloud --off` stops it.

## The format

```
k=#181425        <- palette: one character = one color
g=#38b764
.....kkkk.....   <- one text row per pixel row, "." is transparent
...kkggggkk...
---              <- starts the next animation frame
```

You may write a whole sprite this way (`pixel_set`, or `pixpair set name -f file.txt`).
For edits, use ops: they cost far fewer tokens than rewriting the sprite.

## Ops (cheapest way to draw)

| op | example |
|---|---|
| palette | `{"op":"palette","set":{"k":"#181425"}}` |
| pixel / pixels | `{"op":"pixels","c":"k","pts":[[1,2],[3,4]]}` |
| line | `{"op":"line","x0":0,"y0":0,"x1":7,"y1":3,"c":"k"}` |
| rect / ellipse | `{"op":"rect","x":2,"y":2,"w":5,"h":4,"c":"r","fill":true}` |
| fill | `{"op":"fill","x":5,"y":5,"c":"g"}` (bucket) |
| rows | `{"op":"rows","x":0,"y":3,"rows":["..kk..",".krrk."]}` (`.` clears, space skips) |
| mirror | `{"op":"mirror","axis":"x"}` (copies the left half onto the right half) |
| replace | `{"op":"replace","from":"r","to":"b"}` |
| frames | `{"op":"addframe","copy":true}`, `{"op":"frame","i":0}`, or `"frame":n` on any op |
| clear / resize | `{"op":"clear"}`, `{"op":"resize","w":32,"h":32,"anchor":"c"}` |

Colors: a palette letter, `.` for transparent, or a hex code (added to the palette automatically).
A batch is atomic: if one op is wrong, nothing is changed and the error names the op.

## How to draw well

1. **Plan first.** Decide size (16x16 or 32x32 for characters and items, 16x16 for tiles), the silhouette,
   and a palette of 4 to 12 colors: a dark outline color, and for each material a base, a shadow and a highlight.
2. **Silhouette and outline first**, then flat base colors, then shading, then highlights and details.
3. **Symmetric things** (front-facing characters, potions, shields): draw the left half, then `mirror`.
4. **One light direction** (top-left is the convention): highlights on top-left edges, shadows bottom-right.
5. **Clean lines:** no doubled pixels at corners of an outline ("jaggies"); curves step evenly (3-2-1, not 3-1-2).
6. **Readability beats detail** at small sizes. Big eyes, clear shapes, strong contrast against the background.
7. **Avoid pillow shading** (shading that just follows the outline inward) and avoid too many colors.
8. **Look after every step:** `pixel_view` / `pixpair preview`, compare with what you planned, and fix.
   The rulers on the preview show x (top) and y (left) coordinates.
9. **Respect the user's fixes.** If pixels changed that you did not draw, the user edited them: keep them.
10. **Animations:** draw frame 0, `addframe` with `copy:true`, then change only what moves.
    Idle: 2 to 4 frames; walk: 4 to 6 frames. Export with `--sheet`.
11. **Game export:** `--scale 1` (the engine scales; use nearest-neighbor / "Point" filtering).
