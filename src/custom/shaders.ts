import { ASCII_COMMON_GLSL, ASCII_HASH_GLSL, STARLIGHT_GLSL, STARLIGHT_VERTEX } from '../celestial/starlight.ts';

export const CUSTOM_VERTEX_SHADER = `#version 300 es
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

${ASCII_HASH_GLSL}
${STARLIGHT_VERTEX}

vec3 particleTint(float seed) {
  if (seed < 0.34) return vec3(0.84, 0.90, 1.00);
  if (seed < 0.78) return vec3(0.95, 0.96, 0.99);
  return vec3(1.00, 0.94, 0.86);
}

void main() {
  if (pass == 0) {
    placeStarlight(motion.z);
    return;
  }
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

export const CUSTOM_FRAGMENT_SHADER = `#version 300 es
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

${ASCII_COMMON_GLSL}
${STARLIGHT_GLSL}

void main() {
  bool isLight = screen.w > 0.5;

  // Pass 0: 星空顶级光学深空背景（连续亚像素光纤微光 + 柔和呼吸与微速漂移）
  if (pass == 0) {
    float starOp = particleGrid.z;
    if (starOp < 0.004) discard;
    vec2 pixel = vec2(gl_FragCoord.x, screen.y * screen.z - gl_FragCoord.y) / screen.z;
    vec4 sky = evalStarlightHeadliner(pixel, screen.xy, isLight) * starOp;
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
