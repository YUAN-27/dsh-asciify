import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleEarth } from '../src/celestial/earth-data.ts';
import { sampleMoon } from '../src/celestial/moon-data.ts';
import {
  CelestialCamera, computeCellEnvelope, hitTestCelestial, projectOrbit,
} from '../src/celestial/camera.ts';

const rad = Math.PI / 180;
const earth = (lat, lon) => sampleEarth(lat * rad, lon * rad);
const moon = (lat, lon) => sampleMoon(lat * rad, lon * rad);
const close = (a, b, epsilon = 1e-8) => assert.ok(Math.abs(a - b) < epsilon, `${a} != ${b}`);

test('Earth distinguishes continental interiors, islands, ice and ocean basins', () => {
  for (const [lat, lon] of [[0,-140], [32,-45], [-30,80]]) {
    const sample = earth(lat, lon);
    assert.equal(sample.biome, 'deep-ocean');
    assert.ok(!sample.isLand && sample.elevation < -0.5);
  }
  for (const [lat, lon] of [
    [22,18], [48,75], [40,-100], [-15,-58], [-25,135], [-75,0], [72,-42],
    [23,80], [16,103], [35.7,139.7], [51,-1], [-19,47], [-2,114], [-43,171],
  ]) {
    const sample = earth(lat, lon);
    assert.ok(sample.isLand && sample.elevation > 0, `expected land at ${lat},${lon}`);
  }
  assert.equal(earth(22, 18).biome, 'desert');
  assert.equal(earth(-75, 0).biome, 'ice');
  assert.equal(earth(72, -42).biome, 'ice');
});

test('half-degree coastlines separate inland seas, islands and the Panama isthmus', () => {
  for (const [lat, lon] of [[35,18], [20,38], [26,52], [43,35], [59,-85], [35.25,141], [9.5,-79.5]]) {
    const water = earth(lat, lon);
    assert.ok(!water.isLand && water.elevation <= 0, [lat, lon].join(','));
    assert.equal(water.glint, 0);
  }
  for (const [lat, lon] of [[35.25,140.5], [9,-79.5], [22,-80], [64,-19], [7.4,80.7], [14.5,121], [-7,110]]) {
    assert.equal(earth(lat, lon).isLand, true, [lat, lon].join(','));
  }
  const coast = earth(35.25, 140.75);
  assert.ok(coast.edge > 0.98 && coast.cloud < 0.2);
  assert.ok(earth(33, 88).elevation > 0.5);
  for (const [lat, lon] of [[35.7,139.7], [28.6,77.2], [51.5,0], [40.7,-74], [25,32.5]]) {
    assert.ok(earth(lat, lon).glint > 0.65);
  }
});

test('Earth coast, shelf, spreading ridge, mountains and weather are independent fields', () => {
  const coast = earth(5, 0), shelf = earth(3, 0), ocean = earth(0, 0);
  assert.equal(coast.biome, 'coast');
  assert.equal(shelf.biome, 'shelf');
  assert.ok(coast.edge > 0.65 && coast.elevation > shelf.elevation && shelf.elevation > ocean.elevation);
  assert.equal(earth(0, -29).biome, 'plate-edge');
  assert.ok(earth(0, -29).edge > 0.9);
  assert.ok(earth(28, 86).elevation > earth(23, 80).elevation + 0.4);
  for (const [lat, lon] of [[28,86], [-12,-75], [44,-110], [46,8], [8,38]]) {
    assert.ok(earth(lat, lon).ridge > 0.7);
  }
  assert.ok(earth(31, 121).glint > 0.6);
  assert.equal(ocean.glint, 0);
  const { cloud: a, ...surface } = sampleEarth(0, 0, 0);
  const { cloud: b, ...later } = sampleEarth(0, 0, 5);
  assert.notEqual(a, b);
  assert.deepEqual(surface, later);
});

