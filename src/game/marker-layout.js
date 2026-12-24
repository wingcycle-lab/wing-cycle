// 目印（箱と円錐）の並び。どこまで飛んでも目印があるように、決まった区画の並びをくり返し、
// 機体にいちばん近い写しの位置に置く。three.js もブラウザの機能も使わない。長さはメートル。

export const TILE_METERS = 600; // くり返す区画の一辺。半分（300 m）は霧で完全に見えなくなる遠さ
export const MARKER_COUNT = 120;

// 種を固定した乱数（いつも同じ並びにするため）。0 以上 1 未満を返す
export function createRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 区画の中の決まった位置と、形（箱か円錐か）と大きさ
export function createMarkerLayout(count = MARKER_COUNT, seed = 24) {
  const random = createRandom(seed);
  const markers = [];
  for (let i = 0; i < count; i += 1) {
    markers.push({
      x: random() * TILE_METERS,
      z: random() * TILE_METERS,
      kind: i % 2 === 0 ? 'box' : 'cone',
      size: 4 + random() * 8, // 4〜12 m
    });
  }
  return markers;
}

// base を tile ずつずらした写しのうち、center にいちばん近いもの
export function nearestCopy(base, center, tile = TILE_METERS) {
  return base + tile * Math.round((center - base) / tile);
}
