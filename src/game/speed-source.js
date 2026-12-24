// 速度の元。バイクの速度と、試し用（?debug=1）の速度のどちらを使うかを、ここ1か所で決める。
// ゲーム側は speedKmh だけを読む。値の単位はすべて km/h。ブラウザの機能は使わない。

export const DEBUG_MAX_KMH = 40; // つまみと Shift の加速の上限
// バイクの速度をなめらかにする強さ（秒）。この時間で差の約6割、3倍の時間で約95%を詰める。
// 速度は1秒前後ごとに届くので、次が届くころにほぼ追いつく値にしている（あとで調整パネルから変える）
export const SMOOTHING_SECONDS = 0.5;
const BOOST_KMH_PER_SECOND = 8; // Shift を押している間に上がる速さ（離すと同じ速さで戻る）
const MAX_DT_SECONDS = 0.25; // タブが隠れて戻ったときなどに、速度が跳ねないように切る
const SNAP_KMH = 0.01; // 目標との差がこれより小さければ、目標にそろえる

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);

// 繰り返しの描画で渡される累積の時刻（ミリ秒）から、前のフレームとの差（秒）を出す。最初は 0
export function createFrameDelta() {
  let lastMs;
  return (nowMs) => {
    const dt = lastMs === undefined ? 0 : (nowMs - lastMs) / 1000;
    lastMs = nowMs;
    return dt;
  };
}

// current を target へ近づける。1秒に何回描いても、同じ時間がたてば同じ値になる形にしている
// 時間差が 0 以下・数でないときは動かさず、強さが 0 以下のときは目標へすぐそろえる
export function smoothToward(current, target, dtSeconds, timeConstantSeconds) {
  if (!isNumber(dtSeconds) || dtSeconds <= 0) return current;
  if (!isNumber(timeConstantSeconds) || timeConstantSeconds <= 0) return target;
  const next = current + (target - current) * (1 - Math.exp(-dtSeconds / timeConstantSeconds));
  return Math.abs(target - next) < SNAP_KMH ? target : next;
}

export function createSpeedSource({ debug }) {
  const source = debug ? 'debug' : 'bike'; // どちらを使うかは、ここだけで決める
  let bikeTargetKmh = 0; // バイクから最後に届いた速度。接続が切れても 0 にしない
  let bikeKmh = 0; // 目標へなめらかに近づけたバイクの速度
  let sliderKmh = 0;
  let boost = false;
  let extraKmh = 0; // Shift で上乗せしている分。つまみを動かしたら、つまみの値はすぐ効く

  return {
    source,
    // 受信した速度は補間を通す。試し用の速度は画面で作るもので、Shift の加速が段差なく動くので補間しない
    get speedKmh() {
      return source === 'debug' ? Math.min(DEBUG_MAX_KMH, sliderKmh + extraKmh) : bikeKmh;
    },
    // 速度の元にかかわらず読める、なめらかにしたバイクの速度（試し用の欄で確かめるため）
    get bikeKmh() {
      return bikeKmh;
    },
    // 目標を変えるだけ。実際の速度は update のたびに近づく
    setBikeSpeed(kmh) {
      if (isNumber(kmh)) bikeTargetKmh = kmh;
    },
    setSlider(kmh) {
      if (isNumber(kmh)) sliderKmh = clamp(kmh, 0, DEBUG_MAX_KMH);
    },
    setBoost(on) {
      boost = Boolean(on);
    },
    update(dtSeconds) {
      const dt = clamp(isNumber(dtSeconds) ? dtSeconds : 0, 0, MAX_DT_SECONDS);
      bikeKmh = smoothToward(bikeKmh, bikeTargetKmh, dt, SMOOTHING_SECONDS);
      const step = BOOST_KMH_PER_SECOND * dt * (boost ? 1 : -1);
      // 合計が上限を超えないよう、上乗せできる分を「上限 − つまみ」までにする
      extraKmh = clamp(extraKmh + step, 0, DEBUG_MAX_KMH - sliderKmh);
    },
  };
}