test('Moon has recessed maria, central peaks, crater floors, luminous rims and rays', () => {
  for (const [lat, lon] of [[18,-54], [33,-16], [28,18], [8,31], [17,59], [-8,51], [-15,35], [-24,-39], [-21,-17]]) {
    const sea = moon(lat, lon);
    assert.equal(sea.biome, 'maria');
    assert.ok(sea.elevation < -0.45 && !sea.isLand);
  }
  for (const [lat, lon, radius] of [[-43,-11,5], [10,-20,4.5]]) {
    const floor = moon(lat + radius * 0.55, lon), rim = moon(lat + radius, lon);
    assert.equal(floor.biome, 'crater-floor');
    assert.ok(floor.elevation < 0 && moon(lat, lon).elevation > floor.elevation + 0.4);
    assert.equal(rim.biome, 'crater-rim');
    assert.ok(rim.elevation > 0.5 && rim.edge > 0.7);
    const rays = Array.from({ length: 360 }, (_, a) =>
      moon(lat + 25 * Math.sin(a * rad), lon + 25 * Math.cos(a * rad) / Math.cos(lat * rad)));
    assert.ok(rays.some(s => s.biome === 'ray' && s.glint > 0.35));
  }
  assert.equal(moon(25, 2).biome, 'ridge');
  assert.equal(moon(38, 8).biome, 'ridge');
});

test('half-degree lunar sampling preserves rim, floor and peak details', () => {
  assert.equal(moon(9.5, -38).biome, 'crater-floor');
  assert.equal(moon(10, -38).biome, 'crater-rim');
  assert.ok(moon(10.25, -38).edge > 0.95);
  close(moon(10, -38).edge, (moon(9.75, -38).edge + moon(10.25, -38).edge) / 2);
  for (const [lat, lon, radius] of [[52,-9,3.6], [-58,-14,6.4], [-19,-93,12.8]]) {
    assert.equal(moon(lat + radius, lon).biome, 'crater-rim');
    assert.ok(moon(lat + radius * 0.3, lon).elevation < 0);
  }
});

test('surface fields wrap across ±π, stay finite at poles and cover all biomes', () => {
  const fields = ['elevation', 'edge', 'ridge', 'glint', 'cloud'];
  for (const sample of [sampleEarth, sampleMoon]) {
    const biomes = new Set();
    for (let b = -90; b <= 90; b += 3) {
      const lat = b * rad;
      const left = sample(lat, -Math.PI + 1e-10), right = sample(lat, Math.PI - 1e-10);
      const point = sample(lat, 1.234), wrapped = sample(lat, 1.234 - 4 * Math.PI);
      assert.equal(point.biome, wrapped.biome);
      for (const field of fields) {
        close(left[field], right[field], 1e-6);
        close(point[field], wrapped[field]);
      }
      for (let a = -180; a < 180; a += 3) {
        const s = sample(lat, a * rad);
        biomes.add(s.biome);
        for (const field of fields) {
          assert.ok(s[field] >= (field === 'elevation' ? -1 : 0) && s[field] <= 1, field);
        }
        if (sample === sampleMoon) assert.equal(s.cloud, 0);
      }
    }
    assert.equal(biomes.size, sample === sampleEarth ? 9 : 7);
  }
});

