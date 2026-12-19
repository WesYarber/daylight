import type { ColorKey, Member, ThemeId } from './types';

export interface PaletteSwatch {
  key: ColorKey;
  label: string;
  card: string;         // Main event / completed task fill
  columnBg: string;     // Vertical column background (Tasks & Lists)
  itemBg: string;       // List item pill background
  pillBg: string;       // Header progress pill track
  badge: string;        // Saturated circle badge / checkmark / accent
  progressFill: string; // Header progress bar fill
  text: string;         // High-contrast ink on card
  subtext: string;      // Secondary ink on card
}

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  tagline: string;
  category: 'Core' | 'Dynamic' | 'Creative';
  previewColors: [string, string, string]; // [sidebar, canvas, accent]
}

export interface ResolvedTheme {
  id: ThemeId;
  isDark: boolean;
  darkness: number; // 0 (day) -> 1 (night)
  solarPhase?: string;
  canvasBg: string;
  sidebarBg: string;
  sidebarActiveBg: string;
  sidebarBorder: string;
  sidebarMonogram: string;
  surfaceBg: string;
  surfaceSubtleBg: string;
  controlBg: string;
  controlHoverBg: string;
  borderColor: string;
  inkPrimary: string;
  inkSecondary: string;
  inkMuted: string;
  cardInk: string;
  cardSubInk: string;
  todayCoral: string;
  fabBg: string;
  dinnerBannerBg: string;
  dinnerBannerText: string;
  palette: Record<ColorKey, PaletteSwatch>;
}

export const THEME_LIST: ThemeMeta[] = [
  {
    id: 'daylight-classic',
    name: 'Daylight Classic',
    tagline: 'Bright crisp daylight',
    category: 'Core',
    previewColors: ['#EBF4FA', '#FFFFFF', '#1677B3']
  },
  {
    id: 'warm-linen',
    name: 'Warm Linen',
    tagline: 'Cozy glare-free parchment',
    category: 'Core',
    previewColors: ['#DDD5C6', '#EBE5D9', '#A8643B']
  },
  {
    id: 'slate-dusk',
    name: 'Slate Dusk',
    tagline: 'Velvety in-the-middle dusk',
    category: 'Core',
    previewColors: ['#232936', '#2D3443', '#60A5FA']
  },
  {
    id: 'midnight-studio',
    name: 'Midnight Dark',
    tagline: 'Deep sleek obsidian night',
    category: 'Core',
    previewColors: ['#0B0F17', '#111622', '#38BDF8']
  },
  {
    id: 'solar-circadian',
    name: 'Solar Rhythm',
    tagline: 'Auto sunrise-to-sunset shift',
    category: 'Dynamic',
    previewColors: ['#F4C68C', '#1F2A44', '#F59E0B']
  },
  {
    id: 'sage-botanical',
    name: 'Botanical Gallery',
    tagline: 'Vintage sage & museum cream',
    category: 'Creative',
    previewColors: ['#DBE5DD', '#F7F4EC', '#4F775A']
  },
  {
    id: 'terracotta-hearth',
    name: 'Terracotta Hearth',
    tagline: 'Sun-baked clay & warm sand',
    category: 'Creative',
    previewColors: ['#F0DDD1', '#FBF5EE', '#C45C3E']
  },
  {
    id: 'nordic-fjord',
    name: 'Nordic Fjord',
    tagline: 'Deep glacier blue & aurora',
    category: 'Creative',
    previewColors: ['#0E1A22', '#15242E', '#2DD4BF']
  }
];

export const COLOR_KEYS: ColorKey[] = [
  'purple',
  'green',
  'blue',
  'coral',
  'yellow',
  'teal',
  'rose',
  'orange'
];

// ==================== BASE PALETTES ====================

const LIGHT_PALETTE: Record<ColorKey, PaletteSwatch> = {
  purple: {
    key: 'purple',
    label: 'Lavender',
    card: '#E2CCF7',
    columnBg: '#F6F1FC',
    itemBg: '#EDE2FA',
    pillBg: '#EFE3FB',
    badge: '#8749B8',
    progressFill: '#D4B4F4',
    text: '#1F1630',
    subtext: '#4E3B6E'
  },
  green: {
    key: 'green',
    label: 'Meadow Green',
    card: '#C9EE9D',
    columnBg: '#F3FAEA',
    itemBg: '#E3F4CC',
    pillBg: '#E4F6CD',
    badge: '#428D3E',
    progressFill: '#B6E67E',
    text: '#193018',
    subtext: '#385C37'
  },
  blue: {
    key: 'blue',
    label: 'Sky Blue',
    card: '#C1E6F6',
    columnBg: '#EFF8FC',
    itemBg: '#DDF1FA',
    pillBg: '#DCF1FB',
    badge: '#3388B0',
    progressFill: '#9ED8F1',
    text: '#122C3B',
    subtext: '#315A72'
  },
  coral: {
    key: 'coral',
    label: 'Coral Rose',
    card: '#FBCFC9',
    columnBg: '#FDF3F2',
    itemBg: '#F9DFDC',
    pillBg: '#FCE2DF',
    badge: '#D94C57',
    progressFill: '#F7B7B0',
    text: '#3B161B',
    subtext: '#75373F'
  },
  yellow: {
    key: 'yellow',
    label: 'Buttercup',
    card: '#FDEFA8',
    columnBg: '#FCF7EC',
    itemBg: '#F5E7CE',
    pillBg: '#FCF2C5',
    badge: '#D89614',
    progressFill: '#F9DF79',
    text: '#382807',
    subtext: '#6E531A'
  },
  teal: {
    key: 'teal',
    label: 'Seafoam Teal',
    card: '#BFE2DE',
    columnBg: '#F0F9F8',
    itemBg: '#D9EEEC',
    pillBg: '#DCF1EF',
    badge: '#388F88',
    progressFill: '#9CD4CE',
    text: '#133331',
    subtext: '#326360'
  },
  rose: {
    key: 'rose',
    label: 'Blush Pink',
    card: '#F9CCE0',
    columnBg: '#FDF2F7',
    itemBg: '#F7DFEA',
    pillBg: '#FBE0EC',
    badge: '#C73F7C',
    progressFill: '#F3ACD0',
    text: '#3C1429',
    subtext: '#743456'
  },
  orange: {
    key: 'orange',
    label: 'Apricot',
    card: '#FDD6B2',
    columnBg: '#FEF6EE',
    itemBg: '#FBE5CF',
    pillBg: '#FDE7D2',
    badge: '#D87426',
    progressFill: '#F8BE88',
    text: '#3D2009',
    subtext: '#754621'
  }
};

