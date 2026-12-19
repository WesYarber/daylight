// Lightweight client-side motion & infant cry/sound detection.
// Runs ONLY while Baby Monitor mode is active (zero overhead otherwise).

export type MotionAlertState = 'calm' | 'stirring' | 'awake';
export type CryAlertState = 'quiet' | 'sound' | 'crying';

/**
 * Computes normalized motion score (0..100) between two equal-length RGBA frames
 * by measuring pixels whose luminance shifted past a noise-resistant threshold.
 */
export function computeMotionScore(
  prevRgba: Uint8ClampedArray,
  currRgba: Uint8ClampedArray,
  pixelDeltaThreshold = 20
): number {
  const len = Math.min(prevRgba.length, currRgba.length);
  if (len < 4) return 0;
  let changed = 0;
  let total = 0;
  for (let i = 0; i < len; i += 4) {
    const l1 = (prevRgba[i] * 77 + prevRgba[i + 1] * 150 + prevRgba[i + 2] * 29) >> 8;
    const l2 = (currRgba[i] * 77 + currRgba[i + 1] * 150 + currRgba[i + 2] * 29) >> 8;
    if (Math.abs(l1 - l2) >= pixelDeltaThreshold) changed++;
    total++;
  }
  if (total === 0) return 0;
  // Scale so 25% of frame changing reads near 100
  return Math.min(100, Math.round((changed / total) * 400));
}

/**
 * Motion state machine that distinguishes brief sleep rolls ("stirring")
 * from sustained awake movement ("awake") based on configurable sensitivity & hold time.
 */
export function createMotionDetector({
  sensitivity = 5,
  holdSec = 3,
  cooldownMs = 6000
} = {}) {
  let sens = Math.max(1, Math.min(10, sensitivity));
  let holdMs = Math.max(1000, Math.min(10000, holdSec * 1000));
  let activeStartMs: number | null = null;
  let lastActiveMs = 0;
  let lastAwakeMs = 0;
  let state: MotionAlertState = 'calm';

  // Sensitivity 10 -> threshold 3 (very sensitive), 5 -> 9, 1 -> 18 (major movement only)
  const threshold = () => Math.round(20 - sens * 1.7);

  return {
    configure(next: { sensitivity?: number; holdSec?: number }) {
      if (next.sensitivity != null) sens = Math.max(1, Math.min(10, next.sensitivity));
      if (next.holdSec != null) holdMs = Math.max(1000, Math.min(10000, next.holdSec * 1000));
    },
    update(score: number, nowMs = Date.now()): { state: MotionAlertState; level: number; sustainedMs: number } {
      const thresh = threshold();
      const above = score >= thresh;

      if (above) {
        if (activeStartMs === null) activeStartMs = nowMs;
        lastActiveMs = nowMs;
        const sustained = nowMs - activeStartMs;
        if (sustained >= holdMs) {
          state = 'awake';
          lastAwakeMs = nowMs;
        } else {
          state = state === 'awake' && nowMs - lastAwakeMs < cooldownMs ? 'awake' : 'stirring';
        }
        return { state, level: score, sustainedMs: sustained };
      }

      // Brief pauses (<1.2s) between movements keep the sustained timer alive
      if (activeStartMs !== null && nowMs - lastActiveMs > 1200) {
        activeStartMs = null;
      }

      if (state === 'awake' && nowMs - lastAwakeMs < cooldownMs) {
        return { state: 'awake', level: score, sustainedMs: activeStartMs ? nowMs - activeStartMs : 0 };
      }
      if (nowMs - lastActiveMs < 2000) {
        state = 'stirring';
      } else {
        state = 'calm';
      }
      return { state, level: score, sustainedMs: activeStartMs ? nowMs - activeStartMs : 0 };
    },
    reset() {
      activeStartMs = null;
      lastActiveMs = 0;
      lastAwakeMs = 0;
      state = 'calm';
    }
  };
}

/**
 * Extracts normalized infant vocal/cry band energy (350 Hz - 2200 Hz)
 * from Web Audio AnalyserNode frequency bin data (0..255).
 * Discounts flat broadband static/hiss so glitchy IP camera noise stays calm
 * while tonal crying peaks stand out cleanly.
 */
export function analyzeCrySpectrum(
  freqBins: Uint8Array,
  sampleRate = 48000,
  fftSize = 1024
): { cryEnergy: number; overallEnergy: number; tonality: number } {
  if (!freqBins || freqBins.length === 0) return { cryEnergy: 0, overallEnergy: 0, tonality: 0 };
  const binHz = sampleRate / fftSize;
  const startBin = Math.max(1, Math.floor(350 / binHz));
  const endBin = Math.min(freqBins.length - 1, Math.ceil(2200 / binHz));
  const hissStart = Math.min(freqBins.length - 1, Math.floor(3500 / binHz));
  const hissEnd = Math.min(freqBins.length - 1, Math.ceil(7500 / binHz));

  let crySum = 0;
  let cryPeak = 0;
  let cryCount = 0;
  for (let i = startBin; i <= endBin; i++) {
    const v = freqBins[i];
    crySum += v;
    if (v > cryPeak) cryPeak = v;
    cryCount++;
  }

  let hissSum = 0;
  let hissCount = 0;
  for (let i = hissStart; i <= hissEnd; i++) {
    hissSum += freqBins[i];
    hissCount++;
  }

  let totalSum = 0;
  for (let i = 0; i < freqBins.length; i++) totalSum += freqBins[i];

  const cryAvg = cryCount > 0 ? crySum / cryCount : 0;
  const hissAvg = hissCount > 0 ? hissSum / hissCount : 0;
  const overall = Math.min(100, Math.round((totalSum / freqBins.length / 255) * 100));

  // Spectral tonality (0..1): tonal vocal cries have strong harmonic peaks above band average
  // and stronger mid-band energy than high-frequency static/hiss.
  const peakContrast = cryPeak > 0 ? Math.max(0, (cryPeak - cryAvg) / Math.max(24, cryPeak)) : 0;
  const voiceVsHiss = cryAvg > 0 ? Math.max(0, (cryAvg - hissAvg * 0.85) / Math.max(20, cryAvg)) : 0;
  const tonality = Math.min(1, Math.max(0, peakContrast * 0.65 + voiceVsHiss * 0.55));

  // Raw vocal-band score discounted when spectrum is flat static/hiss
  const rawScore = ((cryAvg * 0.55 + cryPeak * 0.45) / 255) * 100;
  const staticFactor = 0.45 + 0.55 * tonality;
  const cryScore = Math.min(100, Math.round(rawScore * staticFactor));
  return { cryEnergy: cryScore, overallEnergy: overall, tonality: Math.round(tonality * 100) / 100 };
}