test('damped spring flights glide with physical inertia to upper-right patrol, drift right-to-left and wrap seamlessly', () => {
  const camera = new CelestialCamera('earth-ambient');
  assert.equal(camera.getView(), 'earth-ambient');
  assert.equal(camera.step(4).elapsedSec, 0.05);
  camera.setPointer(2, -2);

  // 1. 首次点击通过二阶阻尼弹簧带惯性飞升至右上角轨道巡航
  camera.setView('orbit');
  let maxInertia = 0;
  let settled = camera.getSnapshot();
  for (let i = 1; i <= 150; i++) {
    const s = camera.step(0.02);
    maxInertia = Math.max(maxInertia, s.warpSpeed);
    assert.ok(s.zoom > 0.9 && s.zoom < 12.2);
    settled = s;
    if (!s.isSettling) break;
  }
  assert.ok(maxInertia > 0.35, 'spring transition should build noticeable physical velocity');
  assert.equal(settled.isSettling, false);
  assert.equal(settled.view, 'orbit');
  close(settled.zoom, 1, 1e-4);
  assert.equal(settled.warpSpeed, 0);

  // 刚抵达巡航态应位于右上角空域（避开中央原生鲸鱼与输入区）
  const arrived = projectOrbit(settled, 1280, 800);
  assert.ok(arrived.earth.x > 1280 * 0.58 && arrived.earth.x < 1280, `expected upper-right x, got ${arrived.earth.x}`);
  assert.ok(arrived.earth.y > 0 && arrived.earth.y < 800 * 0.36, `expected upper-sky y, got ${arrived.earth.y}`);

  // 2. 从右向左缓慢公转，记录位置并在放大回地表期间冻结位置
  let lastX = arrived.earth.x;
  for (let i = 0; i < 200; i++) {
    const s = camera.step(0.05);
    const p = projectOrbit(s, 1280, 800);
    assert.ok(p.earth.x < lastX, 'patrol should move right-to-left');
    lastX = p.earth.x;
  }
  const savedPhase = camera.getPatrolPhase();
  assert.ok(savedPhase > 0.35);

  // 巡航中途重新放大 -> 记住位置且不再漂移
  camera.setView('earth-ambient');
  for (let i = 0; i < 150; i++) {
    if (!camera.step(0.02).isSettling) break;
  }
  close(camera.getPatrolPhase(), savedPhase, 1e-9);
  assert.equal(camera.getSnapshot().view, 'earth-ambient');

  // 再次切回巡航 -> 从记住的位置无缝恢复
  camera.setView('orbit');
  for (let i = 0; i < 150; i++) {
    if (!camera.step(0.02).isSettling) break;
  }
  assert.ok(camera.getPatrolPhase() >= savedPhase);

  // 3. 柱面无缝衔接校验：x=0（最左）与 x=width（最右）高度严格一致，且跨越左右边缘时两半均可命中
  const leftEdge = { ...camera.getSnapshot(), patrolPhase: 0.9999, parallaxX: 0, parallaxY: 0 };
  const rightEdge = { ...camera.getSnapshot(), patrolPhase: 0.0001, parallaxX: 0, parallaxY: 0 };
  const pLeft = projectOrbit(leftEdge, 1280, 800);
  const pRight = projectOrbit(rightEdge, 1280, 800);
  close(pLeft.earth.x, 0.128, 0.5);
  close(pRight.earth.x, 1279.872, 0.5);
  close(pLeft.earth.y, pRight.earth.y, 1e-4);
  // 地球中心位于左边缘附近时：点最左侧露出的一半 & 点最右侧无缝衔接的一半，均命中地球
  assert.equal(hitTestCelestial(leftEdge, 1280, 800, 24, pLeft.earth.y), 'earth');
  assert.equal(hitTestCelestial(leftEdge, 1280, 800, 1280 - 24, pLeft.earth.y), 'earth');
  // 地球中心位于右边缘附近时：点最右侧露出的一半 & 点最左侧无缝衔接的一半，同样均命中地球
  assert.equal(hitTestCelestial(rightEdge, 1280, 800, 1280 - 24, pRight.earth.y), 'earth');
  assert.equal(hitTestCelestial(rightEdge, 1280, 800, 24, pRight.earth.y), 'earth');
  // 月球位于地球左侧跨出 x<0 边界时，右侧无缝衔接的月球同样可命中
  const moonWrapSnap = { ...leftEdge, moonOrbitAngle: Math.PI };
  const pMoonWrap = projectOrbit(moonWrapSnap, 1280, 800);
  assert.ok(pMoonWrap.moon.x < 0, 'moon should extend past left edge');
  assert.equal(hitTestCelestial(moonWrapSnap, 1280, 800, pMoonWrap.moon.x + 1280, pMoonWrap.moon.y), 'moon');
  assert.equal(camera.getSnapshot().parallaxX, 1);
  assert.equal(camera.getSnapshot().parallaxY, -1);
});

