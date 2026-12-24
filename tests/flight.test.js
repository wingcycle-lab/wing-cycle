// 飛行の計算（速さ → 上下の速さ・前に進む速さ、旋回・傾き・高度の上限下限）を確かめる。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_FLIGHT_SETTINGS, climbRateFromSpeed, createFlight, forwardSpeedFromKmh,
} from '../src/game/flight.js';

const near = (actual, expected, tol = 1e-9) => assert.ok(Math.abs(actual - expected) < tol, `${actual} ≠ ${expected}`);

// 同じ速さ・操縦で seconds 秒進める（1秒に hz 回）
function fly(flight, kmh, seconds, { hz = 60, axes = { turn: 0, pitch: 0 }, each } = {}) {
  const steps = Math.round(seconds * hz);
  for (let i = 0; i < steps; i += 1) {
    flight.update(1 / hz, kmh, axes);
    each?.(flight.state);
  }
}

test('速度域ごとの上下の速さ: 10 未満は失速、10〜17 はゆるく下がる、17〜25 は保つ、25 超は上がる', () => {
  for (const kmh of [0, 5, 9.9]) assert.ok(climbRateFromSpeed(kmh) <= -3, `${kmh}`);
  const gentle = climbRateFromSpeed(13);
  assert.ok(gentle > -3 && gentle < 0);
  for (const kmh of [17, 20, 25]) assert.equal(climbRateFromSpeed(kmh), 0, `${kmh}`);
  for (const kmh of [26, 30, 35]) assert.ok(climbRateFromSpeed(kmh) > 0, `${kmh}`);
});

test('上下の速さの折れ線: 点の間はまっすぐ、外は端の値、数でない速さは 0 km/h', () => {
  near(climbRateFromSpeed(0), -6);
  near(climbRateFromSpeed(5), -4.5);
  near(climbRateFromSpeed(30), 2);
  near(climbRateFromSpeed(35), 4);
  near(climbRateFromSpeed(40), 5);
  near(climbRateFromSpeed(60), 5);
  near(climbRateFromSpeed(-3), -6);
  for (const bad of [undefined, null, NaN, '20']) near(climbRateFromSpeed(bad), -6);
});

test('前に進む速さ: 実際の2倍、止まっても最低の速さ', () => {
  near(forwardSpeedFromKmh(0), DEFAULT_FLIGHT_SETTINGS.minForwardMs);
  near(forwardSpeedFromKmh(20), (20 / 3.6) * 2);
  near(forwardSpeedFromKmh(NaN), DEFAULT_FLIGHT_SETTINGS.minForwardMs);
});

test('10 秒飛ぶと、5 km/h で下がり、20 km/h で変わらず、30 km/h で上がる', () => {
  const start = DEFAULT_FLIGHT_SETTINGS.startAltitude;
  const slow = createFlight();
  fly(slow, 5, 3); // 下限に着く前に見る
  assert.ok(slow.state.y < start - 5);
  assert.ok(slow.state.verticalMs < -3);

  const cruise = createFlight();
  fly(cruise, 20, 10);
  near(cruise.state.y, start, 0.001);
  assert.ok(cruise.state.z < -100); // 前（−z）へ進んでいる

  const fast = createFlight();
  fly(fast, 30, 10);
  assert.ok(fast.state.y > start + 10);
  assert.ok(fast.state.pitch > 0); // 機首は上り向き
});

test('高度の下限・上限で止まり、どのフレームでも境を越えず、当たった側の速さは 0', () => {
  const { minAltitude, maxAltitude } = DEFAULT_FLIGHT_SETTINGS;
  const down = createFlight();
  fly(down, 0, 20, { each: (s) => assert.ok(s.y >= minAltitude) });
  assert.equal(down.state.y, minAltitude);
  assert.equal(down.state.verticalMs, 0);

  const up = createFlight();
  fly(up, 40, 60, { axes: { turn: 0, pitch: 1 }, each: (s) => assert.ok(s.y <= maxAltitude) });
  assert.equal(up.state.y, maxAltitude);
  assert.equal(up.state.verticalMs, 0);
});

