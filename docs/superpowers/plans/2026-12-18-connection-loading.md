# Connection Loading Implementation Plan

> **For agentic workers:** Implement task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show immediate loading feedback while opening a saved connection (scheme A).

**Architecture:** Track `connectingId` in `App`; pass it into Sidebar / SqlConsole; render a light overlay on `.main` only.

**Tech Stack:** React + existing workspace.css tokens.

---

### Task 1: App state and wiring

**Files:**
- Modify: `src/App.tsx`

- [x] Add `connectingId` state; set/clear around `openConnection`
- [x] Derive connecting connection for overlay copy
- [x] Pass props to Sidebar / SqlConsole; render overlay on `.main`

### Task 2: Sidebar + SqlConsole UI

**Files:**
- Modify: `src/components/Sidebar.tsx`
- Modify: `src/components/SqlConsole.tsx`
- Modify: `src/styles/workspace.css`

- [x] Connection card: connecting badge + spinner; Objects empty text
- [x] Session pill: connecting label + spinner
- [x] Overlay + spinner CSS matching existing teal/slate tokens

### Task 3: Verify

- [ ] `pnpm build`
- [ ] Click saved connection in running app and confirm loading UI appears