/**
 * Adaptive-baseline cry/sound detector.
 * - Ignores initial silent frames while WebRTC connects so baseline never locks at 0.
 * - Calibrates ambient room noise (sound machine / fan / camera hiss) over a short warm-up.
 * - Rejects isolated single-frame clicks/glitches and requires sustained cry-band elevation.
 */
export function createCryDetector({
  sensitivity = 6,
  holdMs = 1800,
  cooldownMs = 7000,
  warmupSamples = 8
} = {}) {
  let sens = Math.max(1, Math.min(10, sensitivity));
  let baseline = 12;
  let initialized = false;
  let seenNonZero = 0;
  let consecutiveAbove = 0;
  let spikeStartMs: number | null = null;
  let lastSpikeMs = 0;
  let lastCryMs = 0;
  let state: CryAlertState = 'quiet';
  const recent: number[] = [];

  // Higher sensitivity -> smaller delta above baseline needed
  const deltaMargin = () => Math.round(30 - sens * 2.1); // 10 -> +9, 6 -> +17, 1 -> +28
  const floorMin = () => Math.round(34 - sens * 1.8); // absolute minimum energy

  return {
    configure(next: { sensitivity?: number }) {
      if (next.sensitivity != null) sens = Math.max(1, Math.min(10, next.sensitivity));
    },
    update(cryEnergy: number, nowMs = Date.now()): { state: CryAlertState; level: number; baseline: number } {
      // Ignore leading silence before WebRTC audio starts flowing so baseline never locks to 0
      if (!initialized) {
        if (cryEnergy <= 0) {
          return { state: 'quiet', level: 0, baseline: Math.round(baseline) };
        }
        baseline = cryEnergy;
        initialized = true;
        seenNonZero = 1;
        recent.push(cryEnergy);
        return { state: 'quiet', level: cryEnergy, baseline: Math.round(baseline) };
      }

      if (cryEnergy > 0) seenNonZero++;
      recent.push(cryEnergy);
      if (recent.length > 25) recent.shift();

      // Warm-up calibration (~1.6s of real audio): learn ambient room/mic floor cleanly
      if (seenNonZero <= warmupSamples) {
        baseline = baseline * 0.7 + cryEnergy * 0.3;
        return { state: 'quiet', level: cryEnergy, baseline: Math.round(baseline) };
      }

      const triggerLevel = Math.max(floorMin(), baseline + deltaMargin());
      const above = cryEnergy >= triggerLevel;

      if (above) {
        consecutiveAbove++;
        // Ignore isolated 1-frame packet clicks/pops; require >= 2 consecutive elevated frames
        if (consecutiveAbove >= 2) {
          if (spikeStartMs === null) spikeStartMs = nowMs;
          lastSpikeMs = nowMs;
        }
        // Gently pull baseline toward the lower quartile of recent audio so permanent steady noise
        // (e.g. sound machine turned on or constant mic hiss) can never trap the detector forever
        if (recent.length >= 15) {
          const sorted = [...recent].sort((a, b) => a - b);
          const p25 = sorted[Math.floor(sorted.length * 0.25)];
          if (p25 > baseline) {
            baseline = baseline * 0.94 + p25 * 0.06;
          }
        }
        if (spikeStartMs !== null && nowMs - spikeStartMs >= holdMs) {
          state = 'crying';
          lastCryMs = nowMs;
        } else if (consecutiveAbove >= 2) {
          state = state === 'crying' && nowMs - lastCryMs < cooldownMs ? 'crying' : 'sound';
        }
        return { state, level: cryEnergy, baseline: Math.round(baseline) };
      }

      consecutiveAbove = 0;
      // Settle baseline cleanly toward steady ambient room noise
      baseline = baseline * 0.94 + cryEnergy * 0.06;

      if (spikeStartMs !== null && nowMs - lastSpikeMs > 900) {
        spikeStartMs = null;
      }
      if (state === 'crying' && nowMs - lastCryMs < cooldownMs) {
        return { state: 'crying', level: cryEnergy, baseline: Math.round(baseline) };
      }
      if (nowMs - lastSpikeMs < 1800) {
        state = 'sound';
      } else {
        state = 'quiet';
      }
      return { state, level: cryEnergy, baseline: Math.round(baseline) };
    },
    reset() {
      initialized = false;
      seenNonZero = 0;
      consecutiveAbove = 0;
      baseline = 12;
      spikeStartMs = null;
      lastSpikeMs = 0;
      lastCryMs = 0;
      state = 'quiet';
      recent.length = 0;
    }
  };
}
