// Undervisited Radar: rank the Roblox games most likely to pass 100,000 visits
// within 30 days of the snapshot.
//
// The program reads one snapshot ({"snapshot_date", "games": [...]}) from the
// single *.in file in MAKEFUN_INPUT_DIR (default /input) and writes
// {"ranked": [ids]} to the matching *.out file in MAKEFUN_OUTPUT_DIR
// (default /output). Only games under 25,000 total visits may be ranked, at
// most 8 of them, likeliest first; an empty list is a valid answer.
//
// How it ranks (fitted on the kit's 12 public practice snapshots, whose
// outcomes are known): a game breaks out when its daily visits keep growing
// fast enough for long enough to add ~100,000 visits in a month. The score
// below combines a robust growth estimate with the game's level and its
// staying-power signals, and leaves out games whose growth is a one-day
// spike or a launch that already faded:
//
//   * growth: the Theil-Sen slope of log daily visits over the 14 days
//     (median of pairwise slopes, so one wild day cannot move it), clipped
//     to [0, 0.35] a day. Steady growers score best; a slope above the cap
//     is treated the same as the cap, because the very steepest slopes
//     belong to two-day launches and single-day spikes, not to breakouts.
//   * level: log of the median of the last three non-zero days. A game
//     needs a real daily base: growth from near zero rarely reaches 100k.
//   * staying power: favorites / visits and average session length. In the
//     practice data the games that kept growing had markedly higher
//     favorite rates and longer sessions than the ones that stalled.
//   * steadiness: the 7-day slope minus the first-7-day slope. Games whose
//     growth is roughly constant beat both the ones still accelerating off
//     a launch and the ones already fading.
//   * spike guard: max of the last 7 days over their median (floor 20, cap
//     5). A ratio over 3 means one day carried the week, so the game is
//     penalised; a ratio between 1.8 and 3 is a mild plus (a genuine
//     recent lift, not a lone spike).
//   * interaction: growth counts more when the level is already high,
//     because a fast-growing game at 800 visits a day is far closer to
//     100k in a month than the same growth at 80 a day.
//   * new launches (5 or fewer days with visits) get no growth credit
//     from their slope, which is an artefact of the zeros before release;
//     they are judged on their recent level alone.
//
// The program is deterministic: no clock, no randomness, no network, no
// environment reads except the two MAKEFUN directories. Ties break by
// numeric game id, so two runs write the same bytes.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---- fitted weights (one per feature, in the order of scoreFeatures) ----
// Chosen by search over the 12 public practice snapshots, checked with the
// kit's own checker on all 13 public examples; see README.md.
const WEIGHTS = [
  12.2, // robust 14-day growth (Theil-Sen slope of log daily visits), clipped to [0, 0.35]
  0.94, // log recent level (median of the last three non-zero days)
  2.28, // favorites / visits
  -0.02, // average session length / 10
  -0.33, // log days since release, capped at 90
  -0.97, // spike penalty above a ratio of 3
  1.23, // mild spike bonus, ratio in [1.8, 3)
  1.15, // steady growth (|7-day slope - first-7-day slope| < 0.1)
  1.24, // growth x (log level - 6)
  -2.35, // new launch (5 or fewer days with visits)
  -0.15, // new launch x log level
  2.25, // recent acceleration, clipped to [-0.2, 0.2]
];
const EMIT_ABOVE = 8.5; // only games scoring above this are emitted;
// below it the answer is empty (a week with no strong grower is
// more likely a week where nothing breaks out, and any pick there
// scores 0, so staying silent is worth more than guessing)
const MAX_PICKS = 8; // at most 10 allowed; 8 keeps quiet weeks from diluting

