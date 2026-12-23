// バイクから届くデータの解読を、実機で記録したデータと、手で作ったデータで確かめる。
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseIndoorBikeData } from '../src/ble/ftms-parse.js';

// '00 0B 77' のような16進の並びを、バイクから届くのと同じ DataView にする
const bytes = (hex) => Uint8Array.from(hex.split(' ').filter(Boolean), (h) => parseInt(h, 16));
const parse = (hex) => parseIndoorBikeData(new DataView(bytes(hex).buffer));

// すべての項目が入ったデータ。項目ごとに違う値にして、位置のずれを見つけられるようにする
const FULL = [
  'FE 1F', // フラグ: bit1〜bit12 が 1、bit0 は 0（瞬間速度あり）
  '77 08', '98 08', 'B5 00', 'A0 00', '45 23 01', 'FD FF', '96 00', 'F6 FF',
  '2C 01', 'F4 01', '08', '7B', '55', '58 02', '84 03',
].join(' ');
// FULL の先頭から何バイトあれば、どの項目まで読めるか
const FULL_FIELDS = [
  [4, 'speedKmh', 21.67],
  [6, 'averageSpeedKmh', 22],
  [8, 'cadenceRpm', 90.5],
  [10, 'averageCadenceRpm', 80],
  [13, 'distanceM', 74565],
  [15, 'resistanceLevel', -3],
  [17, 'powerW', 150],
  [19, 'averagePowerW', -10],
  [21, 'energyKcal', 300],
  [23, 'energyPerHourKcal', 500],
  [24, 'energyPerMinuteKcal', 8],
  [25, 'heartRateBpm', 123],
  [26, 'mets', 8.5],
  [28, 'elapsedS', 600],
  [30, 'remainingS', 900],
];
const fullUpTo = (length) => Object.fromEntries(
  FULL_FIELDS.filter(([end]) => end <= length).map(([, key, value]) => [key, value]),
);

test('実機で記録した3例から速度を読む', () => {
  // 記録は5バイト目（エネルギー合計の片方のバイト）で切れているので、読めるのは速度だけ
  assert.deepEqual(parse('00 0B 77 08 0B'), { speedKmh: 21.67 });
  assert.deepEqual(parse('00 0B 2F 08 0C'), { speedKmh: 20.95 });
  assert.deepEqual(parse('00 0B 00 00 0D'), { speedKmh: 0 });
});

test('実機と同じ組み合わせで、速度の後ろの項目も正しい位置から読む', () => {
  assert.deepEqual(parse('00 0B 77 08 0B 00 F4 01 08 7B 58 02'), {
    speedKmh: 21.67,
    energyKcal: 11,
    energyPerHourKcal: 500,
    energyPerMinuteKcal: 8,
    heartRateBpm: 123,
    elapsedS: 600,
  });
});

test('bit0 が 1 のときは瞬間速度が無く、次の項目から始まる', () => {
  assert.deepEqual(parse('01 00'), {});
  assert.deepEqual(parse('03 00 98 08'), { averageSpeedKmh: 22 });
});

const SINGLE_FIELDS = [
  ['bit1 平均速度', '02 00 77 08 98 08', { averageSpeedKmh: 22 }],
  ['bit2 瞬間ケイデンス', '04 00 77 08 B5 00', { cadenceRpm: 90.5 }],
  ['bit3 平均ケイデンス', '08 00 77 08 A0 00', { averageCadenceRpm: 80 }],
  ['bit4 総距離', '10 00 77 08 45 23 01', { distanceM: 74565 }],
  ['bit5 負荷レベル', '20 00 77 08 FD FF', { resistanceLevel: -3 }],
  ['bit6 瞬間パワー', '40 00 77 08 38 FF', { powerW: -200 }],
  ['bit7 平均パワー', '80 00 77 08 F6 FF', { averagePowerW: -10 }],
  ['bit8 エネルギー', '00 01 77 08 2C 01 F4 01 08',
    { energyKcal: 300, energyPerHourKcal: 500, energyPerMinuteKcal: 8 }],
  ['bit9 心拍', '00 02 77 08 7B', { heartRateBpm: 123 }],
  ['bit10 METs', '00 04 77 08 55', { mets: 8.5 }],
  ['bit11 経過時間', '00 08 77 08 58 02', { elapsedS: 600 }],
  ['bit12 残り時間', '00 10 77 08 84 03', { remainingS: 900 }],
];
for (const [name, hex, expected] of SINGLE_FIELDS) {
  test(`1項目だけのデータを読む: ${name}`, () => {
    assert.deepEqual(parse(hex), { speedKmh: 21.67, ...expected });
  });
}

test('離れた項目が同時にあるデータを読む（速度・距離・エネルギー・心拍・経過時間）', () => {
  assert.deepEqual(parse('10 0B 77 08 45 23 01 2C 01 F4 01 08 7B 58 02'), {
    speedKmh: 21.67,
    distanceM: 74565,
    energyKcal: 300,
    energyPerHourKcal: 500,
    energyPerMinuteKcal: 8,
    heartRateBpm: 123,
    elapsedS: 600,
  });
});

test('すべての項目があるデータを読む', () => {
  assert.equal(bytes(FULL).length, 30);
  assert.deepEqual(parse(FULL), fullUpTo(30));
});

test('どこで切れていても、例外にせず、そこまでに読めた項目だけを返す', () => {
  const all = bytes(FULL);
  for (let length = 0; length < all.length; length++) {
    const cut = new DataView(all.slice(0, length).buffer);
    assert.deepEqual(parseIndoorBikeData(cut), fullUpTo(length), `${length} バイト`);
  }
});

test('エネルギーが「値なし」なら返さず、後ろの項目は読む', () => {
  assert.deepEqual(parse('00 03 77 08 FF FF FF FF FF 7B'), { speedKmh: 21.67, heartRateBpm: 123 });
});

test('大きなデータの途中を指す DataView でも、その範囲だけを読む', () => {
  const packed = bytes('AA AA AA 00 02 77 08 7B BB BB');
  assert.deepEqual(parseIndoorBikeData(new DataView(packed.buffer, 3, 5)), { speedKmh: 21.67, heartRateBpm: 123 });
  // 範囲の外にはバイトが続いているが、心拍は範囲の中に無いので読まない
  assert.deepEqual(parseIndoorBikeData(new DataView(packed.buffer, 3, 4)), { speedKmh: 21.67 });
});

test('未使用のフラグと、後ろの余分なバイトは無視する', () => {
  assert.deepEqual(parse('00 E0 77 08 12 34'), { speedKmh: 21.67 });
});
