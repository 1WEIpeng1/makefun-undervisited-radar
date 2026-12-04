# Undervisited Radar

[![make.fun · u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![rank](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/1WEIpeng1/makefun-undervisited-radar/rank.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)
[![reward](https://make.fun/badge/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4/1WEIpeng1/makefun-undervisited-radar/reward.svg)](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4)

An offline forecaster for the [make.fun "Undervisited Radar: Rank the Next Roblox Breakout" bounty](https://make.fun/bounty/u-janzen-madsen-2-undervisited-radar-rank-the-next-3384a9d4). It reads one JSON snapshot of Roblox game records and writes a ranked shortlist of the games under 25,000 total visits most likely to pass 100,000 visits within the next 30 days.

## How it ranks

A game breaks out when its daily visits keep growing fast enough for long enough. The program scores each eligible game on a fitted linear model over twelve features, all computed from the snapshot alone:

- **Robust growth** — the Theil–Sen slope of log daily visits over the 14 days (median of pairwise slopes, so one wild day cannot move it), clipped to [0, 0.35] a day. The steepest slopes belong to two-day launches and single-day spikes, not to breakouts, so they are capped rather than rewarded.
- **Recent level** — log of the median of the last three non-zero days. Growth from near zero rarely reaches 100k.
- **Staying power** — favorites / visits and average session length. In the practice data, the games that kept growing had markedly higher favorite rates and longer sessions than the ones that stalled.
- **Steadiness** — the 7-day slope minus the first-7-day slope. Games growing at a roughly constant rate beat both the ones still accelerating off a launch and the ones already fading.
- **Spike guard** — the max of the last 7 days over their median (floor 20, cap 5). A ratio over 3 means one day carried the week, so the game is penalised; a ratio between 1.8 and 3 is a mild plus.
- **Interaction** — growth counts more when the level is already high.
- **New launches** (5 or fewer days with visits) get no growth credit from their slope, which is an artefact of the zeros before release; they are judged on their recent level alone.

Only games scoring above 8.5 are emitted, at most 8 of them. A week with no strong grower gets an empty list: on a week where nothing breaks out any pick scores 0, so staying silent is worth more than guessing.

The weights were fitted on the kit's 12 public practice snapshots (whose outcomes are known) and checked with the kit's own checker on all 13 public examples.

## How to run it

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=input MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` (Node 22, standard library only) reads the single `*.in` file in `MAKEFUN_INPUT_DIR` (default `/input`) and writes `{"ranked": [...]}` to the matching `*.out` file in `MAKEFUN_OUTPUT_DIR` (default `/output`). Deterministic: no clock, no randomness, no network, no environment reads except the two `MAKEFUN_*` directories; ties break by numeric game id, so two runs write the same bytes. One case runs in ~0.2 s, well inside the 2 s cap.

## Development results (public examples, kit checker)

**68 / 100 points**: the brief example scores 1.0 (4 pts), and 8 of the 12 practice snapshots pass at the 0.4 bar (8 pts each). Per-case checker scores: ex1 1.00; p01 0.00, p02 0.61, p03 0.47, p04 0.21, p05 0.39, p06 0.17, p07 0.47, p08 0.80, p09 0.57; p10, p11, p12 1.00 (all three no-breakout weeks correctly answered with an empty list).

Built by [1WEIpeng1](https://github.com/1WEIpeng1) · make.fun referral code `e9tba3gz`
