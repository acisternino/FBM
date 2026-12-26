# Milestone 1 — Real-WebView pointer drag-and-drop spike

Date: 2026-12-26. Environment: Fedora Linux 45 (X11/Cinnamon), Wails v3.2.0, Go 1.27.5,
WebKitGTK 6.0 (2.54.5). System Chromium 159 used for Playwright browser runs.

## Question

Confirm whether the pointer-event DnD layer for §8 should use dnd-kit
(`PointerSensor`) or a thin custom pointer-event layer. The spike was built inside
the Milestone 1 vertical slice (`DnD spike` button) and exercised in a real
WebKitGTK Wails window with synthetic X11 pointer/keyboard input (XTest), plus
Playwright Chromium.

## Candidates

1. **Thin custom pointer-event layer** (`frontend/src/dnd/CustomPointerSpike.tsx`):
   `pointerdown` + window `pointermove`/`pointerup`/`pointercancel`, a 4 px drag
   threshold, `document.elementFromPoint(...).closest('[data-row]')` target
   resolution, row-rect zone math (top 30% before / bottom 30% after / middle 30%
   into folders), fixed drag preview, body cursor updates, 500 ms hover-expand
   timer, `requestAnimationFrame` edge auto-scroll, Ctrl/Option modifier read
   from pointer and key events, Esc cancel.
2. **dnd-kit PointerSensor trial** (removed after decision): `DndContext`,
   `PointerSensor` with 4 px activation constraint, `useDraggable`/`useDroppable`
   with `pointerWithin` collisions, `DragOverlay`, global modifier tracking.

Both used Pointer Events only; neither used native HTML5 DnD (`draggable`,
`dragstart`, `dataTransfer`).

## Results (Linux WebKitGTK, real Wails window)

| Check | Custom pointer layer | dnd-kit PointerSensor trial |
|---|---|---|
| Pointer drag start threshold | Pass | Pass |
| Drag preview / overlay | Pass (fixed preview follows pointer) | Pass (`DragOverlay`) |
| Reorder before/after within a pane | Pass | Pass |
| Cross-pane drop into collapsed folder | Pass | Not exercised in WebView (browser only) |
| 500 ms hover-to-expand | Pass — measured **502 ms**; indicator revealed children while drag stayed active | Not exercised in WebView (browser only) |
| Auto-scroll near pane edge | Pass — stayed near bottom edge, scrollTop advanced repeatedly; indicator shown | Not exercised in WebView (browser only) |
| Copy modifier mid-drag (Ctrl on Linux) | Pass — preview switched to `Copy`; destination received copy while source stayed intact | Not exercised in WebView |
| Invalid target / D14 rejection | Pass — `.drop-valid=false`, reason in HUD/log, no mutation | Not exercised in WebView |
| Esc cancel | Pass — preview removed, cursor restored, no mutation | Not exercised in WebView |

Playwright Chromium runs passed for both implementations' browser tests. The
custom layer's full-feature browser suite (reorder, cross-pane, hover-expand
timing, auto-scroll, modifier switch, D14 rejection, Esc cancel) passed 5/5 tests.

## Decision

Adopt the **thin custom pointer-event layer**. dnd-kit also works under
WebKitGTK, but tree drop semantics need row-rect zone math, hover-expand timers,
edge auto-scroll, modifier state and drop indicators that sit outside dnd-kit's
collision model anyway. The custom layer gives direct deterministic geometry,
needs no extra runtime dependency, and matched the pure `resolveDrop` design
without adapter glue. `@dnd-kit/*` was removed from `frontend/package.json`.

The production layer in Milestone 4 keeps the same pointer-event approach
(`frontend/src/dnd/TreeDndContext.tsx`, `frontend/src/dnd/dropZone.ts`) and uses
the pure `resolveDrop(...)` in `model/dnd.ts`. The temporary Milestone 1
spike panel and its `spikeModel.ts` scaffolding were removed when the real shell
landed in Milestone 3; this document records the spike results and decision.

## Limitations / follow-ups

- Only Linux (WebKitGTK 6.0) was available on this machine. Windows (WebView2)
  and macOS (WKWebView) real-WebView checks are still required on those OSes
  before Milestone 4 sign-off; macOS Option-copy modifier behavior must be
  verified there too.
- Input was injected via XTest into the real Wails window (X server → WebKitGTK
  pointer pipeline), not with a physical mouse/touchpad; high-DPI scaling and
  touch input were not tested.
- Playwright WebKit browser binary is not installed in this environment;
  Playwright runs used system Chromium. Installing WebKit would require
  downloading Playwright browser binaries (`cd frontend && npx playwright install webkit`).
- The spike's in-memory model intentionally simplifies the real document tree and
  is not used by the production store.
