<p align="center">
  <img src="assets/banner.jpg" alt="Dual Koi Portfolio Banner" width="100%">
</p>

# Saayan Chowdhury | Dual Koi Portfolio

> 🌐 **Live Demo:** [https://dual-koi-portfolio.vercel.app/](https://dual-koi-portfolio.vercel.app/)

A living, breathing portfolio built on a koi pond. The water moves, the fish swim, and two centuries-old Japanese art traditions — **Mokkotsu** (boneless watercolor) and **Sumi-e** (ink wash) — exist side by side, separated only by a swipe.

---

## What's in the pond

**Koi that actually swim.** A school of koi navigates the pond using real flocking physics — they curve their spines, fan their tails, cast soft shadows on the pond floor, and steer around your cursor like it's an obstacle in the water.

**Three schools of tadpoles.** Dozens of tadpoles patrol the shallows under the lotus leaves, keeping clear of the open center. When two schools cross paths, the smaller one falls in behind the larger for a moment before splitting off on its own.

**Two visual worlds.** Switch freely between the full-color Mokkotsu presentation — sakura petals drifting in the breeze, watercolor on washi parchment, WebGL water caustics — and the restrained Sumi-e rendering, where everything shifts to flat ink wash: the koi, the tadpoles, the dragonflies, the blossoms.

**Fluid style transition.** Drag across the screen to splash ink across the canvas. If you cover enough of it, the whole scene flips from one style to the other. Let go early and the ink retreats.

**Day and night.** The pond follows your clock. Come back after sunset and you'll find moonlight, fireflies, and a lantern you can carry around with your pointer.

**A full portfolio, hidden inside.** Behind the pond lives a four-column portfolio with biography, education, skills, and projects — each column an illustrated scroll that unfolds when you click it.

**The Archive Scroll.** A gallery of certificates, awards, and event photography, laid out as a continuous ribbon you can scroll and zoom into.

---

## How to use it

**On the pond** — click the water to send out a ripple, or move your pointer across it to watch the fish react. Everything else is in the floating buttons at the top right.

**The sun/moon button** switches between day and night manually, though the pond will find its own way there if you leave it alone.

**The profile button** opens and closes the portfolio columns.

**The scroll button** opens the Archive gallery.

**The lantern** (night only) gives you a flashlight that follows your pointer through the dark.

**The portrait** in the left pane toggles between Saayan's photograph and a painted illustration.

**The portfolio columns** each expand into a full scroll view — biography, education, skills, and projects. Click the same column again to fold it back.

---

## Project Structure

```
├── src/
│   ├── koi/
│   │   ├── caudalFin.ts          # Caudal fin geometry & spline solver
│   │   ├── columnArtData.ts      # Artwork textures and embedded assets
│   │   ├── engine.ts             # Core pond loop and UI orchestration
│   │   ├── galleryData.ts        # Archive Scroll metadata
│   │   ├── galleryMediaData.ts   # Archive Scroll photography assets
│   │   ├── galleryScroll.ts      # Archive Scroll UI and lightbox
│   │   ├── index.ts              # Module exports
│   │   ├── koiGeometry.ts        # Spine kinematics and fish outline curves
│   │   ├── koiMath.ts            # PRNG, 2D noise, and color helpers
│   │   ├── koiPond.ts            # Pond palettes, wake field, and ripples
│   │   ├── koiRenderer.ts        # Fish body and pond surface renderer
│   │   ├── koiSimulation.ts      # Fish boid physics and steering
│   │   ├── koiTypes.ts           # Type definitions
│   │   ├── koiVarieties.ts       # Color varieties (Kohaku, Sanke, Showa, …)
│   │   ├── mizuhikiCoins.ts      # Coin medallions & Mizuhiki chain physics
│   │   ├── pondWorld.ts          # Boundary simulation and obstacle avoidance
│   │   ├── portfolioColumns.ts   # Brocade accordion UI
│   │   ├── portfolioData.ts      # Bio, age calculator, and projects
│   │   ├── rippleField.ts        # 2D wave ripple grid
│   │   └── sumieWash.ts          # Sumi-e paper and blossom sprites
│   ├── fluidMaskEngine.ts        # WebGL fluid advection and layer mask
│   ├── index.ts                  # Library exports
│   ├── kanjiFontData.ts          # Custom font definitions
│   ├── koiFluidApp.ts            # Dual-layer manager
│   ├── math.ts                   # Shared math utilities
│   └── sharedState.ts            # State sync between visual layers
├── demo.ts                       # Application entrypoint
├── index.html                    # Root HTML
└── vite.config.ts                # Bundler configuration
```

---

## Getting Started

### Prerequisites
- Node.js v18 or higher
- npm or pnpm

### Installation

```bash
git clone https://github.com/Saayan-Chowdhury-2004/Dual_KOI_Portfolio.git
cd Dual_KOI_Portfolio
npm install
```

### Development

```bash
npm run dev
```

Open the local URL shown in your terminal to view the portfolio.

### Production Build

```bash
npm run build
```

Output goes to `dist/`.

---

## License

Private / All Rights Reserved © Saayan Chowdhury.
