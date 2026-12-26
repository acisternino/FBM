# Milestone 3 — 20k-node fully-expanded two-pane benchmark

Date: 2026-12-26. Harness: `frontend/bench.html` + `frontend/src/bench/main.tsx`,
run with `cd frontend && npm run bench:m3`. Environment: Fedora Linux 45,
Chromium 159 (system `/usr/bin/chromium-browser`, headless), `--enable-precise-memory-info`,
`--js-flags=--expose-gc`, Vite dev server.

Synthetic valid Places document: **20,000 nodes** (root + 4 built-ins + 15 nested
folders + 19,980 bookmarks), fully expanded in both panes (19,999 visible rows per
pane = 39,998 rows total). History benchmark: 100 single-node edits committed with
immutable snapshots (max depth 100) on the same 20k document, measuring heap delta
after forced GC.

## Results

### Before virtualization (memoized rows only, 39,998 DOM rows)

| Metric | Result |
|---|---:|
| Initial render (both panes, flushSync) | 5,251 ms |
| Selection update (one row click) | 160.5 ms |
| DOM rows | 39,998 |
| Heap delta for rendered tree | +154.09 MB |

### After fixed-row-height virtualization (24 px rows, 10-row overscan per pane)

| Metric | Result |
|---|---:|
| Initial render (both panes, flushSync) | **85.9 ms** (167 ms under concurrent test load) |
| Selection update (one visible row click) | **32.4 ms** (49 ms under concurrent test load) |
| DOM rows (both panes) | **70** |
| Heap delta for rendered tree | **+1.99 MB** |
| Undo history (100 snapshots on 20k doc) | **+37.58 MB** (~376 KB/entry) |

## Decision (before DnD / Milestone 4)

- **Virtualization: enabled.** Non-virtualized rendering of 20k nodes in two panes
  produced ~40k DOM rows, ~5.3 s initial render and ~154 MB heap. The pane now
  renders only the visible fixed-height window plus overscan with top/bottom
  spacers; tree flattening and selection/range/keyboard logic still operate on the
  full visible-row array, so behavior is unchanged.
- **History representation: keep immutable snapshots for now.** 100 snapshots of
  the 20k-node document retain ~37.6 MB (structural sharing keeps unchanged
  `DocNode` objects shared; `nextId` remains a monotonic high-water mark outside
  history). That is acceptable for the MVP history depth of 100 before DnD, so
  no patch/compact history rewrite is needed in Milestone 3. Revisit if history
  depth/memory budgets grow or real-WebView profiling shows pressure.

The benchmark is a Chromium-headless measurement, not a substitute for a
real-WebView performance check on each OS; the virtualization removes DOM-scale
growth, which is the dominant factor observed here.
