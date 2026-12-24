// 飛行の計算。漕ぐ速さ（km/h）と操縦（左右・上下 -1〜1）から、機体の位置・向き・傾きを進める。
// three.js もブラウザの機能も使わない。長さはメートル、時間は秒、角度はラジアン（設定値は度で書く）。
// 向き（heading）は真上から見た角度で、0 のとき −z の方向へ進む。上は +y。
import { smoothToward } from './speed-source.js';

// 飛び方の設定値。ここ1か所にまとめる（あとで調整パネルから変える）
export const DEFAULT_FLIGHT_SETTINGS = Object.freeze({
  // 速さ（km/h）→ 上下の速さ（m/s）の折れ線。点の間はまっすぐつなぎ、両端より外は端の値
  // 10 未満: 失速して落ちる／10〜17: ゆるく下がる／17〜25: 高度を保つ／25 超: 上がる
  climbCurve: Object.freeze([[0, -6], [10, -3], [17, 0], [25, 0], [35, 4], [40, 5]]),
  forwardScale: 2, // 前に進む速さ = km/h ÷ 3.6 × この倍率。実際の速さのままだと遅く感じるため
  minForwardMs: 4, // 止まっても、この速さで前へ滑りながら落ちる
  pitchClimbMs: 3, // 上下の操縦を最大にしたときに足す上下の速さ
  turnRateDeg: 50, // 左右の操縦を最大にしたときの、1秒に曲がる角度
  maxBankDeg: 35, // 左右の操縦を最大にしたときの傾き
  climbSmoothingSeconds: 0.6, // 上下の速さが目標へ近づく強さ
  bankSmoothingSeconds: 0.3, // 傾きが目標へ近づく強さ
  minAltitude: 2, // 高度の下限（地面との本格的な当たりは、あとで作る）
  maxAltitude: 150, // 高度の上限
  startAltitude: 30,
});

const MAX_DT_SECONDS = 0.25; // タブが隠れて戻ったときなどに、位置が跳ねないように切る
const MAX_PITCH_RAD = (30 * Math.PI) / 180; // 見た目の機首の角度の上限

const toRad = (deg) => (deg * Math.PI) / 180;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const axis = (value) => (isNumber(value) ? clamp(value, -1, 1) : 0);

// 速さ（km/h）から、目標の上下の速さ（m/s）を折れ線で求める。数でない速さは 0 km/h とみなす
export function climbRateFromSpeed(kmh, curve = DEFAULT_FLIGHT_SETTINGS.climbCurve) {
  const speed = isNumber(kmh) ? kmh : 0;
  if (speed <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i += 1) {
    const [x1, y1] = curve[i];
    if (speed <= x1) {
      const [x0, y0] = curve[i - 1];
      return y0 + ((y1 - y0) * (speed - x0)) / (x1 - x0);
    }
  }
  return curve[curve.length - 1][1];
}

// 前に進む速さ（m/s）
export function forwardSpeedFromKmh(kmh, settings = DEFAULT_FLIGHT_SETTINGS) {
  const speed = isNumber(kmh) ? Math.max(0, kmh) : 0;
  return Math.max(settings.minForwardMs, (speed / 3.6) * settings.forwardScale);
}

// 設定は毎回読むので、あとから settings の中身を変えればすぐ効く
export function createFlight(settings = DEFAULT_FLIGHT_SETTINGS) {
  const state = {};

  function reset() {
    Object.assign(state, {
      x: 0,
      y: settings.startAltitude,
      z: 0,
      heading: 0,
      bank: 0, // 右に曲がるとき負（右の翼が下がる）
      pitch: 0, // 見た目だけの機首の角度。いつも進んでいる向き（上り・下り）を写す
      verticalMs: 0,
      forwardMs: settings.minForwardMs,
    });
  }
  reset();

  // axes は { turn, pitch }（-1〜1）。turn が +1 で右へ、pitch が +1 で上へ
  function update(dtSeconds, kmh, axes = {}) {
    const dt = clamp(isNumber(dtSeconds) ? dtSeconds : 0, 0, MAX_DT_SECONDS);
    if (dt === 0) return;
    const turn = axis(axes.turn);
    const pitchInput = axis(axes.pitch);

    state.forwardMs = forwardSpeedFromKmh(kmh, settings);

    // 漕ぐ強さで決まる分と、上下の操縦の分を1つの上下の速さに合わせる
    const targetVertical = climbRateFromSpeed(kmh, settings.climbCurve) + pitchInput * settings.pitchClimbMs;
    const before = state.verticalMs;
    const after = smoothToward(before, targetVertical, dt, settings.climbSmoothingSeconds);
    state.verticalMs = after;

    state.heading -= turn * toRad(settings.turnRateDeg) * dt;
    state.bank = smoothToward(state.bank, -turn * toRad(settings.maxBankDeg), dt, settings.bankSmoothingSeconds);

    // 上下は前後の速さの平均で進める（台形の足し方。1秒に描く回数が違っても、高度の差が小さい）
    state.x -= Math.sin(state.heading) * state.forwardMs * dt;
    state.z -= Math.cos(state.heading) * state.forwardMs * dt;
    state.y += ((before + after) / 2) * dt;

    // 境を越えた分は持ち越さず、境で止める。境に着いたあとは、1秒に描く回数にかかわらず同じ状態になる
    if (state.y <= settings.minAltitude) {
      state.y = settings.minAltitude;
      state.verticalMs = Math.max(0, state.verticalMs);
    } else if (state.y >= settings.maxAltitude) {
      state.y = settings.maxAltitude;
      state.verticalMs = Math.min(0, state.verticalMs);
    }

    state.pitch = clamp(Math.atan2(state.verticalMs, state.forwardMs), -MAX_PITCH_RAD, MAX_PITCH_RAD);
  }

  return { state, update, reset };
}
