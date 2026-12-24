// フィットネスバイクとの接続と、速度などの通知の購読。
// 受け取るだけで、バイクの設定や負荷を変える処理は書かない。
// 選んだ機器の名前や ID、エラーの本文は、画面にも記録にも出さない。
import { parseIndoorBikeData } from './ftms-parse.js';

const FITNESS_MACHINE_SERVICE = 0x1826; // フィットネス機器に共通のサービス
const INDOOR_BIKE_DATA = 0x2ad2; // 速度などが届く通知

// 画面に出してよいエラーの種類。これ以外は「不明」にまとめる
const KNOWN_ERRORS = [
  'AbortError', 'InvalidStateError', 'NetworkError', 'NotAllowedError', 'NotFoundError',
  'NotSupportedError', 'SecurityError', 'Timeout', 'Disconnected',
];

const namedError = (name) => Object.assign(new Error(name), { name });

// ブラウザによっては、種類名の無いエラーや、ただの文字が返る。
// 本文には機器の名前が入りうるので出さず、当てはまる言葉だけを出す
const ERROR_HINTS = [
  [/cancel/i, '取り消し'],
  [/not a function|undefined|null/i, '部品なし'],
  [/time(d)? ?out/i, '時間切れ'],
  [/pair|encrypt|authenti/i, 'ペアリング'],
  [/permission|denied|authoriz/i, '許可なし'],
  [/not connected|disconnect/i, '未接続'],
  [/not found|no (such )?(device|service|characteristic)/i, '見つからない'],
  [/support/i, '未対応'],
];

function errorKind(err) {
  if (KNOWN_ERRORS.includes(err?.name)) return err.name;
  const message = typeof err === 'string' ? err : err?.message;
  const hint = typeof message === 'string' && ERROR_HINTS.find(([pattern]) => pattern.test(message))?.[1];
  return `不明・${typeof err}・${hint || '手がかりなし'}`;
}

// stage は、失敗したときに最後に始めていた処理
function failure(stage, err) {
  return { result: 'failed', reason: `${stage}: ${errorKind(err)}` };
}

export function bluetoothSupported(nav) {
  return typeof nav?.bluetooth?.requestDevice === 'function';
}

// 必ずボタンのタップの中で直接呼ぶこと（ブラウザの決まり。だから requestDevice より前で待たない）。
// 結果は { result: 'connected' | 'closed' | 'failed', reason } で返す。Bluetooth の失敗も例外にせず、ここで返す
export async function connectBike(nav, { onConnecting, onData, onDisconnect, timeoutMs = 15000 }) {
  let device;
  try {
    // filters に書いたサービスは、つないだあとも使える。同じものを optionalServices にも書くと
    // 選択画面が出ないブラウザがある疑いがあるので、書かない
    device = await nav.bluetooth.requestDevice({ filters: [{ services: [FITNESS_MACHINE_SERVICE] }] });
  } catch (err) {
    // 自分で閉じたときも、機器が見つからなかったときも同じエラーになり、区別できない
    if (err?.name === 'NotFoundError') return { result: 'closed' };
    // 閉じたことを、エラーではなく番号だけで返すブラウザがある。別の理由の番号と見分けられるよう、番号も渡す
    if (typeof err === 'number') return { result: 'closed', reason: `番号 ${err}` };
    return failure('選択', err);
  }
  onConnecting();
  return subscribe(device, { onData, onDisconnect, timeoutMs });
}

// いま使っている（つなぎかけも含む）機器。前にやめた処理が遅れて終わったとき、
// つなぎ直した新しい接続まで切らないために見る
const inUse = new WeakSet();

async function subscribe(device, { onData, onDisconnect, timeoutMs }) {
  let active = true; // 失敗・期限切れ・切断のあとは false。遅れて終わった処理を先へ進めないため
  let connected = false;
  let stage = '準備';
  let characteristic;
  let giveUp;
  const interrupted = new Promise((_, reject) => { giveUp = reject; });
  const timer = setTimeout(() => giveUp(namedError('Timeout')), timeoutMs);

  function onValue({ target: { value } }) {
    // 中身の無い通知は飛ばす。2つ目は届いたままの中身（試し用の記録に出す）
    if (value) onData(parseIndoorBikeData(value), value);
  }

  // バイクは同時に1つとしかつながれないので、使わなくなった接続は必ず切る（購読もそこで終わる）。
  // つなぎかけのときに呼ぶと、その処理が取り消される
  function hangUp() {
    try {
      device.gatt.disconnect();
    } catch {
      // もう切れているなら、それでよい
    }
  }

  function cleanUp() {
    active = false;
    inUse.delete(device);
    clearTimeout(timer);
    characteristic?.removeEventListener('characteristicvaluechanged', onValue);
    device.removeEventListener?.('gattserverdisconnected', onLost);
    hangUp();
  }

  function onLost() {
    if (!connected) {
      giveUp(namedError('Disconnected'));
      return;
    }
    cleanUp();
    onDisconnect();
  }

  // 1段階ずつ終わりを待つ。待つ間にやめていたら、切って止まる
  async function step(work) {
    const value = await work;
    if (!active) {
      if (!inUse.has(device)) hangUp();
      throw namedError('AbortError');
    }
    return value;
  }

  async function open() {
    stage = '接続';
    const server = await step(device.gatt.connect());
    stage = 'サービス';
    const service = await step(server.getPrimaryService(FITNESS_MACHINE_SERVICE));
    stage = '項目';
    characteristic = await step(service.getCharacteristic(INDOOR_BIKE_DATA));
    stage = '通知';
    characteristic.addEventListener('characteristicvaluechanged', onValue);
    await step(characteristic.startNotifications());
    connected = true;
    clearTimeout(timer);
  }

  inUse.add(device);
  try {
    device.addEventListener('gattserverdisconnected', onLost);
    await Promise.race([open(), interrupted]);
    return { result: 'connected' };
  } catch (err) {
    cleanUp();
    return failure(stage, err);
  }
}
