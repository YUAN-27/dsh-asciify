import { buildAsciiAtlasCanvas, programFor } from '../celestial/globe.ts';
import type { BakedCustomAsset, CustomRenderStyle } from './types.ts';

const MAX_DPR = 1.5;

const vertex = `#version 300 es
void main() {
  vec2 xy = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(2.0 * xy - 1.0, 0.0, 1.0);
}`;

const fragment = `#version 300 es
precision highp float;

uniform sampler2D frameTex;   // RG8: r=luma, g=alpha (~41 KB)
uniform sampler2D glyphAtlas; // R8: 64-glyph density-sorted ASCII atlas (24 KB)
uniform vec4 screen;          // cssW, cssH, dpr, lightTheme (0=dark, 1=light)
uniform vec4 rect;            // drawX, drawY, drawW, drawH in CSS px
uniform vec4 grid;            // cellW, cellH, style (0=ascii, 1=dot), masterAlpha
uniform vec4 motion;          // appear (0..1), dissolve (0..1), timeSec, unused

out vec4 color;

const float GLYPH_COUNT = 64.0;

float hash(vec2 p) {
  vec3 v = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
  v += dot(v, v.yzx + 33.33);
  return fract((v.x + v.y) * v.z);
}

float bayer4(vec2 cellId) {
  vec2 p = mod(floor(cellId), 4.0);
  int idx = int(p.x) + int(p.y) * 4;
  float v = 0.0;
  if (idx == 0) v = 0.0;
  else if (idx == 1) v = 8.0;
  else if (idx == 2) v = 2.0;
  else if (idx == 3) v = 10.0;
  else if (idx == 4) v = 12.0;
  else if (idx == 5) v = 4.0;
  else if (idx == 6) v = 14.0;
  else if (idx == 7) v = 6.0;
  else if (idx == 8) v = 3.0;
  else if (idx == 9) v = 11.0;
  else if (idx == 10) v = 1.0;
  else if (idx == 11) v = 9.0;
  else if (idx == 12) v = 15.0;
  else if (idx == 13) v = 7.0;
  else if (idx == 14) v = 13.0;
  else v = 5.0;
  return (v / 16.0) - 0.5;
}

float sampleGlyph(float glyphIdx, vec2 localUv) {
  float idx = clamp(floor(glyphIdx + 0.5), 0.0, GLYPH_COUNT - 1.0);
  vec2 padUv = clamp(localUv, vec2(0.02), vec2(0.98));
  float u = (idx + padUv.x) / GLYPH_COUNT;
  float a = texture(glyphAtlas, vec2(u, padUv.y)).r;
  return smoothstep(0.18, 0.72, a);
}

void main() {
  vec2 pixel = vec2(gl_FragCoord.x, screen.y * screen.z - gl_FragCoord.y) / screen.z;
  vec2 rel = pixel - rect.xy;
  if (rel.x < 0.0 || rel.y < 0.0 || rel.x > rect.z || rel.y > rect.w) discard;

  vec2 cellSize = grid.xy;
  vec2 cellId = floor(rel / cellSize);
  vec2 cellCenter = (cellId + 0.5) * cellSize;
  vec2 localUv = fract(rel / cellSize);
  vec2 uv = cellCenter / rect.zw;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) discard;

  float appear = motion.x;
  float dissolve = motion.y;
  float cRand = hash(cellId * 0.83 + 7.1);

  // 零拷贝原位涌现（中心向外柔和波浪 + 单字符随机延迟，完全无生硬跳入）
  float appearFade = 1.0;
  float spark = 0.0;
  if (appear < 0.999) {
    float radial = length((uv - 0.5) * vec2(1.0, 0.92));
    float startAt = clamp(radial * 0.44 + cRand * 0.34, 0.0, 0.68);
    float age = clamp((appear - startAt) / 0.32, 0.0, 1.0);
    if (age <= 0.001) discard;
    appearFade = smoothstep(0.0, 1.0, age);
    spark += smoothstep(0.0, 0.35, age) * (1.0 - smoothstep(0.35, 1.0, age)) * 0.16;
  }

  // 零拷贝原位消散（右上向左下轻风扫过，已消散单元格在采样前直接早期剔除）
  float dissolveFade = 1.0;
  if (dissolve > 0.001) {
    float release = clamp((1.0 - uv.x) * 0.22 + uv.y * 0.24 + cRand * 0.36, 0.02, 0.70);
    float age = clamp((dissolve - release) / 0.30, 0.0, 1.0);
    if (age >= 1.0) discard;
    dissolveFade = 1.0 - smoothstep(0.0, 1.0, age);
    spark += smoothstep(0.0, 0.28, age) * (1.0 - smoothstep(0.28, 0.94, age)) * 0.22;
  }

  float envFade = appearFade * dissolveFade;
  if (envFade < 0.01) discard;

  vec2 sampleRG = textureLod(frameTex, uv, 0.0).rg;
  float rawLuma = sampleRG.r;
  float rawAlpha = sampleRG.g;
  if (rawAlpha < 0.04) discard;

  // 同款地球级高光柔肩压肩 + 屏幕空间微浮雕增强：
  // 明亮人脸/白毛绝不爆成一片死白 MWMWM，鼻梁、眼窝、唇齿与衣物褶皱全部纤毫毕现！
  vec2 texStep = 1.0 / max(vec2(textureSize(frameTex, 0)), vec2(1.0));
  float lE = textureLod(frameTex, uv + vec2(texStep.x, 0.0), 0.0).r;
  float lS = textureLod(frameTex, uv + vec2(0.0, texStep.y), 0.0).r;
  float microEdge = clamp(length(vec2(lE - rawLuma, lS - rawLuma)) * 2.4, 0.0, 0.28);

  bool isLight = screen.w > 0.5;
  float tone = clamp(rawLuma * 0.94 + microEdge * 0.26, 0.02, 1.0);
  // 高光压肩曲线：在 0.62..1.0 保留细腻灰度阶梯而非死白截断
  if (tone > 0.62) tone = 0.62 + 0.36 * (1.0 - exp((0.62 - tone) / 0.36));
  float dither = bayer4(cellId) * 0.032;
  float qTone = clamp(tone + dither, 0.02, 1.0);

  // 深色背景：亮字符描绘受光面与五官，暗部眼瞳保留深沉层次；浅色背景：深墨反相水墨质感
  float density = isLight ? clamp(1.0 - qTone * 0.86, 0.05, 0.98) : clamp(0.05 + qTone * 0.95, 0.05, 1.0);
  float effDensity = density * (0.16 + 0.84 * envFade);

  float mask = 0.0;
  if (grid.z > 0.5) {
    // 细腻点阵风格（类 DSH 原生像素鲸鱼质感，圆形像素点按密度缩放）
    vec2 dp = localUv - 0.5;
    float radius = mix(0.11, 0.46, pow(effDensity, 0.78));
    mask = 1.0 - smoothstep(radius - 0.12, radius + 0.04, length(dp));
  } else {
    // 超细 64 级密度等宽 ASCII 风格
    float gIdx = effDensity * (GLYPH_COUNT - 1.0);
    mask = sampleGlyph(gIdx, localUv);
  }

  float charShade = isLight
    ? mix(0.28, 0.04, effDensity)
    : clamp(mix(0.24, 1.0, pow(tone, 0.74)) + spark, 0.0, 1.0);
  float charAlpha = (isLight
    ? mix(0.26, 0.95, pow(effDensity, 0.85))
    : mix(0.30, 0.98, pow(tone, 0.68))) * rawAlpha * envFade * grid.w;

  // 深色背景下给主体叠加柔和暗底遮挡层（如黑瞳、黑发立体厚重，消散时平方速淡出零遮挡）
  float fgA = mask * charAlpha;
  float bgA = isLight ? 0.0 : 0.78 * rawAlpha * (envFade * envFade) * grid.w * (1.0 - fgA);
  float outA = fgA + bgA;
  if (outA < 0.008) discard;

  float premulGray = charShade * fgA + (8.0 / 255.0) * bgA;
  color = vec4(vec3(premulGray), outA);
}`;

