import { minifyCss } from "../math";
/**
 * Unfolded Archive Scroll Gallery UI (`src/koi/galleryScroll.ts`).
 *
 * - Spans the exact combined viewport footprint of the left portrait frame + 4 profile
 *   columns (leaving the right-side Mizuhiki coin chain unobstructed).
 * - Animates open and closed using the exact same shared Cube-Grid Shockwave Ripple Field
 *   (`src/koi/rippleField.ts`) as the 4 Profile Columns (`src/koi/portfolioColumns.ts`).
 * - Matches the Profile Columns visual grammar across Mokkotsu (crimson brocade mount,
 *   gold filigree rules, antique washi parchment, floral scroll watermark) and Sumi-e
 *   (monochrome ink wash in both Day and Night modes).
 * - Supports internal vertical scrolling with dual-layer scrollTop synchronization.
 * - Groups related certificates & event photos into single tiles; clicking any tile opens
 *   a focused Zoom Lightbox where `<` and `>` step through the similar images in that group.
 */

import { FLOWER_COL_1_URI, RED_CARD_TEXTURE_URI } from "./columnArtData";
import { clamp } from "../math";
import {
  COLUMN_TEXT_FADE_SECONDS,
  COLUMN_TEXT_TRANSLATE_Y_PX,
  FLIP_CLOSE_DURATION,
  FLIP_OPEN_DURATION,
  REDUCED_MOTION_FADE_DURATION,
  RIM_WIDTH_TILES,
  TILE_MAX_EXTRUDE_PX,
  buildRippleFieldConfig,
  clamp01,
  computeAlignedTileSize,
  computeVirtualCenter,
  easeOutCubic,
  evaluateRippleTile,
  getFlipProgressAtDistance,
  type RippleCompositionBounds,
  type RippleFieldConfig,
  type RippleOrigin,
} from "./rippleField";
import {
  GALLERY_SCROLL_ITEMS,
  getGalleryCoverMediaKey,
  loadGalleryMedia,
  type GalleryMediaKey,
  type GalleryMediaMap,
  type GalleryScrollItem,
} from "./galleryData";

const GALLERY_STYLE_ID = "hijutsu-gallery-scroll-styles";

const MAX_SCROLL_VELOCITY_PX_S = 10000;
const VELOCITY_WINDOW_MS = 80;
const SPRING_STIFFNESS = 100;
const SPRING_DAMPING = 50;
const SPRING_MASS = 1;
const ROW_BASE_VELOCITIES: readonly [number, number] = [45, -45];
const HOVER_EASE_RATE = 4; // 1 / 0.25s

export function formatDisplayTitle(title: string): string {
  // Prevent awkward breaks like "E-" / "SUMMIT" while preserving em-dashes
  return title.replace(/(\w)-(\w)/g, "$1\u2011$2");
}

let sharedMediaMap: GalleryMediaMap | null = null;
let sharedMediaPromise: Promise<GalleryMediaMap> | null = null;

interface MarqueeSharedState {
  offsets: [number, number];
  copyWidths: [number, number];
  wheelSamples: Array<{ t: number; delta: number }>;
  rawVelocitySignal: number;
  springPos: number;
  springVel: number;
  directionSign: 1 | -1;
  hoveredRow: number | null;
  rowHoverMul: [number, number];
  focusPaused: boolean;
  manualPaused: boolean;
  lightboxPaused: boolean;
  lastAdvanceMs: number;
  lastScrollTop: number;
  lastScrollEventMs: number;
}

const sharedMarqueeState: MarqueeSharedState = {
  offsets: [0, 0],
  copyWidths: [0, 0],
  wheelSamples: [],
  rawVelocitySignal: 0,
  springPos: 0,
  springVel: 0,
  directionSign: 1,
  hoveredRow: null,
  rowHoverMul: [1, 1],
  focusPaused: false,
  manualPaused: false,
  lightboxPaused: false,
  lastAdvanceMs: 0,
  lastScrollTop: 0,
  lastScrollEventMs: 0,
};

export function wrapMarqueeOffset(offset: number, copyWidth: number): number {
  if (copyWidth <= 1) return 0;
  let wrapped = offset % copyWidth;
  if (wrapped >= 0) wrapped -= copyWidth;
  return wrapped;
}

function pushWheelVelocitySample(delta: number, nowMs: number): void {
  if (!Number.isFinite(delta) || delta === 0) return;
  sharedMarqueeState.wheelSamples.push({ t: nowMs, delta });
  const cutoff = nowMs - VELOCITY_WINDOW_MS;
  while (sharedMarqueeState.wheelSamples.length > 0 && sharedMarqueeState.wheelSamples[0].t < cutoff) {
    sharedMarqueeState.wheelSamples.shift();
  }
  let sum = 0;
  for (const s of sharedMarqueeState.wheelSamples) sum += s.delta;
  const oldest = sharedMarqueeState.wheelSamples[0]?.t ?? nowMs;
  const spanSec = Math.max(0.016, (nowMs - oldest) / 1000, VELOCITY_WINDOW_MS / 1000);
  const vel = clamp(sum / spanSec, -MAX_SCROLL_VELOCITY_PX_S, MAX_SCROLL_VELOCITY_PX_S);
  sharedMarqueeState.rawVelocitySignal = vel;
  if (Math.abs(vel) > 5) {
    sharedMarqueeState.directionSign = vel >= 0 ? 1 : -1;
  }
}

function advanceSharedMarquee(dt: number, nowMs: number): void {
  if (nowMs - sharedMarqueeState.lastAdvanceMs < 4) return;
  sharedMarqueeState.lastAdvanceMs = nowMs;

  // Decay wheel signal if no recent samples
  const cutoff = nowMs - VELOCITY_WINDOW_MS;
  while (sharedMarqueeState.wheelSamples.length > 0 && sharedMarqueeState.wheelSamples[0].t < cutoff) {
    sharedMarqueeState.wheelSamples.shift();
  }
  if (sharedMarqueeState.wheelSamples.length === 0 && nowMs - sharedMarqueeState.lastScrollEventMs > VELOCITY_WINDOW_MS) {
    sharedMarqueeState.rawVelocitySignal = 0;
  }

  // Heavily damped spring (stiffness 100, damping 50, mass 1)
  const force =
    SPRING_STIFFNESS * (sharedMarqueeState.rawVelocitySignal - sharedMarqueeState.springPos) -
    SPRING_DAMPING * sharedMarqueeState.springVel;
  sharedMarqueeState.springVel += (force / SPRING_MASS) * dt;
  sharedMarqueeState.springPos += sharedMarqueeState.springVel * dt;

  // Ease per-row hover multiplier (~250ms)
  for (let i = 0; i < 2; i++) {
    const target = sharedMarqueeState.hoveredRow === i ? 0 : 1;
    const diff = target - sharedMarqueeState.rowHoverMul[i];
    const step = HOVER_EASE_RATE * dt;
    if (Math.abs(diff) <= step) {
      sharedMarqueeState.rowHoverMul[i] = target;
    } else {
      sharedMarqueeState.rowHoverMul[i] += Math.sign(diff) * step;
    }
  }

  if (sharedMarqueeState.manualPaused || sharedMarqueeState.focusPaused || sharedMarqueeState.lightboxPaused) {
    return;
  }

  const clampedMag = Math.min(MAX_SCROLL_VELOCITY_PX_S, Math.abs(sharedMarqueeState.springPos));
  const extraMul = (clampedMag / MAX_SCROLL_VELOCITY_PX_S) * 5;
  const totalFactor = (1 + extraMul) * sharedMarqueeState.directionSign;

  for (let i = 0; i < 2; i++) {
    const copyW = sharedMarqueeState.copyWidths[i];
    if (copyW <= 1) continue;
    const vel = ROW_BASE_VELOCITIES[i] * totalFactor * sharedMarqueeState.rowHoverMul[i];
    sharedMarqueeState.offsets[i] = wrapMarqueeOffset(sharedMarqueeState.offsets[i] + vel * dt, copyW);
  }
}

export interface GalleryScrollCallbacks {
  onRequestClose: () => void;
  onStateChange: () => void;
}

export class GalleryScrollUI {
  private readonly root: HTMLElement;
  private readonly panelStageEl: HTMLElement;
  private readonly scrollInnerEl: HTMLElement;
  private readonly rippleCanvas: HTMLCanvasElement;
  private readonly rippleCtx: CanvasRenderingContext2D | null;
  private readonly bodyScrollEl: HTMLElement;
  private cachedScrollTop = 0;
  private readonly marqueeStackEl: HTMLElement;
  private readonly staticGridEl: HTMLElement;
  private readonly footerEl: HTMLElement;
  private readonly rowRefs: Array<{
    viewport: HTMLElement;
    track: HTMLElement;
    copies: HTMLElement[];
  }> = [];
  private resizeObserver: ResizeObserver | null = null;
  private readonly lightboxEl: HTMLElement;
  private readonly lbPrevBtn: HTMLButtonElement;
  private readonly lbNextBtn: HTMLButtonElement;
  private readonly lbImgEl: HTMLImageElement;
  private readonly lbTitleEl: HTMLElement;
  private readonly lbSlideLabelEl: HTMLElement;
  private readonly lbMetaEl: HTMLElement;
  private readonly lbNoteEl: HTMLElement;
  private readonly lbDlEl: HTMLElement;
  private readonly lbCounterEl: HTMLElement;
  private readonly lbDotsEl: HTMLElement;

  private brocadeImg: HTMLImageElement | null = null;
  private brocadeBitmap: ImageBitmap | null = null;
  private brocadeLoaded = false;

  private readonly items: readonly GalleryScrollItem[] = GALLERY_SCROLL_ITEMS;
  private tileImgs: Array<{ img: HTMLImageElement; key: GalleryMediaKey | undefined }> = [];
  private mediaMap: GalleryMediaMap | null = null;
  private mediaLoading = false;
  private targetOpen = false;
  private flipProgress = 0;
  private readonly flipOpenDuration = FLIP_OPEN_DURATION;
  private readonly flipCloseDuration = FLIP_CLOSE_DURATION;

  private rippleOrigin: RippleOrigin = { x: 640, y: 400 };
  private currentCellW = 8;
  private currentCellH = 8;
  private currentQualityLevel = 0;
  private reducedMotion = false;
  private domSettled = false;
  private lastUpdateNow = 0;

  private activeItemIndex: number | null = null;
  private activeSlideIndex = 0;
  private slideTransitionDir: -1 | 0 | 1 = 0;
  private artStyle: "mokkotsu" | "sumie" = "mokkotsu";
  private isLightMode = true;

  private canvasW = 0;
  private canvasH = 0;
  private cachedLeftPx = 24;
  private cachedRightClearance = 124;
  private cachedTopPx = 24;
  private cachedHeightPx = 800;

