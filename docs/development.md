# Developer Guide (`dsh-asciify`)

This document describes the architecture, module boundaries, extension workflow, debug options, and troubleshooting procedures for `dsh-asciify`.

## 1. Architecture Overview

`dsh-asciify` is a dual-half DeepSeek Harness (DSH) web plugin bundle:

1. **Host half (`index.js`)**: Runs in the DSH host Node/Cordis runtime. Registers allowlisted exact HTTP routes (`/dsh-asciify/assets/*.jpg`) for the bundled NASA 2K textures (`land_ocean_ice_2048.jpg`, `cloud_combined_2048.jpg`, `lroc_color_2k.jpg`) with `ETag` / `Last-Modified` (`304 Not Modified`) and `Cache-Control: public, max-age=3600, must-revalidate`.
2. **Client half (`src/plugin/client.entry.ts` -> bundled to `client.js`)**: Runs in the DSH webview. Mounts into `conversation.hero.frame` (matching native PixelWhale lifecycle) and `plugins.bundle.config` (plugin settings slot).
3. **Mutually exclusive GPU engines**: Only one WebGL2 context is ever alive at a time—either the Celestial engine (`CelestialRenderer` + `GlobePass`) or the Custom Animation engine (`CustomStageController` + `CustomAsciiRenderer`). Entering an active chat or hidden tab immediately stops all `requestAnimationFrame` loops and shrinks the canvas backing store to `1×1` to release swapchain VRAM.

```text
DSH Host (index.js) ──HTTP GET/HEAD + ETag──▶ NASA 2K Textures
                                                    │
DSH Webview (client.js)                             ▼
 ├─ AsciifyHostController (src/plugin/client.entry.ts)
 │   ├─ ZeroStateMachine (src/state/machine.ts)
 │   ├─ Celestial Mode: CelestialCamera + CelestialRenderer + GlobePass + ScenePresentation
 │   ├─ Custom Mode: CustomStageController + CustomAsciiRenderer + IndexedDB (storage.ts)
 │   └─ UI: AsciifyConfigPopover (config-popover.ts + popover-a11y.ts + i18n.ts + popover-styles.ts)
 └─ Shared Optical Backdrop & Adaptive Tier: starlight.ts + perf-tier.ts
```

## 2. Module Responsibilities

| Path | Responsibility |
| --- | --- |
| `index.js` | Host-side asset route registration with allowlist, `HEAD`/`405`, `ETag`, `Last-Modified`, and `304` support. |
| `scripts/build-plugin.mjs` | Vite/Rollup IIFE bundler wrapping `src/plugin/client.entry.ts` for `window.__ModuleLoader__.load`, stripping inline map URLs, and minifying GLSL & CSS. |
| `src/state/machine.ts` | Deterministic 5-rule empty-state visibility & debounce state machine (`stop-hidden`, `static-first`, `play-slow`, `play-normal`). |
| `src/celestial/camera.ts` | Spring-damped celestial camera, Earth/Moon close-up & cylindrical patrol projections, and click hit-testing. |
| `src/celestial/globe.ts` | WebGL2 `GlobePass`: 64-glyph density-sorted ASCII atlas baker, NASA 2K R8/RGB texture upload, zero-copy dissolve, and `handleContextLost`/`handleContextRestored`. |
| `src/celestial/renderer.ts` | `CelestialRenderer`: WebGL2 context lifecycle (`webglcontextlost`/`restored`), ResizeObserver-driven sizing, `1×1` backing release, and adaptive GPU quality integration. |
| `src/celestial/presentation.ts` | Dual-track zero-copy exit presentation (compositor-thread WAAPI + in-place ASCII dissolve with main-thread jank shield). |
| `src/celestial/starlight.ts` | Shared Rolls-Royce Starlight Headliner point-sprite GLSL shaders and common ASCII shader utilities (`hash`, `bayer4`, `sampleGlyph`). |
| `src/celestial/perf-tier.ts` | Hardware/software GPU detection (`SwiftShader`, `llvmpipe`, `WARP`, CPU cores) and hysteresis `AdaptiveQualityController` (`high` / `balanced` / `low`). |
| `src/custom/gif-mp4-decoder.ts` | Lightweight MP4/WebM/GIF probing and bounded frame sampling (`gifuct-js` + `<video>`). |
| `src/custom/matting.ts` | Letterbox crop detection, auto/green/blue/solid/eyedropper matting, and compact 2-byte/px RG8 frame baking. |
| `src/custom/shaders.ts` | WebGL2 vertex & fragment shaders for Custom mode (Starlight backdrop, ASCII/dot-matrix subject, star-gather particles). |
| `src/custom/renderer.ts` | `CustomAsciiRenderer`: single-texture RG8 WebGL2 renderer with context loss/restore and adaptive GPU tiering. |
| `src/custom/preview-2d.ts` | Zero-WebGL 2D canvas live preview for the configuration popover. |
| `src/custom/stage-timing.ts` | Pure timing/easing helpers and `LeaveJankGuard` for custom animation lifecycle. |
| `src/custom/controller.ts` | `CustomStageController`: `sleep` / `idle-starfield` / `appearing` / `playing` / `dissolving` / `leaving-chat` state transitions. |
| `src/custom/storage.ts` | `idb-keyval` persistence with structured `SaveAssetResult` (`QuotaExceededError` classification) and `estimateStorageUsage()`. |
| `src/plugin/i18n.ts` | Complete `zh` and `en` message catalogs, locale detection, and placeholder formatting. |
| `src/plugin/popover-a11y.ts` | Modal `DialogA11yController` (focus trap, auto-focus, focus restoration, body scroll lock, sibling `inert` isolation) and `tablist` keyboard navigation. |
| `src/plugin/popover-styles.ts` | Scoped Linear-style dark/light CSS for the FAB, WebGL2 notice, and modal popover. |
| `src/plugin/config-popover.ts` | Framework-free configuration dialog for mode switching, media upload, real-time matting, and storage feedback. |
| `src/plugin/client.entry.ts` | DSH Cordis client entry point wiring slots, locale registration, `AsciifyHostController`, and WebGL2 fallback notice. |

