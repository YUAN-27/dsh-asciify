/**
 * 超高速单色位图 ASCII 微像素光栅器（Uint32Array 直写）。
 * 将上万个细粒度彩色字符像素的光栅化开销压至数毫秒，零 fillText 排版瓶颈。
 */

export interface GlyphBitmap {
  readonly width: number;
  readonly height: number;
  /** 0..255 覆盖率 alpha 掩码（按行存储，长度 = width * height） */
  readonly alpha: Uint8Array;
  /** 实测平均亮度覆盖率 0..1（用于自动校验密度排序） */
  readonly coverage: number;
  readonly char: string;
}

const DEFAULT_FONT = "'JetBrains Mono', 'Cascadia Mono', 'SFMono-Regular', Consolas, monospace";

/** 拟真亮度渐变字符集（按视觉密度从极暗到极亮精心筛选） */
export const RAMP_CHARS =
  " .'`^,:;Il!i><~+_-?][}{1)(|/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$";

/** 海岸线 / 板块边界 / 陨坑脊线方向字符 */
export const EDGE_CHARS = ['─', '│', '╱', '╲', '┌', '┐', '└', '┘', '┼', '═', '╌', '○', '◦', '·'] as const;

/** 区块 / 灯光 / 雾层特殊字符 */
export const EXTRA_CHARS = ['░', '▒', '▓', '█', '▪', '˙', '×', '╬'] as const;

export const ALL_GLYPH_CHARS: readonly string[] = [
  ...Array.from(RAMP_CHARS),
  ...EDGE_CHARS,
  ...EXTRA_CHARS,
];

function createGlyphLookup(): Map<string, number> {
  const map = new Map<string, number>();
  for (let i = 0; i < ALL_GLYPH_CHARS.length; i++) {
    map.set(ALL_GLYPH_CHARS[i], i);
  }
  return map;
}

const GLYPH_INDEX = createGlyphLookup();

export function glyphIndexOf(ch: string): number {
  return GLYPH_INDEX.get(ch) ?? 0;
}

export class AsciiGlyphAtlas {
  readonly cellW: number;
  readonly cellH: number;
  readonly fontFamily: string;
  readonly glyphs: GlyphBitmap[];
  /** 按实测覆盖率排序的纯亮度渐变字符索引（保证明暗阶梯丝滑无跳变） */
  readonly sortedRampIndices: number[];

  constructor(cellW: number, cellH: number, fontFamily = DEFAULT_FONT) {
    this.cellW = Math.max(4, Math.round(cellW));
    this.cellH = Math.max(5, Math.round(cellH));
    this.fontFamily = fontFamily;
    this.glyphs = this.bakeAll();
    this.sortedRampIndices = Array.from({ length: RAMP_CHARS.length }, (_, i) => i).sort(
      (a, b) => this.glyphs[a].coverage - this.glyphs[b].coverage
    );
  }

  private bakeAll(): GlyphBitmap[] {
    const w = this.cellW;
    const h = this.cellH;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('Failed to create glyph atlas canvas');
    }

