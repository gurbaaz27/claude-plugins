# Prompting GPT Image 2.6

Contents:
- [Why a spec beats a sentence](#why-a-spec-beats-a-sentence)
- [The spec template](#the-spec-template)
- [The constraints that actually bind](#the-constraints-that-actually-bind)
- [Worked examples](#worked-examples)
- [Editing prompts](#editing-prompts)
- [Diagnosing a bad result](#diagnosing-a-bad-result)

## Why a spec beats a sentence

"A picture of a balance scale" leaves every decision to the model: medium,
palette, background, framing, whether there's a desk under it, whether someone
wrote "JUSTICE" across the bottom. It will fill each gap with the most generic
option in its training distribution, which is why under-specified prompts come
back looking like stock art.

A spec closes those gaps on purpose. The gain isn't just a nicer first result —
it's that you can change one line and get a predictable change, which is what
makes iteration converge instead of wander.

This matters most when images must form a **set**. Covers for a series, icons
for a toolbar, illustrations through a document: reuse one spec and vary only
the subject line, and they will share subject treatment, palette and framing.
Write each one freehand and they won't, no matter how good each is alone.

But be clear about what a shared spec does and does not buy. It fixes the
*described* qualities. It does **not** fix geometry: measured stroke-width
spread across three icons from one identical spec was 1.4×–1.8×, and restating
the target weight in pixels barely moved it. Getting a true set needs a
deterministic pass afterwards (`scripts/normalize-set.py`) or a single
contact-sheet generation. SKILL.md's "Making a set" section has both.

## The spec template

Not every line is needed every time — drop what's irrelevant rather than
padding it. But work through them in order, because each one is a gap the model
would otherwise fill for you.

```
Use case: <icon | infographic-diagram | hero image | product shot | cover art | avatar | texture>
Asset type: <where this will actually be used, and what sits around it>
Primary request: <the one thing a viewer should take away at a glance>
Subject: <the single central object or figure, named concretely>
Style/medium: <flat vector | 3D render | watercolour | photographic | isometric | line art>
Scene/backdrop: <background colour or setting, stated exactly>
Color palette: <specific hex values, and how many are allowed>
Composition/framing: <canvas shape, where the subject sits, how much margin>
Lighting: <only for photographic or 3D work>
Constraints: <what must not appear>
Avoid: <failure modes you've already seen>
```

Two lines do most of the work:

**Asset type** gives the model the context a human designer would ask for
first. "The central illustration of an OpenGraph card whose title and logo are
composed separately" tells it far more than "an illustration" — it implies the
margins, the absence of text, and the need for a subject that survives being
scaled down.

**Subject** should name the most literal, most recognisable object in the idea.
A die for a dice puzzle, a coin for a coin flip, a balance scale for a fairness
problem. If the idea is abstract, pick the simplest diagram that stands for it
— an urn of balls, a probability tree, a grid — rather than asking for an
abstract rendering of a concept, which reliably produces glowing orbs and
swirls.

## The default the model reaches for, and why to override it

Given room, the model produces drama: glossy 3D, volumetric glow, rim light,
lens flare, cracked surfaces with light pouring through, floating debris,
photoreal texture on subjects that wanted to be flat. It is technically
impressive and it reads as stock AI output.

This is not a hypothetical. Two agents drew the same blog-post cover from the
same brief. One specified flat vector, a dark ground and two accent colours;
the other let the model choose and got a photorealistic wall of glowing
checkmarks cracking apart over a red glow. The reviewer called the first one
good and the second one "eww". Same model, same task, same cost — the only
difference was that one prompt spent a line on restraint.

So unless the brief is genuinely photographic or cinematic, pin it down:

- **Medium**: flat vector, monoline, geometric, solid fills
- **Explicitly out**: gradients, drop shadows, glow, bevels, 3D rendering,
  photographic texture, lens flare, debris
- **Palette**: two or three colours, named in hex, with at most one accent
- **Ground**: one flat colour, stated exactly

A restrained image that states the idea plainly survives being scaled to a
favicon, sits inside a design system, and still looks deliberate in a year.

## The constraints that actually bind

**Text.** Image models garble small lettering. If your deliverable needs words,
generate it text-free and compose the type afterwards in HTML/SVG/CSS. State
the ban explicitly and enumerate it, because "no text" alone leaks:

> Absolutely no text of any kind — no letters, no words, no numbers, no labels,
> no captions, no equations, no signatures, no watermark, no logo.

Carve out the exceptions you want: "dots and pips on dice are fine; written
characters are not."

2.6 renders text far better than earlier models, so a large single word on a
poster is now plausible. Small text, dense labels and anything that must match
an exact string are still not. If the string has to be *correct*, compose it.

**Background.** "White background" gets you an off-white with a soft vignette.
Say `pure white #FFFFFF, edge to edge, completely flat and even. No frames,
borders, vignettes, panels or background shapes.` If you need genuine
transparency, pass `--background transparent` — the prompt alone won't do it.

Even then, a nominally white background often lands a few levels short of
#FFFFFF. If you're going to composite the artwork onto white, plan to normalise
it (measure the modal bright value and scale so it clips to pure white) rather
than trusting the model.

**Palette.** Give hex values and a budget: `black #020817 on white, and at most
one accent used sparingly`. Without a cap, the model adds colours.

**Margins.** `roughly 15% empty margin on every side` prevents the cropped-off
subjects that make an icon set look careless.

**Avoid.** Name the specific failures you've seen, not generic badness:
`clutter, several competing subjects, busy backgrounds, gradients, drop
shadows, photorealism, stock-photo look, cropped-off subjects`.

## Worked examples

### Icon / illustration for a card

```
Use case: infographic-diagram
Asset type: the central illustration of an OpenGraph cover card. The card's
  title, wordmark and border are composed separately afterwards, so the
  illustration must carry no typography of its own.
Primary request: one clean, iconic illustration that tells a reader at a glance
  what this is about.
Subject: a single centred balance scale, perfectly symmetrical.
Style/medium: flat minimal vector illustration. Thick confident strokes, solid
  fills, crisp geometry, generous negative space. No gradients, no drop
  shadows, no 3D rendering, no photographic texture, no sketchy lines.
Scene/backdrop: pure white #FFFFFF, edge to edge, completely flat and even. No
  frames, borders, vignettes, panels or background shapes.
Color palette: black #020817 on white, plus a single teal #00AF9B accent used
  sparingly. Never more than one accent colour.
Composition/framing: square canvas, one centred subject, roughly 15% empty
  white margin on every side, visually balanced.
Constraints: absolutely no text of any kind — no letters, words, numbers,
  labels, captions, equations, signatures, watermarks or logos.
Avoid: clutter, several competing subjects, busy backgrounds, gradients,
  shadows, textures, photorealism, stock-photo look, cropped-off subjects.
```

Run with `--size 1024x1024`. For a set, hold every line fixed and vary only
`Subject`.

### Hero image for a landing page

```
Use case: hero image
Asset type: full-bleed background for a landing page; headline text and a CTA
  button will be overlaid on the left third, which must stay visually quiet.
Primary request: an atmospheric workspace scene that reads as calm and focused.
Subject: a desk by a tall window, a laptop closed, a single plant.
Style/medium: photographic, shallow depth of field, 50mm.
Scene/backdrop: a quiet room in early morning.
Color palette: muted and desaturated, cool blues and warm neutrals.
Composition/framing: landscape, subject weighted to the right, the left third
  held as uncluttered negative space for the overlay.
Lighting: soft directional daylight from the window, no harsh highlights.
Constraints: no text, no signage, no readable screens, no faces.
Avoid: HDR look, heavy vignette, lens flare, cluttered desk, stock-photo
  staging.
```

Use `--model sunburst --size 1536x864` — photographic work rewards the detail
model, and the deliberate empty third is the kind of layout constraint
`--complexity` is for.

### App icon with transparency

```
Use case: icon
Asset type: a mobile app icon, rendered on a transparent background so it can
  sit on any launcher colour.
Primary request: a single memorable mark, legible at 48px.
Subject: a stylised paper aeroplane.
Style/medium: flat vector, thick uniform strokes, solid fills.
Scene/backdrop: fully transparent.
Color palette: a single teal #00AF9B plus black #020817.
Composition/framing: square, subject centred, 12% margin.
Constraints: no text, no background shape, no container rounded-rect, no shadow.
Avoid: thin strokes or fine detail that would vanish when scaled down.
```

Run with `--background transparent --size 1024x1024`. Then actually check the
alpha channel — "transparent" sometimes comes back as a white matte, and the
only way to know is to look.

## Editing prompts

An edit prompt has a different job from a generation prompt: it describes a
**delta**, and it has to defend everything it isn't changing.

State the change, then state what must survive:

> Recolour the aeroplane body to warm gold #FFBF60. Keep the composition,
> stroke weights, proportions and white background exactly as they are. Change
> nothing else.

Without that second sentence the model re-interprets the whole image and you
get a different drawing that happens to be gold.

Other things worth knowing about edits:

- **Pin `--size`.** An unpinned edit picks its own dimensions and will hand
  back 1254×1254 for a 1024×1024 input.
- **One change at a time.** Three edits in one prompt usually lands one of them
  and mangles the others. Chain separate calls, feeding each output into the
  next `--edit`.
- **Several `--edit` inputs compose.** Refer to them by position: "take the
  logo from the second image and place it on the mug in the first."
- **`--model sunburst` is meaningfully better at edits** — it is the model
  OpenAI points at edit precision and consistency across a series of edits. If
  a flare edit keeps drifting, switch before you rewrite the prompt again.

## Diagnosing a bad result

| What you got | Likely cause | Fix |
|---|---|---|
| Garbled lettering | You asked for text | Generate text-free, compose type separately |
| Grey or gradient "white" background | Background under-specified | `pure white #FFFFFF, edge to edge, completely flat and even` |
| Subject cropped at the edges | No margin stated | `roughly 15% empty margin on every side` |
| Several objects competing | Subject line was a scene | Name one central object |
| Looks like stock art | Spec too thin | Fill in style, palette and framing |
| Labels in the wrong place | Not enough planning | Raise `--complexity`, hold `--quality` |
| Right layout, fuzzy detail | Not enough rendering | Raise `--quality`, hold `--complexity` |
| Drifts away from the original on edit | No preservation clause | Add "change nothing else"; try `--model sunburst` |
| Too many colours | No budget | Cap it: "at most one accent colour" |
