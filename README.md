# token-radar

[![token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/wx123ai/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/wx123ai/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

Build the best token launch radar — a [make.fun](https://make.fun/bounty/token-radar-01) bounty entry.

A program (`main.ts`, Node 22, standard library only) reads the sealed DefiLlama protocol snapshot, ranks every pre-token protocol by an implied launch value, and hands in a static dashboard: the board, a detail view for every protocol with its model breakdown and farm plan, and filters. The dashboard renders with no network.

## The board

- **198 rows**: the whole 40-protocol watchlist, plus 158 early pre-token protocols below (and above) the watchlist floor that are not a wrapped, staked or bridged product, not an exchange, and not a versioned pool.
- **Live-token protocols are set aside** with their market caps shown — and they are the peers that price the model.

## The model (radar-2)

Implied value follows only from the snapshot's own figures; no protocol name is special-cased:

```
implied = round( tvl_usd x benchmark(category)
               x (1 + clamp(change_7d, -60, 120) / 100 x 0.5)
               x (0.7 + min(age_days, 1460) / 1460 x 0.3)
               x (1 + 0.02 x min(chains - 1, 5)) )
```

- **Benchmark** — the category's median market-cap / TVL among the snapshot's live-token protocols (at least 3 peers, else the global median), clamped to [0.02, 1.5]. A lending protocol is priced against live lending, a DEX against live DEXes.
- **Growth** — the seven-day TVL change, clamped so a hot week lifts the value and a cold week cuts it, but neither dominates.
- **Maturity** — how long the protocol has run with no token, from its first listing date.
- **Breadth** — each extra chain up to five is worth 2%.

Every row also carries a 7-step farm plan derived from its category, chains, TVL and age, each step with a cost and a time. The dashboard page recomputes each row's implied value and regenerates each farm plan from the same rules, and the detail view says whether the recomputation matches the board.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input kit/input/snapshot.json
```

That writes `out/board.json`, `out/data.js`, `out/dashboard/`, `out/screenshots/` and `out/dossier.json`. The program runs twice in grading and both runs must write the same bytes; it writes nothing else.

Check it before submitting:

```sh
node scripts/validate.mjs . kit/input/snapshot.json   # gate mirror: two runs, board, dashboard, screenshots, dossier
node scripts/shots.mjs .                              # page model vs board + the three screenshots
```

`scripts/shots.mjs` needs a Chromium binary (`CHROME_PATH`, or the Chrome for Testing under `~/.cache/browsers`) and `playwright-core` on `NODE_PATH`.

## Layout

- `main.ts` — entrypoint the grader runs (`node main.ts`, reads `/input/snapshot.json`, writes `/output`).
- `lib/model.ts` — the model, the farm plans, the snapshot parsing, the gate-shape checks.
- `vendor/makefun-board.ts` — make.fun's dossier library, vendored unchanged from the kit.
- `dashboard/` — the static page: `index.html`, `app.css`, `app.js` (no network, no framework).
- `screenshots/` — the board, a protocol's detail view, a filtered view.
- `scripts/` — `validate.mjs` (local gate mirror) and `shots.mjs` (browser check + screenshots).

## Notes

- “Records no token” means the snapshot carries no token for the protocol — it is not proof that none exists. Implied value is this entry's own claim about what a launch would be worth if the protocol's record stayed as it is; it does not predict whether or when a token is issued, and it is not investment advice.
- The kit's `input/snapshot.json` is the frozen snapshot the entry reads; the grading run reads the same bytes from `/input`.
- License: MIT.
