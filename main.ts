// Rubik's Cube solver — my own implementation of Herbert Kociemba's two-phase
// algorithm, written from scratch for this entry.
//
// How it works (no copied solver code; the cube model below is the standard
// Kociemba cubie description of the puzzle itself):
//   Phase 1: bring the cube into the subgroup H (all corners and edges
//   oriented, the four middle-slice edges inside the middle slice) using any
//   of the 18 face turns. Coordinates: corner twist (3^7), edge flip (2^11),
//   middle-slice edge placement (C(12,4)).
//   Phase 2: solve inside H using only U/D quarter turns and R/L/F/B half
//   turns. Coordinates: corner permutation (8!), U/D edge permutation (8!),
//   middle-slice edge permutation (4!).
//   Pruning tables (flip+slice, twist+slice, corner+slice, edge+slice) are
//   built at run time by breadth-first search from the solved state, so the
//   repository stays small and the program is fully deterministic: the search
//   is cut off by a fixed node budget, never by the clock, so two runs write
//   byte-identical outputs.
//
// Search: for a target total length L (22, then shorter and shorter while
// the node budget lasts), phase-1 depths are tried in increasing order and
// every phase-1 solution is fed to a phase-2 depth-first search with the
// remaining length. The best solution found is the answer.
//
// Node 22 runs this file directly (erasable TypeScript: it is plain
// JavaScript). No network, no files outside /bot, /input, /output, /tmp.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACE_LETTERS = 'URFDLB';
const MOVE_NAMES = [];
for (let f = 0; f < 6; f++) for (const s of ['', '2', "'"]) MOVE_NAMES.push(FACE_LETTERS[f] + s);
// Move number m: face (m/3|0), power (m%3): 0 quarter, 1 half, 2 counter-quarter.

// ---------------------------------------------------------------------------
// The cubie model: the six quarter-turns as permutations + orientation deltas.
// Corners: 0 URF, 1 UFL, 2 ULB, 3 UBR, 4 DFR, 5 DLF, 6 DBL, 7 DRB.
// Edges:   0 UR, 1 UF, 2 UL, 3 UB, 4 DR, 5 DF, 6 DL, 7 DB, 8 FR, 9 FL, 10 BL, 11 BR.
// A move sends the cubie at position m.cp[to] to position `to`.
const BASIC_CP = [
  [3, 0, 1, 2, 4, 5, 6, 7],
  [4, 1, 2, 0, 7, 5, 6, 3],
  [1, 5, 2, 3, 0, 4, 6, 7],
  [0, 1, 2, 3, 5, 6, 7, 4],
  [0, 2, 6, 3, 4, 1, 5, 7],
  [0, 1, 3, 7, 4, 5, 2, 6],
];
const BASIC_CO = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const BASIC_EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
];
const BASIC_EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

