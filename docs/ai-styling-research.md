# AI styling on iPhone — research (2026-12-24)

Phase 3 feasibility study for the wardrobe PWA (installed from Safari → Add to Home Screen, hosted on GitHub Pages, no paid Apple Developer account). Compiled from web research; items marked **unverified** need an on-device check before we rely on them.

## Verdict

On-device AI in an iPhone web app is **possible but fragile**. Since iOS 26 Safari has WebGPU, so a *small* language model (≈0.5–1B parameters, 250–700 MB download) can run in the page. But iOS kills web pages that use more than roughly 1–1.5 GB of memory, there's a large first download, no verified iPhone speed benchmarks exist, and small models are unreliable at picking items from a list.

**Recommendation:** don't put an LLM on the critical path. Build a deterministic, fully offline "smart stylist" first (works on every iPhone, 0 MB download, can't invent items). Then add optional AI "brains" behind one replaceable interface, each opt-in.

## What iPhone Safari can do today

| Capability | Status |
|---|---|
| WebGPU (GPU compute for models) | Shipped in Safari 26 / iOS 26 (Sept 2025), on by default. Not on iOS 18 or older. Home Screen mode uses the same engine — **unverified on device**. |
| Built-in browser AI (Chrome-style Prompt API, Apple Intelligence from web pages) | **Not available.** WebKit has not signalled support; Apple's on-device model is only reachable from native apps and Shortcuts. |
| Memory per page | ~1.5 GB soft limit; pages killed at ~1–3 GB depending on device. Plan for ≤ ~1 GB for model + runtime. |
| Storing model files | Up to ~60% of disk per site (iOS 17+), Home Screen apps included; evicted only under storage pressure (`storage.persist()` helps). App must handle "model missing → re-download". |
| Multithreaded WASM (CPU fallback) | Needs COOP/COEP headers; GitHub Pages can't set them, but our service worker could add them (coi-serviceworker pattern). Possible WebKit bug with this in Safari 27.2 — **unverified on iOS**. |

## Model / runtime options

| Option | Download | iPhone fit | Use |
|---|---|---|---|
| WebLLM + SmolLM2-360M (4-bit) | ~200–250 MB | Good | Turning a prompt into structured constraints |
| WebLLM + Qwen2.5-0.5B-Instruct (4-bit) | ~280 MB (~945 MB GPU memory) | Borderline–OK | Best size/quality for JSON constraint output |
| WebLLM + Llama-3.2-1B (4-bit) | ~700 MB | Borderline | Speed claims on iPhone **unverified** |
| 1.5B+ models, Gemma-2-2B, Phi-3.5 | 0.5–2 GB+ | Risky / not practical | Exceeds the memory budget |
| transformers.js v4 (ONNX, WebGPU/WASM) | per model | OK for small models | Also runs embeddings and CLIP |
| Text embeddings (MiniLM / gte-small) | ~25–35 MB | Good | Matching "dinner", "minimalist" to tags/notes |
| MobileCLIP-S0 (image–text) | ~55 MB | Good | "Does this item look formal / summery?" computed once per photo |

## Recommended architecture

1. **`StylistProvider` interface** — `suggest(request, wardrobe, preferences) → Suggestion[]`. Every suggestion lists item IDs; IDs not in the wardrobe are dropped before display, so nothing can be invented.
2. **Prompt understanding** — `PromptParser: string → StyleConstraints` (occasion, formality, season, colours/palette, categories to include/exclude, anchor items like "these pants", style words like "minimalist"). Default: keyword/synonym rules. Optional: a small LLM that outputs JSON, validated, with fallback to rules.
3. **Deterministic picker + scorer** — reuses the existing generator (categories, layers, injected randomness, repeat avoidance) and scores colour harmony, formality, season, layering, tag/style match, similarity to saved outfits, and learned feedback (👍/👎, "replace this piece").
4. **Explanations** — templates ("navy + cream: low-contrast neutral palette"). An LLM may later phrase them, never choose items.
5. **Model manager (only if a model is added)** — explicit opt-in showing download size, progress, delete button, device capability check, automatic fallback to rules.

