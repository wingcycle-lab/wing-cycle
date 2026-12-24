// 速度の元（バイク／試し用の切り替えと、Shift の加速）を確かめる。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEBUG_MAX_KMH, SMOOTHING_SECONDS, createFrameDelta, createSpeedSource, smoothToward,
} from '../src/game/speed-source.js';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≠ ${expected}`);

test('debug の有無で、使う速度の元が決まる', () => {
  assert.equal(createSpeedSource({ debug: true }).source, 'debug');
  assert.equal(createSpeedSource({ debug: false }).source, 'bike');
});

// 十分な時間 update する（0.25 秒ずつ）
const settle = (speed, seconds = 10) => {
  for (let t = 0; t < seconds; t += 0.25) speed.update(0.25);
};

test('バイクの速度は目標として受け取り、なめらかに近づける。数でないものは無視する', () => {
  const speed = createSpeedSource({ debug: false });
  assert.equal(speed.speedKmh, 0);
  speed.setBikeSpeed(21.7);
  assert.equal(speed.speedKmh, 0); // 受け取っただけでは変わらない
  speed.update(0.25);
  assert.ok(speed.speedKmh > 0 && speed.speedKmh < 21.7);
  speed.setBikeSpeed(undefined);
  speed.setBikeSpeed(Number.NaN);
  speed.setSlider(30); // 試し用のつまみは、バイクのときは効かない
  settle(speed);
  assert.equal(speed.speedKmh, 21.7);
  assert.equal(speed.bikeKmh, 21.7);
});

test('なめらかにする計算: 時定数と同じ時間で差の約63%を詰め、目標を越えない', () => {
  assert.equal(smoothToward(10, 20, 0, 0.5), 10);
  near(smoothToward(0, 10, 0.5, 0.5), 10 * (1 - Math.exp(-1)));
  assert.ok(smoothToward(0, 10, 100, 0.5) <= 10);
  assert.equal(smoothToward(9.995, 10, 0.001, 0.5), 10); // 差が 0.01 未満ならそろえる
  assert.ok(smoothToward(20, 0, 0.1, 0.5) > 0); // 下がるときも段差なく
});

test('なめらかにする計算: おかしな時間差では動かさず、強さが 0 以下ならすぐそろえる', () => {
  assert.equal(smoothToward(10, 20, -1, 0.5), 10);
  assert.equal(smoothToward(10, 20, Number.NaN, 0.5), 10);
  assert.equal(smoothToward(10, 20, 0.1, 0), 20);
  assert.equal(smoothToward(10, 20, 0.1, -1), 20);
});

test('1秒に30回でも60回でも、同じ時間がたてば同じ速度になる', () => {
  let at30 = 0;
  let at60 = 0;
  for (let i = 0; i < 30; i += 1) at30 = smoothToward(at30, 20, 1 / 30, SMOOTHING_SECONDS);
  for (let i = 0; i < 60; i += 1) at60 = smoothToward(at60, 20, 1 / 60, SMOOTHING_SECONDS);
  assert.ok(Math.abs(at30 - at60) < 1e-6, `${at30} と ${at60}`);
  assert.ok(at30 > 17 && at30 < 18); // 1秒で差の約86%
});

test('試し用のときも、なめらかにしたバイクの速度は読めるが、使う速度はつまみ側', () => {
  const speed = createSpeedSource({ debug: true });
  speed.setBikeSpeed(15);
  speed.setSlider(5);
  settle(speed);
  assert.equal(speed.bikeKmh, 15);
  assert.equal(speed.speedKmh, 5);
});

test('試し用では、つまみの値がすぐ速度になり、範囲に収める', () => {
  const speed = createSpeedSource({ debug: true });
  speed.setBikeSpeed(15); // バイクの速度は使わない
  speed.setSlider(12.5);
  assert.equal(speed.speedKmh, 12.5);
  speed.setSlider(99);
  assert.equal(speed.speedKmh, DEBUG_MAX_KMH);
  speed.setSlider(-3);
  assert.equal(speed.speedKmh, 0);
});

test('Shift の間は1秒に 8 km/h 上がって上限で止まり、離すとつまみの値まで下がる', () => {
  const speed = createSpeedSource({ debug: true });
  speed.setSlider(10);
  speed.setBoost(true);
  speed.update(0.25);
  near(speed.speedKmh, 12);
  for (let i = 0; i < 100; i += 1) speed.update(0.25);
  assert.equal(speed.speedKmh, DEBUG_MAX_KMH);
  speed.setBoost(false);
  speed.update(0.25);
  near(speed.speedKmh, 38);
  for (let i = 0; i < 100; i += 1) speed.update(0.25);
  assert.equal(speed.speedKmh, 10);
});

test('大きすぎる時間差は 0.25 秒に切り、負や数でない値は 0 にする', () => {
  const speed = createSpeedSource({ debug: true });
  speed.setBoost(true);
  speed.update(5);
  near(speed.speedKmh, 2);
  speed.update(-1);
  speed.update(Number.NaN);
  near(speed.speedKmh, 2);
});

test('つまみを上げても、加速と合わせて上限を超えない', () => {
  const speed = createSpeedSource({ debug: true });
  speed.setSlider(30);
  speed.setBoost(true);
  for (let i = 0; i < 20; i += 1) speed.update(0.25);
  speed.setSlider(39);
  assert.ok(speed.speedKmh <= DEBUG_MAX_KMH);
});

test('前のフレームとの差を秒で返し、最初は 0', () => {
  const delta = createFrameDelta();
  assert.equal(delta(5000), 0);
  near(delta(5016), 0.016);
  near(delta(5050), 0.034);
});
