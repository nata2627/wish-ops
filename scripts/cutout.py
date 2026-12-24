"""Remove image backgrounds with rembg and clean up / outline cutouts.

Usage: cutout.py [--model u2net] [--stroke 0] [--stroke-color #fffaf4] [--max-size 800] [--postprocess-only] IN OUT [IN OUT ...]
Prints one JSON line per image with the time it took, then a summary line with peak memory.
"""
import argparse
import io
import json
import sys
import time

try:
    import resource
except ImportError:
    resource = None

try:
    from PIL import Image, ImageChops, ImageFilter
except ImportError:
    print("Pillow is not installed", file=sys.stderr)
    sys.exit(3)

try:
    import numpy as np
    from scipy import ndimage
except ImportError:
    np = None
    ndimage = None


def parse_hex_color(value):
    text = value.strip().lstrip("#")
    if len(text) == 3:
        text = "".join(ch * 2 for ch in text)
    if len(text) != 6:
        raise ValueError(f"invalid hex color: {value}")
    return tuple(int(text[i : i + 2], 16) for i in (0, 2, 4))


def clean_alpha(img, threshold=24, min_island_ratio=0.02, max_hole_ratio=0.12):
    """Drop tiny noisy islands and fill small interior holes (like white stripes on packaging)."""
    if np is None or ndimage is None:
        return img
    arr = np.array(img)
    alpha = arr[:, :, 3]
    mask = alpha > threshold
    if not mask.any():
        return img

    labels, count = ndimage.label(mask)
    if count > 1:
        sizes = ndimage.sum(mask, labels, range(1, count + 1))
        largest = float(max(sizes))
        keep = np.zeros(count + 1, dtype=bool)
        for idx, sz in enumerate(sizes, start=1):
            if sz >= largest * min_island_ratio:
                keep[idx] = True
        mask = keep[labels]
        alpha = np.where(mask, alpha, 0).astype(np.uint8)

    # Fill small enclosed holes without closing intentional openings such as mug handles or rings.
    filled = ndimage.binary_fill_holes(mask)
    holes = filled & ~mask
    if holes.any():
        obj_area = float(mask.sum())
        hole_labels, hcount = ndimage.label(holes)
        hole_sizes = ndimage.sum(holes, hole_labels, range(1, hcount + 1))
        fill_mask = np.zeros_like(mask)
        for idx, sz in enumerate(hole_sizes, start=1):
            if sz <= obj_area * max_hole_ratio:
                fill_mask |= hole_labels == idx
        if fill_mask.any():
            alpha = np.where(fill_mask, 255, alpha).astype(np.uint8)

    arr[:, :, 3] = alpha
    return Image.fromarray(arr, "RGBA")


def trim(img, pad=0.02):
    # Crop to the visible object so the poster sizes the item rather than empty margins.
    box = img.getchannel("A").point(lambda a: 255 if a > 16 else 0).getbbox()
    if not box:
        return img
    p = round(max(img.size) * pad)
    left, top, right, bottom = box
    return img.crop((max(left - p, 0), max(top - p, 0), min(right + p, img.width), min(bottom + p, img.height)))


def resize_max(img, max_size):
    if not max_size or max(img.size) <= max_size:
        return img
    scale = max_size / float(max(img.size))
    new_size = (max(1, round(img.width * scale)), max(1, round(img.height * scale)))
    return img.resize(new_size, Image.Resampling.LANCZOS)


def add_sticker_stroke(img, stroke_px, color_rgb):
    if stroke_px <= 0:
        return img
    pad = int(stroke_px) + 4
    canvas = Image.new("RGBA", (img.width + pad * 2, img.height + pad * 2), (0, 0, 0, 0))
    canvas.paste(img, (pad, pad))
    if np is not None and ndimage is not None:
        alpha = np.array(canvas.getchannel("A"))
        mask = alpha > 28
        if not mask.any():
            return img
        dist = ndimage.distance_transform_edt(~mask)
        # Smooth 1.2 px anti-aliased edge around the sticker outline.
        outline = np.clip((stroke_px + 0.6 - dist) / 1.2, 0.0, 1.0)
        outline_alpha = Image.fromarray((outline * 255).astype(np.uint8), "L")
    else:
        alpha_img = canvas.getchannel("A").point(lambda a: 255 if a > 28 else 0)
        size = max(3, int(stroke_px) * 2 + 1)
        outline_alpha = alpha_img.filter(ImageFilter.MaxFilter(size)).filter(ImageFilter.GaussianBlur(1.2))
        outline_alpha = outline_alpha.point(lambda a: min(255, int(a * 1.4)))

    sticker = Image.new("RGBA", canvas.size, (*color_rgb, 0))
    sticker.putalpha(outline_alpha)
    merged = Image.alpha_composite(sticker, canvas)
    return trim(merged, pad=0.01)


def process_cutout(png_bytes, *, stroke_px=0, stroke_color="#fffaf4", max_size=800, clean=True):
    img = Image.open(io.BytesIO(png_bytes)).convert("RGBA")
    if clean:
        img = clean_alpha(img)
    img = trim(img)
    img = resize_max(img, max_size)
    if stroke_px > 0:
        img = add_sticker_stroke(img, stroke_px, parse_hex_color(stroke_color))
        img = resize_max(img, max_size)
    return img


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", default="u2net")
    parser.add_argument("--stroke", type=float, default=0)
    parser.add_argument("--stroke-color", default="#fffaf4")
    parser.add_argument("--max-size", type=int, default=800)
    parser.add_argument("--postprocess-only", action="store_true")
    parser.add_argument("paths", nargs="+")
    args = parser.parse_args()
    if len(args.paths) % 2:
        parser.error("paths must come in IN OUT pairs")

    session = None
    if not args.postprocess_only:
        try:
            from rembg import new_session, remove
        except ImportError:
            print("rembg is not installed", file=sys.stderr)
            sys.exit(3)
        # The model is named explicitly: the rembg default has a non-commercial license.
        started = time.perf_counter()
        session = new_session(args.model)
        print(json.dumps({"model": args.model, "load_s": round(time.perf_counter() - started, 3)}), flush=True)
    else:
        remove = None

    pairs = zip(args.paths[::2], args.paths[1::2])
    for src, dst in pairs:
        t = time.perf_counter()
        with open(src, "rb") as f:
            data = f.read()
        cut = data if args.postprocess_only else remove(data, session=session)
        out_img = process_cutout(
            cut,
            stroke_px=args.stroke,
            stroke_color=args.stroke_color,
            max_size=args.max_size,
        )
        out_img.save(dst, "PNG", optimize=True)
        print(json.dumps({"in": src, "out": dst, "s": round(time.perf_counter() - t, 3)}), flush=True)

    if resource is not None:
        # ru_maxrss is bytes on macOS and kilobytes on Linux.
        peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        peak_mb = peak / 2**20 if sys.platform == "darwin" else peak / 2**10
        print(json.dumps({"peak_rss_mb": round(peak_mb, 1)}), flush=True)


if __name__ == "__main__":
    main()
