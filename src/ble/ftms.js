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

function failure(err) {
  return { result: 'failed', reason: KNOWN_ERRORS.includes(err?.name) ? err.name : '不明' };
}

export function bluetoothSupported(nav) {
  return typeof nav?.bluetooth?.requestDevice === 'function';
}

// 必ずボタンのタップの中で直接呼ぶこと（ブラウザの決まり。だから requestDevice より前で待たない）。
// 結果は { result: 'connected' | 'closed' | 'failed', reason } で返す。Bluetooth の失敗も例外にせず、ここで返す
export async function connectBike(nav, { onConnecting, onData, onDisconnect, timeoutMs = 15000 }) {
  let device;
  try {
    device = await nav.bluetooth.requestDevice({
      filters: [{ services: [FITNESS_MACHINE_SERVICE] }],
      optionalServices: [FITNESS_MACHINE_SERVICE],
    });
  } catch (err) {
    // 自分で閉じたときも、機器が見つからなかったときも同じエラーになり、区別できない
    return err?.name === 'NotFoundError' ? { result: 'closed' } : failure(err);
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
  let characteristic;
  let giveUp;
  const interrupted = new Promise((_, reject) => { giveUp = reject; });
  const timer = setTimeout(() => giveUp(namedError('Timeout')), timeoutMs);

  function onValue({ target: { value } }) {
    if (value) onData(parseIndoorBikeData(value)); // 中身の無い通知は飛ばす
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
    const server = await step(device.gatt.connect());
    const service = await step(server.getPrimaryService(FITNESS_MACHINE_SERVICE));
    characteristic = await step(service.getCharacteristic(INDOOR_BIKE_DATA));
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
    return failure(err);
  }
}
