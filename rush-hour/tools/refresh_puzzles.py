#!/usr/bin/env python3
"""Rebuild rush-hour/puzzles.txt from Michael Fogleman's Rush database.

The source file lists every 6x6 Rush Hour board together with its optimal
solution length. This script filters out boards the game cannot represent
(any board containing walls), splits the remainder into difficulty bands,
samples a fixed number from each band, and writes the sorted puzzle file.

Examples:
    python3 tools/refresh_puzzles.py
    python3 tools/refresh_puzzles.py --seed 1234
    python3 tools/refresh_puzzles.py --from-file /tmp/rush.txt.gz

Run from the rush-hour directory (or pass --out).
"""

import argparse
import gzip
import io
import os
import random
import sys
import time
import urllib.request

SOURCE_URL = "https://www.michaelfogleman.com/static/rush/rush.txt.gz"

# (min moves, max moves, how many boards to keep), inclusive bounds.
BUCKETS = (
    (15, 24, 175),
    (25, 34, 175),
    (35, 45, 150),
)

SIZE = 6
CELLS = SIZE * SIZE


def open_source(path):
    """Return a text stream for a gzip-compressed or plain text file."""
    with open(path, "rb") as fh:
        magic = fh.read(2)
    if magic == b"\x1f\x8b":
        return io.TextIOWrapper(gzip.open(path, "rb"), encoding="utf-8")
    return open(path, "r", encoding="utf-8")


def download(url, dest):
    print("Downloading %s ..." % url)
    urllib.request.urlretrieve(url, dest)
    print("Saved %s (%.1f MB)" % (dest, os.path.getsize(dest) / 1e6))


def is_valid_layout(layout):
    """Check that the game's parser can load this layout."""
    if len(layout) != CELLS:
        return False
    if "x" in layout:
        return False

    by_letter = {}
    for i, ch in enumerate(layout):
        if ch == "o":
            continue
        if not ("A" <= ch <= "Z"):
            return False
        by_letter.setdefault(ch, []).append(i)

    if "A" not in by_letter:
        return False

    for letter, cells in by_letter.items():
        if len(cells) not in (2, 3):
            return False
        first = cells[0]
        row, col = divmod(first, SIZE)
        axis = "h" if cells[1] == first + 1 else "v"
        step = 1 if axis == "h" else SIZE
        for n, cell in enumerate(cells):
            if cell != first + n * step:
                return False
        if axis == "h" and col + len(cells) > SIZE:
            return False
        if axis == "v" and row + len(cells) > SIZE:
            return False

    # The target car must be the 2-cell horizontal car on the exit row.
    target = by_letter["A"]
    if len(target) != 2 or target[0] // SIZE != 2 or target[1] != target[0] + 1:
        return False
    return True


def load_boards(stream):
    """Parse '<moves> <layout> [id]' lines into (moves, layout) pairs."""
    boards = []
    seen = set()
    for line in stream:
        parts = line.split()
        if len(parts) < 2:
            continue
        try:
            moves = int(parts[0])
        except ValueError:
            continue
        layout = parts[1]
        if layout in seen or not is_valid_layout(layout):
            continue
        seen.add(layout)
        boards.append((moves, layout))
    return boards


def sample_boards(boards, buckets, seed):
    rng = random.Random(seed)
    picked = []
    for low, high, count in buckets:
        pool = [b for b in boards if low <= b[0] <= high]
        if len(pool) < count:
            raise SystemExit(
                "Not enough boards for %d-%d moves: need %d, found %d"
                % (low, high, count, len(pool))
            )
        picked.extend(rng.sample(pool, count))
        print("%2d-%2d moves: %6d available, kept %d" % (low, high, len(pool), count))
    picked.sort(key=lambda b: (b[0], b[1]))
    return picked


def write_puzzles(picked, path, seed):
    total = len(picked)
    bands = ", ".join(
        "%d x %d-%d" % (count, low, high) for low, high, count in BUCKETS
    )
    lines = [
        "# Source: https://www.michaelfogleman.com/rush/",
        "# %d solvable 6x6 boards (%s moves); sampled with seed %s"
        % (total, bands, seed),
        "# Format: <optimal moves> <36-cell layout>; o = empty, letters = cars, A = red car",
    ]
    lines.extend("%d %s" % (moves, layout) for moves, layout in picked)
    with open(path, "w", encoding="utf-8", newline="\n") as fh:
        fh.write("\n".join(lines) + "\n")
    print("Wrote %d boards to %s" % (total, path))


def main(argv=None):
    here = os.path.dirname(os.path.abspath(__file__))
    default_out = os.path.normpath(os.path.join(here, "..", "puzzles.txt"))

    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--seed", type=int, default=None,
                        help="random seed (default: current time)")
    parser.add_argument("--from-file", metavar="PATH",
                        help="use a local rush.txt(.gz) instead of downloading")
    parser.add_argument("--cache", metavar="PATH", default=os.path.join(here, "rush.txt.gz"),
                        help="where to keep the downloaded database")
    parser.add_argument("--out", metavar="PATH", default=default_out,
                        help="output puzzle file (default: ../puzzles.txt)")
    args = parser.parse_args(argv)

    seed = args.seed if args.seed is not None else int(time.time())
    source = args.from_file
    if source is None:
        source = args.cache
        if not os.path.exists(source):
            download(SOURCE_URL, source)

    with open_source(source) as stream:
        boards = load_boards(stream)
    print("Loaded %d usable boards from %s" % (len(boards), source))

    picked = sample_boards(boards, BUCKETS, seed)
    write_puzzles(picked, args.out, seed)
    return 0


if __name__ == "__main__":
    sys.exit(main())