test('turn = +1 で右へ曲がって右に傾き、0 に戻すと傾きも戻る', () => {
  const flight = createFlight();
  fly(flight, 20, 2, { axes: { turn: 1, pitch: 0 } });
  near(flight.state.heading, -(50 * Math.PI) / 180 * 2, 1e-6);
  assert.ok(flight.state.bank < -0.5); // 35 度に近づく（右の翼が下がる）
  assert.ok(flight.state.x > 0); // 右（+x）へ曲がっている
  fly(flight, 20, 3);
  near(flight.state.bank, 0);
});

test('pitch = +1 なら、20 km/h でも上がる（漕ぐ強さと合わさる）', () => {
  const flight = createFlight();
  fly(flight, 20, 5, { axes: { turn: 0, pitch: 1 } });
  assert.ok(flight.state.y > DEFAULT_FLIGHT_SETTINGS.startAltitude + 5);
});

test('時間差が 0・数でない・操縦が範囲外や数でないときも壊れない', () => {
  const flight = createFlight();
  const before = { ...flight.state };
  for (const dt of [0, -1, NaN, undefined]) flight.update(dt, 30, { turn: 1, pitch: 1 });
  assert.deepEqual(flight.state, before);
  flight.update(1 / 60, 20, { turn: 5, pitch: 'x' });
  near(flight.state.heading, -(50 * Math.PI) / 180 / 60, 1e-9); // 5 は 1 に切る
  flight.update(1 / 60, 20); // 操縦を渡さなくてもよい
});

test('長い時間差は 0.25 秒に切る', () => {
  const a = createFlight();
  a.update(5, 20);
  const b = createFlight();
  b.update(0.25, 20);
  near(a.state.z, b.state.z);
});

test('1秒に30回と60回で、同じ 10 秒の高度の差は 0.05 m 未満（下がる途中・境に着いたあとも）', () => {
  // 5 km/h は 3 秒（まだ下がっている途中）と 10 秒（下限に着いたあと）の両方で比べる
  for (const [kmh, seconds] of [[30, 10], [5, 3], [5, 10]]) {
    const slowHz = createFlight();
    const fastHz = createFlight();
    fly(slowHz, kmh, seconds, { hz: 30 });
    fly(fastHz, kmh, seconds, { hz: 60 });
    near(slowHz.state.y, fastHz.state.y, 0.05);
  }
  // 上限に着いたあとも同じ
  const up30 = createFlight();
  const up60 = createFlight();
  fly(up30, 40, 60, { hz: 30, axes: { turn: 0, pitch: 1 } });
  fly(up60, 40, 60, { hz: 60, axes: { turn: 0, pitch: 1 } });
  assert.equal(up30.state.y, up60.state.y);
});

test('切った長い時間差（0.25 秒）を続けても、高度の境を越えない', () => {
  const { minAltitude, maxAltitude } = DEFAULT_FLIGHT_SETTINGS;
  const down = createFlight();
  for (let i = 0; i < 100; i += 1) {
    down.update(5, 0);
    assert.ok(down.state.y >= minAltitude);
  }
  assert.equal(down.state.y, minAltitude);
  const up = createFlight();
  for (let i = 0; i < 400; i += 1) {
    up.update(5, 40, { turn: 0, pitch: 1 });
    assert.ok(up.state.y <= maxAltitude);
  }
  assert.equal(up.state.y, maxAltitude);
});

test('渡した設定が効き、reset で最初に戻る', () => {
  const settings = { ...DEFAULT_FLIGHT_SETTINGS, startAltitude: 80, climbCurve: [[0, 0], [40, 0]] };
  const flight = createFlight(settings);
  assert.equal(flight.state.y, 80);
  fly(flight, 0, 5); // 折れ線がいつも 0 なので、止まっても落ちない
  near(flight.state.y, 80, 1e-9);
  settings.forwardScale = 4; // あとから変えてもすぐ効く
  fly(flight, 18, 1);
  near(flight.state.forwardMs, (18 / 3.6) * 4);
  flight.reset();
  assert.deepEqual([flight.state.x, flight.state.y, flight.state.z, flight.state.heading], [0, 80, 0, 0]);
});
