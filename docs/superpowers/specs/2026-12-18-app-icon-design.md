# DBView App Icon Design

Date: 2026-12-18  
Status: approved

## Goal

Replace the default Tauri interlocking-circle icon with a DBView-specific app icon, then install the built macOS app locally.

## Design

- Motif: classic database cylinder (top ellipse + two horizontal layer lines), no text.
- Canvas: rounded square plate, light background `#F4F6FA`.
- Cylinder: indigo `#3B5BDB`, top face slightly lighter for depth.
- Source: square PNG ≥1024×1024, then `pnpm tauri icon` regenerates `src-tauri/icons/*`.

## Delivery

1. Generate source icon and run `pnpm tauri icon <source>`.
2. `pnpm tauri build` and copy `dbview.app` into `/Applications`.

## Out of scope

Dock tile overrides, in-app favicon/UI chrome, Windows-only packaging beyond icon assets.
