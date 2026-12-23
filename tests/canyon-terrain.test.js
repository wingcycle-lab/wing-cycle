// 試作の渓谷の形と、カメラの道筋を確かめる。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LAP_SECONDS, STILL_VIEWS, boulderSpots, cameraPosition, clearance, groundHeight, layeredNoise,
  plantSpots, stackedRock, valueNoise, wallFootX,
} from '../prototype/canyon/terrain.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

test('同じ種なら同じ凹凸、違う種なら違う凹凸になる', () => {
  assert.equal(valueNoise(3.7, -8.2, 5), valueNoise(3.7, -8.2, 5));
  assert.notEqual(valueNoise(3.7, -8.2, 5), valueNoise(3.7, -8.2, 6));
  // 計算を変えると場面の形が変わり、前の計測と比べられなくなるので、値を固定して見張る
  assert.equal(groundHeight(30, 40).toFixed(6), '4.048476');
  assert.equal(groundHeight(120, -60).toFixed(6), '122.300859');
  assert.equal(groundHeight(-100, 200).toFixed(6), '72.505905');
});

test('凹凸は 0〜1 に収まり、高さは有限の数になる', () => {
  for (let x = -180; x <= 180; x += 7) {
    for (let z = -400; z <= 400; z += 13) {
      const n = layeredNoise(x / 10, z / 10);
      assert.ok(n >= 0 && n <= 1);
      assert.ok(Number.isFinite(groundHeight(x, z)));
    }
  }
});

test('谷底は低く、両側は高い崖になっている', () => {
  for (let z = -400; z <= 400; z += 20) {
    assert.ok(groundHeight(46, z) < 10);
    assert.ok(groundHeight(-46, z) < 10);
    assert.ok(groundHeight(150, z) > 80);
    assert.ok(groundHeight(-150, z) > 80);
  }
});

test('カメラの道筋は、岩から 5m 以上・水から 2m 以上離れている', () => {
  let rock = Infinity;
  let water = Infinity;
  for (let i = 0; i < LAP_SECONDS * 10; i++) {
    const c = clearance(cameraPosition(i / 10));
    rock = Math.min(rock, c.rock);
    water = Math.min(water, c.water);
  }
  assert.ok(rock >= 5, `岩まで ${rock.toFixed(1)}m`);
  assert.ok(water >= 2, `水まで ${water.toFixed(1)}m`);
});

test('診断でカメラを止める2か所も、岩と水から離れている', () => {
  assert.equal(STILL_VIEWS.length, 2);
  for (const view of STILL_VIEWS) {
    const c = clearance(view.position);
    assert.ok(c.rock >= 5, `${view.name}: 岩まで ${c.rock.toFixed(1)}m`);
    assert.ok(c.water >= 2, `${view.name}: 水まで ${c.water.toFixed(1)}m`);
  }
});

test('草木は数どおりに植わり、カメラの道筋から 3m 以上離れている', () => {
  const spots = plantSpots(920);
  assert.equal(spots.length, 920);
  assert.deepEqual(spots.slice(0, 230), plantSpots(230)); // 数を減らしても並びは同じ
  let nearest = Infinity;
  for (let i = 0; i < LAP_SECONDS * 10; i++) {
    const p = cameraPosition(i / 10);
    for (const s of spots) {
      const above = Math.max(0, p.y - (s.y + s.height), s.y - p.y);
      const aside = Math.max(0, Math.hypot(p.x - s.x, p.z - s.z) - s.height / 2);
      nearest = Math.min(nearest, Math.hypot(above, aside));
    }
  }
  assert.ok(nearest >= 3, `草木まで ${nearest.toFixed(1)}m`);
});

test('転がった岩は、崖に埋まらず、カメラの道筋から 3m 以上離れている', () => {
  const spots = boulderSpots(760);
  assert.equal(spots.length, 760);
  assert.deepEqual(spots.slice(0, 190), boulderSpots(190));
  let nearest = Infinity;
  for (const s of spots) {
    assert.ok(Math.abs(s.x) <= wallFootX(s.z, Math.sign(s.x) || 1) + 1e-9);
    // 縦に 1.25 倍まで伸ばし、少し持ち上げて置くので、余裕をみて 1.4 倍の球で調べる
    for (let i = 0; i < LAP_SECONDS * 10; i++) nearest = Math.min(nearest, distance(cameraPosition(i / 10), s) - s.size * 1.4);
  }
  assert.ok(nearest >= 3, `転がった岩まで ${nearest.toFixed(1)}m`);
});

test('積み重なった岩は、決めた太さを超えない', () => {
  for (let angle = 0; angle < 6.3; angle += 0.1) {
    for (let height = 0; height < 12; height += 0.13) {
      const { size, shade } = stackedRock(angle, height, 5);
      assert.ok(size > 0.3 && size <= 1);
      assert.ok(shade > 0 && shade <= 1);
    }
  }
});

test('近づきすぎを見つけられる（岩の柱・崖・滝・石の門の中）', () => {
  assert.equal(clearance({ x: 4, y: 30, z: 92 }).rock, 0);
  assert.equal(clearance({ x: 150, y: 30, z: 0 }).rock, 0);
  assert.equal(clearance({ x: 0, y: 77, z: -40 }).rock, 0);
  assert.equal(clearance({ x: 0, y: 10, z: -23 }).water, 0);
});

test('道筋は1周でつながり、位置も向きも速さも急に変わらない', () => {
  const step = 0.01;
  assert.ok(distance(cameraPosition(0), cameraPosition(LAP_SECONDS)) < 1e-6);
  const speed = distance(cameraPosition(0), cameraPosition(LAP_SECONDS / 3600)) / (LAP_SECONDS / 3600);
  for (let t = 0; t < LAP_SECONDS + 1; t += 0.05) {
    const [a, b, c] = [t, t + step, t + 2 * step].map(cameraPosition);
    const first = distance(a, b);
    const second = distance(b, c);
    assert.ok(Math.abs(first / step / speed - 1) < 0.03, `${t.toFixed(2)} 秒で速さが変わる`);
    const cos = ((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) + (b.z - a.z) * (c.z - b.z)) / (first * second);
    assert.ok(cos > 0.9999, `${t.toFixed(2)} 秒で向きが変わる`);
  }
});
