import type { CustomRenderStyle } from './types.ts';

const PREVIEW_CHARS = ' .,:;+*#%@';
let previewScratchCanvas: HTMLCanvasElement | null = null;

/** 关闭配置弹层时立即释放吸色预览临时画布，不留一丝常驻内存 */
export function disposePreviewScratch(): void {
  if (!previewScratchCanvas) return;
  previewScratchCanvas.width = 0;
  previewScratchCanvas.height = 0;
  previewScratchCanvas = null;
}

/**
 * 极轻量 2D 预览渲染器（专供配置弹层实时预览抠像效果，绝不额外占用第二个 WebGL 上下文）。
 */
export function renderMattingPreview2d(
  canvas: HTMLCanvasElement,
  rg: Uint8Array,
  sourceRgba: Uint8Array | null,
  srcW: number,
  srcH: number,
  style: CustomRenderStyle,
  light: boolean,
  showEyedropperHint = false
): { drawX: number; drawY: number; drawW: number; drawH: number } {
  const cssW = Math.max(120, canvas.clientWidth || 280);
  const cssH = Math.max(120, canvas.clientHeight || 190);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { drawX: 0, drawY: 0, drawW: cssW, drawH: cssH };
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = light ? '#f7f8fa' : '#090a0c';
  ctx.fillRect(0, 0, cssW, cssH);

  // Linear 风格极细微点阵网格，取代廉价棋盘格
  const step = 14;
  ctx.fillStyle = light ? 'rgba(15, 20, 30, 0.065)' : 'rgba(255, 255, 255, 0.05)';
  for (let y = step * 0.5; y < cssH; y += step) {
    for (let x = step * 0.5; x < cssW; x += step) {
      ctx.fillRect(x, y, 1, 1);
    }
  }

  const pad = 10;
  const availW = cssW - pad * 2;
  const availH = cssH - pad * 2;
  const aspect = srcW / Math.max(1, srcH);
  let drawW = availW;
  let drawH = drawW / aspect;
  if (drawH > availH) {
    drawH = availH;
    drawW = drawH * aspect;
  }
  const drawX = (cssW - drawW) * 0.5;
  const drawY = (cssH - drawH) * 0.5;

  if (showEyedropperHint && sourceRgba) {
    if (!previewScratchCanvas) previewScratchCanvas = document.createElement('canvas');
    if (previewScratchCanvas.width !== srcW || previewScratchCanvas.height !== srcH) {
      previewScratchCanvas.width = srcW;
      previewScratchCanvas.height = srcH;
    }
    const tctx = previewScratchCanvas.getContext('2d');
    if (tctx) {
      const img = tctx.createImageData(srcW, srcH);
      img.data.set(sourceRgba);
      tctx.putImageData(img, 0, 0);
      ctx.save();
      ctx.globalAlpha = 0.24;
      ctx.drawImage(previewScratchCanvas, drawX, drawY, drawW, drawH);
      ctx.restore();
    }
  }

  const ink = light ? [20, 22, 26] : [232, 236, 242];
  if (style === 'dot-matrix') {
    const pitch = Math.max(3.6, Math.min(6, drawW / Math.min(68, srcW)));
    const cols = Math.max(1, Math.floor(drawW / pitch));
    const rows = Math.max(1, Math.floor(drawH / pitch));
    for (let r = 0; r < rows; r++) {
      const sy = Math.min(srcH - 1, Math.floor(((r + 0.5) / rows) * srcH));
      for (let c = 0; c < cols; c++) {
        const sx = Math.min(srcW - 1, Math.floor(((c + 0.5) / cols) * srcW));
        const idx = (sy * srcW + sx) * 2;
        const a = rg[idx + 1] / 255;
        if (a < 0.06) continue;
        const l = rg[idx] / 255;
        const density = light ? 1 - l * 0.8 : 0.14 + l * 0.86;
        const rad = pitch * (0.14 + 0.34 * density);
        ctx.fillStyle = `rgba(${ink[0]},${ink[1]},${ink[2]},${(a * (0.35 + 0.65 * density)).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(drawX + (c + 0.5) * pitch, drawY + (r + 0.5) * pitch, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else {
    const cw = Math.max(3.8, Math.min(5.4, drawW / Math.min(72, srcW)));
    const ch = cw * 1.38;
    const cols = Math.max(1, Math.floor(drawW / cw));
    const rows = Math.max(1, Math.floor(drawH / ch));
    ctx.font = `600 ${Math.round(ch * 0.92)}px 'JetBrains Mono', Consolas, monospace`;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillStyle = `rgba(${ink[0]},${ink[1]},${ink[2]},0.92)`;
    for (let r = 0; r < rows; r++) {
      const sy = Math.min(srcH - 1, Math.floor(((r + 0.5) / rows) * srcH));
      let line = '';
      let hasInk = false;
      for (let c = 0; c < cols; c++) {
        const sx = Math.min(srcW - 1, Math.floor(((c + 0.5) / cols) * srcW));
        const idx = (sy * srcW + sx) * 2;
        const a = rg[idx + 1] / 255;
        if (a < 0.08) {
          line += ' ';
          continue;
        }
        const l = rg[idx] / 255;
        const density = (light ? 1 - l * 0.82 : 0.14 + l * 0.86) * a;
        const ci = Math.min(PREVIEW_CHARS.length - 1, Math.max(1, Math.round(density * (PREVIEW_CHARS.length - 1))));
        line += PREVIEW_CHARS[ci];
        hasInk = true;
      }
      if (hasInk) {
        ctx.fillText(line, drawX, drawY + r * ch);
      }
    }
  }

  return { drawX, drawY, drawW, drawH };
}
