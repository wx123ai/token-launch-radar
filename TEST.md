# Tests

Run on 2026-12-04, Node v24.22.1, against the kit's frozen snapshot
(`kit/token-radar-01-kit/input/snapshot.json`, 758 protocols, watchlist 40,
`as_of` 2026-11-14). The snapshot is the sealed input: the grading run reads the
same bytes from `/input`, so local results carry over. This file records what was
run and what it showed; the scripts live in `scripts/`.

## 1. Gate mirror — `node scripts/validate.mjs . kit/token-radar-01-kit/input/snapshot.json`

Result: **ALL CHECKS PASSED** (30 checks, 0 failed).

- `main.ts` exits 0 on both runs; the two runs write the same 9 files, byte for byte.
- `board.json`: 198 rows (100..4000), ranks exactly 1..198, implied value
  non-increasing by rank, not all equal, every slug a snapshot protocol, all 40
  watchlist slugs covered (40 marked `watchlist: true`), every row 7 farm steps of
  100..198 characters (gate allows 3..12 steps of 20..600), every implied value a
  positive integer; 324,961 bytes (cap 8 MiB).
- `dashboard/`: `index.html` + `app.css` + `app.js`, 3 files, 42,556 bytes
  (caps 400 files / 4 MiB); no file names an `http://` or `https://` address;
  dashboard source 42,556 bytes, inside the 65,536-byte dossier text budget, so
  the judge reads the whole page source.
- `data.js` carries the same 198 rows as `board.json`, row for row.
- `screenshots/`: 3 images, each a whole PNG within 512 KiB — `1-board.png`
  159,902 bytes (1440x900), `2-detail.png` 261,015 bytes (1440x1080),
  `3-filtered.png` 164,396 bytes (1440x900).
- `dossier.json` (824,751 bytes, cap 1.5 MiB) is byte for byte what
  `buildDossier` writes from the same output.

## 2. Page model vs board — `node scripts/shots.mjs .`

Result: **PAGE MODEL MATCHES BOARD** — 198 rows compared, 0 mismatches.

The script opens the built dashboard in headless Chrome (Chrome for Testing
159.0.8154.6) at 1440x900, recomputes every row's implied value and regenerates
every row's 7 farm steps with the page's own model (`window.__RADAR_TEST__`),
and compares both against `board.json`. Two bugs this caught and fixed:

- 11 rows first mismatched by $10–$60: the global benchmark was rounded to 6
  decimals in `data.js` while the model used the full-precision value. Fixed by
  carrying the global benchmark unrounded (`lib/model.ts`).
- The detail and filtered screenshots first came out identical to the board shot:
  same-document hash navigation did not reload the page. Fixed with
  cache-busting query strings in `scripts/shots.mjs`.

The three screenshots were eyeballed after the run: the board (top 6 rows,
filters, counts), the detail dialog for rank 1 Steakhouse Financial (model
breakdown, “recomputes as $519.9M — the same number the board carries”, all 7
farm steps), and the filtered board (category Risk Curators, “34 of 198 rows
shown”).

## 3. Mock snapshots — defensive handling

The sealed snapshot is fixed, so these test that the program degrades cleanly
on bad input instead of crashing. Mock files are in `/tmp` (not committed).

- **7-protocol mock** (`/tmp/mock-snapshot.json`): missing optional fields,
  null `change_7d`/`listed_at`, empty `chains`, zero TVL, a `bad-date`
  `listed_at`, a versioned name, a wrapped name, a CEX, a live-token protocol,
  and a watchlist slug with no protocol. Exit 1 with a clear message —
  `the board holds 3 rows, outside 100..4000` — no crash, no partial output.
  The 3 rankable rows are the ones expected (versioned / wrapped / CEX / live
  excluded, ghost slug skipped).
- **120-protocol mock** (`/tmp/mock-snapshot-120.json`): same edge cases at
  scale, plus `change_7d` of -200 and +500 (clamping) and a snapshot with no
  live protocols at all. First run caught a real bug: with no live protocols
  the category benchmark median was NaN and the board was refused. Fixed with
  a neutral 0.2 fallback in `categoryBenchmarks` (`lib/model.ts`). After the
  fix: exit 0, 120 rows, 12/12 watchlist covered, ranks and order valid, all
  farm steps valid, all implied values positive integers, zero-TVL rows at the
  $1 floor.

## 4. Not run here

- **Grader sandbox (Docker)**: the rules give a `docker run` command that
  reproduces the grading container (read-only `/bot`, no network, 1 CPU,
  1024 MB, 120 s). Docker is not installed on this machine, so that exact
  replication was not run. The local runs use the same inputs (frozen
  snapshot), the same entrypoint (`node main.ts`), and the same output
  contract; the program uses only the Node standard library and reads no
  network, so the sandbox's limits do not change its behaviour. Re-run the
  Docker command from the kit's RULES.txt on a machine with Docker before
  submitting if one is available.
- **The kit's `check` command** (`node cli/makefun.mjs check`): needs the
  transcripts bundle and the submitted repository, so it runs at submit time
  (see SUBMIT.md), not here.
