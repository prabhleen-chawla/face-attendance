---
name: Browser face-runtime fallback
description: The browser face recognition runtime needs an explicit CPU backend fallback in environments where WebGL and WASM are unavailable or misrouted.
---

The face recognition runtime must explicitly select the CPU backend before loading models. Some Replit previews and event laptops do not expose WebGL, and an automatic WASM fallback can fail when the browser receives the wrong MIME type for the WASM asset.

**Why:** Leaving backend selection to auto-detection caused model initialization to fail even though the UI and model URLs were otherwise correct.

**How to apply:** Before loading face-api models, call the runtime's CPU backend setup and wait for readiness. Keep the setup status visible so operators know when matching is safe to start.