// Facelet layout (Kociemba order: faces U R F D L B, nine facelets each, row
// by row as seen from outside). CORNER_FACELET[i] lists the three facelet
// indices of corner position i; EDGE_FACELET[i] the two of edge position i.
const F = (face, n) => 9 * FACE_LETTERS.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [F('U', 9), F('R', 1), F('F', 3)],
  [F('U', 7), F('F', 1), F('L', 3)],
  [F('U', 1), F('L', 1), F('B', 3)],
  [F('U', 3), F('B', 1), F('R', 3)],
  [F('D', 3), F('F', 9), F('R', 7)],
  [F('D', 1), F('L', 9), F('F', 7)],
  [F('D', 7), F('B', 9), F('L', 7)],
  [F('D', 9), F('R', 9), F('B', 7)],
];
const EDGE_FACELET = [
  [F('U', 6), F('R', 2)],
  [F('U', 8), F('F', 2)],
  [F('U', 4), F('L', 2)],
  [F('U', 2), F('B', 2)],
  [F('D', 6), F('R', 8)],
  [F('D', 2), F('F', 8)],
  [F('D', 4), F('L', 8)],
  [F('D', 8), F('B', 8)],
  [F('F', 6), F('R', 4)],
  [F('F', 4), F('L', 6)],
  [F('B', 6), F('L', 4)],
  [F('B', 4), F('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// The cube a 54-letter facelet string names, or null when it names no cube.
function parseCube(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACE_LETTERS[i]) return null;
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex(
      (cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2,
    );
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    cp[i] = j;
    co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    ep[i] = j;
    eo[i] = o;
  }
  return { cp, co, ep, eo };
}

// ---------------------------------------------------------------------------
// Small tables and coordinate conversions.
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const C = [];
for (let n = 0; n <= 12; n++) {
  C.push(new Array(13).fill(0));
  C[n][0] = 1;
  for (let k = 1; k <= n; k++) C[n][k] = C[n - 1][k - 1] + C[n - 1][k];
}

function twistOf(co) {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + co[i];
  return t;
}
function coOfTwist(t, co) {
  let sum = 0;
  for (let i = 6; i >= 0; i--) {
    co[i] = t % 3;
    sum += co[i];
    t = (t / 3) | 0;
  }
  co[7] = (3 - (sum % 3)) % 3;
}
function flipOf(eo) {
  let f = 0;
  for (let i = 0; i < 11; i++) f = f * 2 + eo[i];
  return f;
}
function eoOfFlip(f, eo) {
  let sum = 0;
  for (let i = 10; i >= 0; i--) {
    eo[i] = f % 2;
    sum += eo[i];
    f = (f / 2) | 0;
  }
  eo[11] = sum % 2;
}
// Slice coordinate: the combination (colex rank) of the four positions that
// hold middle-slice edges. Solved set {8,9,10,11} ranks 494.
function sliceOf(ep) {
  const pos = [];
  for (let p = 0; p < 12; p++) if (ep[p] >= 8) pos.push(p);
  return C[pos[0]][1] + C[pos[1]][2] + C[pos[2]][3] + C[pos[3]][4];
}
function epOfSlice(s, ep) {
  const pos = [];
  let rem = s;
  let k = 4;
  for (let p = 11; p >= 0 && k > 0; p--) {
    if (C[p][k] <= rem) {
      pos.push(p);
      rem -= C[p][k];
      k--;
    }
  }
  pos.reverse();
  const used = new Array(12).fill(false);
  for (let i = 0; i < 4; i++) {
    ep[pos[i]] = 8 + i;
    used[pos[i]] = true;
  }
  let e = 0;
  for (let p = 0; p < 12; p++) if (!used[p]) ep[p] = e++;
}
function cornerOf(cp) {
  let c = 0;
  for (let i = 0; i < 7; i++) {
    let r = 0;
    for (let j = i + 1; j < 8; j++) if (cp[j] < cp[i]) r++;
    c += r * FACT[7 - i];
  }
  return c;
}
function cpOfCorner(c, cp) {
  const avail = [0, 1, 2, 3, 4, 5, 6, 7];
  for (let i = 0; i < 8; i++) {
    const f = FACT[7 - i];
    const r = (c / f) | 0;
    c -= r * f;
    cp[i] = avail.splice(r, 1)[0];
  }
}
function edgeOf(ep) {
  let e = 0;
  for (let i = 0; i < 7; i++) {
    let r = 0;
    for (let j = i + 1; j < 8; j++) if (ep[j] < ep[i]) r++;
    e += r * FACT[7 - i];
  }
  return e;
}
function epOfEdge(e, ep) {
  const avail = [0, 1, 2, 3, 4, 5, 6, 7];
  for (let i = 0; i < 8; i++) {
    const f = FACT[7 - i];
    const r = (e / f) | 0;
    e -= r * f;
    ep[i] = avail.splice(r, 1)[0];
  }
  for (let i = 8; i < 12; i++) ep[i] = i;
}
function slice2Of(ep) {
  let s = 0;
  for (let i = 0; i < 3; i++) {
    let r = 0;
    for (let j = i + 1; j < 4; j++) if (ep[8 + j] < ep[8 + i]) r++;
    s += r * FACT[3 - i];
  }
  return s;
}
function epOfSlice2(s, ep) {
  const avail = [8, 9, 10, 11];
  for (let i = 0; i < 4; i++) {
    const f = FACT[3 - i];
    const r = (s / f) | 0;
    s -= r * f;
    ep[8 + i] = avail.splice(r, 1)[0];
  }
  for (let i = 0; i < 8; i++) ep[i] = i;
}

// ---------------------------------------------------------------------------
// Quarter-turn application on cubie arrays (scratch temps, no allocation).
const _c8 = new Array(8);
const _c8b = new Array(8);
const _e12 = new Array(12);
const _e12b = new Array(12);
function turnCorners(cp, co, f) {
  const m = BASIC_CP[f];
  const o = BASIC_CO[f];
  for (let i = 0; i < 8; i++) {
    _c8[i] = cp[m[i]];
    _c8b[i] = (co[m[i]] + o[i]) % 3;
  }
  for (let i = 0; i < 8; i++) {
    cp[i] = _c8[i];
    co[i] = _c8b[i];
  }
}
function turnEdges(ep, eo, f) {
  const m = BASIC_EP[f];
  const o = BASIC_EO[f];
  for (let i = 0; i < 12; i++) {
    _e12[i] = ep[m[i]];
    _e12b[i] = (eo[m[i]] + o[i]) % 2;
  }
  for (let i = 0; i < 12; i++) {
    ep[i] = _e12[i];
    eo[i] = _e12b[i];
  }
}
// Apply move m (face*3+power) to a whole cube.
function applyMove(cube, m) {
  const f = (m / 3) | 0;
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) {
    turnCorners(cube.cp, cube.co, f);
    turnEdges(cube.ep, cube.eo, f);
  }
}

// ---------------------------------------------------------------------------
// Move tables, built once at run time from the cubie moves above.
// Phase 1 (18 moves): twistMove[2187][18], flipMove[2048][18], sliceMove[495][18].
// Phase 2 (10 moves U U2 U' D D2 D' R2 L2 F2 B2): cornerMove[40320][10],
// edgeMove[40320][10], slice2Move[24][10].
const P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
const P2_FACE = P2_MOVES.map((m) => (m / 3) | 0);

let twistMove;
let flipMove;
let sliceMove;
let cornerMove;
let edgeMove;
let slice2Move;
let pruneFlipSlice;
let pruneTwistSlice;
let pruneCornerSlice;
let pruneEdgeSlice;

function buildMoveTables() {
  twistMove = new Uint16Array(2187 * 18);
  flipMove = new Uint16Array(2048 * 18);
  sliceMove = new Uint16Array(495 * 18);
  cornerMove = new Uint16Array(40320 * 10);
  edgeMove = new Uint16Array(40320 * 10);
  slice2Move = new Uint16Array(24 * 10);
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  for (let t = 0; t < 2187; t++) {
    for (let i = 0; i < 8; i++) cp[i] = i;
    coOfTwist(t, co);
    for (let m = 0; m < 18; m++) {
      const f = (m / 3) | 0;
      const times = (m % 3) + 1;
      const cp2 = cp.slice();
      const co2 = co.slice();
      for (let k = 0; k < times; k++) turnCorners(cp2, co2, f);
      twistMove[t * 18 + m] = twistOf(co2);
    }
  }
  for (let f0 = 0; f0 < 2048; f0++) {
    for (let i = 0; i < 12; i++) ep[i] = i;
    eoOfFlip(f0, eo);
    for (let m = 0; m < 18; m++) {
      const f = (m / 3) | 0;
      const times = (m % 3) + 1;
      const ep2 = ep.slice();
      const eo2 = eo.slice();
      for (let k = 0; k < times; k++) turnEdges(ep2, eo2, f);
      flipMove[f0 * 18 + m] = flipOf(eo2);
    }
  }
  for (let s = 0; s < 495; s++) {
    epOfSlice(s, ep);
    for (let i = 0; i < 12; i++) eo[i] = 0;
    for (let m = 0; m < 18; m++) {
      const f = (m / 3) | 0;
      const times = (m % 3) + 1;
      const ep2 = ep.slice();
      const eo2 = eo.slice();
      for (let k = 0; k < times; k++) turnEdges(ep2, eo2, f);
      sliceMove[s * 18 + m] = sliceOf(ep2);
    }
  }
  for (let c = 0; c < 40320; c++) {
    cpOfCorner(c, cp);
    for (let i = 0; i < 8; i++) co[i] = 0;
    for (let mi = 0; mi < 10; mi++) {
      const f = P2_FACE[mi];
      const times = (P2_MOVES[mi] % 3) + 1;
      const cp2 = cp.slice();
      const co2 = co.slice();
      for (let k = 0; k < times; k++) turnCorners(cp2, co2, f);
      cornerMove[c * 10 + mi] = cornerOf(cp2);
    }
  }
  for (let e = 0; e < 40320; e++) {
    epOfEdge(e, ep);
    for (let i = 0; i < 12; i++) eo[i] = 0;
    for (let mi = 0; mi < 10; mi++) {
      const f = P2_FACE[mi];
      const times = (P2_MOVES[mi] % 3) + 1;
      const ep2 = ep.slice();
      const eo2 = eo.slice();
      for (let k = 0; k < times; k++) turnEdges(ep2, eo2, f);
      edgeMove[e * 10 + mi] = edgeOf(ep2);
    }
  }
  for (let s = 0; s < 24; s++) {
    epOfSlice2(s, ep);
    for (let i = 0; i < 12; i++) eo[i] = 0;
    for (let mi = 0; mi < 10; mi++) {
      const f = P2_FACE[mi];
      const times = (P2_MOVES[mi] % 3) + 1;
      const ep2 = ep.slice();
      const eo2 = eo.slice();
      for (let k = 0; k < times; k++) turnEdges(ep2, eo2, f);
      slice2Move[s * 10 + mi] = slice2Of(ep2);
    }
  }
}

// Breadth-first pruning tables. Each entry is the fewest moves from the
// solved coordinate to that coordinate (255 = unreachable, treated as deep).
function bfsPrune(size, start, nextFn, moveCount) {
  const depth = new Uint8Array(size).fill(255);
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;
  depth[start] = 0;
  queue[tail++] = start;
  while (head < tail) {
    const s = queue[head++];
    const d = depth[s] + 1;
    for (let m = 0; m < moveCount; m++) {
      const ns = nextFn(s, m);
      if (depth[ns] === 255) {
        depth[ns] = d;
        queue[tail++] = ns;
      }
    }
  }
  return depth;
}

function buildPruneTables() {
  pruneFlipSlice = bfsPrune(2048 * 495, 494, (s, m) => {
    const fl = (s / 495) | 0;
    const sl = s % 495;
    return flipMove[fl * 18 + m] * 495 + sliceMove[sl * 18 + m];
  }, 18);
  pruneTwistSlice = bfsPrune(2187 * 495, 494, (s, m) => {
    const tw = (s / 495) | 0;
    const sl = s % 495;
    return twistMove[tw * 18 + m] * 495 + sliceMove[sl * 18 + m];
  }, 18);
  pruneCornerSlice = bfsPrune(40320 * 24, 0, (s, m) => {
    const c = (s / 24) | 0;
    const sl = s % 24;
    return cornerMove[c * 10 + m] * 24 + slice2Move[sl * 10 + m];
  }, 10);
  pruneEdgeSlice = bfsPrune(40320 * 24, 0, (s, m) => {
    const e = (s / 24) | 0;
    const sl = s % 24;
    return edgeMove[e * 10 + m] * 24 + slice2Move[sl * 10 + m];
  }, 10);
}

// ---------------------------------------------------------------------------
// Search. A fixed node budget (not the clock) makes the run deterministic.
let nodes = 0;
let nodeLimit = 0;
let aborted = false;
// Nodes spent inside one phase-2 call. A call that runs past this cap is
// abandoned so the search tries another phase-1 state instead of proving
// this one hopeless: finding a short solution matters, proving that none
// exists does not.
const P2_CALL_CAP = 5000;
let p2nodes = 0;
let p2capped = false;

const SLICE_SOLVED = 494;
const P1_MAX_DEPTH = 12;

// Phase-2 depth-first search. `moves` collects the phase-2 moves on success.
function searchPhase2(corner, edge, slice2, depth, maxDepth, prevFace, moves) {
  if (corner === 0 && edge === 0 && slice2 === 0) return true;
  if (depth === maxDepth) return false;
  const rem = maxDepth - depth;
  const a = pruneCornerSlice[corner * 24 + slice2];
  const b = pruneEdgeSlice[edge * 24 + slice2];
  if ((a > b ? a : b) > rem) return false;
  for (let mi = 0; mi < 10; mi++) {
    const face = P2_FACE[mi];
    if (face === prevFace) continue;
    if ((prevFace === 0 && face === 3) || (prevFace === 3 && face === 0)) continue;
    if (++nodes > nodeLimit) {
      aborted = true;
      return false;
    }
    if (++p2nodes > P2_CALL_CAP) {
      p2capped = true;
      return false;
    }
    moves.push(P2_MOVES[mi]);
    if (
      searchPhase2(
        cornerMove[corner * 10 + mi],
        edgeMove[edge * 10 + mi],
        slice2Move[slice2 * 10 + mi],
        depth + 1,
        maxDepth,
        face,
        moves,
      )
    ) {
      return true;
    }
    moves.pop();
    if (aborted || p2capped) return false;
  }
  return false;
}

// Replay a phase-1 move list on the start cube and read its phase-2 coords.
function phase2Start(cube, moves) {
  const c = { cp: cube.cp.slice(), co: cube.co.slice(), ep: cube.ep.slice(), eo: cube.eo.slice() };
  for (const m of moves) applyMove(c, m);
  return { corner: cornerOf(c.cp), edge: edgeOf(c.ep), slice2: slice2Of(c.ep) };
}

// Phase-1 depth-first search to `maxDepth`. At every phase-1 solution it
// runs phase 2 with the remaining length (totalMax - depth). On success
// `out` holds the full move list.
function searchPhase1(cube, twist, flip, slice, depth, maxDepth, totalMax, prevFace, moves, out) {
  if (twist === 0 && flip === 0 && slice === SLICE_SOLVED) {
    const start = phase2Start(cube, moves);
    const p2 = [];
    p2nodes = 0;
    p2capped = false;
    if (searchPhase2(start.corner, start.edge, start.slice2, 0, totalMax - depth, -1, p2)) {
      out.push(...moves, ...p2);
      return true;
    }
    if (aborted) return false;
  }
  if (depth === maxDepth) return false;
  const rem = maxDepth - depth;
  const a = pruneFlipSlice[flip * 495 + slice];
  const b = pruneTwistSlice[twist * 495 + slice];
  if ((a > b ? a : b) > rem) return false;
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (face === prevFace) continue;
    if (++nodes > nodeLimit) {
      aborted = true;
      return false;
    }
    moves.push(m);
    if (
      searchPhase1(
        cube,
        twistMove[twist * 18 + m],
        flipMove[flip * 18 + m],
        sliceMove[slice * 18 + m],
        depth + 1,
        maxDepth,
        totalMax,
        face,
        moves,
        out,
      )
    ) {
      return true;
    }
    moves.pop();
    if (aborted) return false;
  }
  return false;
}

