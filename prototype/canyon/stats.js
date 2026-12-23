// 描画の速さの集計と判定。three.js にもブラウザにも頼らない。

const SLOW_FRAME_MS = 40;
const HITCH_MS = 100;
const CAPPED_FPS = 55; // これ以上は、画面の更新の上限（多くは 60 回/秒）に隠れて差が見えない

// いま描くかを決める。rate が 60 なら毎回、30 なら前に描いてから約 1/30 秒たったときだけ描く。
// 画面の更新の時刻は少し前後するので、4 ミリ秒の余裕をみる
export function isTimeToDraw(time, lastDrawn, rate) {
  return rate >= 60 || time - lastDrawn >= 1000 / rate - 4;
}

// 描いた時刻（ミリ秒）の並びから、区間 [from, to) の中で始まったコマの時間を取り出す。
// 終わりをまたぐ長いコマも、始まった側の区間に入れる（捨てると、引っかかりが消えて実際より良く見える）
export function frameTimes(timestamps, from = -Infinity, to = Infinity) {
  const times = [];
  for (let i = 1; i < timestamps.length; i++) {
    if (timestamps[i - 1] >= from && timestamps[i - 1] < to) times.push(timestamps[i] - timestamps[i - 1]);
  }
  return times;
}

// コマの時間（ミリ秒）の並びをまとめる。コマが無いときは null
export function summarize(times) {
  if (times.length === 0) return null;
  const total = times.reduce((sum, t) => sum + t, 0);
  const slow = times.reduce((sum, t) => (t > SLOW_FRAME_MS ? sum + t : sum), 0);
  const sorted = [...times].sort((a, b) => a - b);
  return {
    fps: times.length / (total / 1000),
    p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
    slowShare: slow / total,
    hitches: times.filter((t) => t > HITCH_MS).length,
  };
}

const reachesTarget = (r) => r.fps >= 58 && r.p95 <= 20 && r.slowShare <= 0.01;
const reachesMinimum = (r) => r.fps >= 30 && r.p95 <= 40 && r.slowShare <= 0.05 && r.hitches <= 1;

// 持続計測の判定。すべての周が条件を全部満たしたときだけ達成とする
export function judgeLaps(laps) {
  if (laps.length === 0 || laps.some((r) => r === null)) return 'unknown';
  if (laps.every(reachesTarget)) return 'target';
  if (laps.every(reachesMinimum)) return 'minimum';
  return 'below';
}

const averageFps = (rows) => rows.reduce((sum, r) => sum + r.fps, 0) / rows.length;

// 最後の3周の平均が、最初の3周より 10% 以上低いか
export function isDeclining(laps) {
  if (laps.length < 6 || laps.some((r) => r === null)) return false;
  return averageFps(laps.slice(-3)) <= averageFps(laps.slice(0, 3)) * 0.9;
}

// 2つの fps の違い（大きい方に対する割合）
const gap = (a, b) => Math.abs(a - b) / Math.max(a, b);

// 診断の最初と最後の基準が 20% 以上違えば、その回の比較は使わない
export function isDriftTooLarge(firstBase, lastBase) {
  return gap(firstBase, lastBase) >= 0.2;
}

// 効果を切ったときの差を、前後の基準の平均と比べる
export function compareEffect(baseBefore, off, baseAfter) {
  if (baseBefore >= CAPPED_FPS || baseAfter >= CAPPED_FPS) return { result: 'capped' };
  const difference = off - (baseBefore + baseAfter) / 2;
  if (gap(baseBefore, baseAfter) >= 0.1 || Math.abs(difference) < Math.abs(baseBefore - baseAfter)) {
    return { result: 'unclear' };
  }
  return { result: 'measured', difference };
}

// 診断に使う画面の細かさを選ぶ。rows は細かさの小さい順の [{ scale, fps }]
export function pickDiagnosisScale(rows) {
  return (rows.find((r) => r.fps < CAPPED_FPS) ?? rows.at(-1)).scale;
}
