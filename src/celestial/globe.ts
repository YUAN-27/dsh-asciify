import { projectOrbit } from './camera.ts';
import type { CameraSnapshot, CelestialHitTarget } from './types.ts';

// NASA GSFC / Reto Stöckli, Blue Marble (2002), land and clouds.
// https://science.nasa.gov/earth/earth-observatory/the-blue-marble-true-color-global-imagery-at-1km-resolution/
// NASA GSFC / ASU / LROC, CGI Moon Kit. https://svs.gsfc.nasa.gov/4720
function defaultMapUrls(): readonly [string, string, string] {
  return [
    new URL('./maps/land_ocean_ice_2048.jpg', import.meta.url).href,
    new URL('./maps/cloud_combined_2048.jpg', import.meta.url).href,
    new URL('./maps/lroc_color_2k.jpg', import.meta.url).href,
  ];
}

// 64 个精细密度渐变字符（烘培时会按实测覆盖率重新排序，保证明暗过渡丝滑零断层）
const GLYPH_POOL = Array.from(
  " .'`^,:;Il!i><~+_-?][}{1)(|/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B"
);
const GLYPH_COUNT = GLYPH_POOL.length;
const TILE_W = 16;
const TILE_H = 24;
const FONT_FAMILY = "'JetBrains Mono', 'Cascadia Mono', 'SFMono-Regular', Consolas, monospace";

/**
 * 烘培 64 个按实测视觉密度严格升序排列的高清 ASCII 字形图集纹理（1024×24）。
 */
export function buildAsciiAtlasCanvas(): HTMLCanvasElement {
  const scratch = document.createElement('canvas');
  scratch.width = TILE_W;
  scratch.height = TILE_H;
  const sctx = scratch.getContext('2d', { willReadFrequently: true });
  if (!sctx) {
    throw new Error('Failed to create ASCII atlas scratch context');
  }

  sctx.font = `600 ${Math.round(TILE_H * 0.98)}px ${FONT_FAMILY}`;
  sctx.textAlign = 'center';
  sctx.textBaseline = 'middle';
  sctx.fillStyle = '#ffffff';

  const entries: Array<{ ch: string; cov: number; canvas: HTMLCanvasElement }> = [];
  for (const ch of GLYPH_POOL) {
    const tile = document.createElement('canvas');
    tile.width = TILE_W;
    tile.height = TILE_H;
    const tctx = tile.getContext('2d', { willReadFrequently: true })!;
    tctx.font = `600 ${Math.round(TILE_H * 0.98)}px ${FONT_FAMILY}`;
    tctx.textAlign = 'center';
    tctx.textBaseline = 'middle';
    tctx.fillStyle = '#ffffff';
    if (ch !== ' ') {
      tctx.fillText(ch, TILE_W * 0.5, TILE_H * 0.54);
    }

    const img = tctx.getImageData(0, 0, TILE_W, TILE_H);
    const data = img.data;
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      // 轻度增强微字边缘对比度，写入 R 通道供单通道 gl.R8 纹理采样（显存与带宽直降 75%）
      const sharp = a > 0 ? Math.min(255, Math.round(Math.pow(a / 255, 0.78) * 255)) : 0;
      data[i] = sharp;
      data[i + 1] = sharp;
      data[i + 2] = sharp;
      data[i + 3] = 255;
      sum += sharp;
    }
    tctx.putImageData(img, 0, 0);
    entries.push({ ch, cov: sum / (TILE_W * TILE_H * 255), canvas: tile });
  }

  entries.sort((a, b) => a.cov - b.cov);

  const atlas = document.createElement('canvas');
  atlas.width = TILE_W * GLYPH_COUNT;
  atlas.height = TILE_H;
  const actx = atlas.getContext('2d')!;
  for (let i = 0; i < entries.length; i++) {
    actx.drawImage(entries[i].canvas, i * TILE_W, 0);
  }
  return atlas;
}

const vertex = `#version 300 es
void main() {
  vec2 xy = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(2.0 * xy - 1.0, 0.0, 1.0);
}`;

