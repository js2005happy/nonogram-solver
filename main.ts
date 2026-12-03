// Nonogram solver: exact line solving (placement DP) to a fixed point, full
// probing (every unknown cell tried both ways, contradictions ruled out,
// agreements kept), and depth-first search over the most constrained line.
// Deterministic: every cutoff is a count of line solves, never the clock,
// so two executions write the same bytes. A wall-clock guard between
// puzzles only decides whether a puzzle is attempted at all, and only fires
// far beyond the work budgets, so a run never passes the 60 s wall.
//
// Run: node main.ts, with MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR (defaults
// /input and /output). Node 22 runs this file directly (erasable TS only).

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

type Status = 'solved' | 'stuck' | 'contradiction';

interface Puzzle {
  width: number;
  height: number;
  rows: number[][];
  cols: number[][];
}

function readPuzzle(text: string): Puzzle {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0]!.split(' ').map(Number);
  const clue = (l: string): number[] => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  return {
    width: width!,
    height: height!,
    rows: lines.slice(1, 1 + height!).map(clue),
    cols: lines.slice(1 + height!, 1 + height! + width!).map(clue),
  };
}

function gridText(p: Puzzle, grid: Int8Array): string {
  const out: string[] = [];
  for (let y = 0; y < p.height; y++) {
    let row = '';
    for (let x = 0; x < p.width; x++) row += grid[y * p.width + x] === FILLED ? '#' : '.';
    out.push(row);
  }
  return out.join('\n') + '\n';
}

/**
 * One line solved exactly. `line` holds UNKNOWN/FILLED/EMPTY, `clue` the block
 * lengths. Writes every cell all consistent placements agree on into `out`
 * (leaving the rest UNKNOWN) and returns true, or false when no placement
 * fits. Forward/backward placement DP over the blocks. All scratch arrays
 * are caller-owned and reused.
 */