const WARM_LINEN_PALETTE: Record<ColorKey, PaletteSwatch> = {
  purple: {
    ...LIGHT_PALETTE.purple,
    card: '#D9C8E8',
    columnBg: '#E4DDD2',
    itemBg: '#DDD2E6',
    pillBg: '#E1D8E8',
    progressFill: '#CBB4DE'
  },
  green: {
    ...LIGHT_PALETTE.green,
    card: '#C5DAA6',
    columnBg: '#E3E2D4',
    itemBg: '#D5E1BE',
    pillBg: '#DCE3CC',
    progressFill: '#B2CE8C'
  },
  blue: {
    ...LIGHT_PALETTE.blue,
    card: '#BDD5E3',
    columnBg: '#DFE2E2',
    itemBg: '#CFE0E8',
    pillBg: '#D5E1E6',
    progressFill: '#A2C5DA'
  },
  coral: {
    ...LIGHT_PALETTE.coral,
    card: '#EBC2BA',
    columnBg: '#E8DDD5',
    itemBg: '#E7CFC9',
    pillBg: '#EBD6D1',
    progressFill: '#E1ABA0'
  },
  yellow: {
    ...LIGHT_PALETTE.yellow,
    card: '#EEDCA0',
    columnBg: '#E7E0D0',
    itemBg: '#E9DCBA',
    pillBg: '#ECE2C3',
    progressFill: '#E4CA7B'
  },
  teal: {
    ...LIGHT_PALETTE.teal,
    card: '#B8D4CE',
    columnBg: '#DFE3DC',
    itemBg: '#CBDED9',
    pillBg: '#D3E2DD',
    progressFill: '#9BC3BB'
  },
  rose: {
    ...LIGHT_PALETTE.rose,
    card: '#E7C1D2',
    columnBg: '#E7DDD9',
    itemBg: '#E4CDD7',
    pillBg: '#E8D4DD',
    progressFill: '#DDA8C0'
  },
  orange: {
    ...LIGHT_PALETTE.orange,
    card: '#ECC8A6',
    columnBg: '#E8DFD3',
    itemBg: '#E9D3BC',
    pillBg: '#ECDAC7',
    progressFill: '#E3B285'
  }
};

const DARK_PALETTE: Record<ColorKey, PaletteSwatch> = {
  purple: {
    key: 'purple',
    label: 'Lavender',
    card: '#3B2854',
    columnBg: '#1D1829',
    itemBg: '#2A213C',
    pillBg: '#261D38',
    badge: '#A86EE0',
    progressFill: '#4C336E',
    text: '#F5EEFF',
    subtext: '#CCB8E8'
  },
  green: {
    key: 'green',
    label: 'Meadow Green',
    card: '#233F2A',
    columnBg: '#16231B',
    itemBg: '#1E3324',
    pillBg: '#1B2E21',
    badge: '#5EC269',
    progressFill: '#2E5438',
    text: '#ECFDF0',
    subtext: '#AEDBB5'
  },
  blue: {
    key: 'blue',
    label: 'Sky Blue',
    card: '#1C3C52',
    columnBg: '#14212C',
    itemBg: '#1A3142',
    pillBg: '#182D3D',
    badge: '#4DB6E5',
    progressFill: '#254F6B',
    text: '#ECF8FF',
    subtext: '#A9D6EC'
  },
  coral: {
    key: 'coral',
    label: 'Coral Rose',
    card: '#4E262B',
    columnBg: '#26181B',
    itemBg: '#3A1F23',
    pillBg: '#341D20',
    badge: '#F06A73',
    progressFill: '#663239',
    text: '#FFF0F1',
    subtext: '#EBB7BC'
  },
  yellow: {
    key: 'yellow',
    label: 'Buttercup',
    card: '#493B19',
    columnBg: '#242014',
    itemBg: '#382E16',
    pillBg: '#332A14',
    badge: '#F0B63A',
    progressFill: '#614F22',
    text: '#FFF9E6',
    subtext: '#E8D5A2'
  },
  teal: {
    key: 'teal',
    label: 'Seafoam Teal',
    card: '#1A3F3D',
    columnBg: '#132424',
    itemBg: '#193332',
    pillBg: '#172E2E',
    badge: '#48BDB4',
    progressFill: '#245452',
    text: '#EBFFFD',
    subtext: '#A5DBD6'
  },
  rose: {
    key: 'rose',
    label: 'Blush Pink',
    card: '#4B243A',
    columnBg: '#251720',
    itemBg: '#391D2D',
    pillBg: '#331B29',
    badge: '#E868A2',
    progressFill: '#63304D',
    text: '#FFF0F8',
    subtext: '#E6B3CE'
  },
  orange: {
    key: 'orange',
    label: 'Apricot',
    card: '#4D301C',
    columnBg: '#261C15',
    itemBg: '#3B2618',
    pillBg: '#362316',
    badge: '#F09348',
    progressFill: '#664026',
    text: '#FFF4EB',
    subtext: '#E8C4A7'
  }
};

