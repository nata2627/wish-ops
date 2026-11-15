"""Remove image backgrounds with rembg.

Usage: cutout.py --model u2netp IN OUT [IN OUT ...]
Prints one JSON line per image with the time it took, then a summary line with peak memory.
"""
import argparse
import json
import resource
import sys
import time

try:
    from rembg import new_session, remove
except ImportError:
    print("rembg is not installed", file=sys.stderr)
    sys.exit(3)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", default="u2netp")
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
        with open(dst, "wb") as f:
            f.write(remove(data, session=session))
        print(json.dumps({"in": src, "out": dst, "s": round(time.perf_counter() - t, 3)}), flush=True)

    # ru_maxrss is bytes on macOS and kilobytes on Linux.
    peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    peak_mb = peak / 2**20 if sys.platform == "darwin" else peak / 2**10
    print(json.dumps({"peak_rss_mb": round(peak_mb, 1)}), flush=True)


if __name__ == "__main__":
    main()
