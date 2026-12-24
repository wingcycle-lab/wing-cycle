// 試し用の入力（?debug=1 のときだけ使う）。バイクなしで速度を入れ、届いた通知と押したキーを記録欄に出す。
// 前半はブラウザに頼らない計算、後半（setupDebugPanel）が画面の部品を作る。
// 記録に出すのは通知の中身とキーの名前だけ。機器の名前や ID は扱わない。
import { formatSpeed } from '../ui/connect.js';
import { DEBUG_MAX_KMH } from '../game/speed-source.js';
import { createIntervalStats } from '../game/interval-stats.js';

const MAX_LOG_LINES = 50;
const INTERVAL_COUNT = 20; // 受信間隔を何回分ためるか

// 受信間隔の行。秒は小数2桁
export function describeIntervals({ count, averageMs, maxMs }) {
  if (count === 0) return '受信間隔 まだありません';
  const sec = (ms) => (ms / 1000).toFixed(2);
  return `受信間隔 平均 ${sec(averageMs)} 秒・最大 ${sec(maxMs)} 秒（直近 ${count} 回）`;
}

export function isDebug(search) {
  return new URLSearchParams(search).get('debug') === '1';
}

// DataView を "44 02 9a 08" のような形にする
export function toHex(view) {
  const bytes = [];
  for (let i = 0; i < view.byteLength; i += 1) bytes.push(view.getUint8(i).toString(16).padStart(2, '0'));
  return bytes.join(' ');
}

export function describeNotification(view, parsed) {
  const speed = parsed?.speedKmh === undefined ? '速度なし' : `${formatSpeed(parsed.speedKmh)} km/h`;
  return `受信 ${toHex(view)} → ${speed}`;
}

// 押しっぱなしの繰り返しは記録しない（null を返す）
export function describeKey(event) {
  if (event.repeat) return null;
  return `キー code=${event.code} key=${event.key}`;
}

// 新しい行を先頭に、決めた行数までためる
export function createLog(max = MAX_LOG_LINES) {
  const lines = [];
  return {
    lines,
    add(line) {
      lines.unshift(line);
      if (lines.length > max) lines.length = max;
    },
  };
}

const isShift = (event) => event.key === 'Shift';

const bikeLine = (kmh) => `バイク（なめらか） ${formatSpeed(kmh)} km/h`;

// 飛行の行。上下の速さは符号を付ける（+0.0 は高度を保っている）
export function describeFlight({ y, verticalMs }) {
  const vertical = Math.abs(verticalMs) < 0.05 ? '+0.0' : `${verticalMs > 0 ? '+' : ''}${verticalMs.toFixed(1)}`;
  return `高度 ${y.toFixed(1)} m・上下 ${vertical} m/s`;
}

// 毎フレーム呼ぶので、文字が変わったときだけ書き換える
function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

function el(doc, tag, props = {}) {
  return Object.assign(doc.createElement(tag), props);
}

// 試し用の欄を作って body に足す。返す onRaw は接続画面に、render は毎フレームの更新に渡す。
// now は通知が届いた時刻（ミリ秒）を返す関数（テストでは偽の時計を渡す）。
// readFlight は飛行の状態を返す関数（任意）。渡したときだけ高度の行を出す
export function setupDebugPanel(doc, win, speedSource, now = () => performance.now(), readFlight = undefined) {
  const log = createLog();
  const intervals = createIntervalStats(INTERVAL_COUNT);
  const panel = el(doc, 'aside', { className: 'debug' });
  panel.setAttribute('aria-label', 'デバッグ');
  const title = el(doc, 'h2', { textContent: 'デバッグ' });
  const label = el(doc, 'label', { textContent: '速さ（km/h）' });
  const slider = el(doc, 'input', { type: 'range', min: '0', max: String(DEBUG_MAX_KMH), step: '0.5', value: '0' });
  label.append(slider);
  const speed = el(doc, 'p', { className: 'debug-speed', textContent: `${formatSpeed(0)} km/h` });
  const hint = el(doc, 'p', { textContent: 'Shift を押している間は加速' });
  const bikeSpeed = el(doc, 'p', { className: 'debug-bike', textContent: bikeLine(0) });
  const intervalText = el(doc, 'p', { className: 'debug-interval', textContent: describeIntervals(intervals.summary()) });
  const logBox = el(doc, 'pre', { className: 'debug-log' });
  const flightText = readFlight ? el(doc, 'p', { className: 'debug-flight', textContent: describeFlight(readFlight()) }) : null;
  panel.append(title, label, speed, hint, bikeSpeed, ...(flightText ? [flightText] : []), intervalText, logBox);
  doc.body.append(panel);

  function addLine(line) {
    log.add(line);
    logBox.textContent = log.lines.join('\n'); // 文字として入れる（HTML として解釈させない）
  }

  slider.addEventListener('input', () => speedSource.setSlider(Number(slider.value)));
  win.addEventListener('keydown', (event) => {
    if (isShift(event)) speedSource.setBoost(true);
    const line = describeKey(event);
    if (line) addLine(line);
  });
  win.addEventListener('keyup', (event) => {
    if (isShift(event)) speedSource.setBoost(false);
  });
  // ほかの窓に移ると keyup が届かないので、離したことにする
  win.addEventListener('blur', () => speedSource.setBoost(false));

  return {
    // 通知のたびに呼ばれる（速度の無い通知も）。届く間隔は通知そのものの間隔なので、どれも数える
    onRaw(view, parsed) {
      intervals.record(now());
      intervalText.textContent = describeIntervals(intervals.summary());
      addLine(describeNotification(view, parsed));
    },
    render() {
      setText(speed, `${formatSpeed(speedSource.speedKmh)} km/h`);
      setText(bikeSpeed, bikeLine(speedSource.bikeKmh));
      if (flightText) setText(flightText, describeFlight(readFlight()));
    },
  };
}
