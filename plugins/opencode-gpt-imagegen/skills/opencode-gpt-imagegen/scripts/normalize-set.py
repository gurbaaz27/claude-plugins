#!/usr/bin/env -S uv run --quiet --with pillow --with numpy --with scipy python
"""
Makes a group of generated line-art images into an actual matched set.

    ./normalize-set.py --out-dir icons raw/search.png raw/settings.png raw/bookmark.png

Independent generations do not come back consistent, even from one shared style
spec — measured stroke-width spread across three icons drawn from an identical
spec was 1.4x-1.8x. The model simply does not hold an absolute stroke weight
across separate calls, and telling it the target in pixels barely moves it.

So consistency is imposed afterwards, deterministically: every glyph is scaled
to the same live-area span, its strokes grown or shrunk to one shared weight,
and it is recentred on a transparent canvas of the requested size. That reliably
lands inside a few percent, where re-rolling the prompt does not.

Stroke width is measured with a distance transform (w = 4 * mean distance to
edge over the ink) rather than by scanning rows, because a scanline crosses a
diagonal or curved stroke at an angle and over-measures it — a gear reads much
heavier than it is. Growing and shrinking happens on a signed distance field so
edges stay antialiased instead of going blocky.
"""

import argparse
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage


def load_mask(path):
    """Alpha as floats in 0..1. A fully opaque image falls back to ink-on-white."""
    im = Image.open(path).convert("RGBA")
    a = np.asarray(im.getchannel("A"), dtype=np.float32) / 255.0
    if a.max() <= 0.01 or a.min() > 0.99:
        grey = np.asarray(im.convert("L"), dtype=np.float32) / 255.0
        a = 1.0 - grey
    return a


def pad(mask, border=8):
    """
    Surround the ink with empty space. Without this, ink touching the array edge
    has no background to measure against: the distance transform treats the
    boundary as more ink and reports a far heavier stroke than is really there
    (a tightly cropped bookmark measured 68px instead of 44px).
    """
    return np.pad(mask, border, mode="constant", constant_values=0.0)


def stroke_width(mask):
    m = pad(mask, 4)
    ink = m > 0.5
    if not ink.any():
        return None
    return float(4.0 * ndimage.distance_transform_edt(ink)[ink].mean())


def ink_bbox(mask):
    ink = mask > 0.5
    ys, xs = np.where(ink)
    if len(xs) == 0:
        return None
    return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1


def crop_to_ink(mask):
    bb = ink_bbox(mask)
    if bb is None:
        return mask
    x0, y0, x1, y1 = bb
    return mask[y0:y1, x0:x1]


def scale_mask(mask, factor):
    h, w = mask.shape
    nh, nw = max(1, round(h * factor)), max(1, round(w * factor))
    im = Image.fromarray((mask * 255).astype(np.uint8), mode="L")
    return np.asarray(im.resize((nw, nh), Image.LANCZOS), dtype=np.float32) / 255.0


def adjust_stroke(mask, delta_px):
    """
    Grow (delta>0) or shrink (delta<0) strokes by delta_px total width, on a
    signed distance field so the result keeps a soft one-pixel edge.
    """
    if abs(delta_px) < 0.25:
        return mask
    # Padded so growth has somewhere to go and so the field is measured against
    # real background on every side.
    m = pad(mask, int(abs(delta_px)) + 8)
    ink = m > 0.5
    if not ink.any():
        return mask
    inside = ndimage.distance_transform_edt(ink)
    outside = ndimage.distance_transform_edt(~ink)
    sdf = inside - outside
    return np.clip(sdf + delta_px / 2.0 + 0.5, 0.0, 1.0).astype(np.float32)


def place(mask, size):
    """Centre the ink on a square transparent canvas of `size`."""
    canvas = np.zeros((size, size), dtype=np.float32)
    h, w = mask.shape
    if h > size or w > size:
        f = min(size / h, size / w)
        mask = scale_mask(mask, f)
        h, w = mask.shape
    top, left = (size - h) // 2, (size - w) // 2
    canvas[top:top + h, left:left + w] = mask
    return canvas