const fragment = `#version 300 es
precision highp float;

uniform sampler2D surfaceMap, clouds, moonMap, glyphAtlas;
uniform vec4 body;     // x, y, radius, visibility in CSS px
uniform vec4 pose;     // yaw, pitch, time, hover
uniform vec4 screen;   // width, height, dpr, lightTheme (0=dark, 1=light)
uniform vec4 extra;    // cellW, cellH, dissolve (0..1), unused
uniform int pass;      // 0 sky, 1 earth, 2 moon

out vec4 color;

const float GLYPH_COUNT = 64.0;
const float PI = 3.14159265;
const float TAU = 6.28318530;

float hash(vec2 p) {
  vec3 v = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
  v += dot(v, v.yzx + 33.33);
  return fract((v.x + v.y) * v.z);
}

float luma(vec3 c) {
  return dot(c, vec3(.299, .587, .114));
}

// 4x4 有序 Bayer 抖动，让大洋与月海渐变在字符阶梯间过渡更细腻无断层
float bayer4(vec2 cellId) {
  vec2 p = mod(floor(cellId), 4.0);
  int x = int(p.x);
  int y = int(p.y);
  int idx = x + y * 4;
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

// 从单通道 R8 字形图集采样指定字符索引的覆盖率
float sampleGlyph(float glyphIdx, vec2 localUv) {
  float idx = clamp(floor(glyphIdx + 0.5), 0.0, GLYPH_COUNT - 1.0);
  // 留极小内边距防止相邻字符串色
  vec2 padUv = clamp(localUv, vec2(0.02), vec2(0.98));
  float u = (idx + padUv.x) / GLYPH_COUNT;
  float v = padUv.y;
  float a = texture(glyphAtlas, vec2(u, v)).r;
  // 轻微锐化字形笔画，保证超细网格下依然刀锋般清晰
  return smoothstep(0.18, 0.72, a);
}

// 稀疏星码（深空背景中低调的点、冒号与十字）
float stars(vec2 p, vec2 cellId, vec2 localUv, float time) {
  float h = hash(cellId);
  if (h < 0.982) return 0.0;
  float twinkle = 0.52 + 0.48 * sin(time * (0.4 + fract(h * 37.0) * 0.9) + h * 91.0);
  float pick = h > 0.996 ? 12.0 : (h > 0.99 ? 7.0 : 2.0); // '+', ':', '.'
  float g = sampleGlyph(pick, localUv);
  float strength = smoothstep(0.982, 0.999, h);
  return g * (0.14 + 0.52 * strength) * twinkle;
}

// 统一计算地球 / 月球某细胞中心的拟真灰度亮度 (0..1)
float evalEarthTone(vec3 n, vec2 uv, vec3 sun, float time, out float seaOut, out float hazeOut, out float dayOut, out float fresnelOut) {
  vec3 terrain = textureLod(surfaceMap, uv, 0.0).rgb;
  float rock = luma(terrain);
  float sea = smoothstep(0.01, 0.16, terrain.b - terrain.r);
  float haze = textureLod(clouds, uv + vec2(time * 0.00075, 0.0), 0.0).r;

  // 轻微浮雕对比度增强（让海岸、沙漠、山脉与极地在字符像素下更锐利）
  float eps = 0.0018;
  float rockE = luma(textureLod(surfaceMap, uv + vec2(eps, 0.0), 0.0).rgb);
  float rockN = luma(textureLod(surfaceMap, uv + vec2(0.0, -eps), 0.0).rgb);
  float edgeBoost = clamp(length(vec2(rockE - rock, rockN - rock)) * 3.8, 0.0, 0.42);

  float relief = mix(0.12 + 1.02 * rock + edgeBoost * 0.35, 0.05 + 0.46 * rock + edgeBoost * 0.42, sea);
  float spec = pow(max(0.0, dot(n, normalize(sun + vec3(0.0, 0.0, 1.0)))), 22.0);
  relief += 0.28 * spec * sea;
  relief = mix(relief, 0.98, 0.86 * haze);

  float incidence = dot(n, sun);
  float day = smoothstep(-0.18, 0.82, incidence);
  float edgeLight = smoothstep(-0.75, 0.78, incidence);
  float fresnel = pow(1.0 - n.z, 2.8);

  float tone = 0.03 + relief * (0.11 + 0.88 * day);
  tone += (0.09 + 0.56 * edgeLight) * fresnel;

  seaOut = sea;
  hazeOut = haze;
  dayOut = day;
  fresnelOut = fresnel;
  return tone;
}

float evalMoonTone(vec3 n, vec2 uv, vec3 sun, out float dayOut, out float fresnelOut) {
  // 月球贴图以单通道 R8 存储，直读 .r 省去 75% 显存带宽与 luma 乘加
  float rock = textureLod(moonMap, uv, 0.0).r;
  // 月面陨坑梯度微凹凸，让环形山向阳壁与背阳坑底在 ASCII 下立体感拉满
  float eps = 0.002;
  float rockE = textureLod(moonMap, uv + vec2(eps, 0.0), 0.0).r;
  float rockN = textureLod(moonMap, uv + vec2(0.0, -eps), 0.0).r;
  float gradX = (rockE - rock) * 9.5;
  float gradY = (rockN - rock) * 9.5;
  vec3 bumpN = normalize(n + vec3(-gradX, gradY, 0.0));

  float incidence = dot(bumpN, sun);
  float macroInc = dot(n, sun);
  float day = smoothstep(-0.2, 0.84, mix(macroInc, incidence, 0.62));
  float edgeLight = smoothstep(-0.75, 0.78, macroInc);
  float fresnel = pow(1.0 - n.z, 4.2);

  float albedo = clamp((rock - 0.27) * 1.48 + 0.22, 0.06, 1.0);
  float tone = 0.035 + albedo * (0.14 + 0.96 * sqrt(max(0.0, day)));
  tone += 0.14 * edgeLight * fresnel;

  dayOut = day;
  fresnelOut = fresnel;
  return tone;
}

void main() {
  vec2 pixel = vec2(gl_FragCoord.x, screen.y * screen.z - gl_FragCoord.y) / screen.z;
  vec2 cellSize = extra.xy;
  float dissolve = extra.z;
  bool isLight = screen.w > 0.5;
  float inkBase = isLight ? 0.08 : 0.96;

  vec2 cellId = floor(pixel / cellSize);
  vec2 cellCenter = (cellId + 0.5) * cellSize;
  vec2 localUv = fract(pixel / cellSize);

  // Pass 0: 深空稀疏 ASCII 星码（预乘 alpha 输出，零额外合成转换）
  if (pass == 0) {
    float starFade = 1.0;
    if (dissolve > 0.001) {
      float starRel = hash(cellId + 19.3) * 0.52;
      if (dissolve >= starRel + 0.24) discard;
      starFade = 1.0 - smoothstep(starRel, starRel + 0.24, dissolve);
    }
    float a = stars(pixel, cellId, localUv, pose.z) * body.w * starFade;
    if (a < 0.008) discard;
    color = vec4(vec3(inkBase * a), a);
    return;
  }

  // Pass 1 (Earth) / Pass 2 (Moon): 100% 纯 ASCII 字符作为像素构建完整星体！
  // 零拷贝原位消散：从上方/右上（新消息出现处）斜向左下拂过，在 2K 贴图采样前早期剔除已消散字符
  float cellFade = 1.0;
  float cellSpark = 0.0;
  if (dissolve > 0.001) {
    vec2 normPos = pixel / max(screen.xy, vec2(1.0));
    float cRand = hash(cellId * 0.73 + 11.7);
    float release = clamp(normPos.y * 0.26 + (1.0 - normPos.x) * 0.14 + cRand * 0.34, 0.02, 0.70);
    float age = clamp((dissolve - release) / 0.32, 0.0, 1.0);
    if (age >= 1.0) discard;
    cellFade = 1.0 - smoothstep(0.0, 1.0, age);
    // 离解瞬间点亮一颗细腻 ASCII 星尘微光，随后顺着字符阶梯化散
    cellSpark = smoothstep(0.0, 0.28, age) * (1.0 - smoothstep(0.28, 0.95, age));
  }

  vec2 xy = (cellCenter - body.xy) * vec2(1.0, -1.0) / body.z;
  float dist = length(xy);
  float outside = (dist - 1.0) * body.z;
  bool earth = pass == 1;
  float span = clamp(body.z * 0.056, 6.0, 38.0);
  if (outside > span * 4.2) discard;

  vec3 sun = normalize(vec3(-0.88, 0.45, 0.58));
  float hover = pose.w;

  // 外缘：纯 ASCII 稀疏渐隐大气辉光（预乘 alpha）
  if (outside > 0.0) {
    vec2 nRim = normalize(xy);
    float edgeLight = smoothstep(-0.72, 0.78, dot(vec3(nRim, 0.0), sun));
    float air = (earth ? 0.42 : 0.14) * (0.18 + 0.82 * edgeLight)
      * exp(-outside / (span * 0.88)) + 0.38 * hover * exp(-abs(outside - 4.0) / 5.5);
    float dither = bayer4(cellId) * 0.04;
    float airTone = clamp(air + dither, 0.0, 1.0);
    if (airTone < 0.045) discard;
    float gIdx = floor(airTone * cellFade * (GLYPH_COUNT * 0.42));
    float gAlpha = sampleGlyph(max(1.0, gIdx), localUv);
    float outA = gAlpha * clamp(air * 1.15, 0.0, 0.92) * body.w * cellFade;
    if (outA < 0.01) discard;
    color = vec4(vec3(inkBase * outA), outA);
    return;
  }

  // 球面内部：每个字符单元独立采样 NASA 2K 真实贴图并映射到 64 级实测密度字形
  vec3 n = vec3(xy, sqrt(max(0.0, 1.0 - dot(xy, xy))));
  float c = cos(pose.y), s = sin(pose.y);
  vec2 yz = mat2(c, s, -s, c) * n.yz;
  vec2 uv = vec2(
    0.5 + (atan(n.x, yz.y) + pose.x) / TAU,
    0.5 - asin(clamp(yz.x, -1.0, 1.0)) / PI
  );

  float tone;
  float day = 1.0;
  float fresnel = 0.0;
  if (earth) {
    float sea = 0.0;
    float haze = 0.0;
    tone = evalEarthTone(n, uv, sun, pose.z, sea, haze, day, fresnel);
  } else {
    tone = evalMoonTone(n, uv, sun, day, fresnel);
  }

  // 高光柔和压肩，保留阳光下云带与月面辐射纹的细腻字符层次
  if (tone > 0.62) tone = 0.62 + 0.37 * (1.0 - exp((0.62 - tone) / 0.37));
  tone = clamp(tone + 0.06 * hover, 0.0, 1.0);

  // 轻度有序抖动 + 微小时间呼吸抖动，让星球像活着的 ASCII 影像
  float jitter = bayer4(cellId) * 0.032 + (hash(cellId) - 0.5) * 0.018;
  float qTone = clamp(tone + jitter, 0.0, 1.0);

  // 在约一行字符内收束轮廓，特写时地平线仍然清晰。
  float limbAa = 1.0 - smoothstep(-1.25 * cellSize.y, 0.0, outside);

  // 深色背景：亮字符描绘明亮受光面与云层；浅色背景：深墨密集字符描绘暗部与大陆纹理（反相水墨/铅印质感）
  float glyphDensity = isLight ? clamp(1.0 - qTone * 0.88, 0.04, 0.98) : clamp(qTone, 0.04, 1.0);
  // 消散期间字符密度顺着 ASCII 阶梯自然稀疏退化（% -> # -> * -> : -> .）
  float effDensity = glyphDensity * (0.2 + 0.8 * cellFade);
  float gIdx = effDensity * (GLYPH_COUNT - 1.0);
  float gMask = sampleGlyph(gIdx, localUv);

  // 微弱对比度层次 + 消散瞬间微尘星点提亮
  float sparkBoost = isLight ? 0.0 : cellSpark * 0.22;
  float charShade = isLight
    ? mix(0.28, 0.04, effDensity)
    : clamp(mix(0.28, 1.0, pow(tone, 0.72)) + sparkBoost, 0.0, 1.0);
  float charAlpha = (isLight
    ? mix(0.24, 0.96, pow(effDensity, 0.85))
    : mix(0.32, 1.0, pow(tone, 0.68))) * cellFade;

  // 预乘 alpha 合成：暗部遮挡背板在消散开始后平方速淡出，避免遮挡新对话消息
  float fgA = gMask * charAlpha * limbAa * body.w;
  float bgA = isLight ? 0.0 : 0.88 * limbAa * body.w * (cellFade * cellFade) * (1.0 - fgA);
  float outA = fgA + bgA;
  if (outA < 0.008) discard;
  float premulGray = charShade * fgA + (8.0 / 255.0) * bgA;
  color = vec4(vec3(premulGray), outA);
}`;

