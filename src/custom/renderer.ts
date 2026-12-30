import { buildAsciiAtlasCanvas, programFor } from '../celestial/globe.ts';
import { STARLIGHT_GLSL } from '../celestial/starlight.ts';
import type { BakedCustomAsset, CustomRenderStyle } from './types.ts';

const MAX_DPR = 1.5;

const vertex = `#version 300 es
precision highp float;
precision highp int;

uniform sampler2D frameTex;   // RG8: r=luma, g=alpha (~11..55 KB, 100% L1 cache)
uniform vec4 screen;          // cssW, cssH, dpr, lightTheme
uniform vec4 rect;            // drawX, drawY, drawW, drawH in CSS px
uniform vec4 grid;            // cellW, cellH, style (0=ascii, 1=dot), masterAlpha
uniform vec4 motion;          // appear (0..1), dissolve (0..1), timeSec, gatherMode (0=native, 1=star-gather)
uniform vec4 particleGrid;    // cols, rows, starOpacity, unused
uniform int pass;             // 0=starfield, 1=subject, 2=star-gather/scatter particles

out vec2 vCellUv;
flat out float vGlyphIdx;
flat out float vShade;
flat out float vAlpha;
flat out float vMorph;
flat out vec3 vTint;

const float GLYPH_COUNT = 64.0;
const float PI = 3.14159265;

float hash(vec2 p) {
  vec3 v = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
  v += dot(v, v.yzx + 33.33);
  return fract((v.x + v.y) * v.z);
}

vec3 particleTint(float seed) {
  if (seed < 0.34) return vec3(0.84, 0.90, 1.00);
  if (seed < 0.78) return vec3(0.95, 0.96, 0.99);
  return vec3(1.00, 0.94, 0.86);
}

void main() {
  if (pass != 2) {
    vec2 xy = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    gl_Position = vec4(2.0 * xy - 1.0, 0.0, 1.0);
    vCellUv = xy;
    vGlyphIdx = 0.0;
    vShade = 0.0;
    vAlpha = 0.0;
    vMorph = 1.0;
    vTint = vec3(1.0);
    return;
  }

  // Pass 2: 零缓冲程序化星空顶微光汇聚/扩散粒子（飞行时为纤细光纤星点，着陆无缝凝结为 ASCII/点阵）
  gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
  gl_PointSize = 1.0;
  vAlpha = 0.0;
  vMorph = 0.0;
  vTint = vec3(1.0);

  int cols = max(1, int(particleGrid.x));
  int rows = max(1, int(particleGrid.y));
  int col = gl_VertexID % cols;
  int row = gl_VertexID / cols;
  if (row >= rows) return;

  vec2 cellId = vec2(float(col), float(row));
  vec2 cellSize = grid.xy;
  vec2 targetPx = rect.xy + (cellId + 0.5) * cellSize;
  vec2 uv = (cellId + 0.5) * cellSize / max(rect.zw, vec2(1.0));
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return;

  vec2 sampleRG = textureLod(frameTex, uv, 0.0).rg;
  float rawLuma = sampleRG.r;
  float rawAlpha = sampleRG.g;
  if (rawAlpha < 0.08) return;

  float r1 = hash(cellId * 0.79 + 3.1);
  float r2 = hash(cellId * 1.13 + 17.7);
  float r3 = hash(cellId * 0.57 + 41.3);

  vec2 fromCenter = uv - 0.5;
  float radial = clamp(length(fromCenter * 2.0), 0.0, 1.414);
  float baseAngle = length(fromCenter) > 0.002 ? atan(fromCenter.y, fromCenter.x) : r1 * 6.2831853;
  float angle = baseAngle + (r2 - 0.5) * 0.96;
  vec2 outDir = vec2(cos(angle), sin(angle));
  float maxSpan = max(screen.x, screen.y) * 0.48;
  float scatterDist = mix(maxSpan * 0.26, maxSpan * 0.98, pow(r3, 0.76));

  float appear = motion.x;
  float dissolve = motion.y;
  bool isLight = screen.w > 0.5;

  float tone = clamp(rawLuma * 0.94, 0.02, 1.0);
  if (tone > 0.62) tone = 0.62 + 0.36 * (1.0 - exp((0.62 - tone) / 0.36));
  float targetDensity = isLight ? clamp(1.0 - tone * 0.86, 0.05, 0.98) : clamp(0.05 + tone * 0.95, 0.05, 1.0);
  float targetGlyph = targetDensity * (GLYPH_COUNT - 1.0);
  float targetAlphaFactor = isLight
    ? mix(0.26, 0.95, pow(targetDensity, 0.85))
    : mix(0.30, 0.98, pow(tone, 0.68));
  vec3 starCol = isLight ? vec3(0.11, 0.13, 0.17) : particleTint(r2);

  vec2 posPx = targetPx;
  float glyphOut = targetGlyph;
  float shadeOut = isLight ? mix(0.28, 0.04, targetDensity) : mix(0.24, 1.0, pow(tone, 0.74));
  float alphaOut = 0.0;
  float morphOut = 1.0;

  if (appear < 0.999) {
    // 出现：星空顶微光从四面八方优雅收敛，末端无跳变凝结为主体字符
    float delay = clamp(radial * 0.19 + r1 * 0.22, 0.0, 0.41);
    float u = clamp((appear - delay) / max(0.08, 1.0 - delay), 0.0, 1.0);
    if (u <= 0.001) return;
    float ease = 1.0 - pow(1.0 - u, 3.0);
    float swirl = sin(u * PI) * (r2 - 0.5) * 38.0;
    vec2 perp = vec2(-outDir.y, outDir.x);
    posPx = targetPx + outDir * (scatterDist * (1.0 - ease)) + perp * swirl * (1.0 - ease);

    morphOut = smoothstep(0.46, 0.94, u);
    float handoff = 1.0 - smoothstep(0.82, 0.995, appear);
    float spark = sin(u * PI) * (isLight ? 0.0 : 0.12);
    shadeOut = isLight ? mix(0.14, shadeOut, morphOut) : clamp(mix(0.88, shadeOut, morphOut) + spark, 0.0, 1.0);
    // 飞行初段保持星空顶同款克制微光（轻盈不刺眼），汇聚成形时过渡至精准主体透明度
    alphaOut = smoothstep(0.0, 0.26, u) * rawAlpha * grid.w * handoff * mix(0.58, targetAlphaFactor, morphOut);
  } else if (dissolve > 0.001) {
    // 消失：由外到内剥离，字符起飞后化作纤细星光微尘扩散回归深空
    float release = clamp((1.0 - min(1.0, radial)) * 0.42 + r1 * 0.16, 0.0, 0.58);
    float age = clamp((dissolve - release) / 0.42, 0.0, 1.0);
    if (age <= 0.001 || age >= 1.0) return;

    float easeOut = 1.0 - pow(1.0 - age, 2.2);
    float driftSwirl = sin(age * PI) * (r2 - 0.5) * 30.0;
    vec2 perp = vec2(-outDir.y, outDir.x);
    posPx = targetPx + outDir * (scatterDist * easeOut) + perp * driftSwirl;

    float unmorph = smoothstep(0.06, 0.52, age);
    morphOut = 1.0 - unmorph;
    float spark = smoothstep(0.0, 0.20, age) * (1.0 - smoothstep(0.20, 0.82, age)) * (isLight ? 0.0 : 0.14);
    shadeOut = isLight ? mix(shadeOut, 0.14, unmorph) : clamp(mix(shadeOut, 0.90, unmorph) + spark, 0.0, 1.0);
    alphaOut = smoothstep(0.0, 0.09, age) * (1.0 - smoothstep(0.28, 1.0, age)) * rawAlpha * grid.w * mix(targetAlphaFactor, 0.62, unmorph);
  } else {
    return;
  }

  if (alphaOut < 0.008) return;
  vec2 ndc = vec2(
    (posPx.x / max(screen.x, 1.0)) * 2.0 - 1.0,
    1.0 - (posPx.y / max(screen.y, 1.0)) * 2.0
  );
  gl_Position = vec4(ndc, 0.0, 1.0);
  gl_PointSize = max(2.0, (grid.z > 0.5 ? cellSize.x : cellSize.y) * screen.z);
  vGlyphIdx = glyphOut;
  vShade = shadeOut;
  vAlpha = alphaOut;
  vMorph = morphOut;
  vTint = mix(starCol, vec3(1.0), morphOut);
}`;

