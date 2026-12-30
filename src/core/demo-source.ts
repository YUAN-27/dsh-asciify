import { PIPELINE_VERSION } from './types.ts';
import type { RawFrameSet } from './types.ts';

export type DemoPresetId = 'whale' | 'jellyfish' | 'globe';

export interface DemoPresetInfo {
  id: DemoPresetId;
  label: string;
  subtitle: string;
}

export const DEMO_PRESETS: readonly DemoPresetInfo[] = [
  { id: 'whale', label: '深海鲸影', subtitle: '低对比度点阵游动 · 4s 循环' },
  { id: 'jellyfish', label: '浮游水母', subtitle: '柔光伞盖与触须摆动 · 4s 循环' },
  { id: 'globe', label: '点阵星体', subtitle: '自转经纬点阵球体 · 4s 循环' },
];

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function encodeLuma(norm: number, bgFloor = 0): number {
  if (norm <= 0.004) return bgFloor;
  return Math.max(1, Math.min(255, Math.round(norm * 254) + 1));
}

function buildWhaleDemo(): RawFrameSet {
  const width = 160;
  const height = 90;
  const fps = 15;
  const frameCount = 60;
  const lumaFrames: Uint8Array[] = [];
  const alphaFrames: Uint8Array[] = [];

  // 预生成少量微弱浮游粒子
  const particles = Array.from({ length: 18 }, (_, i) => ({
    x: ((i * 53 + 17) % 100) / 100,
    y: ((i * 37 + 29) % 100) / 100,
    speed: 0.4 + (i % 4) * 0.2,
    brightness: 0.2 + (i % 3) * 0.12,
  }));

  for (let f = 0; f < frameCount; f++) {
    const phase = (f / frameCount) * Math.PI * 2;
    const luma = new Uint8Array(width * height);
    const alpha = new Uint8Array(width * height);

    const cx = width * (0.48 + Math.sin(phase) * 0.035);
    const cy = height * (0.49 + Math.sin(phase * 1.0 - 0.6) * 0.045);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        // 局部坐标（鲸头朝右）
        const dx = (x - cx) / 52;
        const tailWave = Math.pow(Math.max(0, -dx), 1.65) * 0.24 * Math.sin(phase - dx * 2.1);
        const dy = (y - cy) / 28 - tailWave;

        let val = 0;
        let a = 0;

        // 躯干：头宽尾细的流线形包络
        if (dx > -1.05 && dx < 0.88) {
          const t = (dx + 1.05) / 1.93; // 0 尾 -> 1 头
          const halfH = Math.pow(Math.sin(Math.pow(t, 0.72) * Math.PI), 0.78) * 0.68 * (0.28 + 0.72 * t);
          const dorsalOffset = -0.05 * Math.sin(t * Math.PI * 1.2);
          const bodyDist = Math.abs(dy - dorsalOffset) / Math.max(0.04, halfH);

          if (bodyDist < 1.05) {
            const shell = 1 - smoothstep(0.65, 1.05, bodyDist);
            // 顶部受光，腹部略暗并带轻微纹路
            const topLight = clamp01(0.62 - (dy - dorsalOffset) * 0.85);
            const bellyStripe = dy > 0.08 && t > 0.48 ? Math.sin(dy * 24) * 0.06 : 0;
            val = Math.max(val, (0.26 + 0.68 * topLight + bellyStripe) * shell);
            a = Math.max(a, shell);
          }
        }

        // 尾鳍
        const tx = dx + 1.0;
        if (tx > -0.34 && tx < 0.14) {
          const span = Math.abs(dy);
          const flukeH = (0.12 + Math.max(0, -tx) * 1.45) * Math.sin(clamp01((tx + 0.34) / 0.48) * Math.PI);
          const notch = Math.max(0, 0.14 - span) * (tx < -0.1 ? 1.2 : 0);
          if (span < flukeH && notch < 0.06) {
            const edge = 1 - smoothstep(flukeH * 0.6, flukeH, span);
            val = Math.max(val, 0.56 * edge);
            a = Math.max(a, edge);
          }
        }

        // 胸鳍
        const fx = dx - 0.16;
        const fy = dy - 0.34 - Math.sin(phase - 0.9) * 0.07;
        const finRotX = fx * 0.82 + fy * 0.57;
        const finRotY = -fx * 0.57 + fy * 0.82;
        const finDist = (finRotX * finRotX) / 0.075 + (finRotY * finRotY) / 0.011;
        if (finDist < 1) {
          const finSoft = 1 - smoothstep(0.45, 1.0, finDist);
          val = Math.max(val, 0.48 * finSoft);
          a = Math.max(a, finSoft * 0.9);
        }

        // 轻微眼部高光点
        const eyeDist = Math.hypot((dx - 0.56) * 1.0, (dy + 0.05) * 1.5);
        if (eyeDist < 0.055) {
          val = Math.max(val, 0.95);
        }

        // 极弱环境暗底微噪（便于测试“黑底过滤”效果）
        const bgRipple = Math.max(0, Math.sin(x * 0.14 + phase) * Math.cos(y * 0.22 - phase * 0.5)) * 0.035;
        const finalVal = clamp01(Math.max(val, bgRipple));
        const finalAlpha = clamp01(Math.max(a, bgRipple > 0.012 ? 0.35 : 0));

        if (finalAlpha > 0.01 && finalVal > 0.006) {
          luma[idx] = encodeLuma(finalVal);
          alpha[idx] = Math.round(finalAlpha * 255);
        }
      }
    }

    // 漂浮气泡/浮游光点
    for (const p of particles) {
      const px = Math.round(((p.x - (f / frameCount) * 0.14 * p.speed + 1) % 1) * (width - 1));
      const py = Math.round(((p.y - Math.sin(phase + p.x * 6) * 0.025 + 1) % 1) * (height - 1));
      const idx = py * width + px;
      const bVal = encodeLuma(p.brightness * (0.7 + 0.3 * Math.sin(phase * 2 + p.x * 10)));
      if (bVal > luma[idx]) {
        luma[idx] = bVal;
        alpha[idx] = Math.max(alpha[idx], 170);
      }
    }

    lumaFrames.push(luma);
    alphaFrames.push(alpha);
  }

  const byteLength = lumaFrames.length * width * height * 2;
  return {
    id: `demo:whale:${width}x${height}@${fps}:v${PIPELINE_VERSION}`,
    pipelineVersion: PIPELINE_VERSION,
    name: 'demo-whale.procedural',
    mimeType: 'application/x-dsh-demo',
    width,
    height,
    fps,
    durationSec: frameCount / fps,
    frameCount,
    isStatic: false,
    hasAlpha: true,
    lumaFrames,
    alphaFrames,
    byteLength,
    createdAt: Date.now(),
  };
}

