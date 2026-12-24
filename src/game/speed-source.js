// 速度の元。バイクの速度と、試し用（?debug=1）の速度のどちらを使うかを、ここ1か所で決める。
// ゲーム側は speedKmh だけを読む。値の単位はすべて km/h。ブラウザの機能は使わない。

export const DEBUG_MAX_KMH = 40; // つまみと Shift の加速の上限
const BOOST_KMH_PER_SECOND = 8; // Shift を押している間に上がる速さ（離すと同じ速さで戻る）
const MAX_DT_SECONDS = 0.25; // タブが隠れて戻ったときなどに、速度が跳ねないように切る

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// 繰り返しの描画で渡される累積の時刻（ミリ秒）から、前のフレームとの差（秒）を出す。最初は 0
export function createFrameDelta() {
  let lastMs;
  return (nowMs) => {
    const dt = lastMs === undefined ? 0 : (nowMs - lastMs) / 1000;
    lastMs = nowMs;
    return dt;
  };
}

export function createSpeedSource({ debug }) {
  const source = debug ? 'debug' : 'bike'; // どちらを使うかは、ここだけで決める
  let bikeKmh = 0;
  let sliderKmh = 0;
  let boost = false;
  let extraKmh = 0; // Shift で上乗せしている分。つまみを動かしたら、つまみの値はすぐ効く

  return {
    source,
    get speedKmh() {
      return source === 'debug' ? Math.min(DEBUG_MAX_KMH, sliderKmh + extraKmh) : bikeKmh;
    },
    setBikeSpeed(kmh) {
      if (typeof kmh === 'number' && Number.isFinite(kmh)) bikeKmh = kmh;
    },
    setSlider(kmh) {
      if (typeof kmh === 'number' && Number.isFinite(kmh)) sliderKmh = clamp(kmh, 0, DEBUG_MAX_KMH);
    },
    setBoost(on) {
      boost = Boolean(on);
    },
    update(dtSeconds) {
      const dt = clamp(Number.isFinite(dtSeconds) ? dtSeconds : 0, 0, MAX_DT_SECONDS);
      const step = BOOST_KMH_PER_SECOND * dt * (boost ? 1 : -1);
      // 合計が上限を超えないよう、上乗せできる分を「上限 − つまみ」までにする
      extraKmh = clamp(extraKmh + step, 0, DEBUG_MAX_KMH - sliderKmh);
    },
  };
}
