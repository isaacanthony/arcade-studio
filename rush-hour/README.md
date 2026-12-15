# Rush Hour

A wooden-themed sliding-block puzzle: move the red car out of the right-hand
exit by sliding the other cars out of the way. Built as plain HTML, CSS and
JavaScript with no build step.

## Files

- `index.html` – page shell: top bar, board, win overlay.
- `style.css` – wood theme, board, vehicles and overlay styling.
- `script.js` – puzzle loading, vehicle art, drag logic, scoring and history.
- `puzzles.txt` – the 500-board puzzle database.
- `tools/refresh_puzzles.py` – rebuilds `puzzles.txt` from the source database.

## Puzzle database

`puzzles.txt` holds 500 boards sampled from Michael Fogleman's Rush Hour
database, <https://www.michaelfogleman.com/rush/>. The current set deliberately
mixes difficulties:

| Optimal moves | Boards |
| ------------- | ------ |
| 15–24         | 175    |
| 25–34         | 175    |
| 35–45         | 150    |

Every line has the form `<optimal moves> <36-cell layout>`, with `o` for an
empty cell, letters for vehicles and `A` for the red target car. The first
three lines are comments. Boards containing walls (`x`) are excluded because
the game has no wall mechanic.

The move counts come straight from the source database and use the same move
model as the game: one slide of any distance counts as one move. The committed
set was generated with seed `20261215`.

The game fetches `puzzles.txt` when served over HTTP. If the file cannot be
fetched (for example when `index.html` is opened with `file://`), the game
falls back to a small embedded set of boards in `script.js`.

## Refreshing the games

To draw a new random set of 500 boards:

```sh
cd rush-hour
python3 tools/refresh_puzzles.py --seed 20261215
```

The script downloads `rush.txt.gz` from
<https://www.michaelfogleman.com/static/rush/rush.txt.gz> (cached as
`tools/rush.txt.gz`), removes boards with walls, samples the required number
from each difficulty band, and rewrites `puzzles.txt`. The cached download is
safe to delete at any time; it will be fetched again on the next refresh.

Use a different `--seed` for a different random draw; the same seed always
produces the same set. With no `--seed`, the current time is used.

Other options:

```sh
# Reuse an already-downloaded database
python3 tools/refresh_puzzles.py --seed 42 --from-file /path/to/rush.txt.gz

# Write somewhere else
python3 tools/refresh_puzzles.py --seed 42 --out /tmp/puzzles.txt
```

### Changing the difficulty mix

Edit the `BUCKETS` constant near the top of `tools/refresh_puzzles.py`. Each
entry is `(min moves, max moves, count)`, with inclusive bounds, for example:

```python
BUCKETS = (
    (15, 24, 175),
    (25, 34, 175),
    (35, 45, 150),
)
```

Then rerun the script. Sampling is uniform within each band.

### After refreshing

Optionally update `FALLBACK_PUZZLES` in `script.js` so the offline fallback
also reflects the new difficulty range. Copy a handful of lines from the new
`puzzles.txt` (layout field only) into that array.

## Credits

Puzzle data by Michael Fogleman, <https://www.michaelfogleman.com/rush/>.