const SLATE_DUSK_PALETTE: Record<ColorKey, PaletteSwatch> = {
  purple: {
    ...DARK_PALETTE.purple,
    card: '#4A3A66',
    columnBg: '#2E2B3E',
    itemBg: '#3B3552',
    pillBg: '#35314A',
    progressFill: '#5C4A7D'
  },
  green: {
    ...DARK_PALETTE.green,
    card: '#324E3B',
    columnBg: '#26342D',
    itemBg: '#2E4336',
    pillBg: '#2A3E32',
    progressFill: '#3F634A'
  },
  blue: {
    ...DARK_PALETTE.blue,
    card: '#2B4B63',
    columnBg: '#24323F',
    itemBg: '#294054',
    pillBg: '#273B4D',
    progressFill: '#375F7D'
  },
  coral: {
    ...DARK_PALETTE.coral,
    card: '#5E363D',
    columnBg: '#36292D',
    itemBg: '#4A3035',
    pillBg: '#442D32',
    progressFill: '#75444D'
  },
  yellow: {
    ...DARK_PALETTE.yellow,
    card: '#594B29',
    columnBg: '#353226',
    itemBg: '#473D26',
    pillBg: '#423924',
    progressFill: '#705F34'
  },
  teal: {
    ...DARK_PALETTE.teal,
    card: '#294F4E',
    columnBg: '#233536',
    itemBg: '#284343',
    pillBg: '#263E3E',
    progressFill: '#356665'
  },
  rose: {
    ...DARK_PALETTE.rose,
    card: '#5B344B',
    columnBg: '#352832',
    itemBg: '#482D3D',
    pillBg: '#432A39',
    progressFill: '#72425E'
  },
  orange: {
    ...DARK_PALETTE.orange,
    card: '#5E402B',
    columnBg: '#362D27',
    itemBg: '#4A3628',
    pillBg: '#453326',
    progressFill: '#755137'
  }
};

// ==================== PERCEPTUAL OKLAB COLOR INTERPOLATION ====================

function hexToRgb01(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const n = parseInt(full, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function linearToSrgb(c: number): number {
  const clamped = Math.max(0, Math.min(1, c));
  return clamped <= 0.0031308
    ? 12.92 * clamped
    : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
}

function rgbToOklab(r0: number, g0: number, b0: number): [number, number, number] {
  const r = srgbToLinear(r0);
  const g = srgbToLinear(g0);
  const b = srgbToLinear(b0);

  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);

  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  ];
}

function oklabToHex(L: number, a: number, b: number): string {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const r = linearToSrgb(+4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
  const g = linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
  const bl = linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);

  return (
    '#' +
    [r, g, bl]
      .map((v) =>
        Math.max(0, Math.min(255, Math.round(v * 255)))
          .toString(16)
          .padStart(2, '0')
      )
      .join('')
  );
}