## 3. Local Development & Verification

```bash
pnpm install
pnpm dev              # Launch standalone prototype preview (prototype/index.html)
pnpm typecheck        # Strict TypeScript check (tsc --noEmit)
pnpm test             # Run Node built-in test runner across tests/*.test.mjs
pnpm run build:plugin # Rebuild client.js (must stay < 140 kB)
pnpm run verify       # Run typecheck + tests + build:plugin
```

> **Important:** `client.js` is a committed build artifact loaded directly by DSH. Always run `pnpm run build:plugin` after editing `src/` and verify `git diff --exit-code client.js` in CI.

## 4. How to Add a New Background Mode

1. **Extend the mode union** in `src/custom/types.ts` (`PluginBackgroundMode`) and persistence helpers (`readBackgroundMode` / `writeBackgroundMode` in `src/custom/storage.ts`).
2. **Create a self-contained renderer/controller** under `src/<mode>/` that:
   - Accepts a single `<canvas>` created by `AsciifyHostController.rebuildActiveEngine()`.
   - Listens to `webglcontextlost` (`e.preventDefault()`) and `webglcontextrestored`, rebuilding GPU resources cleanly.
   - Stops all `requestAnimationFrame` loops immediately on `visibilitychange` (`hidden`) and shrinks the canvas to `1×1` when leaving zero-state.
   - Respects `prefers-reduced-motion: reduce` and `AdaptiveQualityController` profiles.
3. **Wire it into `AsciifyHostController`** (`src/plugin/client.entry.ts`):
   - Instantiate exclusively inside `rebuildActiveEngine()` so previous WebGL2 contexts are disposed first.
   - Update `syncWhaleVisibility()`, `onHostClick()`, `onEnvChange()`, and `resizeObserver` dispatch.
4. **Expose UI & i18n**:
   - Add `zh` and `en` keys to `src/plugin/i18n.ts`.
   - Add a tab (`role="tab"` + `aria-controls`) and panel (`role="tabpanel"`) in `src/plugin/config-popover.ts` and pass the new tab to `wireTablistKeyboard(...)`.
5. **Add tests & rebuild**:
   - Add unit tests under `tests/`, run `pnpm run verify`, and confirm `client.js` stays within the 140 kB loader budget.

## 5. Debug Switches & Prototype Parameters

### Prototype URL Query Parameters (`pnpm dev`)

| Parameter | Values | Purpose |
| --- | --- | --- |
| `?mode=` | `celestial` \| `custom` | Override initial background mode. |
| `?view=` | `earth-ambient` \| `orbit` \| `moon-ambient` | Start celestial camera in a specific view. |
| `?patrol=` | float (radians, e.g. `1.2`) | Seed initial orbital patrol phase. |

### Browser Storage Keys

| Storage | Key | Purpose |
| --- | --- | --- |
| `localStorage` | `dsh-asciify.enabled` | `'1'` (default) or `'0'` to disable backdrop. |
| `localStorage` | `dsh-asciify.bg-mode` | `'celestial'` or `'custom'`. |
| `sessionStorage` | `dsh-asciify.patrol-phase` | Persists last Earth/Moon patrol phase within the session. |
| `IndexedDB` | DB `dsh-asciify-custom-db`, store `assets`, key `current` | Stores the single active baked RG8 custom animation asset. |

## 6. Troubleshooting

- **WebGL2 unavailable notice appears**: Hardware acceleration may be disabled in Electron/Chromium or the GPU driver blocked WebGL2. Check `chrome://gpu` or DSH GPU settings; `dsh-asciify` automatically falls back cleanly without hiding the native DSH home whale.
- **Black canvas after sleep/GPU reset**: Triggered by GPU context loss. Both `CelestialRenderer` and `CustomAsciiRenderer` call `event.preventDefault()` on `webglcontextlost`, pause rAF, and rebuild shaders, glyph atlas, and textures upon `webglcontextrestored`.
- **"Storage quota exceeded" warning in custom mode**: The browser origin quota is full. The baked animation still works for the current session in memory; click **Clear** in the popover (or clear old site storage) to free IndexedDB space.
- **Plugin edits not reflected in DSH**: Rebuild `client.js` (`pnpm run build:plugin`) and perform a **full restart** of the DSH desktop client (`Ctrl+R` does not reload host bundle manifests or `index.js` routes).
- **Updated NASA textures appear stale**: `index.js` serves `ETag` and `Last-Modified` with `must-revalidate`. Restarting the host after updating files under `src/celestial/maps/` updates `stat.mtimeMs`/`stat.size`, causing browsers to revalidate and fetch the new asset.
