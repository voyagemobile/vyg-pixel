# Changelog

All notable changes to `@vyg/pixel` are documented in this file.

## [1.0.0] - 2026-12-11

### Added

- Initial zero-dependency browser and TypeScript/JS release with dual ESM (`index.mjs`), CommonJS (`index.cjs`), standalone browser IIFE (`browser.js` attaching `window.VygPixel`), and bundled TypeScript declarations (`index.d.ts`).
- `createVygPixel` returning `pageView`, `track`, `identify`, `getAttribution`, `setConsent`, `isGpcEnabled`, `buildEvent`, and `newMetaEventId` with `navigator.sendBeacon` + `fetch(..., { keepalive: true })` fallback that never throws in browser runtimes.
- `isGpcSignaled` and `gateAdIdentifiers` for strict Global Privacy Control (GPC) and cookie-consent enforcement across `fbclid`, `gclid`, `wbraid`, `gbraid`, `ttclid`, `msclkid`, `_fbp`, and `_fbc`, while preserving privacy-safe UTM and page attribution.
- `parseAttributionParams` and `detectAiReferral` for full UTM and click ID extraction plus AI assistant referral classification (`chatgpt`, `claude`, `perplexity`, `gemini`, `copilot`, `grok`) from `document.referrer` or `utm_source` when `Referer` is stripped.
- `classifyFirstTouchLastTouch` for clean first-touch and last-touch persistence that preserves attribution across internal navigation and scrubs ad IDs immediately upon consent revocation.
- `newMetaEventId` generating URL-safe `<prefix>_<24-hex>` shared event IDs matching `@vyg/events` for Meta CAPI 48-hour deduplication.
- GitHub Actions CI (`Node 18, 20, 22`) and npm Trusted Publishing (`--provenance --access public`) workflows.
