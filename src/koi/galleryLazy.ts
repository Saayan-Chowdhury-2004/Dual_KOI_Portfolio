import type { GalleryScrollCallbacks, GalleryScrollUI } from "./galleryScroll";

/**
 * Lazily-instantiated front for `GalleryScrollUI`.
 *
 * The Archive Scroll is a large module that also builds its full DOM on construction.
 * This class defers both until the scroll is first opened, while preserving the exact
 * method surface the pond engine calls every frame. Until then every getter answers
 * with its "closed / empty" value and state is buffered and replayed on load.
 */
export class LazyGalleryScrollUI {
  private instance: GalleryScrollUI | null = null;
  private loading: Promise<void> | null = null;
  private disposed = false;

  private pendingOpen = false;
  private pendingScrollTop: number | undefined;
  private pendingItemIndex: number | null = null;
  private pendingSlideIndex = 0;
  private hasPendingSyncState = false;

  private pendingVisualSource: LazyGalleryScrollUI | null = null;

  private artStyle: "mokkotsu" | "sumie" = "mokkotsu";
  private qualityLevel = 0;
  private reducedMotion = false;

  private lastUpdate: {
    isOpen: boolean;
    isLightMode: boolean;
    viewportW: number;
    viewportH: number;
    cellW: number;
    cellH: number;
    dt: number;
    chainLeftPx?: number;
  } | null = null;

  private readonly rootStub = document.createElement("div");

  constructor(
    private readonly parent: HTMLElement,
    private readonly callbacks: GalleryScrollCallbacks,
    private readonly onReady?: () => void
  ) {}

  private ensureLoaded(): void {
    if (this.disposed || this.instance || this.loading) return;
    this.loading = import("./galleryScroll")
      .then(({ GalleryScrollUI }) => {
        this.loading = null;
        if (this.disposed) return;

        const ui = new GalleryScrollUI(this.parent, this.callbacks);
        this.instance = ui;
        ui.setArtStyle(this.artStyle);
        ui.setQualityAndMotion(this.qualityLevel, this.reducedMotion);

        // Replay state captured before the module resolved.
        if (this.lastUpdate) {
          const u = this.lastUpdate;
          ui.update(u.isOpen, u.isLightMode, u.viewportW, u.viewportH, u.cellW, u.cellH, u.dt, u.chainLeftPx);
        }
        if (this.hasPendingSyncState) {
          ui.syncState(
            this.pendingOpen,
            this.pendingScrollTop,
            this.pendingItemIndex,
            this.pendingSlideIndex
          );
        }
        if (this.pendingVisualSource?.instance && this.pendingVisualSource !== this) {
          ui.syncVisualStateFrom(this.pendingVisualSource.instance);
        }
        this.pendingVisualSource = null;

        this.onReady?.();
      })
      .catch(() => {
        this.loading = null;
      });
  }

  public get isAnimating(): boolean {
    return this.instance ? this.instance.isAnimating : false;
  }

  public getRootElement(): HTMLElement {
    return this.instance ? this.instance.getRootElement() : this.rootStub;
  }

  public getScreenRects(): Array<{ x: number; y: number; w: number; h: number }> {
    return this.instance ? this.instance.getScreenRects() : [];
  }

  public isLightboxOpen(): boolean {
    return this.instance ? this.instance.isLightboxOpen() : false;
  }

  public getScrollTop(): number {
    return this.instance ? this.instance.getScrollTop() : 0;
  }

  public getActiveItemIndex(): number | null {
    return this.instance ? this.instance.getActiveItemIndex() : null;
  }

  public getActiveSlideIndex(): number {
    return this.instance ? this.instance.getActiveSlideIndex() : 0;
  }

  public getViewportBounds(): { left: number; top: number; right: number; bottom: number } | null {
    return this.instance ? this.instance.getViewportBounds() : null;
  }

  public setArtStyle(style: "mokkotsu" | "sumie"): void {
    this.artStyle = style;
    this.instance?.setArtStyle(style);
  }

  public setQualityAndMotion(qualityLevel: number, reducedMotion: boolean): void {
    this.qualityLevel = qualityLevel;
    this.reducedMotion = reducedMotion;
    this.instance?.setQualityAndMotion(qualityLevel, reducedMotion);
  }

  public setOpen(open: boolean, silent = false): void {
    this.pendingOpen = open;
    if (open) this.ensureLoaded();
    this.instance?.setOpen(open, silent);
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
    this.lastUpdate = {
      isOpen,
      isLightMode,
      viewportW,
      viewportH,
      cellW,
      cellH,
      dt,
      chainLeftPx,
    };
    if (!this.instance && isOpen) this.ensureLoaded();
    this.instance?.update(isOpen, isLightMode, viewportW, viewportH, cellW, cellH, dt, chainLeftPx);
  }

  public syncState(
    isOpen: boolean,
    scrollTop?: number,
    activeItemIndex?: number | null,
    activeSlideIndex?: number
  ): void {
    this.pendingOpen = isOpen;
    this.pendingScrollTop = scrollTop;
    this.pendingItemIndex = activeItemIndex ?? null;
    this.pendingSlideIndex = activeSlideIndex ?? 0;
    this.hasPendingSyncState = true;
    if (isOpen) this.ensureLoaded();
    this.instance?.syncState(isOpen, scrollTop, activeItemIndex, activeSlideIndex);
  }

  public syncVisualStateFrom(other: LazyGalleryScrollUI): void {
    if (this.instance && other.instance) {
      this.instance.syncVisualStateFrom(other.instance);
      return;
    }
    this.pendingVisualSource = other;
  }

  public openLightbox(itemIndex: number, slideIndex = 0, silent = false): void {
    this.instance?.openLightbox(itemIndex, slideIndex, silent);
  }

  public closeLightbox(silent = false): void {
    this.instance?.closeLightbox(silent);
  }

  public stepLightbox(delta: number): void {
    this.instance?.stepLightbox(delta);
  }

  public destroy(): void {
    this.disposed = true;
    this.instance?.destroy();
    this.instance = null;
  }
}
