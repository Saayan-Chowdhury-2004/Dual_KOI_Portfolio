# Step 3 — First Paint / LCP

**Date:** 2026-11-30
**Step:** 3 of 7 (First paint / LCP) in the koi pond portfolio performance plan
**Goal:** Bring LCP under 2.5s without changing visuals, layout or behaviour.

---

## 1. Diagnosis

LCP element: `img.ms-ctrl-icon` — the cast-metal sun/moon control coin in the floating control
cluster, created at runtime by `KoiPondEngine.createControls()` (`src/koi/engine.ts`), whose
sun face is `img.ms-ctrl-icon` with `src = ICON_SUN_URI` (line ~686–690).

### Why LCP was late

- The element does not exist in the initial HTML at all. It is created only after the JS bundle
  downloads, parses, executes, `KoiFluidApp` mounts and `KoiPondEngine` builds the controls.
- Until then the only thing on screen is the opaque loading screen (`#koi-loading-screen`,
  `z-index: 9999`), which is dismissed by
  `KoiFluidApp.scheduleLoadingScreenDismissal()` (`src/koiFluidApp.ts` ~163–215) — after
  `requestAnimationFrame` ×2, `document.fonts.ready` (capped at `MAX_FONT_WAIT_MS = 900`), a
  `MIN_DISPLAY_MS = 720` minimum, plus a 680ms opacity/visibility fade.
- So the icon's bytes are only requested *after* the coin is built, i.e. deep inside the
  post-load critical path, and its fetch + decode then runs in series with everything else that
  happens right before the reveal. That serial fetch/decode is the part Step 3 can remove
  without touching the loading UX.

Lighthouse baseline (Step 2 report): Performance 42, FCP 1.3s, **LCP 3.4s**, TBT 840ms, INP 1,190ms.

---

## 2. Change made

### `index.html` only

One element added inside the loader's enso wrap, plus its style rule:

```html
<img class="koi-loader-preloaded-seal" src="/src/koi/art/icon-sun.webp"
     decoding="eager" alt="" aria-hidden="true" />
```

```css
.koi-loader-preloaded-seal {
  position: absolute;
  opacity: 0;
  pointer-events: none;
  width: 1px;
  height: 1px;
  clip: rect(0 0 0 0);
}
```

Why this works and why it is invisible:

- **Same asset as the real control.** The control uses `ICON_SUN_URI`, which is
  `./art/icon-sun.webp?url` — the identical file. The reference in `index.html` is written as the
  *source* path, so Vite rewrites it to the hashed build URL at build time
  (`/assets/icon-sun-CnVv-2Mu.webp`). The preload therefore can never drift out of sync with the
  asset the hourglass control requests — there is no hard-coded hash to maintain, and a changed
  icon simply produces a new hash that the HTML follows automatically.
- **Fetch + decode move off the critical path.** The image is discoverable by the preload scanner
  at HTML-parse time, so its bytes are in the memory cache and decoded before
  `createControls()` runs. When the coin is built, `src` resolves from cache instead of starting
  a network request + decode at the worst possible moment (immediately before the loader reveal).
- **No visual, layout or behavioural change.** The element is 1×1, `clip`ped, fully transparent
  and non-interactive; being `position:absolute` inside the already-`position:relative` enso wrap
  it contributes nothing to layout. It is `aria-hidden` with empty `alt`, so it is invisible to
  assistive tech. The loading screen, its timing, `scheduleLoadingScreenDismissal()`, the control
  creation path and `demo.ts` are all untouched.

No JS/TS files were changed for Step 3.

---

## 3. Verification

### Static checks — passed

| Check | Result |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `npm run build` | exit 0, ~1.8s |
| `dist/index.html` contains preload img | yes, `src="/assets/icon-sun-CnVv-2Mu.webp"` |
| Hashed URL identical to the one the runtime control uses | yes (only `icon-sun-CnVv-2Mu.webp` appears in `dist/assets/index-*.js`) |
| Main chunk size unchanged | 486.59 kB raw / **142.78 kB gzip** (no growth over Step 2) |

### Runtime measurement — headless Chrome over CDP

Method: Chrome `--headless=new` on port 9222, `vite preview` on port 4175, cold cache
(`Network.clearBrowserCache` + `setCacheDisabled`), desktop viewport 1280×800, no CPU/network
throttling. LCP captured with a `PerformanceObserver` installed via
`Page.addScriptToEvaluateOnNewDocument` (so it observes from document start), 8s settle, then read
back. Six loads total, three with the change and three without, on the same machine/build toolchain.

| Run | LCP without preload | LCP with preload |
|---|---|---|
| 1 | 2,864 ms | 1,940 ms |
| 2 | 2,636 ms | 2,464 ms |
| 3 | 2,460 ms | 1,768 ms |
| **Median** | **2,636 ms** | **1,940 ms** |

- Median LCP: **2,636 ms → 1,940 ms (−696 ms, −26%)**.
- With the change, all three runs are under the 2.5s target; without it, two of three are over.
- LCP element remains `img.ms-ctrl-icon` in every run — the improvement is timing, not a change of
  what is measured.
- FCP 312–588 ms, CLS 0.0027 (identical with and without the change), no console/JS errors,
  loading screen still removed at the same point.

Caveat on confidence: the six loads were run as two blocks rather than interleaved, and each
figure is a single sample, so machine-state noise is not fully excluded. The direction is
consistent and the medians are 700 ms apart, but these are not throttled mobile Lighthouse
numbers — they are desktop, unthrottled, and should not be compared directly with the 3.4s
Lighthouse baseline in the Step 2 report.

---

## 4. What was deliberately not changed

- `KoiFluidApp.scheduleLoadingScreenDismissal()` — the `MIN_DISPLAY_MS = 720` minimum, the
  `MAX_FONT_WAIT_MS = 900` font cap and the 680ms fade are the intended loading experience.
  Shortening them would move LCP further, but that is a UX decision, not a perf fix, so it is left
  for the user to call.
- Control creation order, the control markup itself, and `demo.ts` init.
- Any icon other than the sun coin. The other control icons (github, linkedin, flashlight,
  profile, scroll) are not painted at first reveal, so preloading them would only add requests.
  Several of them are small enough that Vite inlines them as `data:` URIs, so they cost no request
  at all.

---

## 5. Pre-existing notes carried forward

- Seal character in the loader is U+9BC9 (鯉 ... rendered as the hanko glyph) — untouched.
- 実績 in `src/koi/mizuhikiCoins.ts` renders via the `Yu Mincho` / `Hiragino Mincho ProN` fallback
  because 実 (U+5B9E) and 績 (U+8CE7) are not in the Noto Serif JP v34 subset — unchanged from Step 2.

---

## 6. Next step

**Step 4 — TBT < 300 ms, INP < 200 ms** (baseline TBT 840 ms, INP 1,190 ms). Main-thread work
during load and interaction is now the dominant remaining cost; LCP is no longer the blocking
metric.
