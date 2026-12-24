// 接続画面の表示を、偽の画面部品と偽の Bluetooth で確かめる。
import test from 'node:test';
import assert from 'node:assert/strict';
import { describeState, formatSpeed, setupConnect } from '../src/ui/connect.js';

test('速度は小数1桁で出し、届く前は横棒にする', () => {
  assert.equal(formatSpeed(21.67), '21.7');
  assert.equal(formatSpeed(0), '0.0');
  assert.equal(formatSpeed(undefined), '--.-');
});

test('やり直せる状態では押せるボタンを出し、速度は出さない', () => {
  for (const [state, label] of [['closed', 'バイクに接続'], ['failed', 'もう一度つなぐ'], ['lost', 'もう一度つなぐ']]) {
    const view = describeState(state, 'Timeout');
    assert.equal(view.button, label);
    assert.ok(!view.busy);
    assert.ok(!view.showSpeed);
  }
  assert.match(describeState('failed', 'Timeout').text, /Timeout/);
  // 閉じただけのときに、失敗とは書かない
  assert.doesNotMatch(describeState('closed').text, /失敗|つなげません/);
  assert.match(describeState('closed', '番号 7').text, /選ばれませんでした（番号 7）。/);
  assert.match(describeState('closed').text, /選ばれませんでした。/);
});

// 画面部品の代わり。ボタンを押すところから切断までを、画面の値で追う
function fakePage() {
  const parts = {};
  for (const id of ['connect-guide', 'connect-button', 'connect-status', 'speed', 'speed-value']) {
    parts[id] = { textContent: '', hidden: false, disabled: false, addEventListener(_, run) { this.click = run; } };
  }
  return { parts, doc: { getElementById: (id) => parts[id] } };
}

test('使えないブラウザでは、理由を出してボタンを押せなくする', () => {
  const { parts, doc } = fakePage();
  setupConnect({}, doc);
  assert.match(parts['connect-status'].textContent, /使えません/);
  assert.equal(parts['connect-button'].disabled, true);
  assert.equal(parts.speed.hidden, true);
});

test('接続から速度の表示、切断までを画面に出す', async () => {
  const handlers = {};
  const target = (extra) => ({
    addEventListener: (type, run) => { handlers[type] = run; },
    removeEventListener: (type) => { delete handlers[type]; },
    ...extra,
  });
  const characteristic = target({ startNotifications: async () => {} });
  const service = { getCharacteristic: async () => characteristic };
  const device = target({
    gatt: { connect: async () => ({ getPrimaryService: async () => service }), disconnect: () => {} },
  });
  const { parts, doc } = fakePage();
  setupConnect({ bluetooth: { requestDevice: async () => device } }, doc);

  const clicked = parts['connect-button'].click();
  assert.equal(parts['connect-status'].textContent, 'バイクを選んでください');
  assert.equal(parts['connect-button'].disabled, true);
  await clicked;
  assert.equal(parts.speed.hidden, false);
  assert.equal(parts['speed-value'].textContent, '--.-');
  assert.equal(parts['connect-button'].hidden, true);
  assert.equal(parts['connect-guide'].hidden, true);

  const notify = (...bytes) => handlers.characteristicvaluechanged(
    { target: { value: new DataView(Uint8Array.from(bytes).buffer) } },
  );
  notify(0x00, 0x00, 0x77, 0x08);
  assert.equal(parts['speed-value'].textContent, '21.7');
  assert.equal(parts['connect-status'].textContent, 'つながっています');
  notify(0x01, 0x00); // 速度の入っていない通知
  assert.equal(parts['speed-value'].textContent, '21.7');

  handlers.gattserverdisconnected();
  assert.equal(parts['connect-status'].textContent, 'バイクとの接続が切れました');
  assert.equal(parts.speed.hidden, true);
  assert.equal(parts['connect-button'].disabled, false);
  assert.equal(parts['connect-guide'].hidden, false);
});

test('通知が届くたびに onRaw へ、速度があるときだけ onSpeed へ渡す', async () => {
  const handlers = {};
  const target = (extra) => ({
    addEventListener: (type, run) => { handlers[type] = run; },
    removeEventListener: (type) => { delete handlers[type]; },
    ...extra,
  });
  const characteristic = target({ startNotifications: async () => {} });
  const service = { getCharacteristic: async () => characteristic };
  const device = target({
    gatt: { connect: async () => ({ getPrimaryService: async () => service }), disconnect: () => {} },
  });
  const { parts, doc } = fakePage();
  const raws = [];
  const speeds = [];
  setupConnect({ bluetooth: { requestDevice: async () => device } }, doc, {
    onRaw: (value, parsed) => raws.push([value.byteLength, parsed.speedKmh]),
    onSpeed: (kmh) => speeds.push(kmh),
  });
  await parts['connect-button'].click();

  const notify = (...bytes) => handlers.characteristicvaluechanged(
    { target: { value: new DataView(Uint8Array.from(bytes).buffer) } },
  );
  notify(0x00, 0x00, 0x77, 0x08);
  const statusBefore = parts['connect-status'].textContent;
  notify(0x01, 0x00); // 速度の入っていない通知
  assert.equal(parts['connect-status'].textContent, statusBefore);
  assert.deepEqual(raws, [[4, 21.67], [2, undefined]]);
  assert.deepEqual(speeds, [21.67]);
  assert.equal(parts['speed-value'].textContent, '21.7');
});
