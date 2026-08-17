---
name: Browser face-runtime fallback
description: The browser face recognition runtime needs an explicit CPU backend fallback in environments where WebGL and WASM are unavailable or misrouted.
---

The face recognition runtime should prefer WebGL when the device exposes it, then explicitly fall back to the CPU backend. Some Replit previews and event laptops do not expose WebGL, and an automatic WASM fallback can fail when the browser receives the wrong MIME type for the WASM asset.

**Why:** Leaving backend selection to auto-detection caused model initialization to fail in preview, while forcing CPU on every device made supported event laptops unnecessarily slow.

**How to apply:** Probe for WebGL, use it when available, otherwise select CPU explicitly, and wait for readiness before loading face-api models. Keep the setup status visible so operators know when matching is safe to start.