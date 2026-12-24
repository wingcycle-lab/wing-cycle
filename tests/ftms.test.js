// バイクとの接続を、本物の機器を使わずに偽の Bluetooth で確かめる。
import test from 'node:test';
import assert from 'node:assert/strict';
import { bluetoothSupported, connectBike } from '../src/ble/ftms.js';

const STAGES = ['connect', 'service', 'characteristic', 'notify'];
const LABELS = ['接続', 'サービス', '項目', '通知']; // 画面に出す段階の名前
const errorNamed = (name) => Object.assign(new Error('本文は出さない'), { name });
const pause = (ms = 0) => new Promise((done) => setTimeout(done, ms));

// 登録された受け口を数えられる、イベントの送り手
class FakeTarget {
  handlers = [];
  addEventListener(type, run) { this.handlers.push({ type, run }); }
  removeEventListener(type, run) {
    this.handlers = this.handlers.filter((h) => h.type !== type || h.run !== run);
  }
  emit(type) {
    for (const h of this.handlers.filter((x) => x.type === type)) h.run({ target: this });
  }
}

// behave[段階] に関数を入れると、その段階で待たせたり失敗させたりできる
function fakeBike(behave = {}) {
  const calls = [];
  const at = async (stage, value, ...args) => {
    calls.push([stage, ...args]);
    await behave[stage]?.();
    return value;
  };
  const forbidden = (name) => () => { calls.push(['write', name]); };
  const characteristic = Object.assign(new FakeTarget(), {
    startNotifications: () => at('notify', characteristic),
    writeValue: forbidden('writeValue'),
    writeValueWithResponse: forbidden('writeValueWithResponse'),
    writeValueWithoutResponse: forbidden('writeValueWithoutResponse'),
  });
  const service = { getCharacteristic: (id) => at('characteristic', characteristic, id) };
  const server = { getPrimaryService: (id) => at('service', service, id) };
  const device = Object.assign(new FakeTarget(), {
    name: '機器の名前',
    id: '機器の ID',
    gatt: { connect: () => at('connect', server), disconnect: () => { calls.push(['disconnect']); } },
  });
  return {
    device,
    characteristic,
    calls,
    stages: () => calls.map(([name]) => name),
    listeners: () => device.handlers.length + characteristic.handlers.length,
    notify(hex) {
      characteristic.value = new DataView(Uint8Array.from(hex.split(' '), (h) => parseInt(h, 16)).buffer);
      characteristic.emit('characteristicvaluechanged');
    },
  };
}

function start(requestDevice, options = {}) {
  const events = [];
  const promise = connectBike({ bluetooth: { requestDevice } }, {
    onConnecting: () => events.push('connecting'),
    onData: (data) => events.push(data),
    onDisconnect: () => events.push('lost'),
    ...options,
  });
  return { events, promise };
}
const startWith = (bike, options) => start(async () => bike.device, options);

test('Web Bluetooth が使えるかを見分ける', () => {
  assert.equal(bluetoothSupported({ bluetooth: { requestDevice: () => {} } }), true);
  assert.equal(bluetoothSupported({}), false);
  assert.equal(bluetoothSupported({ bluetooth: {} }), false);
  assert.equal(bluetoothSupported(undefined), false);
});

test('呼んだその場で、共通のサービスだけを条件に選択画面を開く', async () => {
  const requests = [];
  const { promise } = start(async (options) => {
    requests.push(options);
    throw errorNamed('NotFoundError');
  });
  // 結果を待つ前に、もう呼ばれている（タップの中で開く決まりのため）
  assert.deepEqual(requests, [{ filters: [{ services: [0x1826] }] }]);
  await promise;
});

test('つながったら速度の通知だけを購読し、機器の情報は返さない', async () => {
  const bike = fakeBike();
  const { events, promise } = startWith(bike);
  assert.deepEqual(await promise, { result: 'connected' });
  assert.deepEqual(bike.calls, [['connect'], ['service', 0x1826], ['characteristic', 0x2ad2], ['notify']]);
  bike.notify('00 0B 77 08 0B');
  assert.deepEqual(events, ['connecting', { speedKmh: 21.67 }]);
});

test('閉じた・見つからないときは closed を返し、もう一度呼べばつながる', async () => {
  const bike = fakeBike();
  let count = 0;
  const requestDevice = async () => {
    count += 1;
    if (count === 1) throw errorNamed('NotFoundError');
    return bike.device;
  };
  const first = start(requestDevice);
  assert.deepEqual(await first.promise, { result: 'closed' });
  assert.deepEqual(first.events, []);
  assert.deepEqual(await start(requestDevice).promise, { result: 'connected' });
});

test('選択画面を開けなければ、決めておいた種類名だけを返す', async () => {
  const refuse = (name) => start(async () => { throw errorNamed(name); }).promise;
  assert.deepEqual(await refuse('SecurityError'), { result: 'failed', reason: '選択: SecurityError' });
  assert.deepEqual(await refuse('SomethingElse'), { result: 'failed', reason: '選択: 不明・object・手がかりなし' });
});

