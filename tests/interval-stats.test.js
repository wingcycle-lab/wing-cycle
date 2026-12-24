// 通知の受信間隔の記録（回数・平均・最大）を確かめる。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createIntervalStats } from '../src/game/interval-stats.js';

test('最初の1回は数えず、2回目から間隔の平均と最大を出す', () => {
  const stats = createIntervalStats();
  assert.deepEqual(stats.summary(), { count: 0, averageMs: undefined, maxMs: undefined });
  stats.record(1000);
  assert.equal(stats.summary().count, 0);
  stats.record(2000);
  stats.record(3200);
  stats.record(4000);
  assert.deepEqual(stats.summary(), { count: 3, averageMs: 1000, maxMs: 1200 });
});

test('直近の決めた回数だけ残す', () => {
  const stats = createIntervalStats(2);
  for (const t of [0, 5000, 6000, 6500]) stats.record(t);
  assert.deepEqual(stats.summary(), { count: 2, averageMs: 750, maxMs: 1000 });
});

test('ためる回数が 0 や負や小数でも、1 以上の整数として扱う', () => {
  for (const [size, expected] of [[0, 1], [-5, 1], [2.7, 2], [Number.NaN, 20]]) {
    const stats = createIntervalStats(size);
    for (let t = 0; t <= 30000; t += 1000) stats.record(t);
    assert.equal(stats.summary().count, expected, String(size));
  }
});

test('時刻が戻ったときと、10秒以上空いたときは数えない', () => {
  const stats = createIntervalStats();
  stats.record(5000);
  stats.record(4000); // 戻った
  stats.record(4000); // 同じ
  stats.record(5000);
  stats.record(15000); // 10秒空いた（つなぎ直しなど）
  stats.record(16000);
  assert.deepEqual(stats.summary(), { count: 2, averageMs: 1000, maxMs: 1000 });
});
