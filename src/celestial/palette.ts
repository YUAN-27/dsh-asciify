import type { EarthBiome, MoonBiome } from './types.ts';

export type Rgb = readonly [number, number, number];

export interface ResolvedPalette {
  readonly isLightBg: boolean;
  readonly bgRgb: Rgb;
  readonly bgLum: number;
  readonly star: Rgb;
  readonly orbitArc: Rgb;
  readonly atmosphereInner: Rgb;
  readonly atmosphereOuter: Rgb;
  readonly cityLight: Rgb;
  readonly earth: Readonly<Record<EarthBiome, Rgb>>;
  readonly moon: Readonly<Record<MoonBiome, Rgb>>;
  readonly cloud: Rgb;
  readonly shadowTint: Rgb;
}

export function parseHexRgb(hex: string): Rgb {
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return [12, 14, 19];
}

export function relativeLuminance([r, g, b]: Rgb): number {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function lerpRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const u = t < 0 ? 0 : t > 1 ? 1 : t;
  return [
    Math.round(a[0] + (b[0] - a[0]) * u),
    Math.round(a[1] + (b[1] - a[1]) * u),
    Math.round(a[2] + (b[2] - a[2]) * u),
  ];
}

export function rgba(rgb: Rgb, alpha: number): string {
  const a = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a.toFixed(3)})`;
}

// 同一亮度表供两种主题使用，浅色背景只改变明暗方向。
export function resolveCelestialPalette(bgHex: string): ResolvedPalette {
  const bgRgb = parseHexRgb(bgHex);
  const bgLum = relativeLuminance(bgRgb);
  const isLightBg = bgLum > 0.42;
  function gray(level: number): Rgb {
    const v = isLightBg ? 255 - level : level;
    return [v, v, v];
  }
  return {
    bgRgb, bgLum, isLightBg, star: gray(184), orbitArc: gray(120),
    atmosphereInner: gray(246), atmosphereOuter: gray(165),
    cityLight: gray(248), cloud: gray(237), shadowTint: gray(9),
    earth: {
      'deep-ocean': gray(46), shelf: gray(77), coast: gray(169), land: gray(130),
      desert: gray(172), highland: gray(144), mountain: gray(193),
      'plate-edge': gray(116), ice: gray(238),
    },
    moon: {
      maria: gray(76), basin: gray(57), highland: gray(182), 'crater-floor': gray(79),
      'crater-rim': gray(235), ridge: gray(218), ray: gray(244),
    },
  };
}
