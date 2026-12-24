// 操縦の入口（入力の元ごとの値を足して -1〜1 に切る）を確かめる。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createControls } from '../src/game/controls.js';

test('何も入れていなければ、まっすぐ・水平', () => {
  assert.deepEqual(createControls().axes, { turn: 0, pitch: 0 });
});

test('範囲の外は切り、数でない値は 0 にする', () => {
  const controls = createControls();
  controls.set('keyboard', { turn: 3, pitch: -2 });
  assert.deepEqual(controls.axes, { turn: 1, pitch: -1 });
  controls.set('keyboard', { turn: NaN, pitch: '1' });
  assert.deepEqual(controls.axes, { turn: 0, pitch: 0 });
  controls.set('keyboard');
  assert.deepEqual(controls.axes, { turn: 0, pitch: 0 });
});

test('入力の元を足して -1〜1 に切り、clear でその元だけ消える', () => {
  const controls = createControls();
  controls.set('keyboard', { turn: 0.5, pitch: 0.5 });
  controls.set('touch', { turn: 0.25, pitch: 0 });
  assert.deepEqual(controls.axes, { turn: 0.75, pitch: 0.5 });
  controls.set('gamepad', { turn: 1, pitch: 1 });
  assert.deepEqual(controls.axes, { turn: 1, pitch: 1 });
  controls.clear('gamepad');
  controls.clear('keyboard');
  assert.deepEqual(controls.axes, { turn: 0.25, pitch: 0 });
  controls.clear('なし'); // 無い元を消しても壊れない
});
