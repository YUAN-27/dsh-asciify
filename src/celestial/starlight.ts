/**
 * 共享「星空顶」光学深空背景 GLSL（供地球/月球与自定义动画两套渲染器复用）：
 * - 参照劳斯莱斯星空顶（Rolls-Royce Starlight Headliner）光纤点光源光学物理：
 *   亚像素钻石针尖核心（0.62~1.05px，清晰稳健不丢像素）+ 紧致微光晕（1.4~3.5px，零模糊灰团）
 * - 三层纵深视差极缓漂移 + 8~18s 错峰舒缓呼吸 + 有机星云簇排布 + 极淡穹顶深蓝丝绒微雾
 * - 中央标题与输入焦点区柔和暗场避让，外围与天幕无形包裹，久看不累、沉浸专注
 * - 每个星格只提交一个顶点，空格在光栅化前剔除，只有星点附近需要执行片元着色器。
 */
const CELLS = [44, 82, 186];

export function drawStarlight(gl: WebGL2RenderingContext, width: number, height: number): void {
  let count = 0;
  for (const size of CELLS) {
    count += (Math.ceil(width / size) + 1) * (Math.ceil(height / size) + 1);
  }
  gl.drawArrays(gl.POINTS, 0, count);
}

export const ASCII_HASH_GLSL = `
float hash(vec2 p) {
  vec3 v = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
  v += dot(v, v.yzx + 33.33);
  return fract((v.x + v.y) * v.z);
}
`;

export const ASCII_COMMON_GLSL = `
${ASCII_HASH_GLSL}
float bayer4(vec2 cellId) {
  vec2 p = mod(floor(cellId), 4.0);
  const float m[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
  return (m[int(p.x) + int(p.y) * 4] / 16.0) - 0.5;
}

float sampleGlyph(float glyphIdx, vec2 localUv) {
  float idx = clamp(floor(glyphIdx + 0.5), 0.0, GLYPH_COUNT - 1.0);
  vec2 padUv = clamp(localUv, vec2(0.02), vec2(0.98));
  float u = (idx + padUv.x) / GLYPH_COUNT;
  float a = texture(glyphAtlas, vec2(u, padUv.y)).r;
  return smoothstep(0.18, 0.72, a);
}
`;

export const STARLIGHT_VERTEX = `
flat out vec2 starCenter;
flat out vec4 starProfile;
flat out vec4 starColor;

vec3 starlightTint(float seed) {
  // 克制光学色温：极淡蓝宝石冰白 / 澄澈瓷白 / 温润香槟白
  if (seed < 0.34) return vec3(0.82, 0.90, 1.00);
  if (seed < 0.78) return vec3(0.96, 0.97, 1.00);
  return vec3(1.00, 0.93, 0.82);
}

// 有机星簇密度场：如手工排布般疏密有致，避免机械均匀散点
float starClusterField(vec2 uvN) {
  float a = sin(uvN.x * 5.2 + uvN.y * 3.1 + 0.6) * cos(uvN.y * 4.4 - uvN.x * 2.3 + 1.1);
  float b = sin(uvN.x * 9.3 - uvN.y * 6.7 + 2.4) * 0.45;
  float offset = (uvN.x * 0.56 + uvN.y * 0.76 - 0.54) * 2.2;
  float belt = exp(-offset * offset);
  return clamp(0.48 + 0.34 * (a + b) + 0.32 * belt, 0.28, 1.20);
}

void placeStar(
  ivec2 cell,
  float cellPx,
  vec2 driftPxPerSec,
  float time,
  float occupancy,
  float coreRadiusPx,
  float haloRadiusPx,
  float haloWeight,
  float rankPow,
  float peakAlpha,
  float flareStrength,
  float seedOffset
) {
  vec2 viewSize = screen.xy;
  vec2 cid = vec2(cell) + floor(driftPxPerSec * time / cellPx);

  float h0 = hash(cid + seedOffset);
  vec2 cellCenterScreen = (cid + 0.5) * cellPx - driftPxPerSec * time;
  float cluster = starClusterField(cellCenterScreen / max(viewSize, vec2(1.0)));
  float effOcc = clamp(occupancy * mix(0.68, 1.26, clamp(cluster, 0.0, 1.2)), 0.06, 0.84);
  if (h0 > effOcc) return;

  float h1 = hash(cid * 1.37 + seedOffset + 13.7);
  float h2 = hash(cid * 1.91 + seedOffset + 29.3);
  float h3 = hash(cid * 2.23 + seedOffset + 53.1);
  float h4 = hash(cid * 0.71 + seedOffset + 79.9);

  // 安全抖动范围 [-0.34, +0.34] + 极微弱有机浮游，永不触及格边截断
  vec2 center = (vec2(h1, h2) - 0.5) * (cellPx * 0.68);
  float microPhase = time * (0.12 + h3 * 0.14) + h4 * 6.2831853;
  center += vec2(cos(microPhase), sin(microPhase * 0.83)) * (0.28 + h2 * 0.42);

  starCenter = cellCenterScreen + center;
  gl_Position = vec4((starCenter / viewSize * 2.0 - 1.0) * vec2(1.0, -1.0), 0.0, 1.0);
  gl_PointSize = ceil(haloRadiusPx * 6.8 * screen.z) + 1.0;

  // 幂律星等分布：大量极轻柔远星铺陈纵深，少数光纤主星澄澈微亮
  float rank = pow(1.0 - h0 / max(effOcc, 0.001), rankPow);

  // 8~18s 错峰舒缓呼吸 + 细腻光纤微闪（静谧有呼吸感，绝不跳脱）
  float breathFreq = 0.30 + h3 * 0.44;
  float breathWave = 0.5 + 0.5 * sin(time * breathFreq + h4 * 6.2831853);
  float breath = mix(0.48, 1.0, smoothstep(0.0, 1.0, breathWave));
  float twinkle = 0.88 + 0.12 * sin(time * (breathFreq * 2.3 + 0.4) + h1 * 23.0);

  // 紧致钻石针尖核心 + 克制微光晕（清澈锐利，杜绝模糊大灰球）
  float rCore = coreRadiusPx * mix(0.80, 1.18, rank);
  float rHalo = haloRadiusPx * mix(0.80, 1.24, rank);
  starProfile = vec4(rCore, rHalo, haloWeight * (0.45 + 0.55 * rank),
    flareStrength * smoothstep(0.48, 0.94, rank) * (0.50 + 0.50 * breathWave));
  starColor = vec4(starlightTint(h3), mix(0.30, 1.0, rank) * breath * twinkle * peakAlpha * mix(0.76, 1.12, cluster));
}

void placeStarlight(float time) {
  gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
  gl_PointSize = 1.0;
  int id = gl_VertexID;
  const float sizes[3] = float[3](${CELLS.map(size => size.toFixed(1)).join(',')});
  for (int layer = 0; layer < 3; ++layer) {
    float size = sizes[layer];
    ivec2 gridSize = ivec2(ceil(screen.xy / size)) + 1;
    int count = gridSize.x * gridSize.y;
    if (id < count) {
      ivec2 cell = ivec2(id % gridSize.x, id / gridSize.x);
      if (layer == 0) placeStar(cell, size, vec2(0.32, -0.12), time, 0.40, 0.62, 1.48, 0.12, 1.45, 0.52, 0.00, 11.3);
      else if (layer == 1) placeStar(cell, size, vec2(0.68, -0.26), time, 0.44, 0.84, 2.38, 0.16, 1.35, 0.88, 0.00, 47.9);
      else placeStar(cell, size, vec2(1.12, -0.42), time, 0.34, 1.04, 3.45, 0.20, 1.25, 1.12, 0.36, 93.7);
      return;
    }
    id -= count;
  }
}
`;

