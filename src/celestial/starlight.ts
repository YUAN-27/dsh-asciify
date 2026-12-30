/**
 * 共享「星空顶」光学深空背景 GLSL（供地球/月球与自定义动画两套渲染器复用）：
 * - 参照劳斯莱斯星空顶（Rolls-Royce Starlight Headliner）光纤点光源光学物理：
 *   亚像素钻石针尖核心（0.62~1.05px，清晰稳健不丢像素）+ 紧致微光晕（1.4~3.5px，零模糊灰团）
 * - 三层纵深视差极缓漂移 + 8~18s 错峰舒缓呼吸 + 有机星云簇排布 + 极淡穹顶深蓝丝绒微雾
 * - 中央标题与输入焦点区柔和暗场避让，外围与天幕无形包裹，久看不累、沉浸专注
 * - 单格无邻域循环（抖动严控安全区），零截断且 < 0.12ms/帧
 */
export const STARLIGHT_GLSL = `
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
  float belt = exp(-pow((uvN.x * 0.56 + uvN.y * 0.76 - 0.54) * 2.2, 2.0));
  return clamp(0.48 + 0.34 * (a + b) + 0.32 * belt, 0.28, 1.20);
}

vec4 evalStarStratum(
  vec2 pixel,
  vec2 viewSize,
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
  vec2 p = pixel + driftPxPerSec * time;
  vec2 cid = floor(p / cellPx);
  vec2 gv = (fract(p / cellPx) - 0.5) * cellPx;

  float h0 = hash(cid + seedOffset);
  vec2 cellCenterScreen = (cid + 0.5) * cellPx - driftPxPerSec * time;
  float cluster = starClusterField(cellCenterScreen / max(viewSize, vec2(1.0)));
  float effOcc = clamp(occupancy * mix(0.68, 1.26, clamp(cluster, 0.0, 1.2)), 0.06, 0.84);
  if (h0 > effOcc) return vec4(0.0);

  float h1 = hash(cid * 1.37 + seedOffset + 13.7);
  float h2 = hash(cid * 1.91 + seedOffset + 29.3);
  float h3 = hash(cid * 2.23 + seedOffset + 53.1);
  float h4 = hash(cid * 0.71 + seedOffset + 79.9);

  // 安全抖动范围 [-0.34, +0.34] + 极微弱有机浮游，永不触及格边截断
  vec2 center = (vec2(h1, h2) - 0.5) * (cellPx * 0.68);
  float microPhase = time * (0.12 + h3 * 0.14) + h4 * 6.2831853;
  center += vec2(cos(microPhase), sin(microPhase * 0.83)) * (0.28 + h2 * 0.42);

  vec2 d = gv - center;
  float dist2 = dot(d, d);
  float maxR = haloRadiusPx * 3.4;
  if (dist2 > maxR * maxR) return vec4(0.0);

  // 幂律星等分布：大量极轻柔远星铺陈纵深，少数光纤主星澄澈微亮
  float rank = pow(1.0 - h0 / max(effOcc, 0.001), rankPow);

  // 8~18s 错峰舒缓呼吸 + 细腻光纤微闪（静谧有呼吸感，绝不跳脱）
  float breathFreq = 0.30 + h3 * 0.44;
  float breathWave = 0.5 + 0.5 * sin(time * breathFreq + h4 * 6.2831853);
  float breath = mix(0.48, 1.0, smoothstep(0.0, 1.0, breathWave));
  float twinkle = 0.88 + 0.12 * sin(time * (breathFreq * 2.3 + 0.4) + h1 * 23.0);

  // 紧致钻石针尖核心 + 克制微光晕（清澈锐利，杜绝模糊大灰球）
  float rCore = coreRadiusPx * mix(0.80, 1.18, rank);
  float core = exp(-dist2 / max(0.08, rCore * rCore));

  float rHalo = haloRadiusPx * mix(0.80, 1.24, rank);
  float halo = exp(-dist2 / max(0.35, rHalo * rHalo)) * haloWeight * (0.45 + 0.55 * rank);

  // 极稀有钻石主星上的发丝级微十字星辉（随呼吸轻盈浮现）
  float flare = 0.0;
  if (flareStrength > 0.001 && rank > 0.48) {
    float fLen = rHalo * 1.95;
    float fH = exp(-abs(d.y) * 3.8) * exp(-abs(d.x) / max(0.9, fLen));
    float fV = exp(-abs(d.x) * 3.8) * exp(-abs(d.y) / max(0.9, fLen));
    flare = (fH + fV) * flareStrength * smoothstep(0.48, 0.94, rank) * (0.50 + 0.50 * breathWave);
  }

  float lum = (core + halo + flare) * mix(0.30, 1.0, rank) * breath * twinkle * peakAlpha * mix(0.76, 1.12, cluster);
  if (lum < 0.003) return vec4(0.0);
  return vec4(starlightTint(h3) * lum, lum);
}

// 返回预乘 alpha 的星空顶像素（暗色模式劳斯莱斯星空顶光纤微光；浅色模式极淡石墨微尘）
vec4 evalStarlightHeadliner(vec2 pixel, vec2 viewSize, float time, bool isLight) {
  vec2 uvN = pixel / max(viewSize, vec2(1.0));

  // 中央标题与输入框柔和避让区：焦点处克制低噪，顶部穹顶与两侧外围无形沉浸包裹
  float focusDist = length((uvN - vec2(0.5, 0.52)) * vec2(1.36, 1.82));
  float focusQuiet = mix(0.22, 1.0, smoothstep(0.14, 0.74, focusDist));

  // 天幕纵深渐变：上方穹顶清透丰盈，向下柔和隐入深邃夜色
  float canopy = mix(1.10, 0.64, smoothstep(0.0, 1.0, uvN.y));
  float env = focusQuiet * canopy;

  // 三层纵深光纤星幕（清澈锐利针尖，有层次、有呼吸、不刺眼）：
  // 1) 极远星尘微层（~170 颗极细微远星，铺陈丝绒深空纵深）
  vec4 s1 = evalStarStratum(pixel, viewSize, 44.0,  vec2(0.32, -0.12), time, 0.40, 0.62, 1.48, 0.12, 1.45, 0.52, 0.00, 11.3);
  // 2) 中景星空顶光纤主层（~62 颗澄澈星光，慢速呼吸与微弱漂移）
  vec4 s2 = evalStarStratum(pixel, viewSize, 82.0,  vec2(0.68, -0.26), time, 0.44, 0.84, 2.38, 0.16, 1.35, 0.88, 0.00, 47.9);
  // 3) 稀少钻石主星层（~10 颗晶莹星芒锚点，发丝级十字微芒）
  vec4 s3 = evalStarStratum(pixel, viewSize, 186.0, vec2(1.12, -0.42), time, 0.34, 1.04, 3.45, 0.20, 1.25, 1.12, 0.36, 93.7);

  vec3 rgb = (s1.rgb + s2.rgb + s3.rgb) * env;
  float alpha = clamp((s1.a + s2.a + s3.a) * env, 0.0, 0.96);
  if (alpha < 0.003) return vec4(0.0);

  if (isLight) {
    float la = clamp(alpha * 0.34, 0.0, 0.42);
    return vec4(vec3(0.11, 0.13, 0.17) * la, la);
  }

  rgb = rgb / (1.0 + rgb * 0.22);
  return vec4(rgb, clamp(max(alpha, max(rgb.r, max(rgb.g, rgb.b))), 0.0, 1.0));
}
`;
