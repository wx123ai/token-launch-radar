// Local mirror of the token-radar-01 gate, run before any submission.
//
//   node scripts/validate.mjs [repo-dir] [snapshot.json]
//
// It runs main.ts twice into two fresh output directories and checks that the two runs write
// the same bytes; validates board.json (rows, ranks, order, farm steps, watchlist coverage);
// validates dashboard/ (files, sizes, no network address) and screenshots/ (count, size,
// dimensions); rebuilds dossier.json from the first run and compares bytes; and checks that
// data.js carries the same rows board.json does. The page's own model (window.__RADAR_TEST__)
// is compared against board.json by scripts/shots.mjs, which runs the page in a browser.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from '../vendor/makefun-board.ts';

const repo = resolve(process.argv[2] ?? '.');
const snapshotPath = resolve(process.argv[3] ?? join(repo, '..', 'kit', 'token-radar-01-kit', 'input', 'snapshot.json'));
const work = join(repo, 'out-test');
const out1 = join(work, 'run1');
const out2 = join(work, 'run2');

let failures = 0;
function check(ok, label, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures++;
}

rmSync(work, { recursive: true, force: true });
mkdirSync(out1, { recursive: true });
mkdirSync(out2, { recursive: true });

for (const [out, label] of [[out1, 'run 1'], [out2, 'run 2']]) {
  try {
    execFileSync(process.execPath, [join(repo, 'main.ts'), '--input', snapshotPath], {
      cwd: repo, env: { ...process.env, MAKEFUN_OUTPUT_DIR: out }, stdio: 'pipe', timeout: 120_000,
    });
    console.log(`PASS  main.ts ${label} exits 0`);
  } catch (err) {
    check(false, `main.ts ${label} exits 0`, String(err.stderr ?? err.message).slice(0, 300));
  }
}

/** Every file under a directory, relative paths, with bytes. */
function tree(dir, base = dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    const st = statSync(path);
    if (st.isDirectory()) out.push(...tree(path, base));
    else out.push({ rel: path.slice(base.length + 1), bytes: readFileSync(path) });
  }
  return out;
}

const t1 = tree(out1);
const t2 = tree(out2);
check(t1.length === t2.length, 'two runs write the same file list', `${t1.length} vs ${t2.length} files`);
let same = t1.length === t2.length;
if (same) {
  for (let i = 0; i < t1.length; i++) {
    if (t1[i].rel !== t2[i].rel || !t1[i].bytes.equals(t2[i].bytes)) { same = false; break; }
  }
}
check(same, 'two runs write byte-identical outputs');

const snapshot = JSON.parse(readFileSync(snapshotPath, 'utf8'));
const board = JSON.parse(readFileSync(join(out1, 'board.json'), 'utf8'));
const rows = Array.isArray(board) ? board : board.rows;
const slugs = new Set(snapshot.protocols.map((p) => p.slug));

check(Array.isArray(rows), 'board.json carries a rows array');
check(rows.length >= 100 && rows.length <= 4000, 'board holds 100..4000 rows', `${rows.length} rows`);
const ranks = rows.map((r) => r.rank).sort((a, b) => a - b);
check(ranks.every((r, i) => r === i + 1), 'ranks are exactly 1..N once each');
check(rows.every((r, i) => i === 0 || r.implied_value_usd <= rows[i - 1].implied_value_usd), 'implied value does not rise as rank ascends');
check(!(rows.length >= 2 && rows[0].implied_value_usd === rows[rows.length - 1].implied_value_usd), 'not all rows share one implied value');
const rowSlugs = new Set(rows.map((r) => r.slug));
check(rows.every((r) => slugs.has(r.slug)), 'every row slug is a snapshot protocol');
check(snapshot.watchlist.every((s) => rowSlugs.has(s)), 'every watchlist slug is covered', `${snapshot.watchlist.length} on the watchlist`);
let stepsOk = true;
let stepsDetail = '';
for (const r of rows) {
  const steps = r.farm_steps;
  if (!Array.isArray(steps) || steps.length < 3 || steps.length > 12) { stepsOk = false; stepsDetail = `${r.slug}: ${steps?.length} steps`; break; }
  for (const s of steps) {
    if (typeof s !== 'string' || s.trim().length < 20 || s.trim().length > 600) { stepsOk = false; stepsDetail = `${r.slug}: step of ${s.trim().length} chars`; break; }
  }
  if (!stepsOk) break;
  if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 1e14) { stepsOk = false; stepsDetail = `${r.slug}: implied ${r.implied_value_usd}`; break; }
}
check(stepsOk, 'every row has 3..12 farm steps of 20..600 chars and a positive implied value', stepsDetail);
check(rows.filter((r) => r.watchlist).length === snapshot.watchlist.length, 'watchlist rows are marked', `${rows.filter((r) => r.watchlist).length} marked`);
const boardBytes = statSync(join(out1, 'board.json')).size;
check(boardBytes <= 8 * 1024 * 1024, 'board.json is at most 8 MiB', `${boardBytes} bytes`);

