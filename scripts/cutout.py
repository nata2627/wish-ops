"""Remove image backgrounds with rembg.

Usage: cutout.py --model u2net IN OUT [IN OUT ...]
Prints one JSON line per image with the time it took, then a summary line with peak memory.
"""
import argparse
import json
import sys
import io
import time

try:
    import resource
except ImportError:
    resource = None

try:
    from PIL import Image
    from rembg import new_session, remove
except ImportError:
    print("rembg is not installed", file=sys.stderr)
    sys.exit(3)


def trim(png_bytes, pad=0.02):
    # The cut-out keeps the photo's canvas; crop to the object so the layout sizes the object, not empty space.
    img = Image.open(io.BytesIO(png_bytes)).convert("RGBA")
    box = img.getchannel("A").point(lambda a: 255 if a > 16 else 0).getbbox()
    if not box:
        return img
    p = round(max(img.size) * pad)
    left, top, right, bottom = box
    return img.crop((max(left - p, 0), max(top - p, 0), min(right + p, img.width), min(bottom + p, img.height)))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", default="u2net")
    parser.add_argument("paths", nargs="+")
    args = parser.parse_args()
    if len(args.paths) % 2:
        parser.error("paths must come in IN OUT pairs")

    # The model is named explicitly: the rembg default has a non-commercial license.
    started = time.perf_counter()
    session = new_session(args.model)
    print(json.dumps({"model": args.model, "load_s": round(time.perf_counter() - started, 3)}), flush=True)

    pairs = zip(args.paths[::2], args.paths[1::2])
    for src, dst in pairs:
        t = time.perf_counter()
        with open(src, "rb") as f:
            data = f.read()
        trim(remove(data, session=session)).save(dst, "PNG")
        print(json.dumps({"in": src, "out": dst, "s": round(time.perf_counter() - t, 3)}), flush=True)

    if resource is not None:
        # ru_maxrss is bytes on macOS and kilobytes on Linux.
        peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        peak_mb = peak / 2**20 if sys.platform == "darwin" else peak / 2**10
        print(json.dumps({"peak_rss_mb": round(peak_mb, 1)}), flush=True)


if __name__ == "__main__":
    main()
