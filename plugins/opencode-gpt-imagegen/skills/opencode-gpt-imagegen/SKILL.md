---
name: opencode-gpt-imagegen
description: Generate or edit images with OpenAI's GPT Image 2.6 models (Flare and Sunburst) through an OpenCode Go subscription, with no OpenAI API key or paid ChatGPT plan. Use this skill whenever the user wants a picture made or changed — illustrations, icons, logos, cover art, OpenGraph cards, hero images, diagrams-as-art, app assets, placeholder or seed imagery, product shots, avatars, textures, backgrounds — and also whenever a coding task needs an image file that does not exist yet, even if the user never says "generate an image". Also use it to recolour, restyle, extend, clean up or combine images the user already has. Triggers on "generate/make/draw/create an image", "I need an icon/illustration/cover/asset", "make me a logo", "edit this image", "change the background", "gpt-image", "image model", "opencode image", or any request whose deliverable is a .png/.jpg/.webp that must be drawn rather than coded.
---

# GPT Image 2.6 via OpenCode Go

OpenCode Go resells OpenAI models, so a Go subscription can draw with GPT Image
2.6 without an OpenAI API key. The catch is that Go exposes no
`/v1/images/generations` route — that path 404s. It exposes `/v1/responses`, and
passes OpenAI's hosted `image_generation` tool straight through. So an image is
produced by forcing one tool call on a cheap text model, and **every image
parameter lives on the tool, not on the request**.

`scripts/opencode-image.ts` encapsulates that. Call the script; don't hand-roll
the HTTP request, and don't reach for the OpenAI SDK — it would talk to
`api.openai.com`, which needs a key the user doesn't have.

## Generate an image

```bash
bun run ${CLAUDE_PLUGIN_ROOT}/skills/opencode-gpt-imagegen/scripts/opencode-image.ts \
  --prompt "A flat minimal vector illustration of a balance scale. Thick black strokes, solid fills, one teal accent, pure white background, roughly 15% margin on every side. Absolutely no text, letters or numbers." \
  --out assets/scale.png \
  --size 1024x1024
```

It writes the file and prints `✓ path  1024x1024  744 KB  (gpt-image-2.6-flare)`.
Add `--json` when you want to parse the result instead of read it.

## Edit an existing image

```bash
bun run ${CLAUDE_PLUGIN_ROOT}/skills/opencode-gpt-imagegen/scripts/opencode-image.ts \
  --prompt "Recolour the body to warm gold. Keep the composition, strokes and background exactly as they are." \
  --edit assets/scale.png --out assets/scale-gold.png --size 1024x1024
```

`--edit` is repeatable, which is how you compose from several references
("put the logo from the second image onto the mug in the first").

**Pin `--size` on every edit.** Without it the model chooses its own output
dimensions and will quietly hand back, say, 1254×1254 for a 1024×1024 input —
which breaks any layout that assumed the size was preserved.

## When *not* to reach for the image model

A generative edit redraws the image. If the task is a deterministic pixel
operation, that redraw is pure loss, and ImageMagick or sharp does the job
exactly, instantly and for free. Measured on a flat-colour logo asked to become
teal on transparency:

| | ImageMagick | GPT Image edit |
|---|---|---|
| Colours in the mark | **1** (`#00AF9B`, exact) | 543, centred on the wrong hue |
| Silhouette drift | **0 px** | ~5,100 px |
| File size | 42 KB | 784 KB |

So keep these away from the model:

- recolouring a flat-colour mark, or any exact-hex colour requirement
- knocking out a uniform background to transparency
- crop, resize, rotate, format conversion, compression
- compositing layers you already have
- anything where "pixel-for-pixel identical except X" is the brief

Reach for the model when something must be **drawn or re-imagined**: changing
what is depicted, extending a scene, restyling, adding or removing objects,
turning a photo into an illustration.

