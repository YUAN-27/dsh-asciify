import { buildAsciiAtlasCanvas, programFor } from '../celestial/globe.ts';
import { AdaptiveQualityController, detectInitialPerfTier, type PerfTier } from '../celestial/perf-tier.ts';
import { drawStarlight } from '../celestial/starlight.ts';
import { CUSTOM_FRAGMENT_SHADER, CUSTOM_VERTEX_SHADER } from './shaders.ts';
import type { BakedCustomAsset } from './types.ts';

export { disposePreviewScratch, renderMattingPreview2d } from './preview-2d.ts';

export interface CustomRenderParams {
  readonly light: boolean;
  readonly appear: number;
  readonly dissolve: number;
  readonly opacity: number;
  readonly timeSec: number;
  readonly starfieldOpacity: number;
  readonly starGatherMode: boolean;
  readonly showSubject: boolean;
}

export interface CustomContextCallbacks {
  readonly onContextLost?: () => void;
  readonly onContextRestored?: () => void;
}

/**
 * 超轻量 WebGL2 自定义动画渲染器：
 * - 支持可选零散 ASCII 星空背景（Pass 0）+ 单 Pass ASCII/点阵主体（Pass 1）+ 零拷贝星尘汇聚/散回星空粒子（Pass 2）
 * - 运行期仅 1 张 ~11..55 KB 的 gl.RG8 帧纹理 + 24 KB 64 级字形图集，0 额外拷贝缓冲
 * - 监听 webglcontextlost / webglcontextrestored 自动重建 program 与纹理，避免黑屏
 * - 支持低端 GPU 自适应 DPR 与字符网格降级
 */