  constructor(
    parent: HTMLElement,
    private readonly callbacks: GalleryScrollCallbacks
  ) {
    this.injectStyles();

    const root = document.createElement("div");
    root.className = "gs-root";
    root.setAttribute("data-art-style", "mokkotsu");
    root.setAttribute("aria-hidden", "true");
    root.style.opacity = "0";
    root.style.visibility = "hidden";

    // Stage wrapper that receives the shockwave radial reveal mask
    // (kept separate from .gs-root, which owns the Dark Mode flashlight veil mask)
    const panelStage = document.createElement("div");
    panelStage.className = "gs-panel-stage";

    // 1. Unfolded scroll frame spanning portrait + 4 columns
    const panel = document.createElement("section");
    panel.className = "gs-scroll-panel";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Archive Scroll");

    const scrollInner = document.createElement("div");
    scrollInner.className = "gs-scroll-inner";

    // Integrated parchment header matching expanded profile column (.bp-title-zone)
    const header = document.createElement("header");
    header.className = "gs-header";
    header.innerHTML = `
      <div class="gs-kicker-row">
        <span class="gs-kicker">ARCHIVE SCROLL</span>
      </div>
      <h2 class="gs-title">Certificates, Awards &amp; Moments</h2>
      <div class="gs-subtitle">Selected national hackathons, honors, internships &amp; talks</div>
    `;

    // Scrollable interior parchment body
    const bodyScroll = document.createElement("div");
    bodyScroll.className = "gs-body-scroll";

    const marqueeStack = document.createElement("div");
    marqueeStack.className = "gs-marquee-stack";

    // Row 1 (items 01–05) & Row 2 (items 06–10)
    const rowRanges: Array<[number, number]> = [
      [0, 5],
      [5, 10],
    ];

    rowRanges.forEach(([start, end], rowIdx) => {
      const viewport = document.createElement("div");
      viewport.className = "gs-marquee-row";
      viewport.setAttribute("data-gs-row", String(rowIdx));

      const track = document.createElement("div");
      track.className = "gs-marquee-track";

      const copy0 = this.buildCardCopy(start, end, rowIdx, false);
      track.appendChild(copy0);
      viewport.appendChild(track);
      marqueeStack.appendChild(viewport);

      viewport.addEventListener("mouseenter", () => {
        sharedMarqueeState.hoveredRow = rowIdx;
      });
      viewport.addEventListener("mouseleave", () => {
        if (sharedMarqueeState.hoveredRow === rowIdx) {
          sharedMarqueeState.hoveredRow = null;
        }
      });

      this.rowRefs.push({ viewport, track, copies: [copy0] });
    });

    // Reduced-motion static wrapped grid (hidden unless gs-reduced-motion is active)
    const staticGrid = document.createElement("div");
    staticGrid.className = "gs-static-grid";
    this.items.forEach((item, idx) => {
      staticGrid.appendChild(this.buildCardElement(item, idx, -1, false));
    });

    bodyScroll.appendChild(marqueeStack);
    bodyScroll.appendChild(staticGrid);

    panel.addEventListener(
      "wheel",
      (e) => {
        if (!this.targetOpen || this.reducedMotion || this.isLightboxOpen()) return;
        const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
        pushWheelVelocitySample(delta, performance.now());
      },
      { passive: true }
    );

    bodyScroll.addEventListener(
      "scroll",
      () => {
        if (!this.targetOpen || this.reducedMotion || this.isLightboxOpen()) return;
        const nowMs = performance.now();
        const curTop = bodyScroll.scrollTop;
        const delta = curTop - sharedMarqueeState.lastScrollTop;
        sharedMarqueeState.lastScrollTop = curTop;
        if (Math.abs(delta) > 0.5) {
          sharedMarqueeState.lastScrollEventMs = nowMs;
          pushWheelVelocitySample(delta * 4, nowMs);
        }
      },
      { passive: true }
    );

    // Keep scroll isolated to the active layer; cross-layer scrollTop is synced
    // lazily in syncVisualStateFrom() before ink-wipe reveals to avoid scroll jitter.

    // Verified against reference flower (IoU 0.9271) in viewBox 0 0 200 200 (center 100,100)
    const flowerPath =
      "M120.6 19.8Q120.4 19.8 117.6 23.1Q114.7 26.4 107.6 32.6Q100.4 38.8 98.7 41.5Q96.9 44.1 96.3 45.7Q95.6 47.2 94.5 51.8Q93.4 56.4 93.2 61.7Q93 66.9 93.5 69.8Q93.9 72.6 93.8 74.3Q93.6 75.9 92.4 72.7Q91.2 69.5 89 65.3Q86.8 61.2 84.8 58.4Q82.9 55.5 80 52.5Q77 49.6 74.8 48.3Q72.6 47 70.2 46.1Q67.8 45.2 63.2 44.8Q58.6 44.3 55.3 43.6Q52 43 49.6 42.1Q47.2 41.3 46.7 41.4Q46.1 41.5 47 43.9Q47.8 46.3 48.5 50.7Q49.2 55.1 49.2 57.7Q49.2 60.3 49.9 62.9Q50.5 65.6 52.5 69.8Q54.4 73.9 56 76.1Q57.5 78.3 61.1 81.7Q64.7 85.1 67.8 87Q70.8 89 74 90.5Q77.2 91.9 76.5 92Q75.7 92.1 73.7 91.7Q71.7 91.2 68 91.2Q64.3 91.2 60.5 91.8Q56.8 92.5 53.8 93.6Q50.7 94.7 47.2 97.2Q43.7 99.6 40.5 102.8Q37.3 105.9 34.3 110.5Q31.2 115.1 28.4 117.5Q25.5 119.9 26.1 120.3Q26.6 120.6 30.6 121.3Q34.5 121.9 36.9 122.8Q39.3 123.7 41.3 124.8Q43.2 125.9 47 127Q50.7 128.1 57.7 128.3Q64.7 128.5 68.5 126.5Q72.2 124.5 72.6 124.5Q73 124.5 77.8 120.7Q82.5 116.9 78.3 124.1Q74.1 131.3 72.6 135.5Q71.1 139.7 70.7 142.3Q70.2 144.9 70.2 148.7Q70.2 152.4 70.8 155.9Q71.5 159.4 72.4 162.1Q73.3 164.7 75.7 169.7Q78.1 174.7 78.7 177.4Q79.2 180.2 82.7 177.1Q86.2 174.1 88.6 173Q91 171.9 93.4 170.4Q95.8 168.8 98.5 166.1Q101.3 163.3 102.6 161.4Q103.9 159.4 104.8 157.4Q105.7 155.5 107 150.2Q108.3 144.9 108.3 139.7Q108.3 134.4 107.4 130.3Q106.6 126.1 106.7 125.5Q106.8 125 109.5 131Q112.3 137 116 142.3Q119.7 147.6 121.8 149.6Q123.9 151.7 125.2 152.6Q126.5 153.5 128.7 154.3Q130.9 155.2 132.2 155.4Q133.5 155.7 139.2 155.4Q144.9 155.2 146.3 155.4Q147.6 155.7 150.8 157.2Q154.1 158.7 154.4 158.6Q154.8 158.5 153.7 153.1Q152.6 147.6 152.4 140.6Q152.2 133.5 151.3 130.4Q150.4 127.4 149.3 125.2Q148.2 123 146.4 120.4Q144.7 117.8 143.3 116.3Q141.9 114.9 137.9 112.3Q134 109.6 129.7 107.5Q125.4 105.5 126.2 105.4Q127 105.3 130.9 106.2Q134.8 107 139 107Q143.2 107 147.6 105.7Q151.9 104.4 153.7 103.1Q155.5 101.8 159.1 97.7Q162.7 93.6 165.8 88.8Q168.8 84 170.4 82.3Q172.1 80.7 173.3 80Q174.5 79.2 171.6 78.7Q168.6 78.1 165.9 77.2Q163.3 76.3 160.9 75Q158.5 73.7 157.8 73.7Q157.2 73.7 154.3 72.4Q151.5 71.1 148.2 70.4Q144.9 69.8 141.9 69.8Q138.8 69.8 136.6 70.2Q134.4 70.6 131.8 71.9Q129.2 73.3 126.3 75Q123.5 76.8 119.8 79.7Q116 82.5 115.7 82.3Q115.3 82.2 117.8 79.3Q120.2 76.5 123.1 72.2Q125.9 67.8 128.1 63Q130.2 58.1 130.6 56.2Q131.1 54.2 131.1 50.7Q131.1 47.2 130.6 45.2Q130.2 43.2 127.3 37.1Q124.5 31 122.7 25.4Q120.8 19.8 120.6 19.8ZM115.2 39.4Q115.3 39.3 115.8 39.8Q116.2 40.2 116.8 42.6Q117.5 45 120.3 51.4Q123.2 57.7 123.5 61.5Q123.7 65.2 122.6 68.5Q121.5 71.7 120.2 74.1Q118.8 76.5 116.4 79.6Q114 82.7 114.3 83.2Q114.5 83.6 113.3 84.3Q112.1 85.1 110.2 87.2Q108.3 89.3 108.8 89.2Q109.4 89 113.2 86.2Q116.9 83.3 120.6 81.2Q124.3 79 127.4 78.1Q130.5 77.2 132.7 77.2Q134.8 77.2 137 77.7Q139.2 78.1 142.7 79.4Q146.2 80.7 147.8 81.6Q149.3 82.5 153.4 83.5Q157.4 84.4 155.7 85.8Q153.9 87.1 151.7 90.3Q149.5 93.6 146.4 97.2Q143.4 100.7 141.1 102.1Q138.8 103.5 135.9 104.2Q133.1 104.8 128.9 104.6Q124.8 104.4 125.1 104.7Q125.4 105 124.8 105.2Q124.3 105.3 124.1 104.6Q123.9 103.9 121.1 103.3Q118.2 102.6 117.6 102.2Q116.9 101.8 116.5 102Q116 102.2 114.7 101.8Q113.4 101.3 112.8 101.4Q112.3 101.5 116.5 103.2Q120.8 104.8 124.1 106.5Q127.4 108.3 129.8 109.8Q132.2 111.4 133.6 112.8Q135.1 114.2 136.8 117.1Q138.6 119.9 139.4 122.8Q140.3 125.6 140.6 132.2Q140.8 138.8 141.4 141.4Q142.1 144.1 138.9 142.8Q135.7 141.6 130 141.6Q124.3 141.6 121.4 140.3Q118.6 139 116.8 137.2Q114.9 135.3 112.1 131.4Q109.2 127.4 107.5 123.9Q105.7 120.4 105.1 117.6Q104.4 114.7 103.8 113.7Q103.3 112.7 103.2 113.3Q103.1 113.8 104.4 119.3Q105.7 124.8 105.7 129.8Q105.7 134.8 104.4 139.4Q103.1 144.1 102 145.6Q100.9 147.1 98.6 149.4Q96.3 151.7 94.5 152.8Q92.8 153.9 91.7 154.2Q90.6 154.4 87.1 157.3Q83.6 160.1 83 157.8Q82.5 155.5 80.8 152.2Q79 148.9 78.1 146.3Q77.2 143.6 77 138.1Q76.8 132.7 77.2 130.7Q77.6 128.7 78.9 125.6Q80.3 122.6 81.6 120.2Q82.9 117.8 86 113.4Q89 109 84.5 113Q80.1 117.1 75.9 119Q71.7 121 65.8 120.8Q59.9 120.6 57.7 119.9Q55.5 119.3 53.3 118.2Q51.1 117.1 49.2 116.4Q47.2 115.8 45.2 115.5Q43.2 115.3 42.9 115Q42.6 114.7 44.8 112.5Q47 110.3 47.6 109Q48.3 107.7 50.8 104.8Q53.3 101.8 54.6 100.9Q55.9 100 56.1 99.5Q56.4 99.1 59.5 97.3Q62.5 95.6 66.3 94.8Q70 93.9 74.2 93.9Q78.3 93.9 82 94.8Q85.8 95.6 86.5 95.5Q87.3 95.4 83.3 94Q79.2 92.5 77.2 91.5Q75.2 90.4 71.7 87.8Q68.2 85.1 66.6 83Q64.9 80.9 63 77.2Q61 73.5 60.5 71.8Q60.1 70 60.1 67.3Q60.1 64.7 59.7 63.4Q59.2 62.1 59.2 60.8Q59.2 59.5 58.5 57.7Q57.9 55.9 61.1 56.7Q64.3 57.5 70.4 58.4Q76.5 59.2 79.2 60.8Q81.8 62.3 83.9 64.4Q86 66.5 88 69.3Q89.9 72.2 91 74.2Q92.1 76.1 93.8 80.8Q95.4 85.5 95.5 84.1Q95.6 82.7 95.2 81Q94.7 79.2 94.7 73.1Q94.7 66.9 95.6 63.4Q96.5 59.9 98.3 56.8Q100 53.8 102.8 51.7Q105.5 49.6 110.3 44.5Q115.1 39.5 115.2 39.4Z";

    const footer = document.createElement("footer");
    footer.className = "gs-footer";
    footer.setAttribute("aria-hidden", "true");
    footer.innerHTML = `
      <svg class="gs-footer-ornament" viewBox="0 0 760 88" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path transform="translate(76 38) scale(0.24) translate(-100 -100)" fill="currentColor" fill-rule="evenodd" d="${flowerPath}"/>
        <path transform="translate(226 38) scale(0.24) translate(-100 -100)" fill="currentColor" fill-rule="evenodd" d="${flowerPath}"/>
        <path transform="translate(380 50) scale(0.35) translate(-100 -100)" fill="currentColor" fill-rule="evenodd" d="${flowerPath}"/>
        <path transform="translate(534 38) scale(0.24) translate(-100 -100)" fill="currentColor" fill-rule="evenodd" d="${flowerPath}"/>
        <path transform="translate(684 38) scale(0.24) translate(-100 -100)" fill="currentColor" fill-rule="evenodd" d="${flowerPath}"/>
      </svg>
    `;

    scrollInner.appendChild(header);
    scrollInner.appendChild(bodyScroll);
    panel.appendChild(scrollInner);
    panel.appendChild(footer);

    // Prevent clicks inside the unfolded scroll from bubbling to pond outside-click close
    panel.addEventListener("click", (e) => {
      e.stopPropagation();
    });

    panelStage.appendChild(panel);

    // 2.5D Cube-Grid Shockwave Tile Canvas (matches Profile Columns animation)
    const rippleCanvas = document.createElement("canvas");
    rippleCanvas.className = "gs-ripple-canvas";
    rippleCanvas.setAttribute("aria-hidden", "true");

    // 2. Focused Zoom-Focus Lightbox Overlay (navigates within the clicked group's slides)
    const lightbox = document.createElement("div");
    lightbox.className = "gs-lightbox";
    lightbox.setAttribute("role", "dialog");
    lightbox.setAttribute("aria-modal", "true");
    lightbox.setAttribute("aria-hidden", "true");

    lightbox.innerHTML = `
      <div class="gs-lb-stage">
        <div class="gs-lb-card">
          <div class="gs-lb-media-wrap">
            <button type="button" class="gs-lb-nav gs-lb-prev" aria-label="Previous image">
              <svg class="gs-lb-nav-icon" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M10.25 3.25L5.5 8l4.75 4.75" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square" stroke-linejoin="miter"/>
              </svg>
            </button>
            <img class="gs-lb-img" width="1024" height="768" alt="" draggable="false" decoding="async" />
            <button type="button" class="gs-lb-nav gs-lb-next" aria-label="Next image">
              <svg class="gs-lb-nav-icon" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M5.75 3.25L10.5 8l-4.75 4.75" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square" stroke-linejoin="miter"/>
              </svg>
            </button>
          </div>
          <div class="gs-lb-info">
            <div class="gs-lb-header">
              <h3 class="gs-lb-title"></h3>
              <div class="gs-lb-slide-label"></div>
            </div>
            <dl class="gs-lb-dl"></dl>
            <div class="gs-lb-meta" hidden></div>
            <p class="gs-lb-note" hidden></p>
            <div class="gs-lb-footer">
              <div class="gs-lb-dots" role="tablist" aria-label="Related images in this group"></div>
              <span class="gs-lb-counter"></span>
            </div>
          </div>
        </div>
      </div>
    `;

    this.lbPrevBtn = lightbox.querySelector<HTMLButtonElement>(".gs-lb-prev")!;
    this.lbNextBtn = lightbox.querySelector<HTMLButtonElement>(".gs-lb-next")!;
    this.lbImgEl = lightbox.querySelector<HTMLImageElement>(".gs-lb-img")!;
    this.lbTitleEl = lightbox.querySelector<HTMLElement>(".gs-lb-title")!;
    this.lbSlideLabelEl = lightbox.querySelector<HTMLElement>(".gs-lb-slide-label")!;
    this.lbMetaEl = lightbox.querySelector<HTMLElement>(".gs-lb-meta")!;
    this.lbNoteEl = lightbox.querySelector<HTMLElement>(".gs-lb-note")!;
    this.lbDlEl = lightbox.querySelector<HTMLElement>(".gs-lb-dl")!;
    this.lbCounterEl = lightbox.querySelector<HTMLElement>(".gs-lb-counter")!;
    this.lbDotsEl = lightbox.querySelector<HTMLElement>(".gs-lb-dots")!;

    const lbCard = lightbox.querySelector<HTMLElement>(".gs-lb-card")!;
    lbCard.addEventListener("click", (e) => e.stopPropagation());

    this.lbPrevBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.stepLightbox(-1);
    });
    this.lbNextBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.stepLightbox(1);
    });

    // Clicking outside the lightbox card dismisses the lightbox
    lightbox.addEventListener("click", (e) => {
      e.stopPropagation();
      this.closeLightbox();
    });

    root.appendChild(panelStage);
    root.appendChild(rippleCanvas);
    root.appendChild(lightbox);
    parent.appendChild(root);

    this.root = root;
    this.panelStageEl = panelStage;
    this.scrollInnerEl = scrollInner;
    this.rippleCanvas = rippleCanvas;
    this.rippleCtx = rippleCanvas.getContext("2d");
    this.bodyScrollEl = bodyScroll;
    bodyScroll.addEventListener(
      "scroll",
      () => {
        this.cachedScrollTop = bodyScroll.scrollTop;
      },
      { passive: true }
    );
    this.marqueeStackEl = marqueeStack;
    this.staticGridEl = staticGrid;
    this.footerEl = footer;
    this.lightboxEl = lightbox;

    if (typeof ResizeObserver === "function") {
      this.resizeObserver = new ResizeObserver((entries) => {
        const w = entries[0]?.contentRect.width ?? 0;
        if (w <= 0 || !this.targetOpen || this.reducedMotion) return;
        this.measureMarqueeRows();
      });
      this.resizeObserver.observe(bodyScroll);
    }

    this.initBrocadeTextureOnce();
  }

  private buildCardElement(
    item: GalleryScrollItem,
    idx: number,
    rowIdx: number,
    isClone: boolean
  ): HTMLButtonElement {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "gs-tile";
    tile.setAttribute("data-gs-idx", String(idx));
    tile.setAttribute(
      "aria-label",
      item.slides.length > 1
        ? `Inspect ${item.title} (${item.slides.length} images)`
        : `Inspect ${item.title}`
    );

    const cover = item.slides[0];
    const isPortrait = Boolean(
      cover && cover.naturalWidth > 0 && cover.naturalHeight > 0 && cover.naturalWidth < cover.naturalHeight
    );
    if (isPortrait) {
      tile.classList.add("gs-tile--portrait");
    }
    const aspect =
      cover && cover.naturalWidth > 0 && cover.naturalHeight > 0
        ? clamp(cover.naturalWidth / cover.naturalHeight, 0.75, 1.45)
        : 1.33;
    tile.style.setProperty("--gs-card-aspect", aspect.toFixed(4));

    const thumbWrap = document.createElement("div");
    thumbWrap.className = "gs-tile-thumb-wrap";

    const img = document.createElement("img");
    img.className = "gs-tile-img";
    img.alt = isClone ? "" : item.title;
    img.draggable = false;
    img.decoding = "async";
    const mediaKey = getGalleryCoverMediaKey(item);
    if (mediaKey && sharedMediaMap) {
      img.src = sharedMediaMap[mediaKey].thumb;
    }
    img.addEventListener("load", () => {
      if (this.targetOpen && !this.reducedMotion) {
        this.measureMarqueeRows();
      }
    });
    this.tileImgs.push({ img, key: mediaKey });
    thumbWrap.appendChild(img);

    const hasYear = /\b20\d{2}\b|'\d{2}\b/.test(item.title);
    const headingText = formatDisplayTitle(hasYear ? item.title : `${item.title} (${item.year})`);

    const meta = document.createElement("div");
    meta.className = "gs-tile-meta";
    const titleEl = document.createElement("div");
    titleEl.className = "gs-tile-title";
    titleEl.textContent = headingText;
    const subEl = document.createElement("div");
    subEl.className = "gs-tile-sub";
    subEl.textContent = item.issuerOrMedium;
    meta.appendChild(titleEl);
    meta.appendChild(subEl);

    tile.appendChild(thumbWrap);
    tile.appendChild(meta);

    tile.addEventListener("click", (e) => {
      e.stopPropagation();
      this.openLightbox(idx, 0);
    });

    if (isClone) {
      tile.tabIndex = -1;
      tile.setAttribute("aria-hidden", "true");
    } else if (rowIdx >= 0) {
      tile.addEventListener("focus", () => {
        sharedMarqueeState.focusPaused = true;
        this.nudgeRowForCard(rowIdx, tile);
        this.applyMarqueeTransforms();
      });
      tile.addEventListener("blur", () => {
        queueMicrotask(() => {
          const active = document.activeElement;
          if (!active || !this.marqueeStackEl.contains(active)) {
            sharedMarqueeState.focusPaused = false;
          }
        });
      });
    }

    return tile;
  }

  private buildCardCopy(start: number, end: number, rowIdx: number, isClone: boolean): HTMLElement {
    const copy = document.createElement("div");
    copy.className = "gs-marquee-copy";
    if (isClone) {
      copy.setAttribute("aria-hidden", "true");
    }
    for (let i = start; i < end && i < this.items.length; i++) {
      copy.appendChild(this.buildCardElement(this.items[i], i, rowIdx, isClone));
    }
    return copy;
  }

  private nudgeRowForCard(rowIdx: number, card: HTMLElement): void {
    const row = this.rowRefs[rowIdx];
    const copyW = sharedMarqueeState.copyWidths[rowIdx];
    if (!row || copyW <= 1) return;
    const viewW = row.viewport.clientWidth;
    if (viewW <= 0) return;

    const cardLeft = card.offsetLeft;
    const cardRight = cardLeft + card.offsetWidth;
    const curX = sharedMarqueeState.offsets[rowIdx];
    const visLeft = cardLeft + curX;
    const visRight = cardRight + curX;
    const pad = 24;
    const minLeft = Math.min(pad, cardLeft);

    let nextX = curX;
    if (visLeft < minLeft) {
      nextX = curX + (minLeft - visLeft);
    } else if (visRight > viewW - pad) {
      nextX = curX - (visRight - (viewW - pad));
    }
    sharedMarqueeState.offsets[rowIdx] = clamp(nextX, -copyW + 1, 0);
  }

  private measureMarqueeRows(): void {
    if (this.reducedMotion) return;
    // Batch all layout reads before mutating clone nodes so row 1 doesn't force a reflow for row 2
    const measurements: Array<{ rowIdx: number; copyW: number; neededCopies: number }> = [];
    for (let i = 0; i < this.rowRefs.length; i++) {
      const row = this.rowRefs[i];
      const viewW = row.viewport.clientWidth;
      const copy0 = row.copies[0];
      if (!copy0 || viewW <= 0) continue;

      const copyW = copy0.getBoundingClientRect().width;
      if (copyW <= 1) continue;

      measurements.push({
        rowIdx: i,
        copyW,
        neededCopies: Math.max(2, Math.ceil(viewW / copyW) + 1),
      });
    }
    const panelRect = this.panelStageEl.getBoundingClientRect();
    const activeStack = this.reducedMotion ? this.staticGridEl : this.marqueeStackEl;
    const stackRect = activeStack.getBoundingClientRect();
    const footerRect = this.footerEl.getBoundingClientRect();

    for (const { rowIdx, copyW, neededCopies } of measurements) {
      const row = this.rowRefs[rowIdx];
      sharedMarqueeState.copyWidths[rowIdx] = copyW;
      sharedMarqueeState.offsets[rowIdx] = wrapMarqueeOffset(sharedMarqueeState.offsets[rowIdx], copyW);

      while (row.copies.length < neededCopies) {
        const clone = this.buildCardCopy(rowIdx === 0 ? 0 : 5, rowIdx === 0 ? 5 : 10, rowIdx, true);
        row.track.appendChild(clone);
        row.copies.push(clone);
      }
      while (row.copies.length > neededCopies) {
        const removed = row.copies.pop();
        if (removed) {
          removed.querySelectorAll("img").forEach((imgEl) => {
            this.tileImgs = this.tileImgs.filter((entry) => entry.img !== imgEl);
          });
          removed.remove();
        }
      }
    }
    this.applyMarqueeTransforms();
    this.applyFooterPosition(panelRect, stackRect, footerRect);
  }

  private positionFooter(): void {
    const panelRect = this.panelStageEl.getBoundingClientRect();
    const activeStack = this.reducedMotion ? this.staticGridEl : this.marqueeStackEl;
    const stackRect = activeStack.getBoundingClientRect();
    const footerRect = this.footerEl.getBoundingClientRect();
    this.applyFooterPosition(panelRect, stackRect, footerRect);
  }

  private applyFooterPosition(panelRect: DOMRect, stackRect: DOMRect, footerRect: DOMRect): void {
    if (panelRect.height <= 0 || stackRect.height <= 0 || footerRect.height <= 0) return;

    const tilesBottomLocal = stackRect.bottom - panelRect.top;
    const scrollBottomLocal = panelRect.height;
    const gap = Math.max(footerRect.height, scrollBottomLocal - tilesBottomLocal);
    const footerTopLocal = tilesBottomLocal + (gap - footerRect.height) * 0.5;
    this.footerEl.style.top = `${footerTopLocal.toFixed(1)}px`;
  }

  private applyMarqueeTransforms(): void {
    for (let i = 0; i < this.rowRefs.length; i++) {
      const x = sharedMarqueeState.offsets[i];
      this.rowRefs[i].track.style.transform = `translate3d(${x.toFixed(2)}px, 0, 0)`;
    }
  }

  private initBrocadeTextureOnce(): void {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      this.brocadeLoaded = true;
      if (typeof createImageBitmap === "function") {
        createImageBitmap(img)
          .then((bmp) => {
            this.brocadeBitmap = bmp;
          })
          .catch(() => {
            // Fallback uses this.brocadeImg directly
          });
      }
    };
    img.src = RED_CARD_TEXTURE_URI;
    this.brocadeImg = img;
  }

  public getRootElement(): HTMLElement {
    return this.root;
  }

  public getContainerOffset(): { left: number; top: number } {
    return { left: 0, top: 0 };
  }

  public isGalleryOpen(): boolean {
    return this.targetOpen;
  }

  public get isAnimating(): boolean {
    return this.targetOpen ? this.flipProgress < 1 : this.flipProgress > 0;
  }

  public getOpenProgress(): number {
    return this.flipProgress;
  }

  public syncFlipProgress(p: number): void {
    this.flipProgress = clamp01(p);
    this.domSettled = false;
  }

  public setQualityAndMotion(qualityLevel: number, reducedMotion: boolean): void {
    this.currentQualityLevel = qualityLevel;
    const changed = this.reducedMotion !== reducedMotion;
    this.reducedMotion = reducedMotion;
    this.root.classList.toggle("gs-reduced-motion", reducedMotion);
    if (changed && !reducedMotion && this.targetOpen) {
      this.measureMarqueeRows();
    }
  }

  private getCompositionBounds(): RippleCompositionBounds {
    const viewW = Math.max(320, this.canvasW || 1280);
    const panelRight = Math.max(this.cachedLeftPx + 120, viewW - this.cachedRightClearance);
    const panelBottom = this.cachedTopPx + this.cachedHeightPx;
    return {
      minX: this.cachedLeftPx,
      minY: this.cachedTopPx,
      maxX: panelRight,
      maxY: panelBottom,
    };
  }

  public getScreenRects(): Array<{ x: number; y: number; w: number; h: number }> {
    if (this.flipProgress <= 0.002 || this.canvasW < 1 || this.canvasH < 1) return [];
    const x = this.cachedLeftPx;
    const y = this.cachedTopPx;
    const w = Math.max(120, this.canvasW - this.cachedLeftPx - this.cachedRightClearance);
    const h = this.cachedHeightPx;
    return [{ x, y, w, h }];
  }

  public isLightboxOpen(): boolean {
    return this.targetOpen && this.activeItemIndex !== null;
  }

  public getScrollTop(): number {
    return this.cachedScrollTop;
  }

  public getActiveItemIndex(): number | null {
    return this.activeItemIndex;
  }

  public getActiveSlideIndex(): number {
    return this.activeSlideIndex;
  }

  public getViewportBounds(): { left: number; top: number; right: number; bottom: number } | null {
    if (this.flipProgress <= 0.01 || this.canvasW < 1 || this.canvasH < 1) return null;
    return {
      left: this.cachedLeftPx,
      top: this.cachedTopPx,
      right: Math.max(this.cachedLeftPx + 1, this.canvasW - this.cachedRightClearance),
      bottom: this.cachedTopPx + this.cachedHeightPx,
    };
  }

  public setArtStyle(style: "mokkotsu" | "sumie"): void {
    if (this.artStyle === style) return;
    this.artStyle = style;
    this.root.setAttribute("data-art-style", style);
    this.domSettled = false;
  }

  public setLightMode(isLight: boolean): void {
    if (this.isLightMode === isLight) return;
    this.isLightMode = isLight;
    this.root.classList.toggle("gs-theme-light", isLight);
    this.domSettled = false;
  }

  private updateLayout(viewportW: number, viewportH: number, _chainLeftPx?: number): boolean {
    if (viewportW < 1 || viewportH < 1) return false;
    const isNarrow = viewportW < 820;
    const leftPx = isNarrow ? 16 : Math.round(clamp(24, 38, viewportW * 0.022));
    // Match the combined Profile Menu (portrait + 4 columns) span on both desktop and narrow viewports
    const rightClearance = isNarrow ? 16 : 80;
    const topPx = isNarrow ? 16 : 24;
    const heightPx = isNarrow
      ? Math.max(240, viewportH - 32)
      : Math.max(260, viewportH - 48);

    if (
      this.canvasW === viewportW &&
      this.canvasH === viewportH &&
      this.cachedLeftPx === leftPx &&
      this.cachedRightClearance === rightClearance &&
      this.cachedTopPx === topPx &&
      this.cachedHeightPx === heightPx
    ) {
      return false;
    }

    this.canvasW = viewportW;
    this.canvasH = viewportH;
    this.cachedLeftPx = leftPx;
    this.cachedRightClearance = rightClearance;
    this.cachedTopPx = topPx;
    this.cachedHeightPx = heightPx;

    const stageW = Math.max(120, viewportW - leftPx - rightClearance);
    this.panelStageEl.style.left = `${leftPx}px`;
    this.panelStageEl.style.right = `${rightClearance}px`;
    this.panelStageEl.style.top = `${topPx}px`;
    this.panelStageEl.style.height = `${heightPx}px`;

    this.rippleCanvas.style.left = `${leftPx}px`;
    this.rippleCanvas.style.top = `${topPx}px`;
    this.rippleCanvas.style.width = `${stageW}px`;
    this.rippleCanvas.style.height = `${heightPx}px`;
    return true;
  }

  private ensureMediaLoaded(): void {
    if (sharedMediaMap) {
      this.mediaMap = sharedMediaMap;
      for (const entry of this.tileImgs) {
        if (entry.key && !entry.img.src) {
          entry.img.src = sharedMediaMap[entry.key].thumb;
        }
      }
      return;
    }
    if (this.mediaMap || this.mediaLoading) return;
    this.mediaLoading = true;
    if (!sharedMediaPromise) {
      sharedMediaPromise = loadGalleryMedia().then((map) => {
        sharedMediaMap = map;
        return map;
      });
    }
    sharedMediaPromise
      .then((map) => {
        this.mediaMap = map;
        for (const entry of this.tileImgs) {
          if (entry.key && !entry.img.src) {
            entry.img.src = map[entry.key].thumb;
          }
        }
        if (this.targetOpen && !this.reducedMotion) {
          this.measureMarqueeRows();
        }
        if (this.activeItemIndex !== null) {
          this.renderLightboxDOM();
        }
      })
      .finally(() => {
        this.mediaLoading = false;
      });
  }

  public setOpen(open: boolean, silent = false): void {
    if (this.targetOpen === open) return;
    this.targetOpen = open;
    this.domSettled = false;
    if (open) {
      this.ensureMediaLoaded();
      if (!this.reducedMotion) {
        queueMicrotask(() => {
          if (this.targetOpen && !this.reducedMotion) {
            this.measureMarqueeRows();
          }
        });
      }
    } else {
      this.activeItemIndex = null;
      this.activeSlideIndex = 0;
      sharedMarqueeState.hoveredRow = null;
      sharedMarqueeState.focusPaused = false;
      sharedMarqueeState.lightboxPaused = false;
      this.renderLightboxDOM();
    }
    this.root.setAttribute("aria-hidden", open ? "false" : "true");
    if (!silent) {
      this.callbacks.onStateChange();
    }
  }

  public update(
    isOpen: boolean,
    isLightMode: boolean,
    viewportW: number,
    viewportH: number,
    cellW: number,
    cellH: number,
    dt: number,
    chainLeftPx?: number
  ): void {
    const nowMs = performance.now();
    const realDt =
      this.lastUpdateNow > 0
        ? Math.min(0.05, Math.max(0.001, (nowMs - this.lastUpdateNow) / 1000))
        : Math.max(0.001, Math.min(0.05, dt || 1 / 60));
    this.lastUpdateNow = nowMs;

    this.currentCellW = Math.max(4, cellW || 8);
    this.currentCellH = Math.max(4, cellH || 8);
    this.setLightMode(isLightMode);

    if (this.targetOpen !== isOpen) {
      this.targetOpen = isOpen;
      this.domSettled = false;
      if (isOpen) {
        this.ensureMediaLoaded();
      } else {
        this.activeItemIndex = null;
        this.activeSlideIndex = 0;
        sharedMarqueeState.hoveredRow = null;
        sharedMarqueeState.focusPaused = false;
        sharedMarqueeState.lightboxPaused = false;
        this.renderLightboxDOM();
      }
      this.root.setAttribute("aria-hidden", isOpen ? "false" : "true");
    }

    const openDur = this.reducedMotion ? REDUCED_MOTION_FADE_DURATION : this.flipOpenDuration;
    const closeDur = this.reducedMotion ? REDUCED_MOTION_FADE_DURATION : this.flipCloseDuration;

    if (this.targetOpen) {
      if (this.flipProgress < 1) {
        this.flipProgress = Math.min(1, this.flipProgress + realDt / openDur);
      }
    } else {
      if (this.flipProgress > 0) {
        this.flipProgress = Math.max(0, this.flipProgress - realDt / closeDur);
      }
    }

    const geomDirty = this.updateLayout(viewportW, viewportH, chainLeftPx);
    this.rippleOrigin = computeVirtualCenter(this.getCompositionBounds());

    if (this.flipProgress <= 0.002) {
      if (this.root.style.visibility !== "hidden") {
        this.root.style.opacity = "0";
        this.root.style.visibility = "hidden";
        this.root.classList.remove("gs-interactive");
        this.panelStageEl.style.webkitMaskImage = "";
        this.panelStageEl.style.maskImage = "";
        this.rippleCanvas.style.display = "none";
      }
      this.domSettled = false;
      return;
    }

    this.root.style.visibility = "visible";
    this.root.style.opacity = this.reducedMotion ? this.flipProgress.toFixed(3) : "1";
    this.root.classList.toggle("gs-interactive", this.flipProgress > 0.45);

    const isFlipFullySettled = this.flipProgress >= 0.999;

    if (this.reducedMotion) {
      if (!this.domSettled || !isFlipFullySettled || geomDirty) {
        this.panelStageEl.style.webkitMaskImage = "";
        this.panelStageEl.style.maskImage = "";
        this.rippleCanvas.style.display = "none";
        this.scrollInnerEl.style.opacity = "1";
        this.scrollInnerEl.style.transform = "none";
        this.domSettled = isFlipFullySettled;
        this.positionFooter();
      }
      return;
    }

    if (isFlipFullySettled) {
      if (!this.domSettled || geomDirty) {
        this.panelStageEl.style.webkitMaskImage = "";
        this.panelStageEl.style.maskImage = "";
        this.rippleCanvas.style.display = "none";
        this.scrollInnerEl.style.opacity = "1";
        this.scrollInnerEl.style.transform = "none";
        this.domSettled = true;
        this.measureMarqueeRows();
      } else if (sharedMarqueeState.copyWidths[0] <= 1) {
        this.measureMarqueeRows();
      }
      if (this.targetOpen) {
        advanceSharedMarquee(realDt, nowMs);
        this.applyMarqueeTransforms();
      }
      return;
    }

    const compBounds = this.getCompositionBounds();
    const stageLeft = this.cachedLeftPx;
    const stageTop = this.cachedTopPx;
    const stageW = Math.max(120, viewportW - this.cachedLeftPx - this.cachedRightClearance);
    const stageH = this.cachedHeightPx;

    const tileSize = computeAlignedTileSize(
      this.currentCellW,
      this.currentCellH,
      viewportW,
      viewportH,
      this.currentQualityLevel
    );
    const rippleCfg = buildRippleFieldConfig(
      this.flipProgress,
      this.rippleOrigin,
      compBounds,
      tileSize,
      false
    );

    const localOx = this.rippleOrigin.x - stageLeft;
    const localOy = this.rippleOrigin.y - stageTop;
    const domRevealR = Math.max(0, rippleCfg.ringRadiusPx - RIM_WIDTH_TILES * 0.55 * tileSize);
    const featherPx = tileSize * 0.65;
    const maskCss = `radial-gradient(circle at ${localOx.toFixed(1)}px ${localOy.toFixed(1)}px, #000 ${Math.max(0, domRevealR - featherPx).toFixed(1)}px, transparent ${(domRevealR + featherPx * 0.35).toFixed(1)}px)`;
    this.panelStageEl.style.webkitMaskImage = maskCss;
    this.panelStageEl.style.maskImage = maskCss;

    const textFadeProgressSpan = COLUMN_TEXT_FADE_SECONDS / FLIP_OPEN_DURATION;
    const pCross = getFlipProgressAtDistance(
      Math.min(stageW, stageH) * 0.16,
      rippleCfg.maxCornerDist,
      rippleCfg.totalWaveSpanPx
    );
    const rawTextT = clamp01((this.flipProgress - pCross) / textFadeProgressSpan);
    const textEase = easeOutCubic(rawTextT);
    const ty = (1 - textEase) * COLUMN_TEXT_TRANSLATE_Y_PX;
    this.scrollInnerEl.style.opacity = textEase.toFixed(3);
    this.scrollInnerEl.style.transform =
      textEase >= 0.999 ? "none" : `translate3d(0, ${ty.toFixed(2)}px, 0)`;

    this.renderRippleCanvas(stageLeft, stageTop, stageW, stageH, isLightMode, rippleCfg);
    this.domSettled = false;
  }

  private renderRippleCanvas(
    stageLeft: number,
    stageTop: number,
    stageW: number,
    stageH: number,
    isLightMode: boolean,
    rippleCfg: RippleFieldConfig
  ): void {
    const ctx = this.rippleCtx;
    if (!ctx) return;

    const rw = Math.max(1, Math.round(stageW));
    const rh = Math.max(1, Math.round(stageH));
    if (this.rippleCanvas.width !== rw || this.rippleCanvas.height !== rh) {
      this.rippleCanvas.width = rw;
      this.rippleCanvas.height = rh;
    }
    if (this.rippleCanvas.style.display !== "block") {
      this.rippleCanvas.style.display = "block";
    }

    ctx.clearRect(0, 0, rw, rh);

    const tileSize = rippleCfg.tileSize;
    const isSumie = this.artStyle === "sumie";
    const brocadeSource = this.brocadeBitmap ?? (this.brocadeLoaded ? this.brocadeImg : null);

    const startCol = Math.floor(stageLeft / tileSize);
    const endCol = Math.ceil((stageLeft + stageW) / tileSize);
    const startRow = Math.floor(stageTop / tileSize);
    const endRow = Math.ceil((stageTop + stageH) / tileSize);

    for (let c = startCol; c < endCol; c++) {
      const worldX = c * tileSize;
      const localX = worldX - stageLeft;
      const tileCenterX = worldX + tileSize * 0.5;
      if (localX + tileSize < 0 || localX > stageW) continue;
      const isBorderX = localX < tileSize * 0.9 || stageW - (localX + tileSize) < tileSize * 0.9;

      for (let r = startRow; r < endRow; r++) {
        const worldY = r * tileSize;
        const localY = worldY - stageTop;
        const tileCenterY = worldY + tileSize * 0.5;
        if (localY + tileSize < 0 || localY > stageH) continue;

        const sample = evaluateRippleTile(
          tileCenterX,
          tileCenterY,
          this.flipProgress,
          this.rippleOrigin,
          rippleCfg
        );
        if (sample.reveal <= 0.001 || sample.settled) continue;

        const waveActivity = clamp01(sample.gridAlpha * 2.4);
        if (waveActivity <= 0.005) continue;

        const isBorderY = localY < tileSize * 0.9 || stageH - (localY + tileSize) < tileSize * 0.9;
        const isBorderTile = isBorderX || isBorderY;

        const shiftX = -sample.height * TILE_MAX_EXTRUDE_PX * 0.62;
        const shiftY = -sample.height * TILE_MAX_EXTRUDE_PX * 0.92;
        const drawX = localX + shiftX;
        const drawY = localY + shiftY;

        ctx.save();
        ctx.globalAlpha = waveActivity;

        if (sample.height > 0.03) {
          const depthPx = Math.max(1.5, sample.height * TILE_MAX_EXTRUDE_PX * 0.85);
          ctx.fillStyle = isSumie
            ? isLightMode
              ? "rgba(28, 24, 18, 0.52)"
              : "rgba(0, 0, 0, 0.78)"
            : "rgba(22, 3, 2, 0.68)";
          ctx.fillRect(drawX + 2, drawY + 2, tileSize + depthPx * 0.55, tileSize + depthPx * 0.82);

          ctx.fillStyle = isSumie ? (isLightMode ? "#aba08e" : "#0c0b09") : "#3e0604";
          ctx.fillRect(drawX + tileSize - 1, drawY + 1, depthPx * 0.55, tileSize);

          ctx.fillStyle = isSumie ? (isLightMode ? "#948978" : "#080706") : "#2b0403";
          ctx.fillRect(drawX + 1, drawY + tileSize - 1, tileSize + depthPx * 0.45, depthPx * 0.82);
        }

        if (!isSumie) {
          ctx.fillStyle = "#6e0e0a";
          ctx.fillRect(drawX, drawY, tileSize, tileSize);
          if (brocadeSource) {
            const bw =
              (brocadeSource as HTMLImageElement).naturalWidth ||
              brocadeSource.width ||
              512;
            const bh =
              (brocadeSource as HTMLImageElement).naturalHeight ||
              brocadeSource.height ||
              1024;
            const u0 = clamp01(localX / Math.max(1, stageW));
            const v0 = clamp01(localY / Math.max(1, stageH));
            const sw = Math.max(8, (tileSize / Math.max(1, stageW)) * bw);
            const sh = Math.max(8, (tileSize / Math.max(1, stageH)) * bh);
            const sx = clamp(u0 * (bw - sw), 0, Math.max(0, bw - sw));
            const sy = clamp(v0 * (bh - sh), 0, Math.max(0, bh - sh));
            ctx.drawImage(brocadeSource, sx, sy, sw, sh, drawX, drawY, tileSize, tileSize);
          }
          ctx.fillStyle = "rgba(20, 3, 2, 0.28)";
          ctx.fillRect(drawX, drawY, tileSize, tileSize);
        } else {
          ctx.fillStyle = isLightMode ? "#efe8d8" : "#181614";
          ctx.fillRect(drawX, drawY, tileSize, tileSize);
        }

        if (sample.craterFactor > 0.01) {
          const cAlpha = clamp01(sample.craterFactor * 0.64);
          ctx.fillStyle = isSumie
            ? isLightMode
              ? `rgba(32, 26, 20, ${(cAlpha * 0.55).toFixed(3)})`
              : `rgba(2, 2, 2, ${(cAlpha * 0.78).toFixed(3)})`
            : `rgba(18, 1, 1, ${cAlpha.toFixed(3)})`;
          ctx.fillRect(drawX, drawY, tileSize, tileSize);
          ctx.fillStyle = "rgba(0, 0, 0, 0.38)";
          ctx.fillRect(drawX, drawY, tileSize, 2);
          ctx.fillRect(drawX, drawY, 2, tileSize);
        }

        const goldStrength = clamp01(
          sample.rimFactor * 0.92 + (isBorderTile ? 0.32 * sample.gridAlpha : 0)
        );
        if (goldStrength > 0.01) {
          const gGrad = ctx.createLinearGradient(drawX, drawY, drawX + tileSize, drawY + tileSize);
          if (!isSumie) {
            gGrad.addColorStop(0.0, `rgba(255, 247, 196, ${(goldStrength * 0.88).toFixed(3)})`);
            gGrad.addColorStop(0.45, `rgba(230, 190, 83, ${(goldStrength * 0.76).toFixed(3)})`);
            gGrad.addColorStop(1.0, `rgba(196, 142, 32, ${(goldStrength * 0.84).toFixed(3)})`);
          } else if (isLightMode) {
            gGrad.addColorStop(0.0, `rgba(44, 39, 35, ${(goldStrength * 0.68).toFixed(3)})`);
            gGrad.addColorStop(1.0, `rgba(20, 18, 16, ${(goldStrength * 0.78).toFixed(3)})`);
          } else {
            gGrad.addColorStop(0.0, `rgba(250, 246, 238, ${(goldStrength * 0.82).toFixed(3)})`);
            gGrad.addColorStop(1.0, `rgba(184, 174, 156, ${(goldStrength * 0.72).toFixed(3)})`);
          }
          ctx.fillStyle = gGrad;
          ctx.fillRect(drawX, drawY, tileSize, tileSize);
        }

        if (sample.gridAlpha > 0.01) {
          ctx.strokeStyle = !isSumie
            ? `rgba(243, 214, 130, ${(sample.gridAlpha * 0.72).toFixed(3)})`
            : isLightMode
              ? `rgba(36, 32, 28, ${(sample.gridAlpha * 0.52).toFixed(3)})`
              : `rgba(226, 217, 200, ${(sample.gridAlpha * 0.56).toFixed(3)})`;
          ctx.lineWidth = 1;
          ctx.strokeRect(drawX + 0.5, drawY + 0.5, tileSize - 1, tileSize - 1);
        }

        ctx.restore();
      }
    }
  }

  public openLightbox(
    index: number,
    slideIndex = 0,
    silent = false,
    transitionDir: -1 | 0 | 1 = 0
  ): void {
    if (index < 0 || index >= this.items.length) return;
    const item = this.items[index];
    const safeSlide =
      item && item.slides.length > 0
        ? ((slideIndex % item.slides.length) + item.slides.length) % item.slides.length
        : 0;
    this.slideTransitionDir = transitionDir;
    this.activeItemIndex = index;
    this.activeSlideIndex = safeSlide;
    sharedMarqueeState.lightboxPaused = true;
    this.renderLightboxDOM();
    this.slideTransitionDir = 0;
    if (!silent) {
      this.callbacks.onStateChange();
    }
  }

  public closeLightbox(silent = false): void {
    if (this.activeItemIndex === null) return;
    this.slideTransitionDir = 0;
    this.activeItemIndex = null;
    this.activeSlideIndex = 0;
    sharedMarqueeState.lightboxPaused = false;
    this.renderLightboxDOM();
    if (!silent) {
      this.callbacks.onStateChange();
    }
  }

  public stepLightbox(delta: number): void {
    if (this.activeItemIndex === null) return;
    const item = this.items[this.activeItemIndex];
    if (!item || item.slides.length <= 1) return;
    const nextSlide = (this.activeSlideIndex + delta + item.slides.length) % item.slides.length;
    const dir: -1 | 1 = delta >= 0 ? 1 : -1;
    this.openLightbox(this.activeItemIndex, nextSlide, false, dir);
  }

  public syncState(
    isOpen: boolean,
    scrollTop?: number,
    activeItemIndex?: number | null,
    activeSlideIndex?: number
  ): void {
    this.targetOpen = isOpen;
    this.flipProgress = isOpen ? 1 : 0;
    this.domSettled = false;
    if (isOpen) {
      this.ensureMediaLoaded();
      if (!this.reducedMotion) {
        queueMicrotask(() => {
          if (this.targetOpen && !this.reducedMotion) {
            this.measureMarqueeRows();
          }
        });
      }
    } else {
      sharedMarqueeState.hoveredRow = null;
      sharedMarqueeState.focusPaused = false;
      sharedMarqueeState.lightboxPaused = false;
    }
    this.root.setAttribute("aria-hidden", isOpen ? "false" : "true");

    const nextIdx =
      isOpen &&
      typeof activeItemIndex === "number" &&
      activeItemIndex >= 0 &&
      activeItemIndex < this.items.length
        ? activeItemIndex
        : null;
    const item = nextIdx !== null ? this.items[nextIdx] : null;
    const nextSlide =
      item && typeof activeSlideIndex === "number" && item.slides.length > 0
        ? ((activeSlideIndex % item.slides.length) + item.slides.length) % item.slides.length
        : 0;

    sharedMarqueeState.lightboxPaused = nextIdx !== null;
    if (this.activeItemIndex !== nextIdx || this.activeSlideIndex !== nextSlide) {
      this.activeItemIndex = nextIdx;
      this.activeSlideIndex = nextSlide;
      this.renderLightboxDOM();
    }

    if (typeof scrollTop === "number" && Number.isFinite(scrollTop)) {
      if (Math.abs(this.cachedScrollTop - scrollTop) > 0.5) {
        this.cachedScrollTop = scrollTop;
        this.bodyScrollEl.scrollTop = scrollTop;
      }
    }
  }

  public syncVisualStateFrom(other: GalleryScrollUI): void {
    this.targetOpen = other.targetOpen;
    this.flipProgress = other.flipProgress;
    this.rippleOrigin = { x: other.rippleOrigin.x, y: other.rippleOrigin.y };
    this.domSettled = false;
    this.root.setAttribute("aria-hidden", this.targetOpen ? "false" : "true");

    if (
      this.activeItemIndex !== other.activeItemIndex ||
      this.activeSlideIndex !== other.activeSlideIndex
    ) {
      this.activeItemIndex = other.activeItemIndex;
      this.activeSlideIndex = other.activeSlideIndex;
      this.renderLightboxDOM();
    }

    if (Math.abs(this.cachedScrollTop - other.cachedScrollTop) > 0.5) {
      this.cachedScrollTop = other.cachedScrollTop;
      this.bodyScrollEl.scrollTop = other.cachedScrollTop;
    }
    if (this.targetOpen && !this.reducedMotion) {
      this.measureMarqueeRows();
    }
  }

  private renderLightboxDOM(): void {
    const hasItem = this.targetOpen && this.activeItemIndex !== null;
    this.lightboxEl.classList.toggle("gs-lightbox--open", hasItem);
    this.lightboxEl.setAttribute("aria-hidden", hasItem ? "false" : "true");
    if (!hasItem || this.activeItemIndex === null) return;

    const item = this.items[this.activeItemIndex];
    if (!item || item.slides.length === 0) return;

    const slideIdx = Math.min(Math.max(0, this.activeSlideIndex), item.slides.length - 1);
    const slide = item.slides[slideIdx];
    const hasMultiple = item.slides.length > 1;

    this.lbPrevBtn.style.display = hasMultiple ? "inline-flex" : "none";
    this.lbNextBtn.style.display = hasMultiple ? "inline-flex" : "none";
    this.lbPrevBtn.disabled = !hasMultiple;
    this.lbNextBtn.disabled = !hasMultiple;

    const rawMedia = (this.mediaMap ?? sharedMediaMap)?.[slide.mediaKey];
    this.lbImgEl.src = rawMedia ? rawMedia.full : "";
    if (!this.mediaMap && !sharedMediaMap) {
      this.ensureMediaLoaded();
    }
    this.lbImgEl.alt = `${item.title} — ${slide.label}`;
    if (this.slideTransitionDir !== 0 && !this.reducedMotion) {
      const animClass =
        this.slideTransitionDir > 0 ? "gs-lb-slide-in-next" : "gs-lb-slide-in-prev";
      this.lbImgEl.classList.remove("gs-lb-slide-in-next", "gs-lb-slide-in-prev");
      this.lbSlideLabelEl.classList.remove("gs-lb-text-fade");
      this.lbNoteEl.classList.remove("gs-lb-text-fade");
      requestAnimationFrame(() => {
        if (this.lbImgEl.isConnected) this.lbImgEl.classList.add(animClass);
      });
      this.lbSlideLabelEl.classList.add("gs-lb-text-fade");
      this.lbNoteEl.classList.add("gs-lb-text-fade");
    } else {
      this.lbImgEl.classList.remove("gs-lb-slide-in-next", "gs-lb-slide-in-prev");
      this.lbSlideLabelEl.classList.remove("gs-lb-text-fade");
      this.lbNoteEl.classList.remove("gs-lb-text-fade");
    }
    this.lbCounterEl.textContent = hasMultiple
      ? `${slideIdx + 1} / ${item.slides.length}`
      : "";
    this.lbTitleEl.textContent = formatDisplayTitle(item.title);
    this.lbSlideLabelEl.textContent = hasMultiple ? slide.label : "";
    this.lbSlideLabelEl.style.display = hasMultiple ? "" : "none";
    this.lbMetaEl.textContent = item.issuerOrMedium;
    this.lbNoteEl.textContent = slide.caption || item.contextNote;

    // Structured label/value info list (Category, Year, Issuer, Notes)
    this.lbDlEl.innerHTML = "";
    const fields: Array<[string, string]> = [
      ["Category", item.category],
      ["Year", item.year],
      ["Issuer", item.issuerOrMedium],
      ["Notes", slide.caption || item.contextNote],
    ];
    for (const [label, value] of fields) {
      const row = document.createElement("div");
      row.className = "gs-lb-dl-row";
      const dtEl = document.createElement("dt");
      dtEl.textContent = label;
      const ddEl = document.createElement("dd");
      ddEl.textContent = value;
      row.appendChild(dtEl);
      row.appendChild(ddEl);
      this.lbDlEl.appendChild(row);
    }

    // Render clickable dots when a group has multiple similar images
    this.lbDotsEl.innerHTML = "";
    const lbFooterEl = this.lbDotsEl.parentElement;
    if (lbFooterEl) {
      lbFooterEl.style.display = hasMultiple ? "flex" : "none";
    }
    this.lbDotsEl.style.display = hasMultiple ? "flex" : "none";
    if (hasMultiple) {
      item.slides.forEach((s, idx) => {
        const dot = document.createElement("button");
        dot.type = "button";
        dot.className = `gs-lb-dot${idx === slideIdx ? " gs-lb-dot--active" : ""}`;
        dot.setAttribute("role", "tab");
        dot.setAttribute("aria-selected", idx === slideIdx ? "true" : "false");
        dot.setAttribute("aria-label", `View ${s.label} (${idx + 1} of ${item.slides.length})`);
        dot.title = s.label;
        dot.addEventListener("click", (e) => {
          e.stopPropagation();
          if (this.activeItemIndex !== null) {
            const dir: -1 | 0 | 1 = idx > slideIdx ? 1 : idx < slideIdx ? -1 : 0;
            this.openLightbox(this.activeItemIndex, idx, false, dir);
          }
        });
        this.lbDotsEl.appendChild(dot);
      });
    }
  }

  public destroy(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.brocadeBitmap?.close();
    this.brocadeBitmap = null;
    this.brocadeImg = null;
    this.root.remove();
  }

  private injectStyles(): void {
    if (document.getElementById(GALLERY_STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = GALLERY_STYLE_ID;
    style.textContent = minifyCss(`
      #layer-koi .gs-root {
        --gs-heading: "Cormorant Garamond", Georgia, serif;
        --gs-subject: "EB Garamond", Georgia, serif;
        --gs-body: "Libre Baskerville", Georgia, serif;

        --gs-fg: #241a12;
        --gs-muted: #3d2e20;
        --gs-faint: #685038;
        --gs-accent: #9e2a1c;
        --gs-rule: rgba(104, 80, 52, 0.22);
        --gs-rule-strong: rgba(72, 52, 32, 0.48);
        --gs-paper: #f3eadb;
        --gs-thumb-bg: rgba(36, 26, 18, 0.045);

        position: absolute;
        inset: 0;
        z-index: 32;
        pointer-events: none;
        box-sizing: border-box;
        font-family: var(--gs-body);
        font-variant-numeric: tabular-nums;
      }

      #layer-koi .gs-root *,
      #layer-koi .gs-root *::before,
      #layer-koi .gs-root *::after {
        box-sizing: border-box;
      }

      #layer-koi .gs-panel-stage {
        position: absolute;
        z-index: 10;
        pointer-events: none;
      }

      #layer-koi .gs-ripple-canvas {
        position: absolute;
        z-index: 25;
        pointer-events: none;
        display: none;
      }

      /* Unfolded archive scroll matching Expanded Profile Column (.bp-col--col1.bp-col--is-expanded) */
      #layer-koi .gs-scroll-panel {
        position: absolute;
        inset: 0;
        display: flex;
        flex-direction: column;
        pointer-events: none;
        background-color: #f3eadb;
        background-image: url("${FLOWER_COL_1_URI}");
        background-size: auto 100%;
        background-position: right center;
        background-repeat: no-repeat;
        border: 1.5px solid #8c6e4e;
        box-shadow:
          inset 0 0 0 4px rgba(243, 234, 219, 0.85),
          inset 0 0 0 5px rgba(140, 110, 78, 0.38),
          0 12px 30px rgba(38, 24, 12, 0.24);
        color: var(--gs-fg);
        overflow: hidden;
      }

      #layer-koi .gs-root.gs-interactive .gs-scroll-panel {
        pointer-events: auto;
      }

      /* Editorial container spanning the full available parchment region with equal side margins */
      #layer-koi .gs-scroll-inner {
        position: relative;
        z-index: 2;
        display: flex;
        flex-direction: column;
        width: calc(100% - 205px);
        max-width: calc(100% - 205px);
        height: 100%;
        min-height: 0;
        padding: 24px 32px 58px 32px;
      }

      /* Integrated parchment header matching expanded profile column (.bp-title-zone) */
      #layer-koi .gs-header {
        position: relative;
        flex: 0 0 auto;
        display: flex;
        flex-direction: column;
        align-items: stretch;
        gap: 5px;
        padding: 0 0 14px 0;
        margin-bottom: 14px;
        border-bottom: none;
      }

      #layer-koi .gs-header::after {
        content: "";
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0;
        height: 1.5px;
        background: linear-gradient(
          90deg,
          transparent 0%,
          var(--gs-rule-strong) 18%,
          var(--gs-rule-strong) 82%,
          transparent 100%
        );
      }

      #layer-koi .gs-kicker-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }

      #layer-koi .gs-kicker {
        font-family: var(--gs-heading);
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.14em;
        text-transform: uppercase;
        color: var(--gs-accent);
      }

      #layer-koi .gs-entry-count {
        font-family: var(--gs-heading);
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.12em;
        text-transform: uppercase;
        color: var(--gs-faint);
      }

      #layer-koi .gs-title {
        margin: 0;
        font-family: var(--gs-heading);
        font-size: clamp(24px, 2.2vw, 31px);
        font-weight: 700;
        line-height: 1.12;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--gs-fg);
      }

      #layer-koi .gs-subtitle {
        font-family: var(--gs-heading);
        font-style: italic;
        font-size: 13.5px;
        line-height: 1.4;
        color: var(--gs-muted);
        margin-top: 1px;
      }

      /* Scrollable interior matching .bp-body */
      #layer-koi .gs-body-scroll {
        flex: 1 1 auto;
        min-height: 0;
        display: flex;
        flex-direction: column;
        overflow-y: auto;
        overflow-x: hidden;
        overscroll-behavior: contain;
        -webkit-overflow-scrolling: touch;
        will-change: scroll-position;
        contain: layout style;
        padding: 4px 0;
        scrollbar-width: none;
      }

      #layer-koi .gs-body-scroll::-webkit-scrollbar {
        display: none;
      }

      /* Marquee rows & reduced-motion static grid */
      #layer-koi .gs-root {
        --gs-thumb-h: clamp(120px, 19vh, 204px);
        --gs-row-gap: 24px;
      }

      #layer-koi .gs-marquee-stack {
        display: flex;
        flex-direction: column;
        gap: clamp(12px, 1.8vh, 22px);
        width: 100%;
        margin: auto 0;
        padding: 4px 0;
      }

      #layer-koi .gs-marquee-row {
        position: relative;
        width: 100%;
        overflow: hidden;
        padding: 6px 0;
        -webkit-mask-image: linear-gradient(
          to right,
          transparent 0%,
          #000 max(72px, 8%),
          #000 calc(100% - max(72px, 8%)),
          transparent 100%
        );
        mask-image: linear-gradient(
          to right,
          transparent 0%,
          #000 max(72px, 8%),
          #000 calc(100% - max(72px, 8%)),
          transparent 100%
        );
      }

      #layer-koi .gs-marquee-track {
        display: flex;
        width: max-content;
        will-change: transform;
      }

      #layer-koi .gs-marquee-copy {
        display: flex;
        align-items: stretch;
        gap: var(--gs-row-gap);
        padding-right: var(--gs-row-gap);
        flex: 0 0 auto;
      }

      #layer-koi .gs-marquee-row--text {
        padding: 7px 0;
        border-top: 1px solid var(--gs-rule);
        border-bottom: 1px solid var(--gs-rule);
      }

      #layer-koi .gs-marquee-copy--text {
        align-items: center;
        gap: 18px;
        padding-right: 18px;
      }

      #layer-koi .gs-text-item {
        font-family: var(--gs-heading);
        font-size: 13px;
        font-weight: 700;
        letter-spacing: 0.14em;
        text-transform: uppercase;
        color: var(--gs-muted);
        white-space: nowrap;
      }

      #layer-koi .gs-text-jp {
        font-family: var(--gs-heading);
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.12em;
        color: var(--gs-accent);
        white-space: nowrap;
      }

      #layer-koi .gs-text-sep {
        font-size: 10px;
        color: #b88b32;
        line-height: 1;
        white-space: nowrap;
      }

      #layer-koi .gs-static-grid {
        display: none;
        flex-wrap: wrap;
        justify-content: center;
        align-items: flex-start;
        gap: 32px 28px;
        width: 100%;
        padding-bottom: 10px;
      }

      #layer-koi .gs-root.gs-reduced-motion .gs-marquee-stack {
        display: none;
      }

      #layer-koi .gs-root.gs-reduced-motion .gs-static-grid {
        display: flex;
      }

      /* Airy editorial tiles without bottom hairlines */
      #layer-koi .gs-tile {
        appearance: none;
        flex: 0 0 auto;
        width: max(300px, calc(var(--gs-thumb-h) * var(--gs-card-aspect, 1.33) + 64px));
        text-align: left;
        display: flex;
        flex-direction: column;
        padding: 10px;
        background: var(--gs-thumb-bg);
        border: 1px solid var(--gs-rule-strong);
        border-radius: 10px;
        box-shadow: inset 0 0 0 3px rgba(243, 234, 219, 0.65);
        color: inherit;
        cursor: pointer;
        transition:
          transform 180ms cubic-bezier(0.22, 1, 0.36, 1),
          box-shadow 180ms ease,
          border-color 180ms ease,
          background-color 180ms ease;
      }

      #layer-koi .gs-tile.gs-tile--portrait {
        flex-direction: row;
        align-items: center;
        gap: 14px;
        padding: 10px;
        width: calc((var(--gs-thumb-h) + 40px) * var(--gs-card-aspect, 0.75) + 260px);
      }

      #layer-koi .gs-tile.gs-tile--portrait .gs-tile-thumb-wrap {
        height: calc(var(--gs-thumb-h) + 40px);
        width: calc((var(--gs-thumb-h) + 40px) * var(--gs-card-aspect, 0.75));
        flex: 0 0 auto;
      }

      #layer-koi .gs-tile.gs-tile--portrait .gs-tile-meta {
        flex: 1 1 auto;
        min-width: 0;
        justify-content: center;
        padding: 4px 4px 4px 0;
      }

      #layer-koi .gs-static-grid .gs-tile {
        flex: 0 1 calc((100% - 84px) / 4);
        width: auto;
        min-width: 215px;
        max-width: 270px;
      }

      #layer-koi .gs-tile:hover {
        transform: translateY(-4px);
        border-color: var(--gs-accent);
        background: rgba(158, 42, 28, 0.05);
        box-shadow:
          0 10px 22px rgba(36, 26, 18, 0.16),
          inset 0 0 0 3px rgba(243, 234, 219, 0.65);
        outline: none;
      }

      #layer-koi .gs-tile:focus-visible {
        transform: translateY(-2px);
        border-color: var(--gs-accent);
        background: rgba(158, 42, 28, 0.08);
        outline: 2.5px solid var(--gs-accent);
        outline-offset: 3px;
      }

      #layer-koi .gs-tile-thumb-wrap {
        position: relative;
        width: 100%;
        height: var(--gs-thumb-h);
        background: var(--gs-thumb-bg);
        border: 1px solid #8c6e4e;
        border-radius: 6px;
        padding: 0;
        overflow: hidden;
        display: flex;
        align-items: center;
        justify-content: center;
      }

      #layer-koi .gs-static-grid .gs-tile-thumb-wrap {
        height: auto;
        aspect-ratio: 4 / 3;
      }

      #layer-koi .gs-tile-img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        border-radius: 5px;
        display: block;
      }

      #layer-koi .gs-tile-meta {
        padding: 10px 0 2px;
        min-height: 76px;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }

      #layer-koi .gs-tile-title {
        font-family: var(--gs-heading);
        font-size: 17px;
        font-weight: 700;
        line-height: 1.22;
        color: var(--gs-fg);
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }

      #layer-koi .gs-tile:hover .gs-tile-title {
        color: var(--gs-accent);
      }

      #layer-koi .gs-tile-sub {
        font-family: var(--gs-subject);
        font-size: 13.5px;
        font-style: italic;
        line-height: 1.35;
        color: var(--gs-muted);
      }

      /* Ornamental footer divider centered across the full scroll width */
      #layer-koi .gs-footer {
        position: absolute;
        left: 0;
        right: 0;
        top: 0;
        z-index: 3;
        pointer-events: none;
        display: flex;
        align-items: center;
        justify-content: center;
      }

      #layer-koi .gs-footer-ornament {
        width: 100%;
        max-width: 680px;
        height: 48px;
        color: var(--gs-fg);
        opacity: 0.82;
        display: block;
      }

      /* Focused Zoom-Focus Lightbox Overlay (2-stage close: content 120ms -> card + scrim 180ms) */
      #layer-koi .gs-lightbox {
        position: absolute;
        inset: 0;
        z-index: 60;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 28px 132px 28px 28px;
        background: rgba(14, 10, 8, 0.78);
        backdrop-filter: blur(6px);
        opacity: 0;
        visibility: hidden;
        pointer-events: none;
        transition:
          opacity 180ms cubic-bezier(0.22, 1, 0.36, 1) 120ms,
          visibility 180ms ease 120ms;
      }

      #layer-koi .gs-lightbox.gs-lightbox--open {
        opacity: 1;
        visibility: visible;
        pointer-events: auto;
        transition:
          opacity 180ms cubic-bezier(0.22, 1, 0.36, 1) 0ms,
          visibility 180ms ease 0ms;
      }

      #layer-koi .gs-lb-card > * {
        opacity: 0;
        transition: opacity 120ms ease 0ms;
      }

      #layer-koi .gs-lightbox.gs-lightbox--open .gs-lb-card > * {
        opacity: 1;
        transition: opacity 160ms ease 60ms;
      }

      #layer-koi .gs-lb-stage {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 100%;
        max-width: 1120px;
        max-height: 100%;
      }

      #layer-koi .gs-lb-card {
        position: relative;
        flex: 0 0 auto;
        width: min(1040px, calc(100vw - 184px));
        height: min(620px, calc(100vh - 84px));
        display: grid;
        grid-template-columns: minmax(0, 1fr) 340px;
        grid-template-rows: minmax(0, 1fr);
        background: var(--gs-paper);
        border: 1.5px solid #8c6e4e;
        box-shadow:
          inset 0 0 0 4px rgba(243, 234, 219, 0.9),
          inset 0 0 0 5px rgba(140, 110, 78, 0.42),
          0 22px 54px rgba(0, 0, 0, 0.56);
        overflow: visible;
      }

      #layer-koi .gs-lightbox.gs-lightbox--open .gs-lb-card {
        opacity: 1;
        transform: translate3d(0, 0, 0) scale(1);
      }

      @keyframes gsSlideInNext {
        0% {
          opacity: 0;
          transform: translate3d(20px, 0, 0) scale(0.985);
        }
        100% {
          opacity: 1;
          transform: translate3d(0, 0, 0) scale(1);
        }
      }

      @keyframes gsSlideInPrev {
        0% {
          opacity: 0;
          transform: translate3d(-20px, 0, 0) scale(0.985);
        }
        100% {
          opacity: 1;
          transform: translate3d(0, 0, 0) scale(1);
        }
      }

      @keyframes gsTextFadeIn {
        0% {
          opacity: 0;
          transform: translate3d(0, 4px, 0);
        }
        100% {
          opacity: 1;
          transform: translate3d(0, 0, 0);
        }
      }

      #layer-koi .gs-lb-img.gs-lb-slide-in-next {
        animation: gsSlideInNext 200ms cubic-bezier(0.22, 1, 0.36, 1) both;
      }

      #layer-koi .gs-lb-img.gs-lb-slide-in-prev {
        animation: gsSlideInPrev 200ms cubic-bezier(0.22, 1, 0.36, 1) both;
      }

      #layer-koi .gs-lb-text-fade {
        animation: gsTextFadeIn 190ms cubic-bezier(0.22, 1, 0.36, 1) both;
      }

      #layer-koi .gs-lb-media-wrap {
        position: relative;
        min-width: 0;
        min-height: 0;
        margin: 18px 0 18px 18px;
        padding: 18px 58px;
        background: var(--gs-thumb-bg);
        border: 1px solid #8c6e4e;
        border-radius: 8px;
        display: flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
      }

      #layer-koi .gs-lb-img {
        max-width: 100%;
        max-height: 100%;
        width: auto;
        height: auto;
        object-fit: contain;
        border-radius: 4px;
        display: block;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.22);
      }

      #layer-koi .gs-lb-info {
        height: 100%;
        min-height: 0;
        display: flex;
        flex-direction: column;
        padding: 24px 24px 20px;
        overflow-y: auto;
        color: var(--gs-fg);
      }

      #layer-koi .gs-lb-header {
        border-bottom: 1.5px solid var(--gs-rule-strong);
        padding-bottom: 10px;
        margin-bottom: 14px;
      }

      #layer-koi .gs-lb-title {
        margin: 0;
        font-family: var(--gs-heading);
        font-size: 25px;
        font-weight: 700;
        line-height: 1.15;
        text-wrap: balance;
        color: var(--gs-fg);
      }

      #layer-koi .gs-lb-slide-label {
        font-family: var(--gs-subject);
        font-size: 14px;
        font-weight: 600;
        letter-spacing: 0.04em;
        color: var(--gs-accent);
        margin-top: 6px;
        margin-bottom: 0;
      }

      #layer-koi .gs-lb-dl {
        margin: 0 0 14px;
        display: flex;
        flex-direction: column;
        gap: 11px;
        flex: 1 1 auto;
      }

      #layer-koi .gs-lb-dl-row {
        display: grid;
        grid-template-columns: 74px minmax(0, 1fr);
        gap: 10px;
        align-items: baseline;
        padding-bottom: 8px;
        border-bottom: 1px solid var(--gs-rule);
      }

      #layer-koi .gs-lb-dl-row:last-child {
        border-bottom: none;
      }

      #layer-koi .gs-lb-dl-row dt {
        font-family: var(--gs-heading);
        font-size: 11.5px;
        font-weight: 700;
        letter-spacing: 0.1em;
        text-transform: uppercase;
        color: var(--gs-faint);
      }

      #layer-koi .gs-lb-dl-row dd {
        margin: 0;
        font-family: var(--gs-body);
        font-size: 13.5px;
        line-height: 1.55;
        color: var(--gs-fg);
      }

      /* Circular editorial Prev / Next medallions inside media pane (12px from edges) */
      #layer-koi .gs-lb-nav {
        appearance: none;
        position: absolute;
        top: 50%;
        z-index: 12;
        width: 36px;
        height: 36px;
        padding: 0;
        border-radius: 50%;
        border: 1.5px solid #8c6e4e;
        background: var(--gs-paper);
        color: var(--gs-fg);
        box-shadow:
          inset 0 0 0 2px rgba(243, 234, 219, 0.85),
          0 4px 14px rgba(34, 18, 8, 0.24);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease, transform 150ms ease;
      }

      #layer-koi .gs-lb-prev {
        left: 12px;
        transform: translateY(-50%);
      }

      #layer-koi .gs-lb-next {
        right: 12px;
        transform: translateY(-50%);
      }

      #layer-koi .gs-lb-prev:hover:not(:disabled),
      #layer-koi .gs-lb-prev:focus-visible:not(:disabled),
      #layer-koi .gs-lb-next:hover:not(:disabled),
      #layer-koi .gs-lb-next:focus-visible:not(:disabled) {
        background: var(--gs-accent);
        border-color: var(--gs-accent);
        color: var(--gs-paper);
        box-shadow: 0 6px 16px rgba(34, 18, 8, 0.32);
        transform: translateY(-50%) scale(1.06);
        outline: none;
      }

      #layer-koi .gs-lb-nav-icon {
        width: 15px;
        height: 15px;
        display: block;
        flex-shrink: 0;
      }

      #layer-koi .gs-lb-footer {
        margin-top: auto;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding-top: 12px;
        border-top: 1px solid var(--gs-rule);
      }

      #layer-koi .gs-lb-counter {
        font-family: var(--gs-heading);
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.14em;
        color: var(--gs-accent);
      }

      #layer-koi .gs-lb-dots {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
      }

      #layer-koi .gs-lb-dot {
        appearance: none;
        width: 8px;
        height: 8px;
        border-radius: 50%;
        padding: 0;
        border: 1.5px solid var(--gs-rule-strong);
        background: transparent;
        cursor: pointer;
        transition: background-color 150ms ease, transform 150ms ease, border-color 150ms ease;
      }

      #layer-koi .gs-lb-dot:hover {
        transform: scale(1.18);
        border-color: var(--gs-accent);
      }

      #layer-koi .gs-lb-dot.gs-lb-dot--active {
        background: var(--gs-accent);
        border-color: var(--gs-accent);
      }

      /* ===================== SUMI-E THEMING (DAY & NIGHT MATCH EXPANDED COLUMNS) ===================== */
      #layer-koi .gs-root[data-art-style="sumie"] {
        --gs-fg: #181512;
        --gs-muted: #28221c;
        --gs-faint: #524a42;
        --gs-accent: #1c1916;
        --gs-rule: rgba(48, 42, 36, 0.22);
        --gs-rule-strong: rgba(28, 24, 20, 0.52);
        --gs-paper: #ebe3d3;
        --gs-thumb-bg: rgba(24, 21, 18, 0.05);
      }

      #layer-koi .gs-root[data-art-style="sumie"] .gs-scroll-panel {
        background-color: #ebe3d3;
        background-image:
          linear-gradient(90deg, #ebe3d3 0%, #ebe3d3 64%, rgba(235, 227, 211, 0) 78%),
          url("${FLOWER_COL_1_URI}");
        background-size: 100% 100%, auto 100%;
        background-position: left center, right center;
        background-repeat: no-repeat, no-repeat;
        background-blend-mode: normal, luminosity;
        border-color: #36302a;
        box-shadow:
          inset 0 0 0 4px rgba(235, 227, 211, 0.88),
          inset 0 0 0 5px rgba(54, 48, 42, 0.44),
          0 12px 30px rgba(18, 16, 14, 0.36);
      }

      #layer-koi .gs-root[data-art-style="sumie"] .gs-tile {
        box-shadow: inset 0 0 0 3px rgba(235, 227, 211, 0.72);
      }

      #layer-koi .gs-root[data-art-style="sumie"] .gs-tile:hover,
      #layer-koi .gs-root[data-art-style="sumie"] .gs-tile:focus-visible {
        background: rgba(28, 24, 20, 0.06);
      }

      #layer-koi .gs-root[data-art-style="sumie"] .gs-tile-img,
      #layer-koi .gs-root[data-art-style="sumie"] .gs-lb-img {
        filter: grayscale(0.88) contrast(1.06);
      }

      #layer-koi .gs-root[data-art-style="sumie"] .gs-footer-ornament {
        color: var(--gs-faint);
      }

      #layer-koi .gs-root[data-art-style="sumie"] .gs-lb-card {
        background: #ebe3d3;
        border-color: #36302a;
        box-shadow:
          inset 0 0 0 4px rgba(235, 227, 211, 0.90),
          inset 0 0 0 5px rgba(54, 48, 42, 0.42),
          0 22px 54px rgba(0, 0, 0, 0.62);
      }

      #layer-koi .gs-root[data-art-style="sumie"] .gs-lb-nav {
        background: #ebe3d3;
        border-color: #36302a;
        color: #181512;
        box-shadow:
          inset 0 0 0 2px rgba(235, 227, 211, 0.88),
          0 4px 14px rgba(14, 12, 10, 0.30);
      }

      @media (max-width: 1080px) {
        #layer-koi .gs-scroll-inner {
          width: calc(100% - 175px);
          max-width: calc(100% - 175px);
          padding: 22px 24px 16px 24px;
        }
        #layer-koi .gs-static-grid .gs-tile {
          flex: 0 1 calc((100% - 56px) / 3);
        }
      }

      @media (max-width: 820px) {
        #layer-koi .gs-root {
          --gs-thumb-h: clamp(108px, 16vh, 148px);
          --gs-row-gap: 18px;
        }
        #layer-koi .gs-scroll-inner {
          padding: 18px 20px 14px 20px;
        }
        #layer-koi .gs-marquee-stack {
          gap: 12px;
        }
        #layer-koi .gs-tile {
          width: max(245px, calc(var(--gs-thumb-h) * var(--gs-card-aspect, 1.33) + 36px));
        }
        #layer-koi .gs-tile.gs-tile--portrait {
          width: calc((var(--gs-thumb-h) + 28px) * var(--gs-card-aspect, 0.75) + 210px);
        }
        #layer-koi .gs-tile.gs-tile--portrait .gs-tile-thumb-wrap {
          height: calc(var(--gs-thumb-h) + 28px);
          width: calc((var(--gs-thumb-h) + 28px) * var(--gs-card-aspect, 0.75));
        }
      }

      @media (max-height: 780px) {
        #layer-koi .gs-root {
          --gs-thumb-h: clamp(88px, 13vh, 114px);
        }
        #layer-koi .gs-scroll-inner {
          padding: 16px 32px 46px 32px;
        }
        #layer-koi .gs-header {
          padding-bottom: 8px;
          margin-bottom: 8px;
        }
        #layer-koi .gs-marquee-stack {
          gap: 8px;
          padding: 0;
        }
        #layer-koi .gs-footer-ornament {
          height: 36px;
        }
        #layer-koi .gs-tile-title {
          font-size: 15px;
        }
        #layer-koi .gs-tile-sub {
          font-size: 12.5px;
        }
      }

      @media (max-width: 860px) {
        #layer-koi .gs-scroll-inner {
          width: 100%;
          max-width: 100%;
          background: linear-gradient(90deg, rgba(243, 234, 219, 0.94) 0%, rgba(243, 234, 219, 0.84) 100%);
        }
        #layer-koi .gs-root[data-art-style="sumie"] .gs-scroll-inner {
          background: linear-gradient(90deg, rgba(235, 227, 211, 0.95) 0%, rgba(235, 227, 211, 0.86) 100%);
        }
        #layer-koi .gs-lightbox {
          padding: 16px;
        }
        #layer-koi .gs-lb-card {
          width: calc(100vw - 32px);
          height: min(740px, calc(100vh - 32px));
          grid-template-columns: 1fr;
          grid-template-rows: 54% 46%;
        }
        #layer-koi .gs-lb-media-wrap {
          margin: 14px 14px 0 14px;
          padding: 14px 48px;
        }
      }
    `);
    document.head.appendChild(style);
  }
}