/** Perceptually smooth OKLab interpolation (avoids muddy gray dips at sunrise/sunset!) */
export function lerpColor(hexA: string, hexB: string, t: number): string {
  const clamped = Math.max(0, Math.min(1, t));
  if (clamped <= 0) return hexA;
  if (clamped >= 1) return hexB;
  const [r1, g1, b1] = hexToRgb01(hexA);
  const [r2, g2, b2] = hexToRgb01(hexB);
  const [L1, a1, b1_] = rgbToOklab(r1, g1, b1);
  const [L2, a2, b2_] = rgbToOklab(r2, g2, b2);
  return oklabToHex(L1 + (L2 - L1) * clamped, a1 + (a2 - a1) * clamped, b1_ + (b2_ - b1_) * clamped);
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb01(hex).map(srgbToLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Continuously blends LIGHT -> WARM_LINEN (by warmth) -> DARK (by darkness) in OKLab
 * with ZERO discontinuous if/else palette jumps!
 */
function blendSolarPalette(
  warmth: number,
  darkness: number,
  syncIsDark: boolean
): Record<ColorKey, PaletteSwatch> {
  const out = {} as Record<ColorKey, PaletteSwatch>;

  for (const key of COLOR_KEYS) {
    const light = LIGHT_PALETTE[key];
    const warm = WARM_LINEN_PALETTE[key];
    const dark = DARK_PALETTE[key];

    const dayCard = lerpColor(light.card, warm.card, warmth);
    const dayCol = lerpColor(light.columnBg, warm.columnBg, warmth);
    const dayItem = lerpColor(light.itemBg, warm.itemBg, warmth);
    const dayPill = lerpColor(light.pillBg, warm.pillBg, warmth);
    const dayFill = lerpColor(light.progressFill, warm.progressFill, warmth);

    const card = lerpColor(dayCard, dark.card, darkness);
    const lum = relativeLuminance(card);
    // Synchronize text flip cleanly with the canvas twilight crossover so headers, pills, and cards move as one unified palette!
    const useLightText = syncIsDark || lum < 0.22;
    const nearCross = 1 - Math.min(1, Math.abs(lum - 0.22) / 0.2);
    const text = useLightText
      ? lerpColor(dark.text, '#FFFFFF', nearCross * 0.9)
      : lerpColor(light.text, '#0F0D12', nearCross * 0.9);
    const subtext = useLightText
      ? lerpColor(dark.subtext, '#F1F5F9', nearCross * 0.8)
      : lerpColor(light.subtext, '#242029', nearCross * 0.8);

    out[key] = {
      key,
      label: light.label,
      card,
      columnBg: lerpColor(dayCol, dark.columnBg, darkness),
      itemBg: lerpColor(dayItem, dark.itemBg, darkness),
      pillBg: lerpColor(dayPill, dark.pillBg, darkness),
      badge: lerpColor(light.badge, dark.badge, darkness),
      progressFill: lerpColor(dayFill, dark.progressFill, darkness),
      text,
      subtext
    };
  }
  return out;
}

// ==================== STATIC THEME DEFINITIONS ====================

const STATIC_THEMES: Record<Exclude<ThemeId, 'solar-circadian'>, ResolvedTheme> = {
  'daylight-classic': {
    id: 'daylight-classic',
    isDark: false,
    darkness: 0,
    canvasBg: '#FFFFFF',
    sidebarBg: '#EBF4FA',
    sidebarActiveBg: '#FFFFFF',
    sidebarBorder: '#DCEBF5',
    sidebarMonogram: '#638096',
    surfaceBg: '#FFFFFF',
    surfaceSubtleBg: '#F8FAFC',
    controlBg: '#F1F5F9',
    controlHoverBg: '#E2E8F0',
    borderColor: '#EEF2F6',
    inkPrimary: '#1E293B',
    inkSecondary: '#475569',
    inkMuted: '#94A3B8',
    cardInk: '#1E293B',
    cardSubInk: '#475569',
    todayCoral: '#E76553',
    fabBg: '#1677B3',
    dinnerBannerBg: '#FBC390',
    dinnerBannerText: '#5B2E0A',
    palette: LIGHT_PALETTE
  },
  'warm-linen': {
    id: 'warm-linen',
    isDark: false,
    darkness: 0.18,
    canvasBg: '#ECE6DA',
    sidebarBg: '#DFD7C8',
    sidebarActiveBg: '#F5F0E6',
    sidebarBorder: '#D2C8B6',
    sidebarMonogram: '#756654',
    surfaceBg: '#F4EFE5',
    surfaceSubtleBg: '#E5DEC9',
    controlBg: '#E2DACB',
    controlHoverBg: '#D6CCB9',
    borderColor: '#DDD5C5',
    inkPrimary: '#2D261E',
    inkSecondary: '#5B5145',
    inkMuted: '#8B7F70',
    cardInk: '#2D261E',
    cardSubInk: '#5B5145',
    todayCoral: '#C95A42',
    fabBg: '#8E5A3C',
    dinnerBannerBg: '#E8BC8E',
    dinnerBannerText: '#4A280A',
    palette: WARM_LINEN_PALETTE
  },
  'slate-dusk': {
    id: 'slate-dusk',
    isDark: true,
    darkness: 0.72,
    canvasBg: '#2A313F',
    sidebarBg: '#222834',
    sidebarActiveBg: '#343D4F',
    sidebarBorder: '#353E50',
    sidebarMonogram: '#9AB0CC',
    surfaceBg: '#323A4A',
    surfaceSubtleBg: '#262D3A',
    controlBg: '#363F52',
    controlHoverBg: '#424D63',
    borderColor: '#394254',
    inkPrimary: '#F1F5F9',
    inkSecondary: '#C2CDD9',
    inkMuted: '#8997AB',
    cardInk: '#F8FAFC',
    cardSubInk: '#CBD5E1',
    todayCoral: '#F07160',
    fabBg: '#3B82F6',
    dinnerBannerBg: '#6B482C',
    dinnerBannerText: '#FDE8D3',
    palette: SLATE_DUSK_PALETTE
  },
  'midnight-studio': {
    id: 'midnight-studio',
    isDark: true,
    darkness: 1,
    canvasBg: '#111622',
    sidebarBg: '#0B0F18',
    sidebarActiveBg: '#1A2233',
    sidebarBorder: '#1D2638',
    sidebarMonogram: '#7E96B8',
    surfaceBg: '#181F2E',
    surfaceSubtleBg: '#141A27',
    controlBg: '#1E273A',
    controlHoverBg: '#29354D',
    borderColor: '#1F293D',
    inkPrimary: '#F1F5F9',
    inkSecondary: '#B3C0D4',
    inkMuted: '#72839E',
    cardInk: '#F8FAFC',
    cardSubInk: '#CBD5E1',
    todayCoral: '#F26B5B',
    fabBg: '#2589D0',
    dinnerBannerBg: '#5C3A1E',
    dinnerBannerText: '#FDE7CE',
    palette: DARK_PALETTE
  },
  'sage-botanical': {
    id: 'sage-botanical',
    isDark: false,
    darkness: 0.08,
    canvasBg: '#F7F4EC',
    sidebarBg: '#DDE6DF',
    sidebarActiveBg: '#FBF9F4',
    sidebarBorder: '#CEDBD1',
    sidebarMonogram: '#4A6854',
    surfaceBg: '#FCFBF7',
    surfaceSubtleBg: '#EFECE2',
    controlBg: '#E7EBE4',
    controlHoverBg: '#DAE1D6',
    borderColor: '#E5E2D7',
    inkPrimary: '#1E2D24',
    inkSecondary: '#4B5E52',
    inkMuted: '#839488',
    cardInk: '#1E2D24',
    cardSubInk: '#4B5E52',
    todayCoral: '#C66047',
    fabBg: '#467054',
    dinnerBannerBg: '#ECC49B',
    dinnerBannerText: '#4F2B0D',
    palette: WARM_LINEN_PALETTE
  },
  'terracotta-hearth': {
    id: 'terracotta-hearth',
    isDark: false,
    darkness: 0.08,
    canvasBg: '#FBF5EE',
    sidebarBg: '#F1DFD3',
    sidebarActiveBg: '#FFFBF7',
    sidebarBorder: '#E5CFC1',
    sidebarMonogram: '#8E5641',
    surfaceBg: '#FFFDF9',
    surfaceSubtleBg: '#F4EAE0',
    controlBg: '#F2E5DA',
    controlHoverBg: '#E7D5C7',
    borderColor: '#EDE0D4',
    inkPrimary: '#2F1F18',
    inkSecondary: '#664E43',
    inkMuted: '#9B8275',
    cardInk: '#2F1F18',
    cardSubInk: '#664E43',
    todayCoral: '#C85639',
    fabBg: '#B85435',
    dinnerBannerBg: '#F5C494',
    dinnerBannerText: '#552909',
    palette: LIGHT_PALETTE
  },
  'nordic-fjord': {
    id: 'nordic-fjord',
    isDark: true,
    darkness: 0.92,
    canvasBg: '#14222B',
    sidebarBg: '#0E1920',
    sidebarActiveBg: '#1C2F3B',
    sidebarBorder: '#1E3340',
    sidebarMonogram: '#76ABB8',
    surfaceBg: '#1A2B36',
    surfaceSubtleBg: '#162630',
    controlBg: '#203542',
    controlHoverBg: '#2B4554',
    borderColor: '#213644',
    inkPrimary: '#EEF6F8',
    inkSecondary: '#A8C4CE',
    inkMuted: '#6D8D99',
    cardInk: '#F1FAFC',
    cardSubInk: '#B8D4DE',
    todayCoral: '#EF6D5B',
    fabBg: '#1E9E95',
    dinnerBannerBg: '#573D25',
    dinnerBannerText: '#FDE8D2',
    palette: DARK_PALETTE
  }
};

// ==================== SILKY 14-STOP OKLAB SOLAR CIRCADIAN ARC ====================

interface SolarStop {
  hour: number;
  phase: string;
  darkness: number;
  warmth: number;
  canvasBg: string;
  sidebarBg: string;
  sidebarActiveBg: string;
  sidebarBorder: string;
  sidebarMonogram: string;
  surfaceBg: string;
  surfaceSubtleBg: string;
  controlBg: string;
  controlHoverBg: string;
  borderColor: string;
  todayCoral: string;
  fabBg: string;
  dinnerBannerBg: string;
}

const NIGHT_STOP: Omit<SolarStop, 'hour' | 'phase'> = {
  darkness: 1.0,
  warmth: 0.0,
  canvasBg: '#0F1420',
  sidebarBg: '#0A0E17',
  sidebarActiveBg: '#192133',
  sidebarBorder: '#1A2336',
  sidebarMonogram: '#7E94B8',
  surfaceBg: '#161D2C',
  surfaceSubtleBg: '#131926',
  controlBg: '#1C2538',
  controlHoverBg: '#27334C',
  borderColor: '#1E283C',
  todayCoral: '#F26B5B',
  fabBg: '#2589D0',
  dinnerBannerBg: '#5A391E'
};

const PREDAWN_INDIGO_STOP: Omit<SolarStop, 'hour' | 'phase'> = {
  darkness: 0.88,
  warmth: 0.25,
  canvasBg: '#1C1E33',
  sidebarBg: '#141628',
  sidebarActiveBg: '#282A45',
  sidebarBorder: '#2A2D49',
  sidebarMonogram: '#A897C4',
  surfaceBg: '#24263F',
  surfaceSubtleBg: '#1A1C30',
  controlBg: '#2C2E4B',
  controlHoverBg: '#37395B',
  borderColor: '#2E304F',
  todayCoral: '#F2746B',
  fabBg: '#5A6BC8',
  dinnerBannerBg: '#694035'
};

const DAWN_PLUM_STOP: Omit<SolarStop, 'hour' | 'phase'> = {
  darkness: 0.72,
  warmth: 0.55,
  canvasBg: '#332A40',
  sidebarBg: '#272034',
  sidebarActiveBg: '#413652',
  sidebarBorder: '#433854',
  sidebarMonogram: '#CCAAC0',
  surfaceBg: '#3D324D',
  surfaceSubtleBg: '#2E263B',
  controlBg: '#463A57',
  controlHoverBg: '#534566',
  borderColor: '#483C59',
  todayCoral: '#EE7365',
  fabBg: '#8A64A6',
  dinnerBannerBg: '#7A493A'
};

const DAWN_MAUVE_STOP: Omit<SolarStop, 'hour' | 'phase'> = {
  darkness: 0.56,
  warmth: 0.8,
  canvasBg: '#5A4858',
  sidebarBg: '#4C3B4B',
  sidebarActiveBg: '#6B5668',
  sidebarBorder: '#6E596B',
  sidebarMonogram: '#F2DCE4',
  surfaceBg: '#655163',
  surfaceSubtleBg: '#524150',
  controlBg: '#6D586B',
  controlHoverBg: '#7A6478',
  borderColor: '#705A6E',
  todayCoral: '#EE705E',
  fabBg: '#B8666E',
  dinnerBannerBg: '#99604B'
};

const DAWN_ROSE_STOP: Omit<SolarStop, 'hour' | 'phase'> = {
  darkness: 0.24,
  warmth: 0.95,
  canvasBg: '#DEC6BD',
  sidebarBg: '#D2B7AD',
  sidebarActiveBg: '#EAD5CD',
  sidebarBorder: '#C7A99E',
  sidebarMonogram: '#754F47',
  surfaceBg: '#E7D1C9',
  surfaceSubtleBg: '#D6BCB2',
  controlBg: '#D3B8AE',
  controlHoverBg: '#C6A89D',
  borderColor: '#CCAFA5',
  todayCoral: '#DF644D',
  fabBg: '#C4644B',
  dinnerBannerBg: '#E6AE86'
};

const SUNRISE_WARM_STOP: Omit<SolarStop, 'hour' | 'phase'> = {
  darkness: 0.1,
  warmth: 0.8,
  canvasBg: '#FAF0E6',
  sidebarBg: '#F3E1D4',
  sidebarActiveBg: '#FFFBF7',
  sidebarBorder: '#E7D1C2',
  sidebarMonogram: '#8C6556',
  surfaceBg: '#FFFBF6',
  surfaceSubtleBg: '#F4E8DC',
  controlBg: '#F1E2D5',
  controlHoverBg: '#E6D3C3',
  borderColor: '#ECDDD0',
  todayCoral: '#E3664E',
  fabBg: '#C76842',
  dinnerBannerBg: '#F8C594'
};

const MORNING_SOFT_STOP: Omit<SolarStop, 'hour' | 'phase'> = {
  darkness: 0.03,
  warmth: 0.25,
  canvasBg: '#FDFBF8',
  sidebarBg: '#EEF3F6',
  sidebarActiveBg: '#FFFFFF',
  sidebarBorder: '#E1EAF0',
  sidebarMonogram: '#6E8394',
  surfaceBg: '#FFFFFF',
  surfaceSubtleBg: '#F8F9FA',
  controlBg: '#F2F4F6',
  controlHoverBg: '#E5E9ED',
  borderColor: '#EEF1F4',
  todayCoral: '#E66552',
  fabBg: '#2A78AC',
  dinnerBannerBg: '#FAC492'
};

const MIDDAY_STOP: Omit<SolarStop, 'hour' | 'phase'> = {
  darkness: 0.0,
  warmth: 0.0,
  canvasBg: '#FFFFFF',
  sidebarBg: '#EBF4FA',
  sidebarActiveBg: '#FFFFFF',
  sidebarBorder: '#DCEBF5',
  sidebarMonogram: '#638096',
  surfaceBg: '#FFFFFF',
  surfaceSubtleBg: '#F8FAFC',
  controlBg: '#F1F5F9',
  controlHoverBg: '#E2E8F0',
  borderColor: '#EEF2F6',
  todayCoral: '#E76553',
  fabBg: '#1677B3',
  dinnerBannerBg: '#FBC390'
};

const GOLDEN_HOUR_STOP: Omit<SolarStop, 'hour' | 'phase'> = {
  darkness: 0.1,
  warmth: 0.78,
  canvasBg: '#FAF0E0',
  sidebarBg: '#F1DFC7',
  sidebarActiveBg: '#FFFBF2',
  sidebarBorder: '#E4CEB2',
  sidebarMonogram: '#8A6746',
  surfaceBg: '#FFFBF4',
  surfaceSubtleBg: '#F3E6D3',
  controlBg: '#EFE0CA',
  controlHoverBg: '#E4D0B5',
  borderColor: '#EADCC8',
  todayCoral: '#DC5D42',
  fabBg: '#C46C2D',
  dinnerBannerBg: '#F7BE86'
};

const SUNSET_AMBER_STOP: Omit<SolarStop, 'hour' | 'phase'> = {
  darkness: 0.26,
  warmth: 1.0,
  canvasBg: '#EAD7C8',
  sidebarBg: '#DEC5B5',
  sidebarActiveBg: '#F4E5DA',
  sidebarBorder: '#D1B5A4',
  sidebarMonogram: '#7F594C',
  surfaceBg: '#F2E3D7',
  surfaceSubtleBg: '#E2CDBE',
  controlBg: '#DEC6B6',
  controlHoverBg: '#D1B5A3',
  borderColor: '#D8BEB0',
  todayCoral: '#D65645',
  fabBg: '#B35340',
  dinnerBannerBg: '#E8AF80'
};

const DUSK_MAUVE_STOP: Omit<SolarStop, 'hour' | 'phase'> = {
  darkness: 0.56,
  warmth: 0.72,
  canvasBg: '#564558',
  sidebarBg: '#48394B',
  sidebarActiveBg: '#665369',
  sidebarBorder: '#69566C',
  sidebarMonogram: '#EFE0EC',
  surfaceBg: '#604E63',
  surfaceSubtleBg: '#4F3E51',
  controlBg: '#68556B',
  controlHoverBg: '#756178',
  borderColor: '#6B576E',
  todayCoral: '#EE6D5E',
  fabBg: '#9E6684',
  dinnerBannerBg: '#935C48'
};

const DUSK_VIOLET_STOP: Omit<SolarStop, 'hour' | 'phase'> = {
  darkness: 0.72,
  warmth: 0.42,
  canvasBg: '#332C44',
  sidebarBg: '#272137',
  sidebarActiveBg: '#413956',
  sidebarBorder: '#433B58',
  sidebarMonogram: '#C3AACB',
  surfaceBg: '#3C3450',
  surfaceSubtleBg: '#2E273E',
  controlBg: '#453C5B',
  controlHoverBg: '#53496B',
  borderColor: '#473E5E',
  todayCoral: '#EE6F60',
  fabBg: '#7265B5',
  dinnerBannerBg: '#704234'
};

const BLUE_HOUR_STOP: Omit<SolarStop, 'hour' | 'phase'> = {
  darkness: 0.86,
  warmth: 0.12,
  canvasBg: '#1B2337',
  sidebarBg: '#131A2B',
  sidebarActiveBg: '#25304A',
  sidebarBorder: '#27334E',
  sidebarMonogram: '#92A8CC',
  surfaceBg: '#222C43',
  surfaceSubtleBg: '#182032',
  controlBg: '#293551',
  controlHoverBg: '#354465',
  borderColor: '#2A3753',
  todayCoral: '#F26E60',
  fabBg: '#3580D1',
  dinnerBannerBg: '#633E28'
};

export function resolveSolarTheme(
  hourOfDay: number,
  sunriseHour = 6.75,
  sunsetHour = 18.25
): ResolvedTheme {
  const h = ((hourOfDay % 24) + 24) % 24;
  const sr = Math.max(4.5, Math.min(9.5, sunriseHour));
  const ss = Math.max(15.0, Math.min(21.5, sunsetHour));

  // Smooth stately 16-stop OKLab arc (every 5-min step <= ~28 RGB units, zero rough jumps!)
  const stops: SolarStop[] = [
    { hour: 0, phase: 'Midnight', ...NIGHT_STOP },
    { hour: Math.max(0.5, sr - 2.1), phase: 'Late Night', ...NIGHT_STOP },
    { hour: Math.max(1.0, sr - 1.45), phase: 'Pre-Dawn', ...PREDAWN_INDIGO_STOP },
    { hour: Math.max(1.4, sr - 0.90), phase: 'Dawn Twilight', ...DAWN_PLUM_STOP },
    { hour: Math.max(1.8, sr - 0.35), phase: 'Horizon Glow', ...DAWN_MAUVE_STOP },
    { hour: Math.max(2.1, sr + 0.25), phase: 'First Light', ...DAWN_ROSE_STOP },
    { hour: sr + 0.85, phase: 'Golden Sunrise', ...SUNRISE_WARM_STOP },
    { hour: sr + 1.55, phase: 'Morning Light', ...MORNING_SOFT_STOP },
    { hour: sr + 2.45, phase: 'Bright Daylight', ...MIDDAY_STOP },
    { hour: Math.max(sr + 2.8, ss - 2.2), phase: 'Bright Daylight', ...MIDDAY_STOP },
    { hour: ss - 1.15, phase: 'Golden Hour', ...GOLDEN_HOUR_STOP },
    { hour: ss - 0.40, phase: 'Sunset Dusk', ...SUNSET_AMBER_STOP },
    { hour: ss + 0.20, phase: 'Rose Twilight', ...DUSK_MAUVE_STOP },
    { hour: ss + 0.80, phase: 'Violet Twilight', ...DUSK_VIOLET_STOP },
    { hour: ss + 1.40, phase: 'Blue Hour', ...BLUE_HOUR_STOP },
    { hour: Math.min(23.5, ss + 2.15), phase: 'Night', ...NIGHT_STOP },
    { hour: 24, phase: 'Midnight', ...NIGHT_STOP }
  ];

  let prev = stops[0];
  let next = stops[stops.length - 1];
  for (let i = 0; i < stops.length - 1; i++) {
    if (h >= stops[i].hour && h <= stops[i + 1].hour) {
      prev = stops[i];
      next = stops[i + 1];
      break;
    }
  }

  const span = Math.max(0.001, next.hour - prev.hour);
  const rawT = (h - prev.hour) / span;
  const t = 0.5 - 0.5 * Math.cos(Math.PI * rawT);

  const darkness = prev.darkness + (next.darkness - prev.darkness) * t;
  const warmth = prev.warmth + (next.warmth - prev.warmth) * t;

  const canvasBg = lerpColor(prev.canvasBg, next.canvasBg, t);
  const canvasLum = relativeLuminance(canvasBg);
  // Geometric WCAG luminance midpoint (~0.185) guarantees >= 4.4:1 contrast on BOTH sides!
  const isDark = canvasLum < 0.185;
  const nearCross = 1 - Math.min(1, Math.abs(canvasLum - 0.185) / 0.18);

  const inkPrimary = isDark
    ? lerpColor(lerpColor('#F1F5F9', '#F8F0F2', warmth * 0.5), '#FFFFFF', nearCross * 0.9)
    : lerpColor(lerpColor('#1E293B', '#281C18', warmth), '#0E0B10', nearCross * 0.9);

  const inkSecondary = isDark
    ? lerpColor(lerpColor('#B4C2D6', '#D9C7D0', warmth * 0.5), '#F3EDF2', nearCross * 0.85)
    : lerpColor(lerpColor('#475569', '#5A433C', warmth), '#1E1821', nearCross * 0.85);

  const inkMuted = isDark
    ? lerpColor('#7D8FA8', '#E0D2DC', nearCross * 0.7)
    : lerpColor('#888E9B', '#3B3038', nearCross * 0.75);

  const palette = blendSolarPalette(warmth, darkness, isDark);
  const cardInk = isDark
    ? lerpColor('#F8FAFC', '#FFFFFF', nearCross * 0.9)
    : lerpColor('#1E293B', '#0E0B10', nearCross * 0.9);
  const cardSubInk = isDark
    ? lerpColor('#CBD5E1', '#F8FAFC', nearCross * 0.8)
    : lerpColor('#475569', '#1E1B24', nearCross * 0.8);

  const dinnerBannerBg = lerpColor(prev.dinnerBannerBg, next.dinnerBannerBg, t);
  const dinnerLum = relativeLuminance(dinnerBannerBg);
  const dinnerBannerText = dinnerLum < 0.185 ? '#FFF4EB' : '#3F1D05';

  let solarPhase = rawT < 0.5 ? prev.phase : next.phase;
  if (h >= sr + 2.0 && h <= ss - 1.9) solarPhase = 'Bright Daylight';

  return {
    id: 'solar-circadian',
    isDark,
    darkness,
    solarPhase,
    canvasBg,
    sidebarBg: lerpColor(prev.sidebarBg, next.sidebarBg, t),
    sidebarActiveBg: lerpColor(prev.sidebarActiveBg, next.sidebarActiveBg, t),
    sidebarBorder: lerpColor(prev.sidebarBorder, next.sidebarBorder, t),
    sidebarMonogram: lerpColor(prev.sidebarMonogram, next.sidebarMonogram, t),
    surfaceBg: lerpColor(prev.surfaceBg, next.surfaceBg, t),
    surfaceSubtleBg: lerpColor(prev.surfaceSubtleBg, next.surfaceSubtleBg, t),
    controlBg: lerpColor(prev.controlBg, next.controlBg, t),
    controlHoverBg: lerpColor(prev.controlHoverBg, next.controlHoverBg, t),
    borderColor: lerpColor(prev.borderColor, next.borderColor, t),
    inkPrimary,
    inkSecondary,
    inkMuted,
    cardInk,
    cardSubInk,
    todayCoral: lerpColor(prev.todayCoral, next.todayCoral, t),
    fabBg: lerpColor(prev.fabBg, next.fabBg, t),
    dinnerBannerBg,
    dinnerBannerText,
    palette
  };
}

export function resolveTheme(
  themeId: ThemeId | string,
  solarHour: number,
  sunriseHour = 6.75,
  sunsetHour = 18.25
): ResolvedTheme {
  if (themeId === 'solar-circadian') {
    return resolveSolarTheme(solarHour, sunriseHour, sunsetHour);
  }
  if (themeId in STATIC_THEMES) {
    return STATIC_THEMES[themeId as Exclude<ThemeId, 'solar-circadian'>];
  }
  return STATIC_THEMES['daylight-classic'];
}

export function applyThemeCssVars(theme: ResolvedTheme) {
  const root = document.documentElement;
  root.style.setProperty('--canvas-bg', theme.canvasBg);
  root.style.setProperty('--sidebar-bg', theme.sidebarBg);
  root.style.setProperty('--sidebar-active', theme.sidebarActiveBg);
  root.style.setProperty('--sidebar-border', theme.sidebarBorder);
  root.style.setProperty('--sidebar-monogram', theme.sidebarMonogram);
  root.style.setProperty('--surface-bg', theme.surfaceBg);
  root.style.setProperty('--surface-subtle', theme.surfaceSubtleBg);
  root.style.setProperty('--control-bg', theme.controlBg);
  root.style.setProperty('--control-hover', theme.controlHoverBg);
  root.style.setProperty('--border-color', theme.borderColor);
  root.style.setProperty('--ink-primary', theme.inkPrimary);
  root.style.setProperty('--ink-secondary', theme.inkSecondary);
  root.style.setProperty('--ink-muted', theme.inkMuted);
  root.style.setProperty('--today-coral', theme.todayCoral);
  root.style.setProperty('--fab-blue', theme.fabBg);
  root.style.setProperty('--dinner-bg', theme.dinnerBannerBg);
  root.style.setProperty('--dinner-text', theme.dinnerBannerText);
  root.dataset.themeMode = theme.isDark ? 'dark' : 'light';
  root.dataset.solarLive = theme.id === 'solar-circadian' ? 'true' : 'false';

  // Keep iOS / iPadOS & Android standalone status bar synced with active theme (and Solar Rhythm!)
  const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.content = theme.canvasBg;
  }
  const appleBarMeta = document.querySelector<HTMLMetaElement>(
    'meta[name="apple-mobile-web-app-status-bar-style"]'
  );
  if (appleBarMeta) {
    appleBarMeta.content = 'black-translucent';
  }
}

export function getSwatch(key?: string, activeTheme?: ResolvedTheme): PaletteSwatch {
  const pal = activeTheme ? activeTheme.palette : LIGHT_PALETTE;
  if (key && key in pal) return pal[key as ColorKey];
  return pal.blue;
}

export function getEventBackground(
  memberIds: number[],
  membersById: Map<number, Member>,
  activeTheme?: ResolvedTheme
): string {
  const assigned = memberIds
    .map((id) => membersById.get(id))
    .filter((m): m is Member => Boolean(m));

  if (assigned.length === 0) return activeTheme ? activeTheme.surfaceSubtleBg : '#EBF4FA';
  if (assigned.length === 1) return getSwatch(assigned[0].color_key, activeTheme).card;

  const count = assigned.length;
  const stops: string[] = [];
  for (let i = 0; i < count; i++) {
    const color = getSwatch(assigned[i].color_key, activeTheme).card;
    const startPct = Math.round((i / count) * 100);
    const endPct = Math.round(((i + 1) / count) * 100);
    stops.push(`${color} ${startPct}%`, `${color} ${endPct}%`);
  }
  return `linear-gradient(125deg, ${stops.join(', ')})`;
}

/**
 * Generates a theme-harmonized card background & crisp accent dot from an arbitrary
 * calendar hex color (e.g. #cb30e0, #63da38, #ffcc00) so Calendar-colorized events
 * look cohesive across Light, Warm Linen, Midnight Dark, and Solar Rhythm themes!
 */
export function getCalendarCardColors(
  hexColor: string,
  activeTheme: ResolvedTheme
): { bg: string; accent: string; ink: string; subInk: string } {
  const cleanHex = /^#[0-9a-fA-F]{6}$/.test(hexColor) ? hexColor : '#3a88fe';
  // Soft pastel blend in light mode, rich deep jewel blend in dark mode (smoothly via OKLab!)
  const bg = activeTheme.isDark
    ? lerpColor(activeTheme.surfaceBg, cleanHex, 0.34)
    : lerpColor('#FFFFFF', cleanHex, 0.28);
  const bgWarm =
    !activeTheme.isDark && activeTheme.darkness > 0.05
      ? lerpColor(bg, activeTheme.canvasBg, 0.18)
      : bg;
  const lum = relativeLuminance(bgWarm);
  const useLight = activeTheme.isDark || lum < 0.24;
  return {
    bg: bgWarm,
    accent: cleanHex,
    ink: useLight ? '#F8FAFC' : '#1E293B',
    subInk: useLight ? 'rgba(241,245,249,0.78)' : 'rgba(30,41,59,0.72)'
  };
}

export function formatDecimalHour(hour: number, timeFormat: '12h' | '24h' = '12h'): string {
  const wrapped = ((hour % 24) + 24) % 24;
  const h = Math.floor(wrapped);
  const m = Math.floor((wrapped - h) * 60);
  if (timeFormat === '24h') {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}
