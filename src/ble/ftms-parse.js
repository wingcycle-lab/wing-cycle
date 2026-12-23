// フィットネスバイクから届くデータ（FTMS の Indoor Bike Data、0x2AD2）を数値に直す。
// ブラウザの機能には触らないので、テストからそのまま呼べる。

// 数の読み方。どれもリトルエンディアン（下の桁のバイトが先に来る）
const uint8 = { size: 1, read: (view, at) => view.getUint8(at) };
const uint16 = { size: 2, read: (view, at) => view.getUint16(at, true) };
const sint16 = { size: 2, read: (view, at) => view.getInt16(at, true) };
const uint24 = { size: 3, read: (view, at) => view.getUint16(at, true) + view.getUint8(at + 2) * 0x10000 };

// 届く順に並べる。bit はその項目があることを示すフラグの位置、
// divisor は単位を直すための割る数、none は「値なし」を表す値
const FIELDS = [
  { bit: 0, key: 'speedKmh', type: uint16, divisor: 100 },
  { bit: 1, key: 'averageSpeedKmh', type: uint16, divisor: 100 },
  { bit: 2, key: 'cadenceRpm', type: uint16, divisor: 2 },
  { bit: 3, key: 'averageCadenceRpm', type: uint16, divisor: 2 },
  { bit: 4, key: 'distanceM', type: uint24 },
  { bit: 5, key: 'resistanceLevel', type: sint16 },
  { bit: 6, key: 'powerW', type: sint16 },
  { bit: 7, key: 'averagePowerW', type: sint16 },
  { bit: 8, key: 'energyKcal', type: uint16, none: 0xffff },
  { bit: 8, key: 'energyPerHourKcal', type: uint16, none: 0xffff },
  { bit: 8, key: 'energyPerMinuteKcal', type: uint8, none: 0xff },
  { bit: 9, key: 'heartRateBpm', type: uint8 },
  { bit: 10, key: 'mets', type: uint8, divisor: 10 },
  { bit: 11, key: 'elapsedS', type: uint16 },
  { bit: 12, key: 'remainingS', type: uint16 },
];

// 瞬間速度だけは意味が逆で、bit0 が 0 のときに届く
function isPresent(flags, bit) {
  const on = (flags & (1 << bit)) !== 0;
  return bit === 0 ? !on : on;
}

// DataView を受け取り、読めた項目だけを返す。届いていない項目のキーは作らない（0 と区別するため）。
// 途中で切れていたら、そこで読むのをやめる（その先は、どの項目の値か決められない）
export function parseIndoorBikeData(view) {
  const data = {};
  if (view.byteLength < 2) return data;
  const flags = view.getUint16(0, true);
  let at = 2;
  for (const { bit, key, type, divisor = 1, none } of FIELDS) {
    if (!isPresent(flags, bit)) continue;
    if (at + type.size > view.byteLength) break;
    const raw = type.read(view, at);
    at += type.size;
    if (raw !== none) data[key] = raw / divisor;
  }
  return data;
}