The background-knockout recipe is in `references/compositing.md`, along with the
OpenGraph card pattern — both are things agents otherwise rewrite from scratch
every time.

## Making a set

Icons for a toolbar, covers for a series, spot illustrations through a page —
anything that must read as siblings.

**A shared style spec is not enough, and believing it is will cost you.**
Measured stroke-width spread across three icons generated from one identical
spec, varying only the subject line: **1.4×–1.8×**. The model does not hold an
absolute stroke weight across separate calls, and restating the target in pixels
barely moves it. They come back as three good drawings that are obviously not a
set.

Write the shared spec anyway — it gets subject, palette and framing consistent,
which matters. Then impose the geometry deterministically:

```bash
${CLAUDE_PLUGIN_ROOT}/skills/opencode-gpt-imagegen/scripts/normalize-set.py \
  --out-dir icons --size 1024 --margin 0.12 --ink "#000000" \
  raw/search.png raw/settings.png raw/bookmark.png
```

It scales every glyph to one live-area span, grows or shrinks strokes to a
shared weight on a signed distance field so edges stay antialiased, and
recentres each on a transparent canvas. On the real mismatched set above it took
1.42× down to **1.02×**. `--dry-run` measures without writing; omit `--stroke`
and it targets the median, which moves every glyph the least.

A second approach, if you would rather the model do the work: draw all the
glyphs in **one** contact-sheet image, then cut it up. One image forces one
stroke weight and one optical scale. Measured 1.14× — better than independent
calls, not as tight as normalising, and it costs one generation instead of N.
Worth it when the glyphs should share a visual rhythm the model can see.

## Choosing the model and the dials

`--model flare` (the default) is the fast one; `--model sunburst` is the
detailed one. Start with flare and only escalate when you can point at what's
wrong, because sunburst at high quality costs noticeably more time.

| Flag | Values | What it actually changes |
|---|---|---|
| `--quality` | `auto` `low` `medium` `high` `xhigh` `max` | How much *rendering* detail — texture, small lettering, fine edges |
| `--complexity` | `none` `low` `medium` `high` `xhigh` `max` | How much the model *plans* before rendering — layout, label placement, relationships between objects |
| `--size` | `auto`, `1024x1024`, `1536x1024`, `1024x1536`, or custom | Both dimensions must divide by 16; aspect ratio between 1:3 and 3:1 |
| `--background` | `auto` `opaque` `transparent` | `transparent` yields RGBA and requires png or webp |
| `--format` | `png` `jpeg` `webp` | Inferred from the `--out` extension if omitted |
| `--compression` | 0–100 | jpeg and webp only |

Quality and complexity are genuinely independent, and that distinction is the
most useful thing to know here. A diagram whose labels land in the wrong place
needs more **complexity**; a diagram whose labels are correctly placed but
fuzzy needs more **quality**. Changing both at once tells you nothing about
which one mattered, so when you are iterating, move one.

`--complexity` accepts a wider range than OpenAI's public docs describe (they
list only low/medium/high) — `none` and `max` are accepted by the live
endpoint. `none` is worth trying for a trivially simple subject where planning
is wasted latency.

Two defaults worth keeping: for a fast draft, `--quality low --complexity low`
returns in a few seconds and is enough to judge composition. For anything
shipping, leave both unset and let the model pick.

## Writing the prompt

Prompt quality dominates every flag on this page. A bare noun phrase gets you a
generic stock-art result; a structured spec gets you something usable.

**Read `references/prompting.md` before writing a prompt for anything that
matters** — a logo, a cover card, an icon set, anything with a house style to
match. It holds the spec template, the constraints that actually bind (text,
margins, palette, background), and worked examples. Skip it only for a
throwaway or when the user already dictated the prompt verbatim.

Two rules are worth stating here, because they are the common failures.