export class CustomAsciiRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private readonly quality: AdaptiveQualityController;
  private readonly lifecycle?: CustomContextCallbacks;

  private program: WebGLProgram | null = null;
  private frameTex: WebGLTexture | null = null;
  private atlasTex: WebGLTexture | null = null;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};

  private cssWidth = 0;
  private cssHeight = 0;
  private dpr = 1;
  private backingReleased = false;
  private contextLost = false;
  private texW = 0;
  private texH = 0;
  private uploadedAssetId = '';
  private uploadedFrameIdx = -1;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, lifecycle?: CustomContextCallbacks) {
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
    this.lifecycle = lifecycle;
    this.quality = new AdaptiveQualityController(detectInitialPerfTier(gl));
    this.initGpuResources();

    canvas.addEventListener('webglcontextlost', this.onContextLost);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored);
    this.syncSize();
  }

  private initGpuResources(): void {
    const { gl } = this;
    if (this.disposed || gl.isContextLost()) return;

    this.texW = 0;
    this.texH = 0;
    this.uploadedAssetId = '';
    this.uploadedFrameIdx = -1;
    this.uniforms = {};

    const program = programFor(gl, CUSTOM_VERTEX_SHADER, CUSTOM_FRAGMENT_SHADER);
    this.program = program;

    for (const name of ['screen', 'rect', 'grid', 'motion', 'particleGrid', 'pass']) {
      this.uniforms[name] = gl.getUniformLocation(program, name);
    }

    gl.disable(gl.DITHER);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

    const frameTex = gl.createTexture()!;
    this.frameTex = frameTex;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, frameTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, 1, 1, 0, gl.RG, gl.UNSIGNED_BYTE, new Uint8Array([0, 0]));
    gl.uniform1i(gl.getUniformLocation(program, 'frameTex'), 0);

    const atlasTex = gl.createTexture()!;
    this.atlasTex = atlasTex;
    const atlasCanvas = buildAsciiAtlasCanvas();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, atlasCanvas);
    gl.uniform1i(gl.getUniformLocation(program, 'glyphAtlas'), 1);
  }

  private readonly onContextLost = (e: Event): void => {
    e.preventDefault();
    if (this.disposed) return;
    this.contextLost = true;
    this.program = null;
    this.frameTex = null;
    this.atlasTex = null;
    this.uniforms = {};
    this.texW = 0;
    this.texH = 0;
    this.uploadedAssetId = '';
    this.uploadedFrameIdx = -1;
    this.lifecycle?.onContextLost?.();
  };

  private readonly onContextRestored = (): void => {
    if (this.disposed) return;
    this.contextLost = false;
    this.backingReleased = false;
    this.syncSize();
    this.initGpuResources();
    this.lifecycle?.onContextRestored?.();
  };

  get isContextLost(): boolean {
    return this.contextLost || this.gl.isContextLost();
  }

  get perfTier(): PerfTier {
    return this.quality.currentTier;
  }

  get starfieldIntervalMs(): number {
    return this.quality.profile.starfieldIntervalMs;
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
    const dpr = Math.min(window.devicePixelRatio || 1, this.quality.profile.maxDpr);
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
    if (this.disposed || this.isContextLost) return;
    this.gl.clear(this.gl.COLOR_BUFFER_BIT);
  }

  render(asset: BakedCustomAsset | null, frameIndex: number, options: CustomRenderParams): void {
    if (this.disposed || this.isContextLost || !this.program || !this.frameTex) return;
    if (this.backingReleased || this.cssWidth < 1 || this.cssHeight < 1) {
      if (!this.syncSize()) return;
    }

    const start = performance.now();
    const { gl, uniforms } = this;
    const w = this.cssWidth;
    const h = this.cssHeight;
    const dpr = this.dpr;
    const appear = Math.max(0, Math.min(1, options.appear));
    const dissolve = Math.max(0, Math.min(1, options.dissolve));
    const starOp = Math.max(0, Math.min(1, options.starfieldOpacity));
    const gatherMode = Boolean(options.starGatherMode);

    gl.useProgram(this.program);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform4f(uniforms.screen, w, h, dpr, Number(options.light));
    gl.uniform4f(uniforms.motion, appear, dissolve, options.timeSec, gatherMode ? 1 : 0);

    // Pass 0: 星空顶背景（汇聚后彻底隐入纯黑，starOp <= 0.004 时直接跳过 0 GPU 开销）
    if (starOp > 0.004) {
      gl.uniform4f(uniforms.particleGrid, 1, 1, starOp, 0);
      gl.uniform1i(uniforms.pass, 0);
      drawStarlight(gl, w, h);
    }

    if (!options.showSubject || !asset || asset.frameCount <= 0) {
      const elapsed = performance.now() - start;
      if (this.quality.recordFrame(elapsed)) this.syncSize(this.cssWidth, this.cssHeight);
      return;
    }

    const idx = ((frameIndex % asset.frameCount) + asset.frameCount) % asset.frameCount;
    if (
      this.uploadedAssetId !== asset.id ||
      this.uploadedFrameIdx !== idx ||
      this.texW !== asset.width ||
      this.texH !== asset.height
    ) {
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

    const scale = Math.max(0.45, Math.min(1.2, asset.config.scale || 0.92));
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

    const style = asset.config.style === 'dot-matrix' ? 1 : 0;
    const cellScale = this.quality.profile.cellScale;
    const cellW =
      (style === 1
        ? Math.max(3.4, Math.min(5.2, drawW / Math.min(110, asset.width)))
        : Math.max(3.1, Math.min(4.2, drawW / Math.min(125, asset.width)))) * cellScale;
    const cellH = style === 1 ? cellW : cellW * 1.38;

    const cols = Math.max(1, Math.floor(drawW / cellW));
    const rows = Math.max(1, Math.floor(drawH / cellH));

    gl.uniform4f(uniforms.rect, drawX, drawY, drawW, drawH);
    gl.uniform4f(uniforms.grid, cellW, cellH, style, Math.max(0, Math.min(1, options.opacity)));
    gl.uniform4f(uniforms.particleGrid, cols, rows, starOp, 0);

    // Pass 1: 主体渲染（星尘汇聚前 72% 全由 Pass 2 飞行粒子承接，直接跳过 Pass 1 省开销）
    const needSubjectPass = !gatherMode || (appear >= 0.72 && dissolve < 0.64);
    if (needSubjectPass) {
      const left = Math.max(0, Math.floor(drawX * dpr));
      const right = Math.min(gl.drawingBufferWidth, Math.ceil((drawX + drawW) * dpr));
      const bottom = Math.max(0, Math.floor((h - drawY - drawH) * dpr));
      const top = Math.min(gl.drawingBufferHeight, Math.ceil((h - drawY) * dpr));
      const sw = right - left;
      const sh = top - bottom;
      if (sw > 0 && sh > 0) {
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(left, bottom, sw, sh);
        gl.uniform1i(uniforms.pass, 1);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.disable(gl.SCISSOR_TEST);
      }
    }

    // Pass 2: 星尘汇聚 / 由外向内扩散回归星空粒子（仅在 gatherMode 过渡帧绘制，播完零开销）
    if (gatherMode && (appear < 0.999 || dissolve > 0.001)) {
      const particleCount = Math.min(9000, cols * rows);
      gl.uniform1i(uniforms.pass, 2);
      gl.drawArrays(gl.POINTS, 0, particleCount);
    }

    const elapsed = performance.now() - start;
    if (this.quality.recordFrame(elapsed)) this.syncSize(this.cssWidth, this.cssHeight);
  }

  dispose(): void {
    this.disposed = true;
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    if (!this.gl.isContextLost()) {
      if (this.frameTex) this.gl.deleteTexture(this.frameTex);
      if (this.atlasTex) this.gl.deleteTexture(this.atlasTex);
      if (this.program) this.gl.deleteProgram(this.program);
    }
    this.frameTex = null;
    this.atlasTex = null;
    this.program = null;
  }
}
