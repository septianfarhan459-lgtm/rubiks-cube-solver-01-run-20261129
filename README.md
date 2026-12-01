# Rubik's Cube solver — rubiks-cube-solver-01-run-20261129

A from-scratch implementation of Herbert Kociemba's two-phase algorithm in
a single file, `main.ts` (plain JavaScript in a `.ts` file; Node 22 runs it
directly).

## How it works

- **Cubie model** — the cube as corner/edge permutations and orientations,
  with the six quarter-turns as permutation + orientation tables.
- **Phase 1** — reach the subgroup H (all corners and edges oriented, the
  four middle-slice edges inside the middle slice) with any of the 18 face
  turns. Coordinates: corner twist (3^7), edge flip (2^11), slice-edge
  placement (C(12,4)).
- **Phase 2** — solve inside H with only U/D quarter turns and R/L/F/B half
  turns. Coordinates: corner permutation (8!), U/D edge permutation (8!),
  slice-edge permutation (4!).
- **Pruning tables** — (flip, slice), (twist, slice), (corner, slice) and
  (edge, slice) distances, built at run time by breadth-first search from
  the solved state, so the repository stays small.
- **Search** — for a target total length (22, then shorter while the node
  budget lasts), phase-1 depths are tried in increasing order and every
  phase-1 solution is fed to a phase-2 depth-first search with the remaining
  length. The best solution found is the answer.

## Determinism

The search is cut off by a **fixed node budget** (300,000,000 nodes shared
across the 10 cubes), never by the clock. The program reads no clock, no
environment data beyond the input/output directory paths, and no files
outside `/bot`, `/input`, `/output`, `/tmp`. Two runs on the same set write
byte-identical outputs.

## Local validation

```
mkdir -p out scores
MAKEFUN_INPUT_DIR=<kit>/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
MAKEFUN_OUTPUT_DIR=out MAKEFUN_REFERENCE_DIR=<kit>/practice/reference \
  MAKEFUN_SCORES_DIR=scores node <kit>/program/scorer/score.ts
```

Practice set: score **641,845** (house baseline two-phase 1.0.0: 564,967),
average solution length 19.9 moves. With a much larger node budget the
lengths do not change: every practice cube is already at its two-phase
optimum (the search proves no shorter two-phase solution exists), so this
is the two-phase ceiling for the practice set.