function buildJellyfishDemo(): RawFrameSet {
  const width = 160;
  const height = 90;
  const fps = 15;
  const frameCount = 60;
  const lumaFrames: Uint8Array[] = [];
  const alphaFrames: Uint8Array[] = [];

  for (let f = 0; f < frameCount; f++) {
    const phase = (f / frameCount) * Math.PI * 2;
    const pulse = Math.sin(phase);
    const luma = new Uint8Array(width * height);
    const alpha = new Uint8Array(width * height);

    const cx = width * 0.5;
    const cy = height * (0.37 - pulse * 0.045);
    const rx = 26 + pulse * 4.5;
    const ry = 18 - pulse * 2.8;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        let val = 0;
        let a = 0;

        // 伞盖
        const nx = (x - cx) / rx;
        const ny = (y - cy) / ry;
        if (ny <= 0.16) {
          const r = Math.hypot(nx, ny * 0.96);
          if (r < 1.04) {
            const rim = smoothstep(0.45, 0.92, r) * (1 - smoothstep(0.92, 1.04, r));
            const inner = (1 - smoothstep(0.0, 0.95, r)) * 0.42;
            const radial = 0.85 + 0.15 * Math.cos(Math.atan2(ny, nx) * 8);
            const lobe = ny > -0.1 ? Math.abs(Math.sin(nx * 9.5)) * 0.18 : 0;
            val = Math.max(val, (inner + rim * 0.92 + lobe) * radial);
            a = Math.max(a, 1 - smoothstep(0.9, 1.04, r));
          }
        }

        // 5 条柔摆触须
        if (y > cy + 1 && y < height - 4) {
          const ty = (y - cy) / 46;
          if (ty >= 0 && ty <= 1) {
            for (let t = -2; t <= 2; t++) {
              const baseOffset = t * (7.5 + pulse * 1.4);
              const sway = Math.sin(ty * 4.6 - phase * 1.0 + t * 0.9) * (2.5 + ty * 7.5);
              const tx = cx + baseOffset + sway;
              const dist = Math.abs(x - tx);
              const thickness = 1.4 - ty * 0.65;
              if (dist < thickness + 1.0) {
                const soft = (1 - smoothstep(0, thickness + 1.0, dist)) * (1 - ty * 0.72);
                const strength = t === 0 ? 0.72 : 0.48;
                val = Math.max(val, strength * soft);
                a = Math.max(a, soft * 0.9);
              }
            }
          }
        }

        if (a > 0.01 && val > 0.01) {
          luma[idx] = encodeLuma(clamp01(val));
          alpha[idx] = Math.round(clamp01(a) * 255);
        }
      }
    }

    lumaFrames.push(luma);
    alphaFrames.push(alpha);
  }

  return {
    id: `demo:jellyfish:${width}x${height}@${fps}:v${PIPELINE_VERSION}`,
    pipelineVersion: PIPELINE_VERSION,
    name: 'demo-jellyfish.procedural',
    mimeType: 'application/x-dsh-demo',
    width,
    height,
    fps,
    durationSec: frameCount / fps,
    frameCount,
    isStatic: false,
    hasAlpha: true,
    lumaFrames,
    alphaFrames,
    byteLength: lumaFrames.length * width * height * 2,
    createdAt: Date.now(),
  };
}