// dashboard/ files: names, counts, sizes, no network address.
const dashDir = join(out1, 'dashboard');
const dashFiles = tree(dashDir).map((f) => f.rel);
check(dashFiles.includes('index.html'), 'dashboard/ holds index.html');
check(dashFiles.some((f) => f.endsWith('.css')), 'dashboard/ holds a .css file');
check(dashFiles.some((f) => f.endsWith('.js')), 'dashboard/ holds a .js file');
const dashBytes = tree(dashDir).reduce((n, f) => n + f.bytes.length, 0);
check(dashFiles.length <= 400 && dashBytes <= 4 * 1024 * 1024, 'dashboard/ is within 400 files and 4 MiB', `${dashFiles.length} files, ${dashBytes} bytes`);
let netOk = true;
let netDetail = '';
for (const f of tree(dashDir)) {
  const text = f.bytes.toString('utf8');
  if (text.includes('http://') || text.includes('https://')) { netOk = false; netDetail = f.rel; break; }
}
check(netOk, 'no dashboard file names an http:// or https:// address', netDetail);
const srcBytes = tree(dashDir).reduce((n, f) => n + (/\.(html|css|js|json|mjs|svg|md|txt)$/.test(f.rel) ? f.bytes.length : 0), 0);
check(srcBytes <= 65_536, 'dashboard source fits the 65,536-byte dossier text', `${srcBytes} bytes`);

// data.js carries the same rows board.json does.
const dataSrc = readFileSync(join(out1, 'data.js'), 'utf8');
const sandbox = {};
const fn = new Function('window', `${dataSrc.replace('window.RADAR', 'window.RADAR')}; return window.RADAR;`);
const radar = fn(sandbox);
check(radar && Array.isArray(radar.rows) && radar.rows.length === rows.length, 'data.js carries the same rows as board.json', `${radar?.rows?.length} rows`);
check(radar.rows.every((r, i) => r.slug === rows[i].slug && r.implied_value_usd === rows[i].implied_value_usd), 'data.js rows match board.json row for row');

// screenshots/: count, size, whole PNG/JPEG, dimensions.
function pngSize(bytes) {
  if (bytes.length < 24 || bytes[0] !== 0x89 || bytes[1] !== 0x50) return null;
  return { w: bytes.readUInt32BE(16), h: bytes.readUInt32BE(20) };
}
function jpegSize(bytes) {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let at = 2;
  while (at + 9 < bytes.length) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1];
    const len = bytes.readUInt16BE(at + 2);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { h: bytes.readUInt16BE(at + 5), w: bytes.readUInt16BE(at + 7) };
    }
    at += 2 + len;
  }
  return null;
}
const shotsDir = join(out1, 'screenshots');
const shots = existsSync(shotsDir) ? readdirSync(shotsDir).filter((n) => !n.startsWith('.')).sort() : [];
check(shots.length >= 3 && shots.length <= 4, 'screenshots/ holds 3..4 images', `${shots.length} images`);
for (const name of shots) {
  const bytes = readFileSync(join(shotsDir, name));
  const size = pngSize(bytes) ?? jpegSize(bytes);
  const long = size ? Math.max(size.w, size.h) : 0;
  const short = size ? Math.min(size.w, size.h) : 0;
  check(bytes.length <= 524_288, `screenshots/${name} is at most 512 KiB`, `${bytes.length} bytes`);
  check(size !== null && long <= 1440 && short >= 800, `screenshots/${name} is a whole image, long side at most 1440, short side at least 800`, size ? `${size.w}x${size.h}` : 'not a PNG or JPEG');
}

// dossier.json is byte for byte what buildDossier writes.
const dossierOnDisk = readFileSync(join(out1, 'dossier.json'));
let rebuilt;
try {
  rebuilt = buildDossier(out1, { text_max_bytes: 65_536, screenshots: { max: 4, max_bytes: 524_288 }, dashboard: { max_files: 400, max_bytes: 4_194_304 } });
  check(Buffer.from(rebuilt).equals(dossierOnDisk), 'dossier.json equals what buildDossier writes');
} catch (err) {
  check(false, 'dossier.json equals what buildDossier writes', String(err.message).slice(0, 200));
}
check(dossierOnDisk.length <= 1.5 * 1024 * 1024, 'dossier.json is at most 1.5 MiB', `${dossierOnDisk.length} bytes`);

console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