test('redirecting in flight preserves pose and physical inertia, snap cancels motion', () => {
  const camera = new CelestialCamera('orbit');
  camera.setView('moon-ambient');
  for (let i = 0; i < 8; i++) camera.step(0.03);
  const before = camera.getSnapshot();
  const beforeProj = projectOrbit(before, 800, 600);
  // 飞行途中点空白不改道，点到正在靠近的月球才丝滑折返巡航态
  assert.equal(camera.handleClick(20, 20, 800, 600), 'moon-ambient');
  assert.equal(camera.handleClick(beforeProj.moon.x, beforeProj.moon.y, 800, 600), 'orbit');
  const redirected = camera.getSnapshot();
  for (const key of ['zoom','ambientWeight','intensity','bodyFocus','earthYaw','moonYaw']) {
    assert.equal(redirected[key], before[key]);
  }
  assert.deepEqual(projectOrbit(redirected, 800, 600), projectOrbit(before, 800, 600));
  // 真实惯性：改道后第一微步沿原有动量顺滑滑行再平滑回拉
  const next = camera.step(0.004);
  assert.ok(next.zoom > before.zoom && next.zoom - before.zoom < 0.25);
  for (let i = 0; i < 120; i++) {
    if (i % 7 === 0) camera.setView(['moon-ambient','orbit','earth-ambient'][i % 3]);
    const s = camera.step(0.02);
    assert.ok(s.zoom > 0.9 && s.zoom < 12.2);
    assert.ok(s.bodyFocus >= 0 && s.bodyFocus <= 1);
    for (const v of Object.values(s)) if (typeof v === 'number') assert.ok(Number.isFinite(v));
  }
  camera.setView('earth-ambient');
  camera.snap();
  camera.setView('moon-ambient');
  assert.equal(camera.step(0.02).flightDirection, 'lateral');
  const s = camera.snap();
  assert.equal(s.view, 'moon-ambient');
  assert.equal(s.flightProgress, 1);
  assert.equal(s.flightDirection, 'none');
  assert.equal(s.warpSpeed, 0);
  assert.equal(s.isSettling, false);
  close(s.zoom, 11.5, 1e-4);
  assert.equal(s.bodyFocus, 1);
});

test('both horizons approach their final height without dipping past it', () => {
  for (const body of ['earth', 'moon']) {
    for (const [w, h] of [[1440, 900], [390, 844]]) {
      const camera = new CelestialCamera('orbit');
      camera.setView(body + '-ambient');
      let previous = projectOrbit(camera.getSnapshot(), w, h)[body];
      for (let i = 0; i < 150; i++) {
        const snapshot = camera.step(1 / 60);
        const current = projectOrbit(snapshot, w, h)[body];
        const top = current.y - current.radius;
        assert.ok(current.radius >= previous.radius - 1e-6);
        assert.ok(top >= previous.y - previous.radius - 0.25, 'horizon reversed');
        assert.ok(top <= h * 0.545 + 1e-6, 'horizon overshot its resting position');
        assert.equal(snapshot.intensity, 1);
        previous = current;
        if (!snapshot.isSettling) break;
      }
      close(previous.y - previous.radius, h * 0.545, 0.05);
    }
  }
});

test('patrol sky orbit stays clear of composer and starts in upper-right sky', () => {
  const s = new CelestialCamera('orbit').snap();
  for (const [w, h] of [[1440,900], [1252,890], [1024,768], [768,768], [390,844], [320,568]]) {
    const p = projectOrbit(s, w, h);
    assert.ok(p.earth.radius >= 42 && p.earth.radius <= 126);
    assert.ok(p.earth.y < h * 0.45, 'patrol earth should stay in upper sky');
    assert.ok(p.earth.x > w * 0.65 && p.earth.x < w, 'initial patrol starts in upper right');
    assert.equal(hitTestCelestial(s, w, h, p.earth.x, p.earth.y), 'earth');
    const wrappedMoonX = ((p.moon.x % w) + w) % w;
    assert.equal(hitTestCelestial(s, w, h, wrappedMoonX, p.moon.y), 'moon');
  }
});