/**
 * 超轻量 WebGL2 自定义动画渲染器：
 * - 运行期仅 1 张 ~41 KB 的 gl.RG8 帧纹理 + 24 KB 64 级字形图集
 * - 单 Pass 支持纯 ASCII / 细腻点阵双风格 + 零拷贝涌现与消散
 * - 静默/隐藏时可收缩至 1×1（0 MB Swapchain 显存）
 */
export class CustomAsciiRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly frameTex: WebGLTexture;
  private readonly atlasTex: WebGLTexture;
  private readonly uniforms: Record<string, WebGLUniformLocation | null> = {};

  private cssWidth = 0;
  private cssHeight = 0;
  private dpr = 1;
  private backingReleased = false;
  private texW = 0;
  private texH = 0;
  private uploadedAssetId = '';
  private uploadedFrameIdx = -1;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'default',
    });
    if (!gl) {
      throw new Error('WebGL2 is required for CustomAsciiRenderer');
    }
    this.canvas = canvas;
    this.gl = gl;
    this.program = programFor(gl, vertex, fragment);

    for (const name of ['screen', 'rect', 'grid', 'motion']) {
      this.uniforms[name] = gl.getUniformLocation(this.program, name);
    }

    gl.disable(gl.DITHER);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

    this.frameTex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.frameTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, 1, 1, 0, gl.RG, gl.UNSIGNED_BYTE, new Uint8Array([0, 0]));
    gl.uniform1i(gl.getUniformLocation(this.program, 'frameTex'), 0);

    this.atlasTex = gl.createTexture()!;
    const atlasCanvas = buildAsciiAtlasCanvas();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, atlasCanvas);
    gl.uniform1i(gl.getUniformLocation(this.program, 'glyphAtlas'), 1);

    this.syncSize();
  }

  syncSize(explicitWidth?: number, explicitHeight?: number): boolean {
    if (this.disposed) return false;
    let rawW = explicitWidth;
    let rawH = explicitHeight;
    if (rawW === undefined || rawH === undefined) {
      const rect = this.canvas.getBoundingClientRect();
      rawW = rect.width;
      rawH = rect.height;
    }
    if (!Number.isFinite(rawW) || !Number.isFinite(rawH) || rawW < 1 || rawH < 1) {
      return false;
    }

    const width = Math.max(1, Math.round(rawW));
    const height = Math.max(1, Math.round(rawH));
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const backingW = Math.round(width * dpr);
    const backingH = Math.round(height * dpr);

    const changed =
      this.backingReleased ||
      this.cssWidth !== width ||
      this.cssHeight !== height ||
      this.canvas.width !== backingW ||
      this.canvas.height !== backingH ||
      this.dpr !== dpr;

    if (changed) {
      this.backingReleased = false;
      this.cssWidth = width;
      this.cssHeight = height;
      this.dpr = dpr;
      this.canvas.width = backingW;
      this.canvas.height = backingH;
    }
    return changed;
  }

  releaseBackingStore(): void {
    if (this.disposed || this.backingReleased) return;
    this.backingReleased = true;
    this.canvas.width = 1;
    this.canvas.height = 1;
  }

  clear(): void {
    if (this.disposed) return;
    this.gl.clear(this.gl.COLOR_BUFFER_BIT);
  }

  /**
   * 仅在帧索引变化时通过 texSubImage2D 上传 ~41 KB 的 RG8 帧，
   * 其余 60FPS 涌现/消散帧完全零拷贝直接着色。
   */
  render(
    asset: BakedCustomAsset,
    frameIndex: number,
    options: {
      light: boolean;
      appear: number;
      dissolve: number;
      opacity: number;
      timeSec: number;
    }
  ): void {
    if (this.disposed || this.gl.isContextLost() || asset.frameCount <= 0) return;
    if (this.backingReleased || this.cssWidth < 1 || this.cssHeight < 1) {
      if (!this.syncSize()) return;
    }

    const idx = ((frameIndex % asset.frameCount) + asset.frameCount) % asset.frameCount;
    const { gl, uniforms } = this;

    // 仅切帧时上传紧凑 RG8（12~15 次/秒），约 20~41 KB
    if (this.uploadedAssetId !== asset.id || this.uploadedFrameIdx !== idx || this.texW !== asset.width || this.texH !== asset.height) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.frameTex);
      const bytes = asset.frames[idx];
      if (this.texW !== asset.width || this.texH !== asset.height) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, asset.width, asset.height, 0, gl.RG, gl.UNSIGNED_BYTE, bytes);
        this.texW = asset.width;
        this.texH = asset.height;
      } else {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, asset.width, asset.height, gl.RG, gl.UNSIGNED_BYTE, bytes);
      }
      this.uploadedAssetId = asset.id;
      this.uploadedFrameIdx = idx;
    }

    const w = this.cssWidth;
    const h = this.cssHeight;
    const dpr = this.dpr;
    const scale = Math.max(0.45, Math.min(1.2, asset.config.scale || 0.85));

    // 黄金构图位：水平居中，落在标题上方独立呼吸区（y ∈ [4%, 40%]，绝不压住「探索未至之境」标题）
    const maxDrawW = Math.min(w * 0.56, 520) * scale;
    const maxDrawH = Math.min(h * 0.35, 310) * scale;
    const aspect = asset.width / Math.max(1, asset.height);
    let drawW = maxDrawW;
    let drawH = drawW / aspect;
    if (drawH > maxDrawH) {
      drawH = maxDrawH;
      drawW = drawH * aspect;
    }
    const drawX = (w - drawW) * 0.5;
    const maxBottomY = h * 0.405;
    const drawY = Math.max(16, Math.min(maxBottomY - drawH, (maxBottomY - drawH) * 0.62));

    // 超细字符网格（与地球同级精度 3.2~4.2px），人物眉眼/神态/细节密度提升近一倍
    const style = asset.config.style === 'dot-matrix' ? 1 : 0;
    const cellW =
      style === 1
        ? Math.max(3.4, Math.min(5.2, drawW / Math.min(110, asset.width)))
        : Math.max(3.1, Math.min(4.2, drawW / Math.min(125, asset.width)));
    const cellH = style === 1 ? cellW : cellW * 1.38;

    gl.useProgram(this.program);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clear(gl.COLOR_BUFFER_BIT);

    // 仅在目标绘制矩形内启用 scissor 着色，其余 ~75% 空白屏幕像素完全跳过
    const left = Math.max(0, Math.floor(drawX * dpr));
    const right = Math.min(gl.drawingBufferWidth, Math.ceil((drawX + drawW) * dpr));
    const bottom = Math.max(0, Math.floor((h - drawY - drawH) * dpr));
    const top = Math.min(gl.drawingBufferHeight, Math.ceil((h - drawY) * dpr));
    const sw = right - left;
    const sh = top - bottom;
    if (sw <= 0 || sh <= 0) return;

    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(left, bottom, sw, sh);
    gl.uniform4f(uniforms.screen, w, h, dpr, Number(options.light));
    gl.uniform4f(uniforms.rect, drawX, drawY, drawW, drawH);
    gl.uniform4f(uniforms.grid, cellW, cellH, style, Math.max(0, Math.min(1, options.opacity)));
    gl.uniform4f(
      uniforms.motion,
      Math.max(0, Math.min(1, options.appear)),
      Math.max(0, Math.min(1, options.dissolve)),
      options.timeSec,
      0
    );
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
  }

  dispose(): void {
    this.disposed = true;
    this.gl.deleteTexture(this.frameTex);
    this.gl.deleteTexture(this.atlasTex);
    this.gl.deleteProgram(this.program);
  }
}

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
 * 吸色模式下可叠加微弱原图底影，方便用户直接点选任意背景像素。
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

  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = light ? '#f2f2f2' : '#0b0b0c';
  ctx.fillRect(0, 0, cssW, cssH);

  // 极淡棋盘格标示已抠除的透明区域
  const chk = 10;
  ctx.fillStyle = light ? 'rgba(0,0,0,0.035)' : 'rgba(255,255,255,0.03)';
  for (let y = 0; y < cssH; y += chk) {
    for (let x = ((y / chk) & 1) * chk; x < cssW; x += chk * 2) {
      ctx.fillRect(x, y, chk, chk);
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

  // 吸色模式下复用单一临时画布铺一层极淡原图（避免每 90ms 反复创建销毁 canvas）
  if (showEyedropperHint && sourceRgba) {
    if (!previewScratchCanvas) previewScratchCanvas = document.createElement('canvas');
    if (previewScratchCanvas.width !== srcW || previewScratchCanvas.height !== srcH) {
      previewScratchCanvas.width = srcW;
      previewScratchCanvas.height = srcH;
    }
    const tctx = previewScratchCanvas.getContext('2d')!;
    const img = tctx.createImageData(srcW, srcH);
    img.data.set(sourceRgba);
    tctx.putImageData(img, 0, 0);
    ctx.save();
    ctx.globalAlpha = 0.24;
    ctx.drawImage(previewScratchCanvas, drawX, drawY, drawW, drawH);
    ctx.restore();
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
