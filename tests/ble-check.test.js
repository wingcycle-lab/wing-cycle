// Bluetooth の確認を、本物の機器を使わずに偽の navigator で確かめる。
import test from 'node:test';
import assert from 'node:assert/strict';
import { bluetoothSupported, openBikePicker } from '../src/ble/check.js';

const fakeNav = (requestDevice) => ({ bluetooth: { requestDevice } });
const failWith = (name) => fakeNav(async () => {
  throw Object.assign(new Error('本文は出さない'), { name });
});

test('Web Bluetooth が使えるかを見分ける', () => {
  assert.equal(bluetoothSupported(fakeNav(() => {})), true);
  assert.equal(bluetoothSupported({}), false);
  assert.equal(bluetoothSupported({ bluetooth: {} }), false);
  assert.equal(bluetoothSupported(undefined), false);
});

test('共通のサービスだけを条件にして選択画面を開き、機器の情報は返さない', async () => {
  const calls = [];
  const result = await openBikePicker(fakeNav(async (options) => {
    calls.push(options);
    return { name: '機器の名前', id: '機器の ID' };
  }));
  assert.deepEqual(calls, [{ filters: [{ services: [0x1826] }] }]);
  assert.deepEqual(result, { result: 'selected' });
});

test('選択画面が閉じられたら closed を返す', async () => {
  assert.deepEqual(await openBikePicker(failWith('NotFoundError')), { result: 'closed' });
});

test('失敗したら、決めておいた種類名だけを返す', async () => {
  assert.deepEqual(await openBikePicker(failWith('SecurityError')), { result: 'failed', reason: 'SecurityError' });
  assert.deepEqual(await openBikePicker(failWith('SomethingElse')), { result: 'failed', reason: '不明' });
});