test('only clicking celestial bodies changes mode; clicking empty space is a no-op', () => {
  const camera = new CelestialCamera('earth-ambient');
  // 地球特写态：点上方空白星空不切换，点到下方地球表面才收起至巡航态
  assert.equal(camera.handleClick(12, 12, 1280, 800), 'earth-ambient');
  assert.equal(camera.handleClick(640, 200, 1280, 800), 'earth-ambient');
  assert.equal(camera.handleClick(640, 680, 1280, 800), 'orbit');
  camera.snap();
  const p = projectOrbit(camera.getSnapshot(), 1280, 800);
  assert.equal(hitTestCelestial(camera.getSnapshot(), 1280, 800, p.earth.x, p.earth.y), 'earth');
  assert.equal(hitTestCelestial(camera.getSnapshot(), 1280, 800, p.moon.x, p.moon.y), 'moon');
  assert.equal(hitTestCelestial(camera.getSnapshot(), 1280, 800, 10, 790), 'space');
  // 巡航态：点空白处保持巡航态不切换
  assert.equal(camera.handleClick(10, 790, 1280, 800), 'orbit');
  assert.equal(camera.handleClick(640, 680, 1280, 800), 'orbit');
  // 点月球切月球特写
  assert.equal(camera.handleClick(p.moon.x, p.moon.y, 1280, 800), 'moon-ambient');
  camera.snap();
  // 月球特写态：点上方空白不切换，点到月球表面才回到高空巡航
  assert.equal(camera.handleClick(10, 10, 1280, 800), 'moon-ambient');
  assert.equal(camera.handleClick(640, 680, 1280, 800), 'orbit');
  camera.snap();
  // 点地球回地球特写
  const p2 = projectOrbit(camera.getSnapshot(), 1280, 800);
  assert.equal(camera.handleClick(p2.earth.x, p2.earth.y, 1280, 800), 'earth-ambient');
  camera.snap();
  assert.equal(camera.handleClick(640, 680, 1280, 800), 'orbit');
  camera.snap();
  // 再次验证巡航态点空白不变
  assert.equal(camera.handleClick(10, 790, 1280, 800), 'orbit');
});

test('inclined orbit and hit tests agree on foreground body at both conjunctions', () => {
  const base = new CelestialCamera('orbit').snap();
  for (const angle of [Math.PI / 2, -Math.PI / 2]) {
    const s = { ...base, moonOrbitAngle: angle };
    const p = projectOrbit(s, 500, 800);
    const [far, near] = p.orderedBodies;
    assert.ok(far.depth < near.depth);
    assert.equal(near.id, angle > 0 ? 'moon' : 'earth');
    const dx = p.moon.x - p.earth.x, dy = p.moon.y - p.earth.y;
    assert.ok(Math.hypot(dx, dy) + p.moon.radius < p.earth.radius);
    assert.equal(hitTestCelestial(s, 500, 800, p.moon.x, p.moon.y), near.id);
    const camera = new CelestialCamera('orbit');
    const crossing = angle > 0 ? angle : angle + 2 * Math.PI;
    let frame = camera.getSnapshot();
    while (frame.moonOrbitAngle < crossing && frame.elapsedSec < 120) frame = camera.step(0.05);
    assert.ok(frame.moonOrbitAngle >= crossing);
    const transit = projectOrbit(frame, 500, 800);
    assert.equal(camera.handleClick(transit.moon.x, transit.moon.y, 500, 800), near.id + '-ambient');
    assert.ok(p.orbitTiltRad !== 0 && p.orbitRadiusX > p.orbitRadiusY);
    close(dx * Math.cos(p.orbitTiltRad) + dy * Math.sin(p.orbitTiltRad), 0);
    close(Math.hypot(dx, dy), p.orbitRadiusY);
  }
});

test('cell envelopes are bounded, smooth and retain high-priority features longer', () => {
  for (const seed of [-2.7, 0, 0.4, 0.999, 18.3]) {
    let prev = 0;
    for (let step = -10; step <= 110; step++) {
      const phase = step / 100;
      const value = computeCellEnvelope(seed, phase, 1);
      assert.ok(value >= prev && value <= 1 && value - prev < 0.04);
      assert.ok(value >= computeCellEnvelope(seed, phase, 0));
      prev = value;
    }
    assert.ok(computeCellEnvelope(seed, 0.35, 1) > computeCellEnvelope(seed, 0.35, 0));
    assert.equal(computeCellEnvelope(seed, 0, 1), 0);
    assert.equal(computeCellEnvelope(seed, 1, 0), 1);
  }
});