## Workarounds if fully offline AI isn't good enough on your phone

Ranked by fit for this project:

1. **Smart offline stylist, no AI model (build first).** Intent keywords + colour theory + formality/season/layer rules + learning from your feedback and saved outfits. Works offline on every iPhone, perfectly private, free. Handles "style these pants" (anchor + fill), "minimalist" (neutrals, fewer pieces), "dinner" (dressier). Effort: medium.
2. **Optional tiny-model download.** Opt in to a ~250–300 MB model (Qwen2.5-0.5B / SmolLM2-360M) that only helps understand unusual prompts. iOS 26+ only; may crash on 6 GB iPhones; one-time download from Hugging Face (needs disclosure) or self-hosted in <100 MB chunks. Effort: medium-high; quality gain modest.
3. **Your own Mac/PC as the AI (user-controlled local model).** Run Ollama or LM Studio at home; the phone talks to it privately. A GitHub Pages (HTTPS) app can't call `http://192.168…` directly, so the practical setup is **Tailscale** on both devices + `tailscale serve` (gives a real HTTPS address) + `OLLAMA_ORIGINS=https://bchu01.github.io`. Much better quality (7–14B models), data stays on your devices, free — but needs your computer on and reachable. Good second provider.
4. **iOS Shortcuts "Use Model" (Apple Intelligence, on-device).** Real in iOS 26 on iPhone 15 Pro and newer. The app copies a compact wardrobe summary, opens a Shortcut that asks Apple's on-device model, and you paste the result back. Private and free, but clunky; returning automatically to the Home Screen app is **unverified**. Good power-user option.
5. **Optional API key to a cloud model (OpenAI/Anthropic/Gemini).** Best quality, easy, but costs per use and wardrobe text leaves the phone. Only as an explicit, off-by-default opt-in with a consent screen, text-only by default.
6. **Native app without a paid developer account — not viable.** Free sideloading expires every 7 days; TestFlight and alternative marketplaces need a paid account.

## Risks and unknowns

- Memory kills on 6 GB iPhones; device-specific GPU limits.
- No verified iPhone tokens/sec for WebLLM; one study found CPU beat GPU for these model sizes natively — measure on device.
- 300–700 MB first download on cellular; storage eviction; service worker + COOP/COEP interactions.
- Unverified: WebGPU identical in Home Screen mode; WebLLM JSON-schema enforcement; Shortcuts returning to the PWA; any future Safari Prompt API.

## Sources

- WebGPU in Safari 26: https://web.dev/blog/webgpu-supported-major-browsers · https://developer.apple.com/documentation/safari-release-notes/safari-26-release-notes · https://webkit.org/blog/17541/webkit-features-for-safari-26-1/
- Memory limits: https://bugs.webkit.org/show_bug.cgi?id=275958 · https://discourse.threejs.org/t/memory-limit-crash-on-ios-26/86978 · https://developer.apple.com/forums/thread/741624
- Storage policy: https://webkit.org/?p=14403 · https://developer.mozilla.org/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria
- Cross-origin isolation: https://github.com/gzuidhof/coi-serviceworker · https://github.com/orgs/community/discussions/13309 · https://bugs.webkit.org/show_bug.cgi?id=322883
- Prompt API status: https://github.com/webmachinelearning/writing-assistance-apis/
- WebLLM: https://raw.githubusercontent.com/mlc-ai/web-llm/main/src/config.ts · https://arxiv.org/html/2412.15803v2 · https://arxiv.org/html/2505.06461v1
- transformers.js / MobileCLIP: https://huggingface.co/blog/transformersjs-v4 · https://huggingface.co/spaces/webml-community/mobileclip-webgpu
- Shortcuts / Apple Intelligence: https://support.apple.com/guide/shortcuts/tpg3vrvwmclv · https://www.macstories.net/notes/i-have-many-questions-about-apples-updated-foundation-models-and-the-great-use-model-action-in-shortcuts/ · https://support.apple.com/121115
- Ollama / Tailscale: https://flaviocopes.com/tailscale-dev-server-phone/ · https://objectgraph.com/blog/ollama-cors/