export function programFor(gl: WebGL2RenderingContext, vertexSource: string, fragmentSource: string) {
  const program = gl.createProgram()!;
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertexSource],
    [gl.FRAGMENT_SHADER, fragmentSource],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader) ?? 'Shader error');
    }
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) ?? 'Link error');
  }
  gl.useProgram(program);
  return program;
}

export class GlobePass {
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly textures: WebGLTexture[] = [];
  private readonly atlasTexture: WebGLTexture;
  private readonly uniforms: Record<string, WebGLUniformLocation | null> = {};
  private disposed = false;
  private loaded = 0;

  constructor(
    gl: WebGL2RenderingContext,
    invalidate: () => void,
    mapUrls?: readonly [string, string, string]
  ) {
    this.gl = gl;
    this.program = programFor(gl, vertex, fragment);
    for (const name of ['body', 'screen', 'pose', 'extra', 'pass']) {
      this.uniforms[name] = gl.getUniformLocation(this.program, name);
    }
    gl.disable(gl.DITHER);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

    // 上传预烘培的 64 级实测密度 ASCII 字形图集至纹理单元 3（单通道 R8，仅 24 KB）
    this.atlasTexture = gl.createTexture()!;
    const atlasCanvas = buildAsciiAtlasCanvas();
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, atlasCanvas);
    gl.uniform1i(gl.getUniformLocation(this.program, 'glyphAtlas'), 3);