    // 稍大于 cellH 以确保等宽字符在高密度下依然锐利饱满
    const fontSize = Math.max(5, Math.round(h * 1.04));
    ctx.font = `600 ${fontSize}px ${this.fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';

    const list: GlyphBitmap[] = [];
    for (const ch of ALL_GLYPH_CHARS) {
      ctx.clearRect(0, 0, w, h);
      if (ch !== ' ') {
        ctx.fillText(ch, w * 0.5, h * 0.52);
      }
      const data = ctx.getImageData(0, 0, w, h).data;
      const alpha = new Uint8Array(w * h);
      let sum = 0;
      for (let i = 0; i < w * h; i++) {
        // 取 alpha 与白色通道最大值，并做轻度对比锐化让微型字符依然清晰
        const raw = data[i * 4 + 3];
        const boosted = raw > 0 ? Math.min(255, Math.round(Math.pow(raw / 255, 0.82) * 255)) : 0;
        alpha[i] = boosted;
        sum += boosted;
      }
      list.push({
        width: w,
        height: h,
        alpha,
        coverage: sum / (w * h * 255),
        char: ch,
      });
    }
    return list;
  }

  /** 根据归一化亮度 0..1 选取实测密度最贴合的字符索引 */
  pickRampIndex(brightness: number, jitter = 0): number {
    const arr = this.sortedRampIndices;
    const maxIdx = arr.length - 1;
    const t = Math.max(0, Math.min(1, brightness + jitter));
    return arr[Math.round(t * maxIdx)] ?? 0;
  }
}

export class AsciiPixelSurface {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  imageData: ImageData;
  pixels: Uint32Array;
  width: number;
  height: number;

  constructor(width: number, height: number) {
    this.width = Math.max(1, Math.round(width));
    this.height = Math.max(1, Math.round(height));
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to create ASCII pixel surface');
    }
    this.ctx = ctx;
    this.imageData = ctx.createImageData(this.width, this.height);
    this.pixels = new Uint32Array(this.imageData.data.buffer);
  }

  resize(width: number, height: number): void {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.canvas.width = w;
    this.canvas.height = h;
    this.imageData = this.ctx.createImageData(w, h);
    this.pixels = new Uint32Array(this.imageData.data.buffer);
  }

  clear(): void {
    this.pixels.fill(0);
  }

  /**
   * 将单个彩色字符位图以 alpha-over 方式快速写入 Uint32Array（支持边缘裁剪）。
   */
  blitGlyph(
    atlas: AsciiGlyphAtlas,
    glyphIdx: number,
    destX: number,
    destY: number,
    r: number,
    g: number,
    b: number,
    alphaNorm: number
  ): void {
    if (alphaNorm <= 0.015) return;
    const glyph = atlas.glyphs[glyphIdx];
    if (!glyph || glyph.coverage === 0) return;

    const gw = glyph.width;
    const gh = glyph.height;
    const x0 = destX | 0;
    const y0 = destY | 0;
    const bufW = this.width;
    const bufH = this.height;

    // 快速裁剪
    const sx0 = x0 < 0 ? -x0 : 0;
    const sy0 = y0 < 0 ? -y0 : 0;
    const sx1 = x0 + gw > bufW ? bufW - x0 : gw;
    const sy1 = y0 + gh > bufH ? bufH - y0 : gh;
    if (sx0 >= sx1 || sy0 >= sy1) return;

    const mask = glyph.alpha;
    const pixels = this.pixels;
    const aScale = Math.min(1, alphaNorm);

    for (let sy = sy0; sy < sy1; sy++) {
      const mRow = sy * gw;
      const pRow = (y0 + sy) * bufW + x0;
      for (let sx = sx0; sx < sx1; sx++) {
        const ma = mask[mRow + sx];
        if (ma === 0) continue;

        const srcA = (ma * aScale) / 255;
        if (srcA < 0.02) continue;

        const idx = pRow + sx;
        const dst = pixels[idx];
        const dstA = (dst >>> 24) / 255;

        if (dstA <= 0.004) {
          const outA = Math.min(255, Math.round(srcA * 255));
          pixels[idx] = (outA << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255);
        } else {
          // 正常 alpha-over 混合
          const inv = 1 - srcA;
          const outA = srcA + dstA * inv;
          const dr = dst & 255;
          const dg = (dst >>> 8) & 255;
          const db = (dst >>> 16) & 255;
          const or = Math.round((r * srcA + dr * dstA * inv) / outA);
          const og = Math.round((g * srcA + dg * dstA * inv) / outA);
          const ob = Math.round((b * srcA + db * dstA * inv) / outA);
          pixels[idx] = (Math.min(255, Math.round(outA * 255)) << 24) | (ob << 16) | (og << 8) | or;
        }
      }
    }
  }

  flush(): void {
    this.ctx.putImageData(this.imageData, 0, 0);
  }
}