export const STARLIGHT_GLSL = `
flat in vec2 starCenter;
flat in vec4 starProfile;
flat in vec4 starColor;

vec4 evalStarlightHeadliner(vec2 pixel, vec2 viewSize, bool isLight) {
  vec2 d = pixel - starCenter;
  float dist2 = dot(d, d);
  float rCore = starProfile.x;
  float rHalo = starProfile.y;
  float core = exp(-dist2 / max(0.08, rCore * rCore));
  float halo = exp(-dist2 / max(0.35, rHalo * rHalo)) * starProfile.z;

  // 极稀有钻石主星上的发丝级微十字星辉（随呼吸轻盈浮现）
  float flare = 0.0;
  if (starProfile.w > 0.001) {
    float fLen = rHalo * 1.95;
    float fH = exp(-abs(d.y) * 3.8) * exp(-abs(d.x) / max(0.9, fLen));
    float fV = exp(-abs(d.x) * 3.8) * exp(-abs(d.y) / max(0.9, fLen));
    flare = (fH + fV) * starProfile.w;
  }

  float lum = (core + halo + flare) * starColor.a;
  if (lum < 0.003) return vec4(0.0);
  vec2 uvN = pixel / max(viewSize, vec2(1.0));

  // 中央标题与输入框柔和避让区：焦点处克制低噪，顶部穹顶与两侧外围无形沉浸包裹
  float focusDist = length((uvN - vec2(0.5, 0.52)) * vec2(1.36, 1.82));
  float focusQuiet = mix(0.22, 1.0, smoothstep(0.14, 0.74, focusDist));

  // 天幕纵深渐变：上方穹顶清透丰盈，向下柔和隐入深邃夜色
  float canopy = mix(1.10, 0.64, smoothstep(0.0, 1.0, uvN.y));
  float env = focusQuiet * canopy;

  vec3 rgb = starColor.rgb * lum * env;
  float alpha = clamp(lum * env, 0.0, 0.96);
  if (alpha < 0.003) return vec4(0.0);

  if (isLight) {
    float la = clamp(alpha * 0.34, 0.0, 0.42);
    return vec4(vec3(0.11, 0.13, 0.17) * la, la);
  }

  rgb = rgb / (1.0 + rgb * 0.22);
  return vec4(rgb, clamp(max(alpha, max(rgb.r, max(rgb.g, rgb.b))), 0.0, 1.0));
}
`;