    // 上传 NASA 2K 贴图：云层与月球使用单通道 R8（显存减半至 ~12.6 MB），上传完即释放 CPU 位图引用
    const resolvedUrls = mapUrls ?? defaultMapUrls();
    resolvedUrls.forEach((src, i) => {
      const tex = gl.createTexture()!;
      this.textures.push(tex);
      gl.uniform1i(gl.getUniformLocation(this.program, ['surfaceMap', 'clouds', 'moonMap'][i]), i);
      const singleChannel = i !== 0;
      const image = new Image();
      image.decoding = 'async';
      image.onload = image.onerror = () => {
        image.onload = image.onerror = null;
        if (this.disposed) {
          image.src = '';
          return;
        }
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        if (image.naturalWidth) {
          if (singleChannel) {
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, image);
          } else {
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
          }
        } else {
          const value = i === 1 ? 0 : 104;
          if (singleChannel) {
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array([value]));
          } else {
            gl.texImage2D(
              gl.TEXTURE_2D,
              0,
              gl.RGB,
              1,
              1,
              0,
              gl.RGB,
              gl.UNSIGNED_BYTE,
              new Uint8Array([value, value, value])
            );
          }
        }
        // 上传 GPU 后立即解除 CPU Image 解码缓存引用，避免白白常驻 ~25 MB 内存
        image.src = '';
        if (++this.loaded === resolvedUrls.length) invalidate();
      };
      image.src = src;
    });
  }

  get ready(): boolean {
    return !this.disposed && this.loaded === 3 && !this.gl.isContextLost();
  }

  render(
    snapshot: CameraSnapshot,
    width: number,
    height: number,
    dpr: number,
    light: boolean,
    opacity: number,
    hovered: CelestialHitTarget,
    dissolve = 0
  ): void {
    if (!this.ready) return;
    const { gl, uniforms } = this;
    gl.useProgram(this.program);

    // 网格锚定在屏幕上，镜头运动只改变球面采样，避免星空和字符整屏跳动。
    const cellW = Math.max(3.4, Math.min(4.8, Math.min(width, height) * 0.0043));
    const cellH = cellW * 1.38;
    const clampedDissolve = Math.max(0, Math.min(1, dissolve));

    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform4f(uniforms.screen, width, height, dpr, Number(light));
    gl.uniform4f(uniforms.extra, cellW, cellH, clampedDissolve, 0);

    // Pass 0: 星空 ASCII 符号（消散后段星尘已全部散尽，直接跳过全屏 Pass）
    if (clampedDissolve < 0.78) {
      gl.uniform1i(uniforms.pass, 0);
      gl.uniform4f(uniforms.body, 0, 0, 0, opacity * (light ? 0.5 : 0.92));
      gl.uniform4f(uniforms.pose, 0, 0, snapshot.elapsedSec, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // Pass 1 & 2: 按深度顺序绘制地球和月球纯 ASCII 球体
    // 巡航态开启左右柱面无缝衔接：当星球跨越左边界或右边界时，在对侧边缘同步绘制严格对齐的另一半
    const wrapFade = Math.max(0, Math.min(1, 1 - (snapshot.zoom - 1.0) / 1.4));
    gl.enable(gl.SCISSOR_TEST);
    for (const b of projectOrbit(snapshot, width, height).orderedBodies) {
      if (b.visibility <= 0.01) continue;
      const pad = b.radius + 4.5 * Math.max(7, Math.min(38, b.radius * 0.056));
      const hoverVal = Number(hovered === b.id && !snapshot.isSettling && snapshot.view === 'orbit');

      // 主体 (offset=0) + 跨边界时对侧衔接的孪生半体 (offset=±width)
      const copies: Array<{ x: number; alpha: number }> = [{ x: b.x, alpha: opacity * b.visibility }];
      if (wrapFade > 0.01 && width > 0) {
        if (b.x - pad < 0) {
          copies.push({ x: b.x + width, alpha: opacity * b.visibility * wrapFade });
        }
        if (b.x + pad > width) {
          copies.push({ x: b.x - width, alpha: opacity * b.visibility * wrapFade });
        }
      }

      gl.uniform1i(uniforms.pass, b.id === 'earth' ? 1 : 2);
      gl.uniform4f(uniforms.pose, b.yaw, b.pitch, snapshot.elapsedSec, hoverVal);

      for (const copy of copies) {
        if (copy.x + pad < 0 || copy.x - pad > width || b.y + pad < 0 || b.y - pad > height) continue;
        const left = Math.max(0, Math.floor((copy.x - pad) * dpr));
        const right = Math.min(gl.drawingBufferWidth, Math.ceil((copy.x + pad) * dpr));
        const bottom = Math.max(0, Math.floor((height - b.y - pad) * dpr));
        const top = Math.min(gl.drawingBufferHeight, Math.ceil((height - b.y + pad) * dpr));
        const sw = right - left;
        const sh = top - bottom;
        if (sw <= 0 || sh <= 0) continue;
        gl.scissor(left, bottom, sw, sh);
        gl.uniform4f(uniforms.body, copy.x, b.y, b.radius, copy.alpha);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    }
    gl.disable(gl.SCISSOR_TEST);
  }

  clear(): void {
    this.gl.clear(this.gl.COLOR_BUFFER_BIT);
  }

  dispose(): void {
    this.disposed = true;
    for (const tex of this.textures) this.gl.deleteTexture(tex);
    this.gl.deleteTexture(this.atlasTexture);
    this.gl.deleteProgram(this.program);
  }
}