def hex_to_rgb(value):
    v = value.lstrip("#")
    if len(v) != 6:
        raise argparse.ArgumentTypeError(f"--ink must be #RRGGBB (got {value})")
    return tuple(int(v[i:i + 2], 16) for i in (0, 2, 4))


def main():
    ap = argparse.ArgumentParser(description="Normalise generated line art into a matched set.")
    ap.add_argument("inputs", nargs="+", help="the generated images")
    ap.add_argument("--out-dir", required=True)
    ap.add_argument("--size", type=int, default=1024, help="output canvas, square (default 1024)")
    ap.add_argument("--margin", type=float, default=0.12,
                    help="fraction of the canvas left empty around the glyph (default 0.12)")
    ap.add_argument("--stroke", type=float, default=None,
                    help="target stroke in px; default is the median of the inputs, which "
                         "moves every glyph the least")
    ap.add_argument("--ink", type=str, default=None,
                    help="flatten the ink to this #RRGGBB, keeping the alpha shape")
    ap.add_argument("--dry-run", action="store_true", help="measure and report, write nothing")
    args = ap.parse_args()

    masks, strokes = [], []
    for path in args.inputs:
        if not os.path.exists(path):
            sys.exit(f"missing input: {path}")
        m = crop_to_ink(load_mask(path))
        w = stroke_width(m)
        if w is None:
            sys.exit(f"{path}: no ink found — is it a blank or fully opaque image?")
        masks.append(m)
        strokes.append(w)

    target_span = args.size * (1.0 - 2.0 * args.margin)

    print("before:")
    for path, m, w in zip(args.inputs, masks, strokes):
        print(f"  {os.path.basename(path):20s} stroke={w:5.1f}px  span={max(m.shape)}px")
    print(f"  spread: {max(strokes) / min(strokes):.2f}x")

    # Scale first, because scaling changes stroke width proportionally; only
    # then is it meaningful to equalise the remaining difference.
    scaled, scaled_strokes = [], []
    for m, w in zip(masks, strokes):
        f = target_span / max(m.shape)
        sm = scale_mask(m, f)
        scaled.append(sm)
        scaled_strokes.append(w * f)

    target_stroke = args.stroke if args.stroke else float(np.median(scaled_strokes))

    if args.dry_run:
        print(f"\nwould target stroke={target_stroke:.1f}px span={target_span:.0f}px "
              f"on a {args.size}x{args.size} canvas")
        return

    os.makedirs(args.out_dir, exist_ok=True)
    rgb = hex_to_rgb(args.ink) if args.ink else None
    finals = []

    for path, sm, sw in zip(args.inputs, scaled, scaled_strokes):
        adjusted = adjust_stroke(sm, target_stroke - sw)
        canvas = place(crop_to_ink(adjusted) if ink_bbox(adjusted) else adjusted, args.size)

        alpha = (np.clip(canvas, 0, 1) * 255).astype(np.uint8)
        if rgb:
            colour = np.zeros((args.size, args.size, 3), dtype=np.uint8)
            colour[:, :] = rgb
        else:
            # No --ink: keep it black, which is what line art almost always wants.
            colour = np.zeros((args.size, args.size, 3), dtype=np.uint8)
        out = np.dstack([colour, alpha])

        dest = os.path.join(args.out_dir, os.path.basename(path))
        Image.fromarray(out, mode="RGBA").save(dest)
        finals.append((dest, stroke_width(np.asarray(alpha, dtype=np.float32) / 255.0)))

    print("\nafter:")
    widths = [w for _, w in finals if w]
    for dest, w in finals:
        print(f"  {os.path.basename(dest):20s} stroke={w:5.1f}px")
    if widths:
        print(f"  spread: {max(widths) / min(widths):.2f}x  ->  {args.out_dir}/")


if __name__ == "__main__":
    main()