**Image models garble small text.** If the deliverable needs words on it — a
title, a label, a wordmark — generate the artwork text-free and compose the
typography afterwards in HTML/SVG/CSS. Asking the model for lettering produces
plausible-looking gibberish that is worse than no lettering at all.
`references/compositing.md` has the card pattern and the exact headless-Chrome
invocation.

**Default to restraint.** Left to itself the model reaches for drama: glossy 3D
renders, volumetric glow, lens flare, dramatic rim lighting, floating debris,
photorealistic texture on things that should be flat. It reads as generic
AI output and ages badly. Unless the person asked for something photographic or
cinematic, say flat, minimal, geometric, and cap the palette — two or three
colours, one accent. A restrained image that states the idea plainly beats a
spectacular one almost every time, and this is the single biggest lever on
whether the result looks designed or generated.

## Iterating

Generating twice costs twice, so change one thing per attempt and say what the
previous attempt got wrong, in the prompt, concretely. "More minimal" is not
actionable; "remove the background shading and the second object, keep only the
centred scale" is.

For alternatives rather than corrections, `--count 3` runs three independent
generations in parallel and writes `out-1.png`, `out-2.png`, `out-3.png`.
Prefer one good spec over three rolls of the dice, though — `--count` is for
when the user explicitly wants options to pick from.

**Show the user what came back.** Read the generated file so you can see it
too; judging an image you haven't looked at is guessing, and you will miss the
stray text or the cropped subject that makes it unusable.

## Auth

The key comes from `OPENCODE_GO_API_KEY`. If that is unset, the script checks
these signed-in client stores in order:

1. `~/.local/share/opencode/auth.json` — opencode's own, written by `/connect`
   (`$XDG_DATA_HOME` is honoured if set)
2. `~/.pi/agent/auth.json` — pi's agent store
3. `~/.local/share/opencode/opencode.db` — OpenCode's SQLite credential store
   (`$XDG_DATA_HOME` is honoured if set)

The first two files hold the same shape, and the key is taken from
`opencode-go.key`:

```json
{
  "opencode-go": {
    "type": "api_key",
    "key": "oc_sk_..."
  }
}
```

OpenCode's database stores the credential as JSON in the `value` column; the
script looks it up with `SELECT value FROM credential WHERE label = 'OpenCode Go'`
and takes the `key` field from that JSON (for example, `{"type":"key","key":"oc_sk_..."}`).
It opens the database read-only. The first store with a non-empty key wins, so
missing, malformed, or unreadable stores are skipped rather than fatal. If the
user signed in with pi rather than opencode, the second path may have the key;
check all three stores before concluding there is no key.

If the script exits **3** with an auth error, work through these in order:

1. **The key is set, but only for interactive shells.** An export in `~/.zshrc`
   is invisible to the non-interactive shells that tools run commands in. Check
   with `zsh -c 'echo ${OPENCODE_GO_API_KEY:+set}'` — if that prints nothing
   while your interactive terminal has the key, move the export to `~/.zshenv`,
   which every zsh reads. As a one-off, `zsh -c 'source ~/.zshrc; bun run ...'`
   works too.
2. **The key expired.** Signing in again will *not* renew it; a new one has to
   be created in the OpenCode Console and the export updated.
3. **There is no key.** The error names every path it looked in. Set
   `OPENCODE_GO_API_KEY`, or sign in with opencode or pi so the credential is
   written to one of those stores. The script also checks OpenCode's database
   at `~/.local/share/opencode/opencode.db`.

Never print the key to confirm it — test for presence (`${VAR:+set}`) instead.

## Exit codes

| Code | Meaning | What to do |
|---|---|---|
| 0 | Image written | — |
| 1 | Bad flags, or the request was rejected | Read the message; it names the offending parameter |
| 2 | Rate limited or out of image generations | Stop retrying. Report it and let the quota reset |
| 3 | Auth | See above |

A 2 will not fix itself by retrying, and a batch loop that ignores it just
burns through the remaining failures. Stop on the first one, report what was
completed, and say the rest needs a later run.
