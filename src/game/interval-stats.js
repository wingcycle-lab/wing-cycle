// 通知が届く間隔を、直近の決めた回数だけためて、回数・平均・最大を出す。時刻は引数で受け取る。

// これ以上空いた間隔は数えない。つなぎ直したときに、切れていた時間を間隔に入れないため
// （一時停止にする境目の10秒にそろえる）
const MAX_GAP_MS = 10000;

// size はためる回数。1 以上の整数にそろえる（数でなければ 20）
export function createIntervalStats(size = 20) {
  const limit = Number.isFinite(size) ? Math.max(1, Math.floor(size)) : 20;
  const gaps = [];
  let lastMs;

  return {
    record(nowMs) {
      const gap = lastMs === undefined ? undefined : nowMs - lastMs;
      // 時刻が戻ったときは、差を数えずに時刻だけ合わせ直す
      if (gap !== undefined && gap > 0 && gap < MAX_GAP_MS) {
        gaps.push(gap);
        if (gaps.length > limit) gaps.shift();
      }
      lastMs = nowMs;
    },
    summary() {
      if (gaps.length === 0) return { count: 0, averageMs: undefined, maxMs: undefined };
      const total = gaps.reduce((sum, gap) => sum + gap, 0);
      return { count: gaps.length, averageMs: total / gaps.length, maxMs: Math.max(...gaps) };
    },
  };
}