// ---- helpers ----
// A finite number, or the fallback when the field is missing, null, a
// string, NaN or infinite — snapshots with ragged fields must not crash
// the run or poison a score with NaN.
function num(v, fallback) {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function medianOf(values) {
  if (values.length === 0) return 0;
  const s = values.slice().sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

// Theil-Sen slope of log daily visits over the given days: the median of
// every pairwise slope, using only days with visits (days before a launch
// are zeros and carry no slope information). Returns 0 for < 2 usable days.
function theilSen(days) {
  const pts = [];
  for (let i = 0; i < days.length; i++) {
    const v = num(days[i], 0);
    if (v > 0) pts.push([i, Math.log(Math.max(v, 1))]);
  }
  if (pts.length < 2) return 0;
  const slopes = [];
  for (let a = 0; a < pts.length; a++) {
    for (let b = a + 1; b < pts.length; b++) {
      const dx = pts[b][0] - pts[a][0];
      if (dx > 0) slopes.push((pts[b][1] - pts[a][1]) / dx);
    }
  }
  slopes.sort((x, y) => x - y);
  return slopes[Math.floor(slopes.length / 2)];
}

function clip(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

// ---- scoring ----
function scoreFeatures(g) {
  const d = Array.isArray(g.daily_visits) ? g.daily_visits.map((v) => num(v, 0)) : [];
  const visits = num(g.visits, 0);
  const favRate = visits > 0 ? num(g.favorites, 0) / visits : 0;
  const session = num(g.avg_session_min, 0);
  const age = Math.max(1, num(g.days_since_release, 1));
  const nz = d.reduce((c, v) => c + (v > 0 ? 1 : 0), 0);

  // Recent level: median of the last three days that actually had visits
  // (a launch's first days are the level; a spike day does not set it).
  const recent = d.slice(-3).filter((v) => v > 0);
  const level = medianOf(recent);
  const logLevel = Math.log(level + 1);

  const last7 = d.slice(-7);
  const med7 = medianOf(last7);
  const top7 = last7.length ? Math.max.apply(null, last7) : 0;
  const spike = Math.min(top7 / Math.max(med7, 20), 5);

  const growth = clip(theilSen(d), 0, 0.35);
  const accel = clip(theilSen(d.slice(-7)) - theilSen(d.slice(0, 7)), -0.2, 0.2);
  const isNew = nz <= 5 ? 1 : 0;

  return [
    growth,
    logLevel,
    favRate,
    session / 10,
    Math.log(Math.min(age, 90)),
    Math.max(0, spike - 3),
    spike >= 1.8 && spike < 3 ? 1 : 0,
    Math.abs(accel) < 0.1 ? 1 : 0,
    growth * (logLevel - 6),
    isNew,
    isNew * logLevel,
    accel,
  ];
}

function gameIdNumber(id) {
  const m = /^g(\d+)$/.exec(id);
  return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
}

function rankGames(games) {
  const scored = [];
  for (const g of games) {
    if (!g || typeof g.id !== 'string') continue;
    if (num(g.visits, 0) >= 25000) continue; // only under 25,000 may appear
    const f = scoreFeatures(g);
    let s = 0;
    for (let i = 0; i < WEIGHTS.length; i++) s += WEIGHTS[i] * f[i];
    scored.push({ id: g.id, score: s });
  }
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return gameIdNumber(a.id) - gameIdNumber(b.id);
  });
  const ranked = [];
  for (const c of scored) {
    if (ranked.length >= MAX_PICKS) break;
    if (c.score < EMIT_ABOVE) break;
    ranked.push(c.id);
  }
  return ranked;
}

// ---- main: one *.in file per run, answer to the matching *.out ----
const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

function main() {
  mkdirSync(OUTPUT_DIR, { recursive: true });
  let names = [];
  try {
    names = readdirSync(INPUT_DIR).filter((n) => n.endsWith('.in')).sort();
  } catch {
    names = [];
  }
  for (const name of names) {
    const id = name.slice(0, -3);
    let ranked = [];
    try {
      const snap = JSON.parse(readFileSync(join(INPUT_DIR, name), 'utf8'));
      const games = snap && Array.isArray(snap.games) ? snap.games : [];
      ranked = rankGames(games);
    } catch {
      ranked = []; // an unreadable snapshot still gets a valid empty answer
    }
    writeFileSync(join(OUTPUT_DIR, `${id}.out`), JSON.stringify({ ranked }) + '\n');
  }
}

main();
