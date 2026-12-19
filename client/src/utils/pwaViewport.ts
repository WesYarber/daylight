export interface ViewportMetrics {
  isStandalone: boolean;
  innerWidth: number;
  innerHeight: number;
  screenWidth: number;
  screenHeight: number;
}

/**
 * In iOS / iPadOS Home Screen standalone mode (`navigator.standalone === true`),
 * WebKit has a long-standing bug where `100dvh` (and sometimes `window.innerHeight`)
 * comes back short by the top safe-area/status-bar inset (~20–60px), leaving a
 * blank bar across the bottom of every view.
 *
 * When running full-screen in standalone mode, detect that shortfall against the
 * orientation-matched screen dimension while leaving Split View, Slide Over, and
 * software-keyboard resizes untouched.
 */
export function computeStandaloneViewportHeight(metrics: ViewportMetrics): number | null {
  if (!metrics.isStandalone) return null;
  const { innerWidth, innerHeight, screenWidth, screenHeight } = metrics;
  if (
    !Number.isFinite(innerWidth) ||
    !Number.isFinite(innerHeight) ||
    !Number.isFinite(screenWidth) ||
    !Number.isFinite(screenHeight) ||
    innerWidth <= 0 ||
    innerHeight <= 0 ||
    screenWidth <= 0 ||
    screenHeight <= 0
  ) {
    return null;
  }

  const longSide = Math.max(screenWidth, screenHeight);
  const shortSide = Math.min(screenWidth, screenHeight);
  const isLandscape = innerWidth >= innerHeight;
  const expectedWidth = isLandscape ? longSide : shortSide;
  const expectedHeight = isLandscape ? shortSide : longSide;

  // Only compensate when the app occupies the full screen width (not Split View / Stage Manager)
  const isFullWidth = Math.abs(innerWidth - expectedWidth) <= 4;
  const shortfall = expectedHeight - innerHeight;

  // Status-bar / safe-area shortfall is typically 20–64px; ignore larger deltas (e.g. keyboard)
  if (isFullWidth && shortfall > 0 && shortfall <= 90) {
    return Math.round(expectedHeight);
  }
  return Math.round(innerHeight);
}

export function getStatusBarThemeColor(canvasBg: string, isSleeping: boolean): string {
  return isSleeping ? '#0a0a0a' : canvasBg;
}

export function isIosStandalone(): boolean {
  if (typeof navigator === 'undefined') return false;
  return Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
}

/**
 * Keeps `--app-height` synced to the real full screen height in iOS/iPadOS
 * Home Screen standalone mode so there is never a blank bar at the bottom.
 */
export function installStandaloneViewportFix(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  const root = document.documentElement;

  const update = () => {
    const standalone = isIosStandalone();
    root.dataset.pwaStandalone = standalone ? 'true' : 'false';
    const height = computeStandaloneViewportHeight({
      isStandalone: standalone,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      screenWidth: window.screen?.width || 0,
      screenHeight: window.screen?.height || 0
    });
    if (height !== null) {
      root.style.setProperty('--app-height', `${height}px`);
    } else {
      root.style.removeProperty('--app-height');
    }
  };

  update();
  window.addEventListener('resize', update);
  window.addEventListener('orientationchange', update);
  window.visualViewport?.addEventListener('resize', update);

  return () => {
    window.removeEventListener('resize', update);
    window.removeEventListener('orientationchange', update);
    window.visualViewport?.removeEventListener('resize', update);
  };
}