// First solution of total length at most `totalMax`, or null.
function searchMaxLen(cube, init, totalMax) {
  const out = [];
  for (let d1 = 0; d1 <= P1_MAX_DEPTH; d1++) {
    const d2 = totalMax - d1;
    if (d2 < 0) break;
    if (
      searchPhase1(cube, init.twist, init.flip, init.slice, 0, d1, totalMax, -1, [], out)
    ) {
      return out;
    }
    if (aborted) return null;
  }
  return null;
}

// Solve one cube: first a solution of at most 22 moves, then keep looking
// for shorter ones while the node budget lasts.
function solveCube(cube) {
  const init = { twist: twistOf(cube.co), flip: flipOf(cube.eo), slice: sliceOf(cube.ep) };
  let best = searchMaxLen(cube, init, 22);
  while (best !== null && best.length > 17 && !aborted) {
    const shorter = searchMaxLen(cube, init, best.length - 1);
    if (shorter === null || aborted) break;
    best = shorter;
  }
  return best;
}

// ---------------------------------------------------------------------------
// Whole-set driver. The node budget is fixed work, shared across the set:
// each cube gets an equal share of what is left, so an easy cube's leftover
// rolls on to the harder ones. Deterministic: no clock, no environment data
// beyond the input/output directory paths.
const TOTAL_NODE_BUDGET = 300000000;

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

buildMoveTables();
buildPruneTables();

const ids = readdirSync(I).sort();
for (let k = 0; k < ids.length; k++) {
  const id = ids[k];
  const cube = parseCube(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  let sol = null;
  if (cube !== null) {
    const share = Math.floor((TOTAL_NODE_BUDGET - nodes) / (ids.length - k));
    nodeLimit = nodes + Math.max(share, 200000);
    aborted = false;
    sol = solveCube(cube);
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), sol ? sol.map((m) => MOVE_NAMES[m]).join(' ') + '\n' : '\n');
}
