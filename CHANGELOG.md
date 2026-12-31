# Changelog

All notable changes to `dsh-asciify` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- GitHub Actions CI workflow (`.github/workflows/ci.yml`) running typecheck, unit tests, plugin build, and `git diff --exit-code client.js` sync verification.
- MIT `LICENSE` file and developer guide (`docs/development.md`).
- Full `zh` and `en` internationalization (`src/plugin/i18n.ts`) across settings slot, configuration popover, status messages, and error notices.
- WebGL2 context loss & restoration handling (`webglcontextlost` / `webglcontextrestored`) across Celestial (`GlobePass` / `CelestialRenderer`) and Custom (`CustomAsciiRenderer` / `CustomStageController`) pipelines.
- User-visible one-time dismissible notice when WebGL2 initialization fails, instead of failing silently.
- Structured IndexedDB persistence results distinguishing `QuotaExceededError`, with storage footprint display and clear action directly inside the configuration popover.
- Accessible modal dialog behavior in `AsciifyConfigPopover`: focus trap, initial focus, focus restoration on close, background scroll lock and `inert` isolation, and roving keyboard navigation on `role="tablist"` / `role="tab"` / `role="tabpanel"`.
- Adaptive GPU quality tiering (`src/celestial/perf-tier.ts`) adjusting DPR, ASCII grid scale, and frame cadence on software or low-end GPUs.
- Expanded DOM, accessibility, WebGL resilience, cache revalidation, and storage tests.

### Changed
- Replaced `Cache-Control: public, max-age=604800, immutable` on unhashed texture asset routes in `index.js` with `ETag` + `Last-Modified` conditional `304 Not Modified` support and `Cache-Control: public, max-age=3600, must-revalidate`.
- Added `showcase-video/`, `assets/showcase.mp4`, `assets/showcase.gif`, and `docs/node_modules/` to `.gitignore` so large showcase renders do not bloat git history.
- Split large UI and renderer modules into cohesive units (`popover-styles.ts`, `popover-a11y.ts`, `i18n.ts`, `custom/shaders.ts`, `custom/preview-2d.ts`, `custom/stage-timing.ts`).
- Guaranteed complete `requestAnimationFrame` and preview timer teardown on `document.visibilitychange`.

## [0.1.0] - 2026-12-30

### Added
- Pure-ASCII WebGL2 photorealistic Earth & Moon zero-state background plugin for DeepSeek Harness (DSH) with seamless cylindrical patrol and zero-copy GPU dissolve.
- Rolls-Royce Starlight Headliner optical backdrop shared across celestial and custom modes.
- Lightweight custom MP4/GIF animation mode with chroma-key / solid-backdrop / eyedropper matting, RG8 frame baking, IndexedDB persistence, and optional star-gather effect.
- Linear-style configuration popover with real-time 2D matting preview.