for (const [index, stage] of STAGES.entries()) {
  test(`${stage} の段階で失敗したら、そこで止まり、接続と受け口を片付ける`, async () => {
    const bike = fakeBike({ [stage]: () => { throw errorNamed('NetworkError'); } });
    const { promise } = startWith(bike);
    assert.deepEqual(await promise, { result: 'failed', reason: `${LABELS[index]}: NetworkError` });
    assert.deepEqual(bike.stages(), [...STAGES.slice(0, index + 1), 'disconnect']);
    assert.equal(bike.listeners(), 0);
  });

  test(`${stage} の段階が期限のあとに終わっても、先へ進まずに切る`, async () => {
    let finish;
    const bike = fakeBike({ [stage]: () => new Promise((done) => { finish = done; }) });
    const { events, promise } = startWith(bike, { timeoutMs: 10 });
    assert.deepEqual(await promise, { result: 'failed', reason: `${LABELS[index]}: Timeout` });
    finish();
    await pause();
    // 期限のときと、遅れて終わったときの2回切る（遅れてつながった接続を残さない）
    assert.deepEqual(bike.stages(), [...STAGES.slice(0, index + 1), 'disconnect', 'disconnect']);
    assert.equal(bike.listeners(), 0);
    bike.notify('00 0B 77 08 0B');
    assert.deepEqual(events, ['connecting']);
  });
}

test('期限で諦めた処理が遅れて終わっても、つなぎ直した接続は切らない', async () => {
  let finishFirst;
  let count = 0;
  const bike = fakeBike({
    connect: () => {
      count += 1;
      return count === 1 ? new Promise((done) => { finishFirst = done; }) : undefined;
    },
  });
  assert.deepEqual(await startWith(bike, { timeoutMs: 10 }).promise, { result: 'failed', reason: '接続: Timeout' });
  const second = startWith(bike);
  assert.deepEqual(await second.promise, { result: 'connected' });
  finishFirst();
  await pause();
  assert.equal(bike.stages().filter((name) => name === 'disconnect').length, 1); // 期限のときの1回だけ
  bike.notify('00 0B 77 08 0B');
  assert.deepEqual(second.events, ['connecting', { speedKmh: 21.67 }]);
});

test('通知の2つ目の引数に、届いたままの中身を渡す', async () => {
  const bike = fakeBike();
  const raws = [];
  const { promise } = startWith(bike, { onData: (_, raw) => raws.push(raw) });
  await promise;
  bike.notify('00 0B 77 08 0B');
  assert.equal(raws.length, 1);
  assert.equal(raws[0], bike.characteristic.value);
});

test('中身の無い通知は飛ばし、次の通知は受け取る', async () => {
  const bike = fakeBike();
  const { events, promise } = startWith(bike);
  await promise;
  bike.characteristic.value = undefined;
  bike.characteristic.emit('characteristicvaluechanged');
  bike.notify('00 0B 77 08 0B');
  assert.deepEqual(events, ['connecting', { speedKmh: 21.67 }]);
});

test('想定外の機器でも、例外を外に出さずに失敗として返す', async () => {
  const device = { gatt: { connect: async () => ({}), disconnect: () => {} } };
  assert.deepEqual(await start(async () => device).promise, { result: 'failed', reason: '準備: 不明・object・部品なし' });
});

test('つなぐ途中で切れたら、切断の知らせではなく失敗として返す', async () => {
  const bike = fakeBike({ service: () => new Promise(() => {}) });
  const { events, promise } = startWith(bike);
  await pause();
  bike.device.emit('gattserverdisconnected');
  assert.deepEqual(await promise, { result: 'failed', reason: 'サービス: Disconnected' });
  assert.deepEqual(events, ['connecting']);
  assert.equal(bike.listeners(), 0);
});

test('つながったあとに切れたら1回だけ知らせ、そのあとの通知は受け取らない', async () => {
  const bike = fakeBike();
  const { events, promise } = startWith(bike);
  await promise;
  bike.device.emit('gattserverdisconnected');
  bike.device.emit('gattserverdisconnected');
  bike.notify('00 0B 77 08 0B');
  assert.deepEqual(events, ['connecting', 'lost']);
  assert.equal(bike.listeners(), 0);
});

test('つながったあとは、期限の時間を過ぎても切らない', async () => {
  const bike = fakeBike();
  const { promise } = startWith(bike, { timeoutMs: 10 });
  await promise;
  await pause(30);
  assert.equal(bike.stages().includes('disconnect'), false);
  assert.equal(bike.listeners(), 2);
});

test('種類名の無いエラーは、本文を出さず、決めた言葉に置き換える', async () => {
  const reasonFor = async (err) => (await start(async () => { throw err; }).promise).reason;
  assert.equal(await reasonFor('User cancelled 機器の名前'), '選択: 不明・string・取り消し');
  assert.equal(await reasonFor(new Error('機器の名前 timed out')), '選択: 不明・object・時間切れ');
  assert.equal(await reasonFor('機器の名前'), '選択: 不明・string・手がかりなし');
  assert.equal(await reasonFor(undefined), '選択: 不明・undefined・手がかりなし');
  assert.equal(await reasonFor(Object.create(null)), '選択: 不明・object・手がかりなし');
  assert.deepEqual(await start(async () => { throw 7; }).promise, { result: 'closed', reason: '番号 7' });
});
