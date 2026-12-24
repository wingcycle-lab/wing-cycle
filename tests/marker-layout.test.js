// 目印の並び（決まった並び・機体にいちばん近い写し）を確かめる。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MARKER_COUNT, TILE_METERS, createMarkerLayout, createRandom, nearestCopy,
} from '../src/game/marker-layout.js';

test('種が同じなら同じ並びになり、区画の中に収まる', () => {
  const a = createMarkerLayout();
  const b = createMarkerLayout();
  assert.deepEqual(a, b);
  assert.equal(a.length, MARKER_COUNT);
  for (const m of a) {
    assert.ok(m.x >= 0 && m.x < TILE_METERS && m.z >= 0 && m.z < TILE_METERS);
    assert.ok(m.size >= 4 && m.size <= 12);
    assert.ok(m.kind === 'box' || m.kind === 'cone');
  }
  const random = createRandom(1);
  for (let i = 0; i < 100; i += 1) {
    const r = random();
    assert.ok(r >= 0 && r < 1);
  }
});

test('機体がどこにいても、表示する位置は機体から 300 m 以内', () => {
  for (const center of [0, 150, 299, 301, -1234.5, 98765]) {
    for (const base of [0, 10, 299.9, 599]) {
      assert.ok(Math.abs(nearestCopy(base, center) - center) <= TILE_METERS / 2, `${base} ${center}`);
    }
  }
});

test('境をまたがなければ、位置は変わらない（写しは 600 m ずつ）', () => {
  assert.equal(nearestCopy(100, 0), 100);
  assert.equal(nearestCopy(100, 350), 100);
  assert.equal(nearestCopy(100, 450), 700);
  assert.equal(nearestCopy(100, -250), -500);
  // ちょうど 300 m の境では次の写しに替わる（替わるのは霧で見えない遠さ）
  assert.equal(nearestCopy(100, 399.9), 100);
  assert.equal(nearestCopy(100, 400), 700);
});
