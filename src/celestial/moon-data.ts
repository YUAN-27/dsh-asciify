import type { MoonBiome, SurfaceSample } from './types.ts';

const RAD = Math.PI / 180;
const W = 720, H = 360;
const latitude = (row: number) => ((row + 0.5) / 2 - 90) * RAD;
const plane = () => new Float32Array(W * H);
const unit = (n: number) => Math.min(1, Math.max(0, n));

// 东经、北纬、东西与南北半轴（度）。轮廓按字符网格的显示尺度简化。
const maria = [
  [-54, 18, 17, 28], [-45, 6, 16, 18], [-34, 15, 13, 19], [-29, -9, 13, 9], // 风暴洋
  [-16, 33, 19.5, 18.5], [18, 28, 11.5, 12], [31, 8, 14.5, 11.5], [22, 11, 8, 8], // 雨海、澄海、静海
  [59, 17, 8, 7], [51, -8, 12, 15], [35, -15, 7, 7], // 危海、丰富海、酒海
  [-39, -24, 7.5, 7], [-17, -21, 11, 10], [-3, 56, 22, 5],
  [147, 27, 9, 7], [-93, -19, 13, 12], [-168, -55, 26, 21],
];

// 东经、北纬、视觉半径。前三个为带射纹的第谷和哥白尼，另含背面和高纬撞击坑。
const craters = [
  [-11, -43, 5], [-20, 10, 4.5], [-38, 8, 2.2], // 第谷、哥白尼、开普勒
  [-9, 52, 3.6], [-47, 24, 2.6],
  [-2, -9, 5.8], [11, -42, 4], [-14, -58, 6.4], [26, -22, 3.7],
  [16, -9, 2.8], [61, -26, 5.4], [-68, -18, 3.4], [47, 47, 4],
  [81, 4, 5.2], [102, -6, 4.1], [128, -21, 7], [163, 5, 8],
  [176, 42, 5], [-171, -12, 4], [-151, 23, 6.8], [-118, 5, 5.2],
  [-135, -35, 7], [-99, -48, 4], [105, 44, 6.5], [153, -57, 5],
  // 月面西缘、南部高地与背面的大型环形盆地及次级坑
  [-93, -19, 12.8], [-147, -15, 10.4], [132, 40, 9.2], [-113, 61, 7.5],
  [-59, -9, 2.5], [-32, -46, 4.3], [-19, -35, 2.8], [-30, -31, 2.2],
  [-4, -24, 3.2], [18, -3, 1.7], [24, -12, 3.1], [40, -40, 3.5],
  [48, 8, 1.8], [6, 48, 2.1], [34, 42, 3.1], [77, -54, 5.5],
];

// 球面局部东、北切向坐标。只扫描可能相交的纬带，背向半球不参与投影。
function stamp(lon: number, lat: number, range: number, write: (i: number, x: number, y: number) => void) {
  const sin = Math.sin(lat * RAD), cos = Math.cos(lat * RAD);
  const minDot = Math.cos(range * RAD);
  const start = Math.max(0, Math.floor((lat - range + 90) * 2));
  const end = Math.min(H - 1, Math.ceil((lat + range + 90) * 2));
  // 逐行求球冠覆盖的经度区间，避免小型撞击坑遍历整条纬圈。
  for (let row = start; row <= end; row++) {
    const z = sinLat[row], r = cosLat[row];
    const limit = (minDot - z * sin) / (r * cos);
    if (limit > 1) continue;
    const half = Math.acos(Math.max(-1, limit)) * 2 / RAD;
    const center = (lon + 180) * 2;
    for (let col = Math.ceil(center - half); col <= center + half; col++) {
      const dx = (col - center) * RAD / 2;
      const i = row * W + (col + W) % W;
      write(i, r * Math.sin(dx) / RAD, (z * cos - r * Math.cos(dx) * sin) / RAD);
    }
  }
}

const sinLat = Float64Array.from({ length: H }, (_, y) => Math.sin(latitude(y)));
const cosLat = Float64Array.from({ length: H }, (_, y) => Math.cos(latitude(y)));

