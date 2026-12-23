// 描画の速さの集計と判定を、手で計算できる例で確かめる。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareEffect, frameTimes, isDeclining, isDriftTooLarge, isTimeToDraw, judgeLaps, pickDiagnosisScale,
  summarize,
} from '../prototype/canyon/stats.js';

const lap = (fps, extra = {}) => ({ fps, p95: 17, slowShare: 0, hitches: 0, ...extra });
const laps = (count, row) => Array.from({ length: count }, () => row);

test('区間をまたぐ長いコマも、始まった側の区間で1回だけ数える', () => {
  const stamps = [0, 16, 32, 900, 916, 2000, 2016];
  const first = frameTimes(stamps, 0, 100);
  const second = frameTimes(stamps, 100, 1000);
  const third = frameTimes(stamps, 1000, 2016);
  assert.deepEqual(first, [16, 16, 868]);
  assert.deepEqual(second, [16, 1084]);
  assert.deepEqual(third, [16]);
  assert.equal(summarize(first).hitches, 1);
});

test('30回に抑えると、画面の更新の2回に1回だけ、同じ間隔で描く', () => {
  const drawn = [];
  let last = 0;
  for (let i = 1; i <= 120; i++) {
    const time = i * (1000 / 60) + (i % 3) - 1; // 画面の更新の時刻が ±1 ミリ秒ずれる場合
    if (isTimeToDraw(time, last, 30)) {
      drawn.push(time);
      last = time;
    }
  }
  assert.equal(drawn.length, 60);
  assert.ok(frameTimes(drawn).every((t) => Math.abs(t - 1000 / 30) < 3));
  assert.equal(isTimeToDraw(1, 0, 60), true);
});

test('更新が1秒に30回や120回の画面でも、30回に抑えると30回になる', () => {
  for (const hz of [30, 120]) {
    let last = 0;
    let count = 0;
    for (let i = 1; i <= hz * 2; i++) {
      const time = i * (1000 / hz);
      if (isTimeToDraw(time, last, 30)) {
        count++;
        last = time;
      }
    }
    assert.equal(count, 60, `${hz} 回の画面`);
  }
});

test('区間の中で始まったコマだけを数える', () => {
  assert.deepEqual(frameTimes([0, 10, 25, 45, 70], 10, 45), [15, 20]);
  assert.deepEqual(frameTimes([0, 10, 25, 45, 70], 10, 50), [15, 20, 25]);
  assert.deepEqual(frameTimes([0, 10, 25]), [10, 15]);
  assert.deepEqual(frameTimes([5]), []);
  assert.deepEqual(frameTimes([]), []);
});

test('4つの数字が、手で計算した値と合う', () => {
  // 20ms が 18 コマ、50ms と 150ms が1コマずつ = 20 コマで 560ms
  const s = summarize([...laps(18, 20), 50, 150]);
  assert.ok(Math.abs(s.fps - 20 / 0.56) < 1e-9);
  assert.equal(s.p95, 50); // 小さい順の 19 番目
  assert.ok(Math.abs(s.slowShare - 200 / 560) < 1e-9);
  assert.equal(s.hitches, 1);
});

test('ちょうど 40ms・100ms は、遅いコマ・引っかかりに数えない', () => {
  const s = summarize([40, 100]);
  assert.equal(s.slowShare, 100 / 140);
  assert.equal(s.hitches, 0);
});

test('コマが無いときは null を返し、判定は「分からない」になる', () => {
  assert.equal(summarize([]), null);
  assert.equal(judgeLaps([]), 'unknown');
  assert.equal(judgeLaps([lap(60), null]), 'unknown');
});

test('すべての周が条件を満たしたときだけ達成になる', () => {
  assert.equal(judgeLaps(laps(10, lap(60))), 'target');
  assert.equal(judgeLaps([...laps(9, lap(60)), lap(57)]), 'minimum');
  assert.equal(judgeLaps([...laps(9, lap(60)), lap(60, { p95: 21 })]), 'minimum');
  assert.equal(judgeLaps([...laps(9, lap(60)), lap(29)]), 'below');
  // 平均が 30 以上でも、カクつきや引っかかりが多ければ最低ラインに届かない
  assert.equal(judgeLaps(laps(10, lap(45, { p95: 33, slowShare: 0.06 }))), 'below');
  assert.equal(judgeLaps(laps(10, lap(45, { p95: 33, hitches: 2 }))), 'below');
});

test('後半に下がり続けているかを見分ける', () => {
  assert.equal(isDeclining([60, 60, 60, 58, 56, 55, 55, 54, 54, 54].map((f) => lap(f))), true);
  assert.equal(isDeclining([60, 60, 60, 60, 59, 59, 58, 57, 57, 57].map((f) => lap(f))), false);
  assert.equal(isDeclining(laps(3, lap(60))), false);
});

test('効果の差を「測れた・測れなかった・判定できない」に分ける', () => {
  assert.deepEqual(compareEffect(40, 50, 42), { result: 'measured', difference: 9 });
  assert.deepEqual(compareEffect(60, 60, 60), { result: 'capped' });
  assert.deepEqual(compareEffect(56, 60, 50), { result: 'capped' });
  assert.deepEqual(compareEffect(50, 55, 44), { result: 'unclear' }); // 前後の基準が 12% 違う
  assert.deepEqual(compareEffect(42, 42, 40), { result: 'unclear' }); // 差が基準の違いより小さい
});

test('基準の変化が大きすぎる回を見つける', () => {
  assert.equal(isDriftTooLarge(50, 40), true);
  assert.equal(isDriftTooLarge(50, 41), false);
});

test('頭打ちにならない最初の細かさを選び、無ければいちばん細かいものにする', () => {
  const rows = (a, b, c) => [{ scale: 1, fps: a }, { scale: 1.5, fps: b }, { scale: 2, fps: c }];
  assert.equal(pickDiagnosisScale(rows(60, 52, 40)), 1.5);
  assert.equal(pickDiagnosisScale(rows(60, 60, 60)), 2);
});