function buildGlobeDemo(): RawFrameSet {
  const width = 128;
  const height = 72;
  const fps = 15;
  const frameCount = 60;
  const lumaFrames: Uint8Array[] = [];

  const cx = width * 0.5;
  const cy = height * 0.5;
  const radius = Math.min(width, height) * 0.39;
  const tilt = 0.32;
  const cosTilt = Math.cos(tilt);
  const sinTilt = Math.sin(tilt);

  for (let f = 0; f < frameCount; f++) {
    const rot = (f / frameCount) * Math.PI * 2;
    const luma = new Uint8Array(width * height);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const dx = (x - cx) / radius;
        const dy = (y - cy) / radius;
        const d2 = dx * dx + dy * dy;
        if (d2 > 1.04) continue;

        if (d2 > 1) {
          const rim = (1 - (d2 - 1) / 0.04) * 0.25;
          luma[y * width + x] = encodeLuma(rim);
          continue;
        }

        const dz = Math.sqrt(Math.max(0, 1 - d2));
        // 倾角旋转
        const ry = dy * cosTilt - dz * sinTilt;
        const rz = dy * sinTilt + dz * cosTilt;
        const lat = Math.asin(clamp(-1, 1, ry));
        const lon = Math.atan2(dx, rz) + rot;

        // 经纬线网格 + 轻度漫反射光照
        const latLine = Math.pow(Math.abs(Math.cos(lat * 6)), 18);
        const lonLine = Math.pow(Math.abs(Math.cos(lon * 6)), 20);
        const grid = Math.max(latLine, lonLine);
        const light = clamp01(dx * -0.45 + dy * -0.35 + dz * 0.85);
        const fresnel = Math.pow(1 - dz, 2.2) * 0.45;
        const v = clamp01((0.12 + 0.55 * light) * (0.28 + 0.72 * grid) + fresnel);

        if (v > 0.025) {
          luma[y * width + x] = encodeLuma(v);
        }
      }
    }
    lumaFrames.push(luma);
  }

  return {
    id: `demo:globe:${width}x${height}@${fps}:v${PIPELINE_VERSION}`,
    pipelineVersion: PIPELINE_VERSION,
    name: 'demo-globe.procedural',
    mimeType: 'application/x-dsh-demo',
    width,
    height,
    fps,
    durationSec: frameCount / fps,
    frameCount,
    isStatic: false,
    hasAlpha: false,
    lumaFrames,
    byteLength: lumaFrames.length * width * height,
    createdAt: Date.now(),
  };
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clamp(min: number, max: number, v: number): number {
  return v < min ? min : v > max ? max : v;
}

export function createDemoRawFrameSet(id: DemoPresetId): RawFrameSet {
  switch (id) {
    case 'jellyfish':
      return buildJellyfishDemo();
    case 'globe':
      return buildGlobeDemo();
    case 'whale':
    default:
      return buildWhaleDemo();
  }
}