const fragment = `#version 300 es
precision highp float;
precision highp int;

uniform sampler2D frameTex;   // RG8: r=luma, g=alpha
uniform sampler2D glyphAtlas; // R8: 64-glyph density-sorted ASCII atlas (24 KB)
uniform vec4 screen;          // cssW, cssH, dpr, lightTheme (0=dark, 1=light)
uniform vec4 rect;            // drawX, drawY, drawW, drawH in CSS px
uniform vec4 grid;            // cellW, cellH, style (0=ascii, 1=dot), masterAlpha
uniform vec4 motion;          // appear (0..1), dissolve (0..1), timeSec, gatherMode (0=native, 1=star-gather)
uniform vec4 particleGrid;    // cols, rows, starOpacity, unused
uniform int pass;             // 0=starfield, 1=subject, 2=particles

in vec2 vCellUv;
flat in float vGlyphIdx;
flat in float vShade;
flat in float vAlpha;
flat in float vMorph;
flat in vec3 vTint;

out vec4 color;

const float GLYPH_COUNT = 64.0;
const float PI = 3.14159265;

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

${STARLIGHT_GLSL}

void main() {
  bool isLight = screen.w > 0.5;

  // Pass 0: 星空顶级光学深空背景（连续亚像素光纤微光 + 柔和呼吸与微速漂移）
  if (pass == 0) {
    float starOp = particleGrid.z;
    if (starOp < 0.004) discard;
    vec2 pixel = vec2(gl_FragCoord.x, screen.y * screen.z - gl_FragCoord.y) / screen.z;
    vec4 sky = evalStarlightHeadliner(pixel, screen.xy, motion.z, isLight) * starOp;
    if (sky.a < 0.003) discard;
    color = sky;
    return;
  }

  // Pass 2: 飞行中的光学星光粒子 -> 精准着陆演化为 ASCII 字符 / 细腻点阵
  if (pass == 2) {
    if (vAlpha < 0.006) discard;
    vec2 dp = gl_PointCoord - 0.5;
    float d2 = dot(dp, dp);
    // 飞行态：细腻亚像素光学星点（纤锐核心 + 柔和微光晕）
    float starMask = exp(-d2 * 28.0) + 0.24 * exp(-d2 * 7.5);
    float targetMask = 0.0;
    if (grid.z > 0.5) {
      float r = mix(0.14, 0.44, clamp(vGlyphIdx / (GLYPH_COUNT - 1.0), 0.0, 1.0));
      targetMask = 1.0 - smoothstep(r - 0.14, r + 0.06, length(dp));
    } else {
      float aspect = grid.y / max(grid.x, 1.0);
      vec2 gUv = vec2((gl_PointCoord.x - 0.5) * aspect + 0.5, gl_PointCoord.y);
      if (gUv.x >= 0.0 && gUv.x <= 1.0) {
        targetMask = sampleGlyph(vGlyphIdx, gUv);
      }
    }
    float mask = mix(starMask, targetMask, vMorph);
    float outA = clamp(mask * vAlpha, 0.0, 1.0);
    if (outA < 0.006) discard;
    vec3 rgb = vTint * vShade * outA;
    color = vec4(rgb, outA);
    return;
  }

  // Pass 1: 主体渲染（纯 ASCII / 细腻点阵）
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
  bool gatherMode = motion.w > 0.5;
  float cRand = hash(cellId * 0.83 + 7.1);

  float appearFade = 1.0;
  float dissolveFade = 1.0;
  float spark = 0.0;

  if (gatherMode) {
    // 星尘汇聚模式：出现末段(0.76..1.0)平滑接棒已落位的星尘粒子；消失时按由外到内剥离并交给 Pass 2 扩散回星空
    if (appear < 0.999) {
      appearFade = smoothstep(0.74, 0.98, appear);
      if (appearFade < 0.01) discard;
    }
    if (dissolve > 0.001) {
      float radial = clamp(length((uv - 0.5) * 2.0), 0.0, 1.414);
      float rCell = hash(cellId * 0.79 + 3.1);
      float release = clamp((1.0 - min(1.0, radial)) * 0.42 + rCell * 0.16, 0.0, 0.58);
      if (dissolve >= release + 0.08) discard;
      dissolveFade = 1.0 - smoothstep(release - 0.04, release + 0.08, dissolve);
    }
  } else {
    // 原生默认模式：中心波浪涌现 + 右上向左下微尘消散（保持原汁原味）
    if (appear < 0.999) {
      float radial = length((uv - 0.5) * vec2(1.0, 0.92));
      float startAt = clamp(radial * 0.44 + cRand * 0.34, 0.0, 0.68);
      float age = clamp((appear - startAt) / 0.32, 0.0, 1.0);
      if (age <= 0.001) discard;
      appearFade = smoothstep(0.0, 1.0, age);
      spark += smoothstep(0.0, 0.35, age) * (1.0 - smoothstep(0.35, 1.0, age)) * 0.16;
    }
    if (dissolve > 0.001) {
      float release = clamp((1.0 - uv.x) * 0.22 + uv.y * 0.24 + cRand * 0.36, 0.02, 0.70);
      float age = clamp((dissolve - release) / 0.30, 0.0, 1.0);
      if (age >= 1.0) discard;
      dissolveFade = 1.0 - smoothstep(0.0, 1.0, age);
      spark += smoothstep(0.0, 0.28, age) * (1.0 - smoothstep(0.28, 0.94, age)) * 0.22;
    }
  }

  float envFade = appearFade * dissolveFade;
  if (envFade < 0.01) discard;

  vec2 sampleRG = textureLod(frameTex, uv, 0.0).rg;
  float rawLuma = sampleRG.r;
  float rawAlpha = sampleRG.g;
  if (rawAlpha < 0.04) discard;

  vec2 texStep = 1.0 / max(vec2(textureSize(frameTex, 0)), vec2(1.0));
  float lE = textureLod(frameTex, uv + vec2(texStep.x, 0.0), 0.0).r;
  float lS = textureLod(frameTex, uv + vec2(0.0, texStep.y), 0.0).r;
  float microEdge = clamp(length(vec2(lE - rawLuma, lS - rawLuma)) * 2.4, 0.0, 0.28);

  float tone = clamp(rawLuma * 0.94 + microEdge * 0.26, 0.02, 1.0);
  if (tone > 0.62) tone = 0.62 + 0.36 * (1.0 - exp((0.62 - tone) / 0.36));
  float dither = bayer4(cellId) * 0.032;
  float qTone = clamp(tone + dither, 0.02, 1.0);

  float density = isLight ? clamp(1.0 - qTone * 0.86, 0.05, 0.98) : clamp(0.05 + qTone * 0.95, 0.05, 1.0);
  float effDensity = gatherMode ? density : density * (0.16 + 0.84 * envFade);

  float mask = 0.0;
  if (grid.z > 0.5) {
    vec2 dp = localUv - 0.5;
    float radius = mix(0.11, 0.46, pow(effDensity, 0.78));
    mask = 1.0 - smoothstep(radius - 0.12, radius + 0.04, length(dp));
  } else {
    float gIdx = effDensity * (GLYPH_COUNT - 1.0);
    mask = sampleGlyph(gIdx, localUv);
  }

  float charShade = isLight
    ? mix(0.28, 0.04, effDensity)
    : clamp(mix(0.24, 1.0, pow(tone, 0.74)) + spark, 0.0, 1.0);
  float charAlpha = (isLight
    ? mix(0.26, 0.95, pow(effDensity, 0.85))
    : mix(0.30, 0.98, pow(tone, 0.68))) * rawAlpha * envFade * grid.w;

  float fgA = mask * charAlpha;
  float bgA = isLight ? 0.0 : 0.78 * rawAlpha * (envFade * envFade) * grid.w * (1.0 - fgA);
  float outA = fgA + bgA;
  if (outA < 0.008) discard;

  float premulGray = charShade * fgA + (8.0 / 255.0) * bgA;
  color = vec4(vec3(premulGray), outA);
}`;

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

/**
 * 超轻量 WebGL2 自定义动画渲染器：
 * - 支持可选零散 ASCII 星空背景（Pass 0）+ 单 Pass ASCII/点阵主体（Pass 1）+ 零拷贝星尘汇聚/散回星空粒子（Pass 2）
 * - 运行期仅 1 张 ~11..55 KB 的 gl.RG8 帧纹理 + 24 KB 64 级字形图集，0 额外拷贝缓冲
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

    for (const name of ['screen', 'rect', 'grid', 'motion', 'particleGrid', 'pass']) {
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

  render(asset: BakedCustomAsset | null, frameIndex: number, options: CustomRenderParams): void {
    if (this.disposed || this.gl.isContextLost()) return;
    if (this.backingReleased || this.cssWidth < 1 || this.cssHeight < 1) {
      if (!this.syncSize()) return;
    }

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
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    if (!options.showSubject || !asset || asset.frameCount <= 0) return;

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
    const cellW =
      style === 1
        ? Math.max(3.4, Math.min(5.2, drawW / Math.min(110, asset.width)))
        : Math.max(3.1, Math.min(4.2, drawW / Math.min(125, asset.width)));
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
