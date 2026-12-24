// 接続画面。バイクにつなぐボタンと、いまの状態、届いた速度を出す。
import { bluetoothSupported, connectBike } from '../ble/ftms.js';

const CONNECT = 'バイクに接続';
const RETRY = 'もう一度つなぐ';

// 状態ごとの表示。button が無い状態ではボタンを隠し、busy のあいだは押せない
export function describeState(state, reason) {
  switch (state) {
    case 'unsupported':
      return { text: 'このブラウザでは Bluetooth を使えません。iPhone では Bluefy で開いてください', button: CONNECT, busy: true };
    case 'choosing':
      return { text: 'バイクを選んでください', button: CONNECT, busy: true };
    case 'connecting':
      return { text: 'つないでいます…', button: CONNECT, busy: true };
    case 'connected':
      return { text: 'つながりました。ペダルを漕いでください', showSpeed: true };
    case 'receiving':
      return { text: 'つながっています', showSpeed: true };
    case 'closed':
      return {
        text: `バイクは選ばれませんでした${reason ? `（${reason}）` : ''}。候補に出なかったときは、上の1と2を確かめて、もう一度押してください`,
        button: CONNECT,
      };
    case 'failed':
      return { text: `つなげませんでした（${reason}）。上の1と2を確かめて、もう一度押してください`, button: RETRY };
    case 'lost':
      return { text: 'バイクとの接続が切れました', button: RETRY };
    default:
      return { text: '', button: CONNECT };
  }
}

export function formatSpeed(kmh) {
  return kmh === undefined ? '--.-' : kmh.toFixed(1);
}

// onSpeed(kmh): 速度の入った通知のたびに呼ぶ。onRaw(value, parsed): 通知が届くたびに呼ぶ（試し用の記録）
export function setupConnect(nav, doc, { onSpeed, onRaw } = {}) {
  const guide = doc.getElementById('connect-guide');
  const button = doc.getElementById('connect-button');
  const status = doc.getElementById('connect-status');
  const speedBox = doc.getElementById('speed');
  const speedValue = doc.getElementById('speed-value');
  let receiving = false;

  function show(state, reason) {
    const view = describeState(state, reason);
    // 通知のたびに同じ文を入れ直すと、読み上げが繰り返されることがある
    if (status.textContent !== view.text) status.textContent = view.text;
    button.hidden = !view.button;
    button.textContent = view.button ?? '';
    button.disabled = Boolean(view.busy);
    // つなぐ前の案内と速度は、入れ替わりに出す
    guide.hidden = Boolean(view.showSpeed);
    speedBox.hidden = !view.showSpeed;
  }

  function onData(parsed, value) {
    onRaw?.(value, parsed); // 速度の無い通知も記録に出すので、確かめる前に渡す
    const { speedKmh } = parsed;
    if (speedKmh === undefined) return; // 速度の入っていない通知では、表示を変えない
    onSpeed?.(speedKmh);
    receiving = true;
    speedValue.textContent = formatSpeed(speedKmh);
    show('receiving');
  }

  if (!bluetoothSupported(nav)) {
    show('unsupported');
    return;
  }
  show('idle');
  button.addEventListener('click', async () => {
    receiving = false;
    speedValue.textContent = formatSpeed();
    // 選択画面はタップの中でしか開けないので、ここより前で待たない
    const connecting = connectBike(nav, {
      onConnecting: () => show('connecting'),
      onData,
      onDisconnect: () => show('lost'),
    });
    show('choosing');
    const { result, reason } = await connecting;
    // 最初の通知のほうが先に届いていたら、速度の表示を残す
    if (!(result === 'connected' && receiving)) show(result, reason);
  });
}