function bake() {
  const sea = plane(), floor = plane(), rim = plane(), peak = plane(), rays = plane(), range = plane();
  for (const [lon, lat, w, h] of maria) {
    stamp(lon, lat, Math.max(w, h) * 1.25, (i, x, y) => {
      const d2 = (x / w) ** 2 + (y / h) ** 2;
      const warp = 0.1 * Math.sin(x * 0.65) * Math.cos(y * 0.8) + 0.04 * Math.cos(x * 1.7 - y);
      const depth = unit((1.07 - d2 + warp) * 3.6) * (1 - 0.25 * d2);
      sea[i] = Math.max(sea[i], depth);
    });
  }
  // 沿雨海东南缘的弧形山系，南北两端逐渐消隐。
  stamp(-16, 33, 25, (i, x, y) => {
    const angle = Math.atan2(y, x);
    const apennines = unit(1 - ((angle + 0.63) / 0.88) ** 2);
    const caucasus = unit(1 - ((angle - 0.39) / 0.48) ** 2);
    const offset = Math.sqrt(x * x + y * y) - 19 + Math.sin(angle * 11) * 0.65;
    const spur = offset - 1.6 + 0.5 * Math.sin(23 * angle);
    range[i] = Math.max(apennines, caucasus) * Math.max(
      Math.exp(-offset * offset / 2.8), 0.58 * Math.exp(-spur * spur / 1.2),
    );
  });
  craters.forEach(([lon, lat, radius], n) => {
    const young = n < 3;
    stamp(lon, lat, young ? radius * 11 : radius * 1.6, (i, x, y) => {
      const r = Math.sqrt(x * x + y * y) / radius;
      if (r < 1.55) {
        const offset = (r - 1) / Math.max(0.13, 0.62 / radius);
        const innerRing = radius > 9 ? 0.67 * Math.exp(-((r - 0.61) ** 2) / 0.004) : 0;
        rim[i] = Math.max(rim[i], innerRing, Math.exp(-offset * offset));
        floor[i] = Math.max(floor[i], unit((0.98 - r) * 3.6));
        if (radius >= 2.1 && radius < 9 && n !== 3) peak[i] = Math.max(peak[i], Math.exp(-25 * r * r));
      }
      if (young && r > 1.12) {
        const a = Math.atan2(y, x);
        const spokes = Math.cos([13, 9, 7][n] * a + 1.6 * Math.sin(5 * a) + 0.09 * r);
        const fade = unit((9.2 - r) / 7.8) * unit((r - 1.12) * 2);
        rays[i] = Math.max(rays[i], unit((spokes - 0.74) / 0.26) * fade);
      }
    });
  });
  return { sea, floor, rim, peak, rays, range };
}

let atlas: ReturnType<typeof bake> | undefined;

export function sampleMoon(lat: number, lon: number): SurfaceSample {
  const map = atlas ??= bake();
  const degrees = (lon / RAD + 180) * 2;
  const x = degrees - W * Math.floor(degrees / W);
  const y = Math.max(0, Math.min(H - 1, (lat / RAD + 90) * 2 - 0.5));
  const col = Math.floor(x), row = Math.min(H - 2, Math.floor(y));
  const i = row * W + col, j = col === W - 1 ? row * W : i + 1;
  const tx = x - col, ty = y - row;
  function read(field: Float32Array) {
    const a = field[i] * (1 - tx) + field[j] * tx;
    const b = field[i + W] * (1 - tx) + field[j + W] * tx;
    return a + (b - a) * ty;
  }

  const sea = read(map.sea), rim = read(map.rim), floor = read(map.floor);
  const peak = read(map.peak), range = read(map.range), rays = read(map.rays);
  const grain = Math.cos(lat) * (0.52 * Math.sin(83 * lon - 57 * lat)
    + 0.31 * Math.cos(141 * lon + 93 * lat) + 0.17 * Math.sin(219 * lon - 189 * lat));
  const base = 0.26 - 1.1 * sea + 0.82 * range + (0.12 - 0.07 * sea) * grain;
  const bowl = base + (-0.63 - 0.17 * sea - base) * floor + 0.98 * peak;
  const elevation = Math.max(-1, Math.min(1, bowl + (0.95 - bowl) * rim));
  const edge = unit(Math.max(rim, range, 0.6 * peak));
  const ridge = unit(Math.max(range, 0.76 * rim, peak, 0.12 + grain * 0.11));
  const biome: MoonBiome = rim > 0.48 && elevation > 0 ? 'crater-rim'
    : peak > 0.53 ? 'ridge' : floor > 0.38 ? 'crater-floor'
    : range > 0.42 ? 'ridge' : rays > (sea < 0.65 ? 0.29 : 0.58) ? 'ray'
    : sea > 0.82 ? 'maria' : sea > 0.36 ? 'basin' : 'highland';
  return { elevation, isLand: elevation >= 0, edge, ridge, glint: rays, cloud: 0, biome };
}
