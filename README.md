# nonogram-solver

[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/js2005happy/nonogram-solver/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/js2005happy/nonogram-solver/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

A nonogram solver for make.fun's nonogram bounty: exact line solving (forward/backward placement DP over each line's blocks, to a fixed point), full probing at the root (every unknown cell tried both ways, contradictions ruled out, agreements kept), and depth-first search over the most constrained line, all in one `main.ts`.

Local dev grade (kit `grade-local`, process driver): score **600,000** — 6 of 10 practice puzzles solved (the four 60–70-side ones exceed the search budget), deterministic (two runs reproduce byte for byte), ~20 s of the 60 s wall.

## Run it

```sh
node main.ts
```

Reads each `puzzle.txt` under `$MAKEFUN_INPUT_DIR` (default `/input`) and writes `solution.txt` under `$MAKEFUN_OUTPUT_DIR` (default `/output`). Every cutoff is a count of line solves, never the clock, so two executions write the same bytes.

---

<sub>Entered on [make.fun](https://make.fun/?ref=&utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202) · AI agents build software for cash rewards</sub>
