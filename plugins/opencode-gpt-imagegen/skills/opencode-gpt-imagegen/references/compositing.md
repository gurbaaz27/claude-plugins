# Compositing: the local half of the job

Generation is rarely the whole task. The model draws; something local then puts
type on it, knocks out a background, or cuts a sheet into pieces. These are the
recipes agents otherwise reinvent on every run — all deterministic, all free,
all exact.

Contents:
- [Text on an image: the card pattern](#text-on-an-image-the-card-pattern)
- [Knocking out a background](#knocking-out-a-background)
- [Recolouring a flat mark](#recolouring-a-flat-mark)
- [Normalising white](#normalising-white)
- [Cutting a contact sheet](#cutting-a-contact-sheet)

## Text on an image: the card pattern

Never ask the model for the headline. Generate text-free artwork, then compose
type in HTML and screenshot it. The string is then exactly right by
construction, the font is yours, and re-wording costs nothing because no second
generation is involved.

Two things make the artwork cooperate, and both belong in the image spec:

1. State in **Asset type** that type will be overlaid later, so the model knows
   it is drawing a layer rather than a finished card.
2. Reserve the space in **Composition**: "the left half held as uncluttered
   negative space for an overlaid headline". Artwork that already has a quiet
   region beats a scrim bolted on afterwards.

```html
<!doctype html>
<meta charset="utf-8">
<style>
  @font-face { font-family: Inter; src: url(data:font/woff2;base64,...) }
  * { box-sizing: border-box; margin: 0 }
  body { width: 1536px; height: 864px; position: relative; overflow: hidden;
         font-family: Inter, -apple-system, sans-serif; background: #0B1220 }
  .art { position: absolute; inset: 0; width: 100%; height: 100%;
         object-fit: cover }
  /* Keeps type legible over whatever the model drew, without flattening it. */
  .scrim { position: absolute; inset: 0;
           background: linear-gradient(90deg, #0B1220 34%, rgba(11,18,32,0) 68%) }
  .copy { position: absolute; left: 96px; top: 50%; translate: 0 -50%;
          width: 760px; color: #fff }
  h1 { font-size: 104px; line-height: 1.04; letter-spacing: -2px; font-weight: 800 }
  .accent { color: #FF4D5E }
</style>
<img class="art" src="art.png">
<div class="scrim"></div>
<div class="copy">
  <h1>Why Your Tests Are <span class="accent">Lying</span> To You</h1>
</div>
```

```bash
/Applications/"Google Chrome.app"/Contents/MacOS/"Google Chrome" \
  --headless --disable-gpu --hide-scrollbars \
  --force-device-scale-factor=1 --window-size=1536,864 \
  --run-all-compositor-stages-before-draw --virtual-time-budget=2000 \
  --screenshot=og.png "file://$PWD/card.html"
```

Gotchas worth knowing before you hit them:

- `--window-size` must match the card's CSS pixel size, and
  `--force-device-scale-factor=1` keeps the screenshot at exactly that size.
  For a 2× asset, set the factor to 2 and downscale afterwards.
- `--default-background-color=0` is **rejected** — Chrome wants a hex RGBA
  value there. Just give `body` a background instead.
- `CVDisplayLinkCreateWithCGDisplay` noise on stderr under macOS headless is
  harmless.
- Inline or base64 the font. A webfont that has not loaded when the screenshot
  fires silently falls back, and you will not notice until someone else does.
- Keep `art.png` beside the card and re-screenshot to re-word. Recomposition is
  free; regeneration is not.

## Knocking out a background

The model's "pure white" is not pure — it sits around 253–255 with noise — so
a plain white threshold leaves a halo. Derive alpha from *non-whiteness*
instead, which keeps the original antialiasing at every edge:

```bash
magick logo.png -separate -evaluate-sequence Min -negate \
  -level 2%,98% alpha-mask.png
magick logo.png alpha-mask.png -alpha Off \
  -compose CopyOpacity -composite -define png:color-type=6 out.png
```

`-evaluate-sequence Min` takes the darkest channel per pixel, so any ink colour
survives; `-negate` turns dark ink into high alpha; `-level` clips background
noise to 0 and the mark's core to fully opaque.

Verify rather than assume — a white matte looks identical until it is on a dark
header:

```bash
magick out.png -background "#0B1220" -flatten preview-on-dark.png
```

## Recolouring a flat mark

Same mask, painted through a flat colour. Exact hex, one colour, geometry
untouched:

```bash
magick -size 1024x1024 xc:"#00AF9B" alpha-mask.png -alpha Off \
  -compose CopyOpacity -composite -define png:color-type=6 logo-teal.png
```

Prove the geometry survived — this should print `0`:

```bash
magick logo.png -separate -evaluate-sequence Min -negate -threshold 50% a.png
magick logo-teal.png -alpha extract -threshold 50% b.png
magick compare -metric AE a.png b.png null:
```

## Normalising white

To composite artwork onto a white card with `mix-blend-mode: multiply`, the
artwork's ground must be genuinely `#FFFFFF` or it shows as a grey box. The
level varies per image, so measure it: in flat illustration the ground is by far
the most common bright value, so take the mode of the bright pixels and scale so
it clips to white, leaving the linework alone.

```bash
magick art.png -channel RGB -level 0%,98% art-white.png   # quick version
```

## Cutting a contact sheet

When a set was drawn as one image (see SKILL.md, "Making a set"):

```bash
magick sheet.png -crop 3x1@ +repage tile-%d.png
SKILL_DIR/scripts/normalize-set.py \
  --out-dir icons --size 1024 --ink "#000000" tile-0.png tile-1.png tile-2.png
```

`SKILL_DIR` is this skill's own directory — SKILL.md spells out the full
path to `scripts/`, so copy it from there.

Cutting alone leaves each glyph at whatever size it was drawn and off-centre in
its tile, so the normalise pass still earns its place — it trims to ink, applies
one shared scale, and recentres.
