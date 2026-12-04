// Take the entry's three screenshots and verify the page against the board.
//
//   node scripts/shots.mjs [repo-dir]
//
// Needs playwright-core and a Chromium binary: set CHROME_PATH, or it uses
// /tmp/browsers/chrome-linux/chrome. It runs main.ts into out/, opens the built dashboard
// in a headless browser at 1440x900, and:
//   1. recomputes every row's implied value and farm plan with the page's own model
//      (window.__RADAR_TEST__) and compares them with board.json, row for row;
//   2. screenshots the board, a protocol's detail view, and a filtered view into
//      screenshots/ (1-board.png, 2-detail.png, 3-filtered.png).
// Run scripts/validate.mjs after this: it re-runs main.ts, which copies the new screenshots
// into the output and rebuilds the dossier from them.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');

const repo = resolve(process.argv[2] ?? '.');
const chromePath = process.env.CHROME_PATH ?? '/home/hatch/.cache/browsers/chrome-linux64/chrome';
const out = join(repo, 'out');
const snap = join(repo, 'kit', 'token-radar-01-kit', 'input', 'snapshot.json');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
execFileSync(process.execPath, [join(repo, 'main.ts'), '--input', snap], {
  cwd: repo, env: { ...process.env, MAKEFUN_OUTPUT_DIR: out }, stdio: 'inherit', timeout: 120_000,
});

const board = JSON.parse(readFileSync(join(out, 'board.json'), 'utf8'));
const rows = Array.isArray(board) ? board : board.rows;
const rank1 = rows[0];
const filteredCategory = 'Risk Curators';

const browser = await chromium.launch({ executablePath: chromePath, args: ['--no-sandbox', '--disable-gpu'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', (err) => console.log('PAGE ERROR:', String(err).slice(0, 300)));
page.on('console', (msg) => { if (msg.type() === 'error') console.log('CONSOLE ERROR:', msg.text().slice(0, 300)); });

await page.goto(`file://${out}/dashboard/index.html`, { waitUntil: 'load' });
await page.waitForFunction(() => window.RADAR && document.querySelectorAll('#board-body tr').length > 0, null, { timeout: 15000 });

// 1. The page's model against board.json, row for row.
const boardJson = JSON.stringify(rows);
const check2 = await page.evaluate((boardRows) => {
  const t = window.__RADAR_TEST__;
  const bad = [];
  const bySlug = new Map(boardRows.map((r) => [r.slug, r]));
  for (const row of window.RADAR.rows) {
    const again = t.impliedOf(row);
    if (again.implied !== row.implied_value_usd) bad.push(`${row.slug}: page recomputes ${again.implied}, board carries ${row.implied_value_usd}`);
    const steps = t.farmSteps(row);
    const board = bySlug.get(row.slug);
    if (!board) { bad.push(`${row.slug}: no board row`); continue; }
    if (steps.length !== board.farm_steps.length) { bad.push(`${row.slug}: page has ${steps.length} steps, board has ${board.farm_steps.length}`); continue; }
    for (let i = 0; i < steps.length; i++) {
      if (steps[i] !== board.farm_steps[i]) { bad.push(`${row.slug} step ${i + 1}: page and board differ`); break; }
    }
    if (bad.length > 10) break;
  }
  return { bad, rows: window.RADAR.rows.length };
}, rows);
console.log(`page model vs board.json: ${check2.rows} rows compared, ${check2.bad.length} mismatches`);
for (const b of check2.bad) console.log('  MISMATCH:', b);

// 2. Screenshots.
async function shot(name, url, viewport) {
  if (viewport) await page.setViewportSize(viewport);
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForTimeout(600);
  const path = join(repo, 'screenshots', name);
  await page.screenshot({ path, type: 'png' });
  const bytes = statSync(path).size;
  console.log(`${name}: ${bytes} bytes${bytes > 524288 ? ' — OVER the 512 KiB cap' : bytes > 350 * 1024 ? ' — over the 350 KB target' : ''}`);
}

await shot('1-board.png', `file://${out}/dashboard/index.html?v=1`);
await shot('2-detail.png', `file://${out}/dashboard/index.html?v=2#p=${encodeURIComponent(rank1.slug)}`, { width: 1440, height: 1080 });
await shot('3-filtered.png', `file://${out}/dashboard/index.html?v=3#category=${encodeURIComponent(filteredCategory)}`, { width: 1440, height: 900 });

await browser.close();
console.log(`detail shot is rank 1: ${rank1.name} (${rank1.slug}); filtered shot is category ${filteredCategory}`);
console.log(check2.bad.length === 0 ? 'PAGE MODEL MATCHES BOARD' : 'PAGE MODEL DIFFERS — fix before submitting');
process.exit(check2.bad.length === 0 ? 0 : 1);
