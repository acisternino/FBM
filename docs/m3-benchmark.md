# Milestone 3 — 20k-node fully-expanded two-pane benchmark

Date: 2026-12-26. Harness: `frontend/bench.html` + `frontend/src/bench/main.tsx`,
run with `cd frontend && npm run bench:m3` (or `wails3 task bench:m3`).
Environment: Fedora Linux 45, Chromium 159 (system `/usr/bin/chromium-browser`,
headless), `--enable-precise-memory-info`, `--js-flags=--expose-gc`, Vite dev server.

The harness runs 3 samples in each mode (virtualization on/off), validates all
expected counts and memory/GC APIs, records median metrics, and uses the same
fixture builder (`frontend/src/schema/places/fixtures/benchmark.ts`).

Synthetic valid Places document: **20,000 nodes** (root + 4 built-ins + 15 nested
folders + 19,980 bookmarks), fully expanded in both panes (19,999 visible rows per
pane = 39,998 rows total). History benchmark: 100 single-node edits committed with
immutable snapshots (max depth 100) on the same 20k document, measuring heap delta
after forced GC.

## Results (median of 3 samples)

### Non-virtualized (memoized rows only, virtualization=off)

| Metric | Result |
|---|---:|
| Initial render (both panes, paint-settled) | 7,107.3 ms |
| Selection update (one visible row click) | 547.6 ms |
| DOM rows | 39,998 |
| Heap delta for rendered tree | +154.21 MB |

### Virtualized (fixed 24 px rows, 10-row overscan per pane; default)

| Metric | Result |
|---|---:|
| Initial render (both panes, paint-settled) | **105.3 ms** |
| Selection update (one visible row click) | **45.6 ms** |
| DOM rows (both panes) | **74** |
| Heap delta for rendered tree | **+2.46 MB** |
| Undo history (100 snapshots on 20k doc) | **+37.58 MB** (~376 KB/entry) |

### Post-Milestone 4 re-measurement

Re-running the unchanged harness after the Milestone 4 pointer-DnD layer was mounted in the shell produced: virtualized median **112.1 ms** render / **42.5 ms** selection update / **74** DOM rows / **+2.54 MB** heap; non-virtualized **7,868.1 ms** / **612.3 ms** / **39,998** rows / **+179.69 MB**; history **+37.58 MB**. All assertions pass and both M3 decisions are unchanged.

## Decision (before DnD / Milestone 4)

- **Virtualization: enabled.** Non-virtualized rendering of 20k nodes in two panes
  produced ~40k DOM rows, ~7.1 s initial render and ~154 MB heap. The pane renders
  only the visible fixed-height window plus overscan with top/bottom spacers;
  tree flattening and selection/range/keyboard logic still operate on the full
  visible-row array, so behavior is unchanged.
- **History representation: keep immutable snapshots for now.** 100 snapshots of
  the 20k-node document retain ~37.6 MB (structural sharing keeps unchanged
  `DocNode` objects shared; `nextId` remains a monotonic high-water mark outside
  history). That is acceptable for the MVP history depth of 100 before DnD, so
  no patch/compact history rewrite is needed in Milestone 3. Revisit if history
  depth/memory budgets grow or real-WebView profiling shows pressure.

The benchmark is a Chromium-headless measurement, not a substitute for a
real-WebView performance check on each OS; virtualization removes DOM-scale
growth, which is the dominant factor observed here.
