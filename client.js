window.__ModuleLoader__.load({
  id: 'dsh-asciify',
  factory(require) {
    var React = require('react');
    var mod = (function (React) {
var DshAsciifyClient = (function(exports, React2) {
  "use strict";
  const clamp = (value, low, high) => Math.max(low, Math.min(value, high));
  const SURFACE_ZOOM = 11.5;
  const LOG_ZOOM = Math.log(SURFACE_ZOOM);
  const INITIAL_PATROL_PHASE = 0.28;
  const PATROL_RATE = 0.016;
  const mix = (a, b, t) => a + (b - a) * t;
  function smooth(t) {
    const u = clamp(t, 0, 1);
    return u * u * u * (10 + u * (6 * u - 15));
  }
  function wrapUnit(v) {
    const r = v % 1;
    return r < 0 ? r + 1 : r;
  }
  function projectOrbit(s, width, height) {
    const size = Math.max(1, Math.min(width, height));
    const angle = s.moonOrbitAngle;
    const depth = Math.sin(angle);
    const earthOrbitR = clamp(size * 0.148, 42, 126);
    const moonOrbitR = earthOrbitR * 0.295;
    const orbitTiltRad = -0.18;
    const baseX = Math.min(width * 0.22, earthOrbitR * 1.65);
    const baseY = baseX * 0.26;
    const uWrap = wrapUnit(1 - wrapUnit(s.patrolPhase));
    const patrolX = uWrap * width;
    const skyArcLift = (0.5 - 0.5 * Math.cos(uWrap * Math.PI * 2)) * Math.min(height * 0.042, 34);
    const patrolY = Math.max(earthOrbitR + 22, Math.min(height * 0.245, 220)) - skyArcLift;
    const rawDistance = clamp(Math.log(Math.max(1, s.zoom)) / LOG_ZOOM, 0, 1);
    const earthApproach = clamp(rawDistance - s.bodyFocus, 0, 1);
    const moonApproach = clamp(s.bodyFocus, 0, 1);
    const closeRadius = Math.max(width * 0.83, height * 0.76);
    const earthZoom = Math.pow(closeRadius / earthOrbitR, earthApproach);
    const moonZoom = Math.pow(closeRadius / moonOrbitR, moonApproach);
    const orbitRadiusX = baseX * (1 + Math.max(0, earthZoom - 1) * 0.35);
    const orbitRadiusY = baseY * (1 + Math.max(0, earthZoom - 1) * 0.35);
    const u = Math.cos(angle) * baseX;
    const v = depth * baseY;
    const dx = u * Math.cos(orbitTiltRad) - v * Math.sin(orbitTiltRad);
    const dy = u * Math.sin(orbitTiltRad) + v * Math.cos(orbitTiltRad);
    const offsetX = size * 0.01 * s.parallaxX;
    const offsetY = size * 0.01 * s.parallaxY;
    const horizonY = height * 0.545 + size * 6e-3 * s.parallaxY;
    const closeCenterX = width * 0.5 + offsetX;
    const eT = earthApproach;
    const earthR = Math.max(1, earthOrbitR * earthZoom);
    const earthTopStart = patrolY + offsetY - earthOrbitR;
    const earthTopEnd = horizonY;
    const earthX = mix(patrolX + offsetX, closeCenterX, eT);
    const earthY = mix(earthTopStart, earthTopEnd, eT) + earthR;
    const moonOrbitX = earthX + dx * (1 + Math.max(0, earthZoom - 1) * 0.4);
    const moonOrbitY = earthY + dy * (1 + Math.max(0, earthZoom - 1) * 0.4);
    const mT = moonApproach;
    const moonR = Math.max(1, moonOrbitR * moonZoom);
    const moonTopStart = moonOrbitY - moonOrbitR;
    const moonX = mix(moonOrbitX, closeCenterX, mT);
    const moonY = mix(moonTopStart, horizonY, mT) + moonR;
    const focusOutEarth = smooth(moonApproach / 0.72);
    const focusOutMoon = smooth(earthApproach / 0.62);
    const earth = {
      id: "earth",
      x: earthX,
      y: earthY,
      radius: earthR,
      depth: 0,
      yaw: s.earthYaw,
      pitch: mix(-0.34, 0.54, earthApproach) + 0.024 * s.parallaxY,
      visibility: 1 - focusOutEarth
    };
    const moon = {
      id: "moon",
      x: moonX,
      y: moonY,
      radius: moonR,
      depth,
      yaw: s.moonYaw,
      pitch: mix(-0.08, 0.82, moonApproach) + 0.024 * s.parallaxY,
      visibility: 1 - focusOutMoon
    };
    return {
      earth,
      moon,
      orderedBodies: depth < 0 ? [moon, earth] : [earth, moon],
      orbitCenterX: earthX,
      orbitCenterY: earthY,
      orbitRadiusX,
      orbitRadiusY,
      orbitTiltRad
    };
  }
  function hitTestCelestial(snapshot, width, height, x, y) {
    const { orderedBodies } = projectOrbit(snapshot, width, height);
    const wrapEnabled = snapshot.zoom < 2.2;
    for (let i = 1; i >= 0; i--) {
      const b = orderedBodies[i];
      const slop = snapshot.targetView === "orbit" ? b.id === "moon" ? 1.32 : 1.12 : 1;
      const hitR = b.radius * slop;
      if (b.visibility <= 0.01 || hitR <= 0) continue;
      const dy = y - b.y;
      const dy2 = dy * dy;
      if (dy2 > hitR * hitR) continue;
      let dx = x - b.x;
      if (wrapEnabled && width > 0) {
        dx = ((dx + width * 0.5) % width + width) % width - width * 0.5;
      }
      if (dx * dx + dy2 <= hitR * hitR) {
        return b.id;
      }
    }
    return "space";
  }
  class InertiaSpring {
    value;
    target;
    velocity = 0;
    constructor(initial = 0) {
      this.value = initial;
      this.target = initial;
    }
    snap(val) {
      if (val !== void 0) this.target = val;
      this.value = this.target;
      this.velocity = 0;
    }
    get settled() {
      return Math.abs(this.value - this.target) < 4e-4 && Math.abs(this.velocity) < 8e-4;
    }
    advance(dt, omega, zeta = 1) {
      if (dt <= 0) return;
      if (this.settled) {
        this.snap();
        return;
      }
      const steps = Math.max(1, Math.ceil(dt / 4e-3));
      const h2 = dt / steps;
      const k = omega * omega;
      const c = 2 * zeta * omega;
      for (let i = 0; i < steps; i++) {
        const accel = -k * (this.value - this.target) - c * this.velocity;
        this.velocity += accel * h2;
        this.value += this.velocity * h2;
      }
      if (this.settled) this.snap();
    }
  }
  class CelestialCamera {
    view;
    target;
    from;
    direction = "none";
    elapsed = 0;
    patrolPhase = INITIAL_PATROL_PHASE;
    /** 巡航速率平滑跟随弹簧（缩放起止时巡航速度带惯性柔和启停，绝不顿挫） */
    driftSpeed = new InertiaSpring(0);
    /** 地球/月球位置二阶临界阻尼弹簧（zeta=1.0：起手利落、惯性滑行、零过冲柔顺刹停） */
    earthSpring;
    moonSpring;
    px = new InertiaSpring(0);
    py = new InertiaSpring(0);
    startDistance = 0;
    constructor(initialView = "earth-ambient", initialPatrolPhase = INITIAL_PATROL_PHASE) {
      this.from = this.view = this.target = initialView;
      this.patrolPhase = wrapUnit(initialPatrolPhase);
      this.earthSpring = new InertiaSpring(initialView === "earth-ambient" ? 1 : 0);
      this.moonSpring = new InertiaSpring(initialView === "moon-ambient" ? 1 : 0);
      this.driftSpeed.snap(initialView === "orbit" ? PATROL_RATE : 0);
    }
    setPatrolPhase(phase) {
      if (Number.isFinite(phase)) {
        this.patrolPhase = wrapUnit(phase);
      }
    }
    getPatrolPhase() {
      return this.patrolPhase;
    }
    setView(view) {
      if (view === this.target) return;
      this.from = this.target;
      this.target = view;
      this.direction = view === "orbit" ? "out" : this.from === "orbit" ? "in" : "lateral";
      this.earthSpring.target = view === "earth-ambient" ? 1 : 0;
      this.moonSpring.target = view === "moon-ambient" ? 1 : 0;
      this.startDistance = Math.max(
        1e-3,
        Math.hypot(this.earthSpring.value - this.earthSpring.target, this.moonSpring.value - this.moonSpring.target)
      );
    }
    getView() {
      return this.target;
    }
    handleClick(x, y, width, height) {
      const hit = hitTestCelestial(this.getSnapshot(), width, height, x, y);
      if (hit === "space") {
        return this.target;
      }
      if (this.target === "orbit") {
        this.setView(hit === "moon" ? "moon-ambient" : "earth-ambient");
      } else if (this.target === "earth-ambient" && hit === "earth" || this.target === "moon-ambient" && hit === "moon") {
        this.setView("orbit");
      } else {
        this.setView(hit === "moon" ? "moon-ambient" : "earth-ambient");
      }
      return this.target;
    }
    setPointer(nx, ny) {
      this.px.target = clamp(nx, -1, 1);
      this.py.target = clamp(ny, -1, 1);
    }
    step(dtSec) {
      const dt = Number.isFinite(dtSec) ? clamp(dtSec, 0, 0.05) : 0;
      this.elapsed += dt;
      this.px.advance(dt, 6.5, 1);
      this.py.advance(dt, 6.5, 1);
      this.earthSpring.advance(dt, 4.8, 1);
      this.moonSpring.advance(dt, 4.8, 1);
      const settling = !this.earthSpring.settled || !this.moonSpring.settled;
      if (!settling) {
        this.view = this.target;
        this.direction = "none";
      }
      const distance = clamp(this.earthSpring.value + this.moonSpring.value, 0, 1);
      if (this.target === "orbit") {
        this.driftSpeed.target = PATROL_RATE * Math.pow(1 - distance, 1.6);
        this.driftSpeed.advance(dt, 5, 1);
        this.patrolPhase = wrapUnit(this.patrolPhase + dt * this.driftSpeed.value);
      } else {
        this.driftSpeed.snap(0);
      }
      return this.getSnapshot();
    }
    snap() {
      this.px.snap();
      this.py.snap();
      this.earthSpring.snap();
      this.moonSpring.snap();
      this.driftSpeed.snap(this.target === "orbit" ? PATROL_RATE : 0);
      this.view = this.target;
      this.direction = "none";
      return this.getSnapshot();
    }
    getSnapshot() {
      const rawDist = this.earthSpring.value + this.moonSpring.value;
      const zoom = Math.exp(LOG_ZOOM * clamp(rawDist, 0, 1));
      const settling = !this.earthSpring.settled || !this.moonSpring.settled;
      const remaining = Math.hypot(
        this.earthSpring.value - this.earthSpring.target,
        this.moonSpring.value - this.moonSpring.target
      );
      const flightProgress = settling ? clamp(1 - remaining / Math.max(1e-3, this.startDistance), 0, 0.999) : 1;
      const speedMag = Math.hypot(this.earthSpring.velocity, this.moonSpring.velocity);
      const inertiaFactor = settling ? clamp(speedMag / 2.2, 0, 1) : 0;
      return {
        view: this.view,
        targetView: this.target,
        elapsedSec: this.elapsed,
        zoom,
        ambientWeight: smooth((clamp(zoom, 1, SURFACE_ZOOM) - 5.5) / (SURFACE_ZOOM - 5.5)),
        intensity: 1,
        bodyFocus: clamp(this.moonSpring.value, 0, 1),
        patrolPhase: this.patrolPhase,
        parallaxX: this.px.value,
        parallaxY: this.py.value,
        flightProgress,
        flightDirection: settling ? this.direction : "none",
        flightFromView: this.from,
        warpSpeed: inertiaFactor,
        earthYaw: 1.87 + this.elapsed * 0.014,
        moonYaw: -0.06 + this.elapsed * 9e-3,
        moonOrbitAngle: 0.25 + this.elapsed * 0.14,
        isSettling: settling
      };
    }
  }
  function defaultMapUrls() {
    return ["/dsh-asciify/assets/land_ocean_ice_2048.jpg", "/dsh-asciify/assets/cloud_combined_2048.jpg", "/dsh-asciify/assets/lroc_color_2k.jpg"];
  }
  const GLYPH_POOL = Array.from(
    " .'`^,:;Il!i><~+_-?][}{1)(|/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B"
  );
  const GLYPH_COUNT = GLYPH_POOL.length;
  const TILE_W = 16;
  const TILE_H = 24;
  const FONT_FAMILY = "'JetBrains Mono', 'Cascadia Mono', 'SFMono-Regular', Consolas, monospace";
  function buildAsciiAtlasCanvas() {
    const scratch = document.createElement("canvas");
    scratch.width = TILE_W;
    scratch.height = TILE_H;
    const sctx = scratch.getContext("2d", { willReadFrequently: true });
    if (!sctx) {
      throw new Error("Failed to create ASCII atlas scratch context");
    }
    sctx.font = `600 ${Math.round(TILE_H * 0.98)}px ${FONT_FAMILY}`;
    sctx.textAlign = "center";
    sctx.textBaseline = "middle";
    sctx.fillStyle = "#ffffff";
    const entries = [];
    for (const ch of GLYPH_POOL) {
      const tile = document.createElement("canvas");
      tile.width = TILE_W;
      tile.height = TILE_H;
      const tctx = tile.getContext("2d", { willReadFrequently: true });
      tctx.font = `600 ${Math.round(TILE_H * 0.98)}px ${FONT_FAMILY}`;
      tctx.textAlign = "center";
      tctx.textBaseline = "middle";
      tctx.fillStyle = "#ffffff";
      if (ch !== " ") {
        tctx.fillText(ch, TILE_W * 0.5, TILE_H * 0.54);
      }
      const img = tctx.getImageData(0, 0, TILE_W, TILE_H);
      const data = img.data;
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) {
        const a = data[i + 3];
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
    const atlas = document.createElement("canvas");
    atlas.width = TILE_W * GLYPH_COUNT;
    atlas.height = TILE_H;
    const actx = atlas.getContext("2d");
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
  function programFor(gl, vertexSource, fragmentSource) {
    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertexSource],
      [gl.FRAGMENT_SHADER, fragmentSource]
    ]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        throw new Error(gl.getShaderInfoLog(shader) ?? "Shader error");
      }
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) ?? "Link error");
    }
    gl.useProgram(program);
    return program;
  }
  class GlobePass {
    gl;
    program;
    textures = [];
    atlasTexture;
    uniforms = {};
    disposed = false;
    loaded = 0;
    constructor(gl, invalidate, mapUrls) {
      this.gl = gl;
      this.program = programFor(gl, vertex, fragment);
      for (const name of ["body", "screen", "pose", "extra", "pass"]) {
        this.uniforms[name] = gl.getUniformLocation(this.program, name);
      }
      gl.disable(gl.DITHER);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      this.atlasTexture = gl.createTexture();
      const atlasCanvas = buildAsciiAtlasCanvas();
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, this.atlasTexture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, atlasCanvas);
      gl.uniform1i(gl.getUniformLocation(this.program, "glyphAtlas"), 3);
      const resolvedUrls = mapUrls ?? defaultMapUrls();
      resolvedUrls.forEach((src, i) => {
        const tex = gl.createTexture();
        this.textures.push(tex);
        gl.uniform1i(gl.getUniformLocation(this.program, ["surfaceMap", "clouds", "moonMap"][i]), i);
        const singleChannel = i !== 0;
        const image = new Image();
        image.decoding = "async";
        image.onload = image.onerror = () => {
          image.onload = image.onerror = null;
          if (this.disposed) {
            image.src = "";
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
          image.src = "";
          if (++this.loaded === resolvedUrls.length) invalidate();
        };
        image.src = src;
      });
    }
    get ready() {
      return !this.disposed && this.loaded === 3 && !this.gl.isContextLost();
    }
    render(snapshot, width, height, dpr, light, opacity, hovered, dissolve = 0) {
      if (!this.ready) return;
      const { gl, uniforms } = this;
      gl.useProgram(this.program);
      const cellW = Math.max(3.4, Math.min(4.8, Math.min(width, height) * 43e-4));
      const cellH = cellW * 1.38;
      const clampedDissolve = Math.max(0, Math.min(1, dissolve));
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform4f(uniforms.screen, width, height, dpr, Number(light));
      gl.uniform4f(uniforms.extra, cellW, cellH, clampedDissolve, 0);
      if (clampedDissolve < 0.78) {
        gl.uniform1i(uniforms.pass, 0);
        gl.uniform4f(uniforms.body, 0, 0, 0, opacity * (light ? 0.5 : 0.92));
        gl.uniform4f(uniforms.pose, 0, 0, snapshot.elapsedSec, 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      const wrapFade = Math.max(0, Math.min(1, 1 - (snapshot.zoom - 1) / 1.4));
      gl.enable(gl.SCISSOR_TEST);
      for (const b of projectOrbit(snapshot, width, height).orderedBodies) {
        if (b.visibility <= 0.01) continue;
        const pad = b.radius + 4.5 * Math.max(7, Math.min(38, b.radius * 0.056));
        const hoverVal = Number(hovered === b.id && !snapshot.isSettling && snapshot.view === "orbit");
        const copies = [{ x: b.x, alpha: opacity * b.visibility }];
        if (wrapFade > 0.01 && width > 0) {
          if (b.x - pad < 0) {
            copies.push({ x: b.x + width, alpha: opacity * b.visibility * wrapFade });
          }
          if (b.x + pad > width) {
            copies.push({ x: b.x - width, alpha: opacity * b.visibility * wrapFade });
          }
        }
        gl.uniform1i(uniforms.pass, b.id === "earth" ? 1 : 2);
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
    clear() {
      this.gl.clear(this.gl.COLOR_BUFFER_BIT);
    }
    dispose() {
      this.disposed = true;
      for (const tex of this.textures) this.gl.deleteTexture(tex);
      this.gl.deleteTexture(this.atlasTexture);
      this.gl.deleteProgram(this.program);
    }
  }
  const DISSOLVE_MS = 520;
  const JANK_SINGLE_MS = 64;
  const JANK_PAIR_MS = 40;
  class ScenePresentation {
    canvas;
    gl;
    frame = null;
    anim = null;
    fallbackTimer = null;
    visible = false;
    lastOpacity = 0;
    onFinish = null;
    constructor(canvas, gl) {
      this.canvas = canvas;
      this.gl = gl;
    }
    get active() {
      return this.frame !== null || this.anim !== null || this.fallbackTimer !== null;
    }
    update(output, reduced, renderDissolve, onDone) {
      const leaving = !reduced && !output.visible && output.matchedRule === 2;
      if (leaving && this.active) return;
      const wasVisible = this.visible;
      const fromOpacity = this.readVisualOpacity();
      this.cancel(false);
      this.visible = output.visible;
      if (!(leaving && wasVisible && fromOpacity > 0.01)) {
        this.canvas.style.transform = "";
        this.canvas.style.opacity = String(output.opacityFactor);
        this.lastOpacity = output.opacityFactor;
        if (!wasVisible && output.visible && !reduced && typeof this.canvas.animate === "function") {
          this.canvas.style.transition = "none";
          this.canvas.animate([{ opacity: 0 }, { opacity: output.opacityFactor }], {
            duration: 280,
            easing: "cubic-bezier(0.22, 1, 0.36, 1)"
          });
        } else {
          this.canvas.style.transition = !reduced && output.visible ? "opacity 280ms cubic-bezier(0.22, 1, 0.36, 1)" : "none";
        }
        if (!output.visible) {
          this.gl.clear(this.gl.COLOR_BUFFER_BIT);
          onDone?.();
        }
        return;
      }
      this.canvas.style.transition = "none";
      this.canvas.style.opacity = String(fromOpacity);
      this.onFinish = onDone ?? null;
      const finish = () => {
        this.cancel(true);
      };
      if (typeof this.canvas.animate === "function") {
        const anim = this.canvas.animate(
          [
            { opacity: fromOpacity, transform: "translate3d(0px, 0px, 0px) scale(1)" },
            { opacity: fromOpacity * 0.92, transform: "translate3d(7px, -9px, 0px) scale(1.009)", offset: 0.62 },
            { opacity: 0, transform: "translate3d(14px, -18px, 0px) scale(1.018)" }
          ],
          {
            duration: DISSOLVE_MS,
            easing: "cubic-bezier(0.22, 1, 0.36, 1)",
            fill: "forwards"
          }
        );
        this.anim = anim;
        anim.onfinish = finish;
        anim.oncancel = () => {
          if (this.anim === anim) this.anim = null;
        };
      } else {
        this.fallbackTimer = window.setTimeout(finish, DISSOLVE_MS);
      }
      const launchTs = performance.now();
      let firstTs = 0;
      let prevTs = 0;
      let slowStreak = 0;
      const tick = (now) => {
        this.frame = null;
        if (this.gl.isContextLost() || !this.canvas.isConnected) {
          finish();
          return;
        }
        if (firstTs === 0) {
          const startLag = now - launchTs;
          if (this.anim && startLag > 120) {
            return;
          }
          firstTs = now;
          prevTs = now;
        } else {
          const dt = now - prevTs;
          prevTs = now;
          if (dt > JANK_SINGLE_MS) {
            return;
          }
          if (dt > JANK_PAIR_MS) {
            if (++slowStreak >= 2) return;
          } else {
            slowStreak = 0;
          }
        }
        const elapsed = Math.max(0, now - launchTs);
        const raw = Math.min(1, elapsed / DISSOLVE_MS);
        if (raw >= 1) {
          if (!this.anim) finish();
          return;
        }
        renderDissolve(raw);
        this.frame = requestAnimationFrame(tick);
      };
      this.frame = requestAnimationFrame(tick);
    }
    readVisualOpacity() {
      try {
        const computed = window.getComputedStyle(this.canvas).opacity;
        const val = Number(computed);
        if (Number.isFinite(val)) return Math.max(0, Math.min(1, val));
      } catch {
      }
      return this.lastOpacity;
    }
    cancel(notify) {
      const cb = this.onFinish;
      this.onFinish = null;
      const wasActive = this.active;
      if (this.frame !== null) {
        cancelAnimationFrame(this.frame);
        this.frame = null;
      }
      if (this.fallbackTimer !== null) {
        clearTimeout(this.fallbackTimer);
        this.fallbackTimer = null;
      }
      if (this.anim !== null) {
        const a = this.anim;
        this.anim = null;
        a.onfinish = null;
        a.oncancel = null;
        a.cancel();
      }
      if (wasActive) {
        this.canvas.style.transition = "none";
        this.canvas.style.transform = "";
        this.canvas.style.opacity = "0";
        this.lastOpacity = 0;
        this.gl.clear(this.gl.COLOR_BUFFER_BIT);
      }
      if (notify) cb?.();
    }
    dispose() {
      this.cancel(false);
    }
  }
  function parseHexRgb(hex) {
    const clean = hex.trim().replace(/^#/, "");
    if (/^[0-9a-fA-F]{3}$/.test(clean)) {
      return [
        parseInt(clean[0] + clean[0], 16),
        parseInt(clean[1] + clean[1], 16),
        parseInt(clean[2] + clean[2], 16)
      ];
    }
    if (/^[0-9a-fA-F]{6}$/.test(clean)) {
      return [
        parseInt(clean.slice(0, 2), 16),
        parseInt(clean.slice(2, 4), 16),
        parseInt(clean.slice(4, 6), 16)
      ];
    }
    return [12, 14, 19];
  }
  function relativeLuminance([r, g, b]) {
    const toLinear = (c) => {
      const s = c / 255;
      return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  }
  const PERF_WINDOW = 90;
  const MAX_DPR = 1.5;
  class CelestialRenderer {
    presentation;
    canvas;
    globe;
    cssWidth = 0;
    cssHeight = 0;
    dpr = 1;
    backingReleased = false;
    hoveredBody = "space";
    drawCount = 0;
    lastMs = 0;
    drawTimes = [];
    disposed = false;
    constructor(canvas, onReady, mapUrls) {
      const gl = canvas.getContext("webgl2", {
        alpha: true,
        premultipliedAlpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: false,
        powerPreference: "default"
      });
      if (!gl) {
        throw new Error("WebGL2 is required for the pure-ASCII celestial renderer");
      }
      this.canvas = canvas;
      this.presentation = new ScenePresentation(canvas, gl);
      this.globe = new GlobePass(
        gl,
        () => {
          if (!this.disposed) onReady?.();
        },
        mapUrls
      );
      this.syncSize();
    }
    get ready() {
      return !this.disposed && this.globe.ready;
    }
    get isPresenting() {
      return !this.disposed && this.presentation.active;
    }
    setHoveredBody(target) {
      this.hoveredBody = target;
    }
    present(output, snapshot, reduced, light, onDone) {
      this.presentation.update(
        output,
        reduced || !this.ready || this.backingReleased,
        (progress) => {
          if (this.disposed || this.backingReleased || !this.globe.ready) return;
          this.globe.render(
            snapshot,
            this.cssWidth,
            this.cssHeight,
            this.dpr,
            light,
            1,
            this.hoveredBody,
            progress
          );
        },
        onDone
      );
    }
    /** 仅在挂载、ResizeObserver 回调或从隐藏态唤醒时同步尺寸，热循环零 DOM 回流 */
    syncSize(explicitWidth, explicitHeight) {
      if (this.disposed) return false;
      let rawW = explicitWidth;
      let rawH = explicitHeight;
      if (rawW === void 0 || rawH === void 0) {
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
      const changed = this.backingReleased || this.cssWidth !== width || this.cssHeight !== height || this.canvas.width !== backingW || this.canvas.height !== backingH || this.dpr !== dpr;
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
    /** 隐藏进入活跃对话后立即收缩 WebGL 后台缓冲至 1×1，彻底释放 Swapchain 显存 */
    releaseBackingStore() {
      if (this.disposed || this.backingReleased) return;
      this.backingReleased = true;
      this.canvas.width = 1;
      this.canvas.height = 1;
    }
    clear() {
      if (this.disposed) return;
      this.globe.clear();
    }
    render(snapshot, options) {
      if (this.disposed || !this.globe.ready) return;
      const start = performance.now();
      if (this.backingReleased || this.cssWidth < 1 || this.cssHeight < 1) {
        if (!this.syncSize()) return;
      }
      const masterAlpha = Math.max(0, Math.min(1, options.stateOpacityFactor));
      if (masterAlpha <= 2e-3) {
        this.globe.clear();
        this.recordPerf(performance.now() - start);
        return;
      }
      const isLight = relativeLuminance(parseHexRgb(options.bgHex)) > 0.42;
      this.globe.render(
        snapshot,
        this.cssWidth,
        this.cssHeight,
        this.dpr,
        isLight,
        masterAlpha,
        this.hoveredBody,
        0
      );
      this.recordPerf(performance.now() - start);
    }
    recordPerf(elapsedMs) {
      this.drawCount += 1;
      this.lastMs = elapsedMs;
      this.drawTimes.push(elapsedMs);
      if (this.drawTimes.length > PERF_WINDOW) {
        this.drawTimes.shift();
      }
    }
    getStats() {
      const sorted = this.drawTimes.slice().sort((a, b) => a - b);
      const medianMs = sorted.length > 0 ? sorted[Math.floor(sorted.length * 0.5)] : 0;
      const p95Ms = sorted.length > 0 ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : 0;
      return {
        drawCount: this.drawCount,
        lastMs: this.lastMs,
        medianMs,
        p95Ms,
        glyphsDrawn: 0,
        dpr: this.dpr
      };
    }
    dispose() {
      this.disposed = true;
      this.presentation.dispose();
      this.globe.dispose();
      this.drawTimes = [];
    }
  }
  function hidden(token, matchedRule, reason) {
    return {
      directive: "stop-hidden",
      visible: false,
      shouldAnimate: false,
      opacityFactor: 0,
      speedFactor: 0,
      matchedRule,
      token,
      reason
    };
  }
  function evaluateMachine(input, token) {
    if (!input.enabled) return hidden(token, 1, "disabled");
    if (!input.mounted) return hidden(token, 1, "unmounted");
    if (!input.pageVisible) return hidden(token, 1, "page-hidden");
    if (!input.sessionConfirmed) return hidden(token, 1, "session-unconfirmed");
    const state = input.businessState;
    if (state === "streaming" || state === "reading") return hidden(token, 2, state);
    const composing = state === "composing";
    const visible = { visible: true, token, opacityFactor: composing ? 0.35 : 1 };
    if (input.reducedMotion) {
      return {
        ...visible,
        directive: "static-first",
        shouldAnimate: false,
        speedFactor: 0,
        matchedRule: 3,
        reason: "reduced-motion"
      };
    }
    return {
      ...visible,
      directive: composing ? "play-slow" : "play-normal",
      shouldAnimate: true,
      speedFactor: composing ? 0.5 : 1,
      matchedRule: composing ? 4 : 5,
      reason: state
    };
  }
  class ZeroStateMachine {
    listeners = /* @__PURE__ */ new Set();
    timer;
    delay;
    pending = null;
    token = 0;
    disposed = false;
    input;
    output = hidden(0, 1, "unmounted");
    constructor(options = {}) {
      this.delay = options.resumeDelayMs ?? 120;
      this.timer = options.timer ?? {
        setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
        clearTimeout: (id) => globalThis.clearTimeout(id)
      };
    }
    subscribe(listener) {
      if (!this.disposed) this.listeners.add(listener);
      if (this.input) listener(this.getSnapshot());
      return () => this.listeners.delete(listener);
    }
    getSnapshot() {
      return { ...this.output };
    }
    update(input) {
      if (this.disposed) return this.getSnapshot();
      const initial = !this.input;
      const switched = this.input && input.sessionKey !== this.input.sessionKey;
      this.input = { ...input };
      this.cancelPending();
      if (initial || switched) this.token++;
      const next = evaluateMachine(input, this.token);
      if (!next.visible || initial || !switched && this.output.visible) {
        this.publish(next);
      } else {
        const token = this.token;
        const id = this.timer.setTimeout(() => {
          if (this.disposed || token !== this.token || this.pending !== id || !this.input) return;
          this.pending = null;
          this.publish(evaluateMachine(this.input, token));
        }, this.delay);
        this.pending = id;
        if (switched) this.publish(hidden(token, 1, "session-switch"));
      }
      return this.getSnapshot();
    }
    dispose() {
      if (this.disposed) return;
      this.disposed = true;
      this.cancelPending();
      this.publish(hidden(++this.token, 1, "unmounted"));
      this.listeners.clear();
      this.input = void 0;
    }
    cancelPending() {
      if (this.pending !== null) this.timer.clearTimeout(this.pending);
      this.pending = null;
    }
    publish(output) {
      this.output = output;
      for (const listener of this.listeners) listener(this.getSnapshot());
    }
  }
  const PACKAGE_NAME = "dsh-asciify";
  const LOCALE_NS = "dshAsciify";
  const PREF_KEY = "dsh-asciify.enabled";
  const PATROL_KEY = "dsh-asciify.patrol-phase";
  const STYLE_ID = "dsh-asciify-style";
  function readPatrolPhase() {
    try {
      const raw = window.sessionStorage.getItem(PATROL_KEY);
      if (raw === null) return void 0;
      const v = Number(raw);
      return Number.isFinite(v) ? v : void 0;
    } catch {
      return void 0;
    }
  }
  function writePatrolPhase(phase) {
    try {
      window.sessionStorage.setItem(PATROL_KEY, phase.toFixed(5));
    } catch {
    }
  }
  const DSH_MAP_URLS = [
    "/dsh-asciify/assets/land_ocean_ice_2048.jpg",
    "/dsh-asciify/assets/cloud_combined_2048.jpg",
    "/dsh-asciify/assets/lroc_color_2k.jpg"
  ];
  const PLUGIN_CSS = `
[data-conversation-region="chat"][data-dsh-asciify] canvas[data-home-whale] {
  display: none !important;
  visibility: hidden !important;
}
.dsh-asciify-layer {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
  z-index: 0;
  contain: strict;
}
.dsh-asciify-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
  pointer-events: none;
  opacity: 0;
  will-change: transform, opacity;
}
.dsh-asciify-settings {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 13px;
}
`;
  const h = React2.createElement;
  function readEnabled() {
    try {
      return window.localStorage.getItem(PREF_KEY) !== "0";
    } catch {
      return true;
    }
  }
  function writeEnabled(next) {
    try {
      window.localStorage.setItem(PREF_KEY, next ? "1" : "0");
    } catch {
    }
  }
  function isDarkTheme() {
    const body = document.body;
    const root = document.documentElement;
    if (body?.hasAttribute("data-ds-dark-theme") || root?.hasAttribute("data-ds-dark-theme")) {
      return true;
    }
    const attr = body?.getAttribute("data-theme") || root?.getAttribute("data-theme");
    if (attr === "dark") return true;
    if (attr === "light") return false;
    return Boolean(window.matchMedia?.("(prefers-color-scheme: dark)").matches);
  }
  class AsciifyHostController {
    host = null;
    layer = null;
    canvas = null;
    renderer = null;
    resizeObserver = null;
    themeObserver = null;
    reducedMq = null;
    camera = new CelestialCamera("earth-ambient", readPatrolPhase());
    machine = new ZeroStateMachine({ resumeDelayMs: 120 });
    enabled = readEnabled();
    sessionKey = "default";
    heroVisible = false;
    composing = false;
    rafId = null;
    lastTs = 0;
    lastDrawTs = 0;
    patrolSaveCounter = 0;
    latestOutput = null;
    disposed = false;
    constructor() {
      this.reducedMq = window.matchMedia?.("(prefers-reduced-motion: reduce)") ?? null;
      this.machine.subscribe((out) => this.applyMachineOutput(out));
      document.addEventListener("visibilitychange", this.onEnvChange);
      this.reducedMq?.addEventListener("change", this.onEnvChange);
      this.themeObserver = new MutationObserver(() => {
        if (this.latestOutput?.visible) this.renderSingleFrame();
      });
      this.themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-ds-dark-theme", "data-theme", "class"]
      });
      if (document.body) {
        this.themeObserver.observe(document.body, {
          attributes: true,
          attributeFilter: ["data-ds-dark-theme", "data-theme", "class"]
        });
      }
    }
    onEnvChange = () => {
      this.syncMachine();
    };
    onPointerMove = (e) => {
      if (!this.host || !this.heroVisible || !this.enabled || !this.latestOutput?.visible) return;
      const rect = this.host.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      this.camera.setPointer(x / Math.max(1, rect.width) * 2 - 1, y / Math.max(1, rect.height) * 2 - 1);
      const snap = this.camera.getSnapshot();
      if (this.renderer) {
        if (snap.targetView === "orbit" && !snap.isSettling) {
          this.renderer.setHoveredBody(hitTestCelestial(snap, rect.width, rect.height, x, y));
        } else {
          this.renderer.setHoveredBody("space");
        }
      }
    };
    onFocusIn = (e) => {
      const target = e.target;
      if (target?.closest('[data-conversation-region="composer"], textarea, [contenteditable="true"]')) {
        if (!this.composing) {
          this.composing = true;
          this.syncMachine();
        }
      }
    };
    onFocusOut = (e) => {
      if (!this.composing) return;
      const next = e.relatedTarget;
      if (!next?.closest('[data-conversation-region="composer"], textarea, [contenteditable="true"]')) {
        this.composing = false;
        this.syncMachine();
      }
    };
    onHostClick = (e) => {
      if (!this.host || !this.latestOutput?.visible) return;
      if (e.button !== 0 || e.defaultPrevented) return;
      const sel = window.getSelection?.()?.toString().trim();
      if (sel) return;
      const target = e.target;
      if (target?.closest(
        'button, a, input, textarea, select, label, [role="button"], [role="textbox"], [role="combobox"], [role="option"], [role="menuitem"], [contenteditable="true"], form'
      )) {
        return;
      }
      const rect = this.host.getBoundingClientRect();
      const prev = this.camera.getView();
      const next = this.camera.handleClick(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height);
      if (next !== prev) {
        writePatrolPhase(this.camera.getPatrolPhase());
        if (this.latestOutput.directive === "static-first") {
          this.camera.snap();
          this.renderSingleFrame();
        }
      }
    };
    setEnabled(next) {
      this.enabled = next;
      writeEnabled(next);
      this.syncMachine();
    }
    isEnabled() {
      return this.enabled;
    }
    resetView() {
      this.camera.setView("earth-ambient");
      if (this.latestOutput?.directive === "static-first") {
        this.camera.snap();
        this.renderSingleFrame();
      }
    }
    show(host, sessionKey) {
      if (this.disposed) return;
      if (this.host !== host) {
        this.unmountCanvas();
        this.mountCanvas(host);
      }
      this.sessionKey = host.dataset.conversationSession || sessionKey || "empty";
      this.heroVisible = true;
      this.syncMachine();
    }
    hide(host) {
      if (this.host !== host) return;
      this.heroVisible = false;
      this.syncMachine();
    }
    mountCanvas(host) {
      this.host = host;
      const computed = window.getComputedStyle(host);
      if (computed.position === "static") {
        host.style.position = "relative";
      }
      const layer = document.createElement("div");
      layer.className = "dsh-asciify-layer";
      layer.setAttribute("aria-hidden", "true");
      const canvas = document.createElement("canvas");
      canvas.className = "dsh-asciify-canvas";
      layer.appendChild(canvas);
      host.prepend(layer);
      this.layer = layer;
      this.canvas = canvas;
      try {
        this.renderer = new CelestialRenderer(
          canvas,
          () => {
            host.toggleAttribute("data-dsh-asciify", Boolean(this.latestOutput?.visible));
            this.renderSingleFrame();
            if (this.latestOutput?.shouldAnimate) this.startLoop();
          },
          DSH_MAP_URLS
        );
      } catch (err) {
        console.warn("[dsh-asciify] WebGL2 init failed:", err);
        this.unmountCanvas();
        return;
      }
      this.resizeObserver = new ResizeObserver((entries) => {
        if (!this.latestOutput?.visible || host.dataset.contentPhase === "active") return;
        const box = entries[0]?.contentRect;
        if (this.renderer?.syncSize(box?.width, box?.height)) {
          this.renderSingleFrame();
        }
      });
      this.resizeObserver.observe(canvas);
      host.addEventListener("pointermove", this.onPointerMove, { passive: true });
      host.addEventListener("click", this.onHostClick);
      host.addEventListener("focusin", this.onFocusIn);
      host.addEventListener("focusout", this.onFocusOut);
    }
    unmountCanvas() {
      this.stopLoop();
      if (this.host) {
        this.host.removeAttribute("data-dsh-asciify");
        this.host.removeEventListener("pointermove", this.onPointerMove);
        this.host.removeEventListener("click", this.onHostClick);
        this.host.removeEventListener("focusin", this.onFocusIn);
        this.host.removeEventListener("focusout", this.onFocusOut);
      }
      this.composing = false;
      this.resizeObserver?.disconnect();
      this.resizeObserver = null;
      this.renderer?.dispose();
      this.renderer = null;
      this.layer?.remove();
      this.layer = null;
      this.canvas = null;
      this.host = null;
    }
    syncMachine() {
      const session = this.host?.dataset.conversationSession;
      this.machine.update({
        enabled: this.enabled,
        mounted: Boolean(this.host?.isConnected),
        pageVisible: document.visibilityState === "visible",
        sessionConfirmed: !session || session === this.sessionKey,
        sessionKey: this.sessionKey,
        reducedMotion: Boolean(this.reducedMq?.matches),
        businessState: this.heroVisible ? this.composing ? "composing" : "idle-zero" : "reading"
      });
    }
    applyMachineOutput(output) {
      this.latestOutput = output;
      if (!this.canvas || !this.layer) return;
      if (!output.shouldAnimate) this.stopLoop();
      if (output.visible) {
        if (this.layer.style.display === "none") {
          this.layer.style.display = "";
        }
        this.canvas.style.willChange = "transform, opacity";
        this.renderer?.syncSize();
      }
      const keepWhaleHidden = () => Boolean(this.renderer && (this.latestOutput?.visible || this.renderer.isPresenting));
      const syncLayerRest = () => {
        const active = keepWhaleHidden();
        this.host?.toggleAttribute("data-dsh-asciify", active);
        if (!active && this.layer && this.canvas) {
          this.layer.style.display = "none";
          this.canvas.style.willChange = "auto";
          this.renderer?.releaseBackingStore();
        }
      };
      if (output.visible && this.renderer) {
        this.host?.setAttribute("data-dsh-asciify", "");
      }
      this.renderer?.present(
        output,
        this.camera.getSnapshot(),
        Boolean(this.reducedMq?.matches),
        !isDarkTheme(),
        syncLayerRest
      );
      syncLayerRest();
      if (!output.visible) return;
      if (output.directive === "static-first") {
        this.camera.snap();
        this.renderSingleFrame();
        return;
      }
      this.startLoop();
    }
    renderSingleFrame() {
      if (!this.renderer?.ready || !this.latestOutput?.visible) return;
      this.renderer.render(this.camera.getSnapshot(), {
        bgHex: isDarkTheme() ? "#080808" : "#f4f4f4",
        quietStrength: 1,
        activeStrength: 1,
        stateOpacityFactor: 1,
        reducedMotion: this.latestOutput.directive === "static-first",
        showOrbitGuide: false
      });
    }
    tick = (now) => {
      this.rafId = null;
      if (!this.latestOutput?.shouldAnimate || !this.latestOutput.visible || !this.renderer?.ready) {
        return;
      }
      if (this.composing && !this.camera.getSnapshot().isSettling && now - this.lastDrawTs < 32) {
        this.rafId = window.requestAnimationFrame(this.tick);
        return;
      }
      if (this.lastTs === 0) this.lastTs = now;
      const dt = Math.min(0.05, Math.max(0, (now - this.lastTs) / 1e3));
      this.lastTs = now;
      this.lastDrawTs = now;
      const snap = this.camera.step(dt * this.latestOutput.speedFactor);
      if (snap.targetView === "orbit" && ++this.patrolSaveCounter >= 30) {
        this.patrolSaveCounter = 0;
        writePatrolPhase(snap.patrolPhase);
      }
      this.renderer.render(snap, {
        bgHex: isDarkTheme() ? "#080808" : "#f4f4f4",
        quietStrength: 1,
        activeStrength: 1,
        stateOpacityFactor: 1,
        reducedMotion: false,
        showOrbitGuide: false
      });
      this.rafId = window.requestAnimationFrame(this.tick);
    };
    startLoop() {
      if (this.rafId !== null || !this.renderer?.ready) return;
      this.lastTs = 0;
      this.lastDrawTs = 0;
      this.rafId = window.requestAnimationFrame(this.tick);
    }
    stopLoop() {
      if (this.rafId !== null) {
        window.cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      this.lastTs = 0;
    }
    dispose() {
      this.disposed = true;
      document.removeEventListener("visibilitychange", this.onEnvChange);
      this.reducedMq?.removeEventListener("change", this.onEnvChange);
      this.themeObserver?.disconnect();
      this.themeObserver = null;
      this.unmountCanvas();
      this.machine.dispose();
    }
  }
  const inject = ["slots", "locale"];
  function apply(cordis) {
    const controller = new AsciifyHostController();
    const listeners = /* @__PURE__ */ new Set();
    const notify = () => listeners.forEach((fn) => fn());
    if (cordis.locale?.register) {
      cordis.effect(
        () => cordis.locale.register(LOCALE_NS, {
          zh: {
            enabled: "启用地球/月球 ASCII 空态",
            reset: "重置视角"
          },
          en: {
            enabled: "Enable ASCII Earth/Moon zero-state",
            reset: "Reset view"
          }
        })
      );
    }
    cordis.effect(() => {
      let styleEl = document.getElementById(STYLE_ID);
      if (!styleEl) {
        styleEl = document.createElement("style");
        styleEl.id = STYLE_ID;
        styleEl.dataset.plugin = PACKAGE_NAME;
        styleEl.textContent = PLUGIN_CSS;
        document.head.appendChild(styleEl);
      }
      return () => {
        styleEl?.remove();
        controller.dispose();
      };
    });
    function HeroProbe({ sessionId }) {
      const ref = React2.useRef(null);
      React2.useEffect(() => {
        const el = ref.current;
        const host = el?.closest('[data-conversation-region="chat"]');
        if (!host) return void 0;
        controller.show(host, sessionId || "empty");
        return () => controller.hide(host);
      }, [sessionId]);
      return h("span", { ref, hidden: true, "aria-hidden": "true" });
    }
    function AsciifySettings({ t }) {
      const enabled = React2.useSyncExternalStore(
        (cb) => {
          listeners.add(cb);
          return () => listeners.delete(cb);
        },
        () => controller.isEnabled()
      );
      const label = (k, fallback) => typeof t === "function" ? t(k) : fallback;
      return h(
        "div",
        { className: "dsh-asciify-settings" },
        h(
          "label",
          { style: { display: "inline-flex", alignItems: "center", gap: "8px", cursor: "pointer" } },
          h("input", {
            type: "checkbox",
            checked: enabled,
            onChange: (e) => {
              controller.setEnabled(e.currentTarget.checked);
              notify();
            }
          }),
          label("enabled", "启用地球/月球 ASCII 空态")
        ),
        h(
          "button",
          {
            type: "button",
            onClick: () => controller.resetView(),
            style: { padding: "4px 10px", cursor: "pointer" }
          },
          label("reset", "重置视角")
        )
      );
    }
    cordis.effect(
      () => cordis.slots.inject(
        "conversation.hero.options",
        () => cordis.slots.register(
          { name: "conversation.hero.options", id: "dsh-asciify-hero", order: 900 },
          HeroProbe
        )
      )
    );
    cordis.effect(
      () => cordis.slots.inject(
        "plugins.bundle.config",
        () => cordis.slots.register(
          { name: "plugins.bundle.config", key: PACKAGE_NAME, locale: LOCALE_NS },
          AsciifySettings
        )
      )
    );
  }
  exports.apply = apply;
  exports.inject = inject;
  Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
  return exports;
})({}, React);

      return DshAsciifyClient;
    })(React);
    return {
      inject: mod.inject || ['slots', 'locale'],
      apply: mod.apply,
    };
  },
});
