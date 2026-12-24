// 試し用の入力（?debug=1）の判定・記録の形・欄の動きを、偽の画面部品で確かめる。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createLog, describeFlight, describeIntervals, describeKey, describeNotification, isDebug, setupDebugPanel, toHex,
} from '../src/input/debug.js';
import { createSpeedSource } from '../src/game/speed-source.js';

const view = (...bytes) => new DataView(Uint8Array.from(bytes).buffer);

test('?debug=1 のときだけ試し用にする', () => {
  assert.equal(isDebug('?debug=1'), true);
  assert.equal(isDebug('?x=2&debug=1'), true);
  for (const search of ['', '?debug=0', '?debug=true', '?debug', '?DEBUG=1']) assert.equal(isDebug(search), false, search);
});

test('届いた中身を、小文字2桁の16進で空白区切りにする', () => {
  assert.equal(toHex(view(0x44, 0x02, 0x9a, 0x08, 0x0f)), '44 02 9a 08 0f');
  assert.equal(toHex(view()), '');
});

test('通知の行には、中身と速度（無ければ「速度なし」）を出す', () => {
  assert.equal(describeNotification(view(0x00, 0x00, 0x77, 0x08), { speedKmh: 21.67 }), '受信 00 00 77 08 → 21.7 km/h');
  assert.equal(describeNotification(view(0x01, 0x00), {}), '受信 01 00 → 速度なし');
});

test('キーの行には code と key を出し、押しっぱなしの繰り返しは出さない', () => {
  assert.equal(describeKey({ code: 'ShiftLeft', key: 'Shift', repeat: false }), 'キー code=ShiftLeft key=Shift');
  assert.equal(describeKey({ code: 'KeyA', key: 'a', repeat: true }), null);
});

test('記録は新しい順に、決めた行数までためる', () => {
  const log = createLog(3);
  for (const line of ['1', '2', '3', '4']) log.add(line);
  assert.deepEqual(log.lines, ['4', '3', '2']);
  const full = createLog();
  for (let i = 0; i < 60; i += 1) full.add(String(i));
  assert.equal(full.lines.length, 50);
  assert.equal(full.lines[0], '59');
});

// 画面部品とウィンドウの代わり
function fakeDom() {
  const made = [];
  const listeners = {};
  const node = (tag) => {
    const n = {
      tag, children: [], textContent: '', attrs: {}, on: {},
      setAttribute(k, v) { this.attrs[k] = v; },
      append(...kids) { this.children.push(...kids); },
      addEventListener(type, run) { this.on[type] = run; },
    };
    made.push(n);
    return n;
  };
  const body = node('body');
  const doc = { body, createElement: node };
  const win = { addEventListener: (type, run) => { listeners[type] = run; } };
  const find = (pred) => made.find(pred);
  return { doc, win, body, listeners, find };
}

test('欄を作り、つまみ・Shift・キー・通知が速度と記録に出る', () => {
  const { doc, win, body, listeners, find } = fakeDom();
  const speed = createSpeedSource({ debug: true });
  const panel = setupDebugPanel(doc, win, speed);
  assert.equal(body.children.length, 1);
  assert.equal(body.children[0].tag, 'aside');

  const slider = find((n) => n.tag === 'input');
  const speedText = find((n) => n.className === 'debug-speed');
  const logBox = find((n) => n.className === 'debug-log');

  slider.value = '12.5';
  slider.on.input();
  speed.update(0);
  panel.render();
  assert.equal(speedText.textContent, '12.5 km/h');

  listeners.keydown({ code: 'ShiftLeft', key: 'Shift', repeat: false });
  speed.update(0.25);
  panel.render();
  assert.equal(speedText.textContent, '14.5 km/h');
  listeners.keydown({ code: 'ShiftLeft', key: 'Shift', repeat: true });
  listeners.blur(); // 窓を離れたら、加速をやめる
  speed.update(0.25);
  panel.render();
  assert.equal(speedText.textContent, '12.5 km/h');

  panel.onRaw(view(0x01, 0x00), {});
  assert.equal(logBox.textContent, '受信 01 00 → 速度なし\nキー code=ShiftLeft key=Shift');
});

test('受信間隔の行は、まだ無いときとあるときで書き方を変える', () => {
  assert.equal(describeIntervals({ count: 0 }), '受信間隔 まだありません');
  assert.equal(
    describeIntervals({ count: 3, averageMs: 980, maxMs: 1214 }),
    '受信間隔 平均 0.98 秒・最大 1.21 秒（直近 3 回）',
  );
});

test('通知のたびに届いた間隔を数え（速度なしも含む）、なめらかなバイクの速度を出す', () => {
  const { doc, win, find } = fakeDom();
  const speed = createSpeedSource({ debug: true });
  const times = [1000, 2000, 3200];
  const panel = setupDebugPanel(doc, win, speed, () => times.shift());
  const intervalText = find((n) => n.className === 'debug-interval');
  const bikeText = find((n) => n.className === 'debug-bike');
  assert.equal(intervalText.textContent, '受信間隔 まだありません');
  assert.equal(bikeText.textContent, 'バイク（なめらか） 0.0 km/h');

  panel.onRaw(view(0x00, 0x00, 0x77, 0x08), { speedKmh: 21.67 });
  panel.onRaw(view(0x01, 0x00), {}); // 速度の入っていない通知も数える
  panel.onRaw(view(0x00, 0x00, 0x77, 0x08), { speedKmh: 21.67 });
  assert.equal(intervalText.textContent, '受信間隔 平均 1.10 秒・最大 1.20 秒（直近 2 回）');

  speed.setBikeSpeed(20);
  speed.update(0.25);
  panel.render();
  const halfway = Number(bikeText.textContent.match(/([\d.]+) km\/h/)[1]);
  assert.ok(halfway > 0 && halfway < 20);
  for (let i = 0; i < 40; i += 1) speed.update(0.25);
  panel.render();
  assert.equal(bikeText.textContent, 'バイク（なめらか） 20.0 km/h');
});

test('飛行の行は、高度と符号付きの上下の速さを出す', () => {
  assert.equal(describeFlight({ y: 30, verticalMs: 0 }), '高度 30.0 m・上下 +0.0 m/s');
  assert.equal(describeFlight({ y: 30, verticalMs: -0.03 }), '高度 30.0 m・上下 +0.0 m/s');
  assert.equal(describeFlight({ y: 12.34, verticalMs: -3.04 }), '高度 12.3 m・上下 -3.0 m/s');
  assert.equal(describeFlight({ y: 50, verticalMs: 2.26 }), '高度 50.0 m・上下 +2.3 m/s');
});

test('飛行の状態を渡したときだけ高度の行を出し、render で書き換える', () => {
  const without = fakeDom();
  setupDebugPanel(without.doc, without.win, createSpeedSource({ debug: true }));
  assert.equal(without.find((n) => n.className === 'debug-flight'), undefined);

  const { doc, win, find } = fakeDom();
  const state = { y: 30, verticalMs: 0 };
  const panel = setupDebugPanel(doc, win, createSpeedSource({ debug: true }), undefined, () => state);
  const flightText = find((n) => n.className === 'debug-flight');
  assert.equal(flightText.textContent, '高度 30.0 m・上下 +0.0 m/s');
  state.y = 25.5;
  state.verticalMs = -3.2;
  panel.render();
  assert.equal(flightText.textContent, '高度 25.5 m・上下 -3.2 m/s');
});
