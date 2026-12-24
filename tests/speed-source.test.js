// 速度の元（バイク／試し用の切り替えと、Shift の加速）を確かめる。
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEBUG_MAX_KMH, createFrameDelta, createSpeedSource } from '../src/game/speed-source.js';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≠ ${expected}`);

test('debug の有無で、使う速度の元が決まる', () => {
  assert.equal(createSpeedSource({ debug: true }).source, 'debug');
  assert.equal(createSpeedSource({ debug: false }).source, 'bike');
});

test('バイクの速度はそのまま使い、数でないものは無視する', () => {
  const speed = createSpeedSource({ debug: false });
  assert.equal(speed.speedKmh, 0);
  speed.setBikeSpeed(21.7);
  speed.setBikeSpeed(undefined);
  speed.setBikeSpeed(Number.NaN);
  assert.equal(speed.speedKmh, 21.7);
  speed.setSlider(30); // 試し用のつまみは、バイクのときは効かない
  speed.update(0.1);
  assert.equal(speed.speedKmh, 21.7);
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