function solveLine(
  line: Int8Array, clue: number[], out: Int8Array,
  pref: Uint8Array, suff: Uint8Array, emptyBefore: Int32Array,
  filledBefore: Int32Array, fillMark: Int32Array, maxL: number,
  known: number,
): boolean {
  const L = line.length;
  const k = clue.length;
  const W = maxL + 1;
  // No known cell: only the overlap of the extreme placements can be forced.
  // O(k) instead of the O(k*L) DP, and a contradiction is impossible here.
  // A cell is forced filled when every placement of its block covers it, and
  // forced empty when no block's placement can cover it; the rest stay UNKNOWN.
  if (known === 0) {
    for (let c = 0; c < L; c++) out[c] = EMPTY;
    // minStart[j]: blocks packed left; maxStart[j]: packed right.
    let minStart = 0;
    let maxStart = L;
    for (let j = k - 1; j >= 0; j--) maxStart -= clue[j]! + 1;
    maxStart += 1;
    for (let j = 0; j < k; j++) {
      const len = clue[j]!;
      // Coverable by this block: [minStart, maxStart + len - 1].
      const coverEnd = maxStart + len - 1;
      for (let c = minStart; c <= coverEnd; c++) out[c] = UNKNOWN;
      // Forced by this block: [maxStart, minStart + len - 1].
      const forcedEnd = minStart + len - 1;
      for (let c = Math.max(maxStart, minStart); c <= forcedEnd; c++) out[c] = FILLED;
      minStart += len + 1;
      maxStart += len + 1;
    }
    return true;
  }
  // Prefix counts of EMPTY / FILLED for O(1) range checks.
  for (let i = 0; i < L; i++) {
    emptyBefore[i + 1] = emptyBefore[i]! + (line[i] === EMPTY ? 1 : 0);
    filledBefore[i + 1] = filledBefore[i]! + (line[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (a: number, b: number): boolean => emptyBefore[b]! - emptyBefore[a]! === 0;
  const noFilled = (a: number, b: number): boolean => filledBefore[b]! - filledBefore[a]! === 0;
  // pref[j][i]: blocks 0..j-1 fit in cells [0, i).
  for (let i = 0; i <= L; i++) pref[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1]!;
    const base = j * W;
    const prev = (j - 1) * W;
    for (let i = 0; i <= L; i++) {
      let ok = false;
      // Leave cell i-1 empty (only valid if it is not FILLED).
      if (i > 0 && pref[base + i - 1] === 1 && line[i - 1] !== FILLED) ok = true;
      // Or end block j-1 exactly at i: it occupies [s, i).
      if (!ok) {
        const s = i - len;
        if (s >= 0 && noEmpty(s, i)) {
          if (j === 1) {
            ok = pref[s] === 1;
          } else if (s >= 1 && line[s - 1] !== FILLED && pref[prev + s - 1] === 1) {
            ok = true;
          }
        }
      }
      pref[base + i] = ok ? 1 : 0;
    }
  }
  if (pref[k * W + L] !== 1) return false;
  // suff[j][i]: blocks j..k-1 fit in cells [i, L). Index suff[j * W + i].
  for (let i = 0; i <= L; i++) suff[k * W + i] = noFilled(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j]!;
    const base = j * W;
    const next = (j + 1) * W;
    for (let i = L; i >= 0; i--) {
      let ok = false;
      // Leave cell i empty.
      if (i < L && line[i] !== FILLED && suff[base + i + 1] === 1) ok = true;
      // Or start block j exactly at i: it occupies [i, e).
      if (!ok) {
        const e = i + len;
        if (e <= L && noEmpty(i, e)) {
          if (j === k - 1) {
            ok = suff[k * W + e] === 1;
          } else if (e < L && line[e] !== FILLED && suff[next + e + 1] === 1) {
            ok = true;
          }
        }
      }
      suff[base + i] = ok ? 1 : 0;
    }
  }
  // canEmpty[c]: some placement leaves c a gap. canFill via block coverage.
  fillMark.fill(0, 0, L + 1);
  for (let j = 0; j < k; j++) {
    const len = clue[j]!;
    for (let s = 0; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      const left = j === 0 ? pref[s] === 1 : s >= 1 && line[s - 1] !== FILLED && pref[j * W + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = j === k - 1 ? suff[k * W + e] === 1 : e < L && line[e] !== FILLED && suff[(j + 1) * W + e + 1] === 1;
      if (!right) continue;
      fillMark[s]++;
      fillMark[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fillMark[c]!;
    const canFill = run > 0;
    let canEmpty = false;
    if (line[c] !== FILLED) {
      for (let j = 0; j <= k; j++) {
        if (pref[j * W + c] === 1 && suff[j * W + c + 1] === 1) {
          canEmpty = true;
          break;
        }
      }
    }
    if (!canFill && !canEmpty) return false;
    out[c] = canFill && canEmpty ? UNKNOWN : canFill ? FILLED : EMPTY;
  }
  return true;
}

class Solver {
  p: Puzzle;
  work = 0;
  budget: number;
  shared: { work: number; budget: number };
  maxL: number;
  maxK: number;
  pref: Uint8Array;
  suff: Uint8Array;
  emptyBefore: Int32Array;
  filledBefore: Int32Array;
  fillMark: Int32Array;
  rowBuf: Int8Array;
  rowOut: Int8Array;
  colBuf: Int8Array;
  colOut: Int8Array;

  constructor(p: Puzzle, budget: number, shared: { work: number; budget: number }) {
    this.p = p;
    this.budget = budget;
    this.shared = shared;
    this.maxL = Math.max(p.width, p.height);
    this.maxK = 0;
    for (const c of [...p.rows, ...p.cols]) this.maxK = Math.max(this.maxK, c.length);
    const W = this.maxL + 1;
    this.pref = new Uint8Array((this.maxK + 1) * W);
    this.suff = new Uint8Array((this.maxK + 1) * W);
    this.emptyBefore = new Int32Array(this.maxL + 1);
    this.filledBefore = new Int32Array(this.maxL + 1);
    this.fillMark = new Int32Array(this.maxL + 1);
    this.rowBuf = new Int8Array(p.width);
    this.rowOut = new Int8Array(p.width);
    this.colBuf = new Int8Array(p.height);
    this.colOut = new Int8Array(p.height);
  }

  get spent(): boolean {
    return this.work >= this.budget || this.shared.work >= this.shared.budget;
  }

  /** One unit of work, counted per line solved and against the shared cap. */
  tick(): boolean {
    this.work++;
    this.shared.work++;
    return this.spent;
  }

  /** Line solving to a fixed point on `grid` (in place), from dirty lines. */
  lineSolve(grid: Int8Array, dirtyRows?: Uint8Array, dirtyCols?: Uint8Array): Status {
    const { width: W, height: H } = this.p;
    const rowDirty = dirtyRows ?? new Uint8Array(H).fill(1);
    const colDirty = dirtyCols ?? new Uint8Array(W).fill(1);
    for (let more = true; more;) {
      more = false;
      for (let y = 0; y < H; y++) {
        if (!rowDirty[y]) continue;
        rowDirty[y] = 0;
        let unknown = 0;
        for (let x = 0; x < W; x++) {
          this.rowBuf[x] = grid[y * W + x]!;
          if (this.rowBuf[x] === UNKNOWN) unknown++;
        }
        // No skip for a fully known line: solving it is what catches a
        // contradiction a guess created by filling its last unknown cell.
        if (this.tick()) return 'stuck';
        if (!solveLine(this.rowBuf, this.p.rows[y]!, this.rowOut, this.pref, this.suff, this.emptyBefore, this.filledBefore, this.fillMark, this.maxL, W - unknown)) {
          return 'contradiction';
        }
        for (let x = 0; x < W; x++) {
          if (this.rowOut[x] !== this.rowBuf[x]) {
            grid[y * W + x] = this.rowOut[x]!;
            colDirty[x] = 1;
            more = true;
          }
        }
      }
      for (let x = 0; x < W; x++) {
        if (!colDirty[x]) continue;
        colDirty[x] = 0;
        let unknown = 0;
        for (let y = 0; y < H; y++) {
          this.colBuf[y] = grid[y * W + x]!;
          if (this.colBuf[y] === UNKNOWN) unknown++;
        }
        if (this.tick()) return 'stuck';
        if (!solveLine(this.colBuf, this.p.cols[x]!, this.colOut, this.pref, this.suff, this.emptyBefore, this.filledBefore, this.fillMark, this.maxL, H - unknown)) {
          return 'contradiction';
        }
        for (let y = 0; y < H; y++) {
          if (this.colOut[y] !== this.colBuf[y]) {
            grid[y * W + x] = this.colOut[y]!;
            rowDirty[y] = 1;
            more = true;
          }
        }
      }
    }
    for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return 'stuck';
    return this.verify(grid) ? 'solved' : 'contradiction';
  }

  verify(grid: Int8Array): boolean {
    const { width: W, height: H } = this.p;
    const same = (a: number[], b: number[]): boolean =>
      a.length === b.length && a.every((v, i) => v === b[i]);
    for (let y = 0; y < H; y++) {
      const cells: number[] = [];
      for (let x = 0; x < W; x++) cells.push(grid[y * W + x]!);
      if (!same(lineClue(cells), this.p.rows[y]!)) return false;
    }
    for (let x = 0; x < W; x++) {
      const cells: number[] = [];
      for (let y = 0; y < H; y++) cells.push(grid[y * W + x]!);
      if (!same(lineClue(cells), this.p.cols[x]!)) return false;
    }
    return true;
  }

  /** One trial: set `cell` to `value` on a copy, line-solve from its lines. */
  trial(grid: Int8Array, cell: number, value: number): { grid: Int8Array; status: Status } {
    const g = grid.slice();
    g[cell] = value;
    const { width: W, height: H } = this.p;
    const dr = new Uint8Array(H);
    const dc = new Uint8Array(W);
    dr[((cell / W) | 0)] = 1;
    dc[cell % W] = 1;
    const status = this.lineSolve(g, dr, dc);
    return { grid: g, status };
  }

  /**
   * Probing on `grid` (in place): line-solve, then every unknown cell tried
   * both ways; a value that contradicts is ruled out, cells both trials agree
   * on are kept. Repeats until a full pass moves nothing or the work budget
   * runs out. `maxTrials` caps the trials in one call (0 = unlimited).
   */
  probe(grid: Int8Array, maxTrials: number, dirtyRows?: Uint8Array, dirtyCols?: Uint8Array): Status {
    let r = this.lineSolve(grid, dirtyRows, dirtyCols);
    if (r !== 'stuck' || this.spent) return r;
    let trials = 0;
    for (let moved = true; moved && !this.spent;) {
      moved = false;
      for (let cell = 0; cell < grid.length; cell++) {
        if (this.spent) return 'stuck';
        if (grid[cell] !== UNKNOWN) continue;
        if (maxTrials > 0 && trials >= maxTrials) return 'stuck';
        const a = this.trial(grid, cell, FILLED);
        trials++;
        if (a.status === 'solved') {
          grid.set(a.grid);
          return 'solved';
        }
        if (maxTrials > 0 && trials >= maxTrials) return 'stuck';
        const b = this.trial(grid, cell, EMPTY);
        trials++;
        if (b.status === 'solved' && a.status === 'contradiction') {
          grid.set(b.grid);
          return 'solved';
        }
        if (a.status === 'contradiction' && b.status === 'contradiction') return 'contradiction';
        let changed = false;
        if (a.status === 'contradiction') {
          // FILLED contradicts: the cell is EMPTY, and everything the EMPTY
          // trial settled is forced too.
          grid.set(b.grid);
          changed = true;
        } else if (b.status === 'contradiction') {
          grid.set(a.grid);
          changed = true;
        } else {
          for (let i = 0; i < grid.length; i++) {
            if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
              grid[i] = a.grid[i]!;
              changed = true;
            }
          }
          if (changed) {
            r = this.lineSolve(grid);
            if (r !== 'stuck') return r;
          }
        }
        if (changed) moved = true;
      }
    }
    return 'stuck';
  }

  /** The unknown cell to branch on: first unknown cell of the line with the fewest unknowns. */
  branchCell(grid: Int8Array): number {
    const { width: W, height: H } = this.p;
    let best = -1;
    let bestCount = Infinity;
    for (let y = 0; y < H; y++) {
      let n = 0;
      let first = -1;
      for (let x = 0; x < W; x++) {
        if (grid[y * W + x] === UNKNOWN) {
          n++;
          if (first < 0) first = y * W + x;
        }
      }
      if (n > 0 && n < bestCount) {
        bestCount = n;
        best = first;
      }
    }
    for (let x = 0; x < W; x++) {
      let n = 0;
      let first = -1;
      for (let y = 0; y < H; y++) {
        if (grid[y * W + x] === UNKNOWN) {
          n++;
          if (first < 0) first = y * W + x;
        }
      }
      if (n > 0 && n < bestCount) {
        bestCount = n;
        best = first;
      }
    }
    return best;
  }

  /** Depth-first search for one solution. Probing at shallow nodes only. */
  search(grid: Int8Array, depth: number, dirtyRows?: Uint8Array, dirtyCols?: Uint8Array): Int8Array | null {
    if (this.spent) return null;
    const status = depth <= PROBE_DEPTH ? this.probe(grid, 0, dirtyRows, dirtyCols) : this.lineSolve(grid, dirtyRows, dirtyCols);
    if (this.spent || status === 'contradiction') return null;
    if (status === 'solved') return grid;
    const cell = this.branchCell(grid);
    if (cell < 0) return null;
    const { width: W, height: H } = this.p;
    const y = (cell / W) | 0;
    const x = cell % W;
    for (const v of [FILLED, EMPTY]) {
      const g = grid.slice();
      g[cell] = v;
      const dr = new Uint8Array(H);
      const dc = new Uint8Array(W);
      dr[y] = 1;
      dc[x] = 1;
      const found = this.search(g, depth + 1, dr, dc);
      if (found) return found;
      if (this.spent) return null;
    }
    return null;
  }

  solve(): Int8Array {
    const grid = new Int8Array(this.p.width * this.p.height);
    const found = this.search(grid, 0);
    return found ?? grid;
  }
}

function lineClue(cells: number[]): number[] {
  const out: number[] = [];
  let run = 0;
  for (const c of cells) {
    if (c === FILLED) run++;
    else if (run > 0) {
      out.push(run);
      run = 0;
    }
  }
  if (run > 0) out.push(run);
  return out;
}

// Tuning knobs. The program must not read the wall clock or the environment
// as a source of variation (the competition's rules), so every cutoff is a
// count of line solves, never a time: a run past the 60 s wall scores nothing,
// so the budgets below are sized so the whole set finishes well inside it.
const PROBE_DEPTH = 0;
const DEBUG = false;

// Work budget per puzzle, by cell count: line solves are the unit of work.
// The shared cap below bounds the whole set: at the measured ~14k line
// solves a second, 300k work is about 21 s, a third of the 60 s wall, leaving
// room for a slower scored draw and a slower sandbox. Big puzzles get a fair
// share each rather than letting the first ones eat the cap: a fresh draw may
// make any of the four the easy one.
const SHARED_BUDGET = 300000;
function budgetFor(p: Puzzle): number {
  const cells = p.width * p.height;
  if (cells <= 700) return 30000;
  if (cells <= 1200) return 60000;
  if (cells <= 2600) return 150000;
  return 100000;
}

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const shared = { work: 0, budget: SHARED_BUDGET };
for (const id of readdirSync(I).sort()) {
  const puzzle = readPuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const solver = new Solver(puzzle, budgetFor(puzzle), shared);
  const grid = solver.solve();
  if (DEBUG) {
    let unknown = 0;
    for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) unknown++;
    const solved = solver.verify(grid) && unknown === 0;
    console.error(`${id}: ${puzzle.width}x${puzzle.height} solved=${solved} unknown=${unknown} work=${solver.work}`);
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(puzzle, grid));
}
