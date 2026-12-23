// 試作の渓谷の形と、カメラの道筋の計算。three.js には頼らない。
// 座標の単位は m。x = 谷の左右、y = 上、z = 谷の奥行き。川の水面が y = 0。

export const LAP_SECONDS = 60;
export const VALLEY_HALF_LENGTH = 420;
export const VALLEY_HALF_WIDTH = 190;

const SEED = 20261;

// ---- 乱数と凹凸 ----

// 格子点ごとに決まった値（0〜1）を返す。同じ種なら、いつも同じ値になる
function latticeValue(ix, iz, seed) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

const fade = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (t) => Math.min(1, Math.max(0, t));
const smoothstep = (from, to, v) => fade(clamp01((v - from) / (to - from)));

// なめらかな凹凸（0〜1）
export function valueNoise(x, z, seed = SEED) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const tx = fade(x - ix);
  const tz = fade(z - iz);
  return lerp(
    lerp(latticeValue(ix, iz, seed), latticeValue(ix + 1, iz, seed), tx),
    lerp(latticeValue(ix, iz + 1, seed), latticeValue(ix + 1, iz + 1, seed), tx),
    tz,
  );
}

// 大きな凹凸に小さな凹凸を重ねる（0〜1）
export function layeredNoise(x, z, seed = SEED, layers = 4) {
  let sum = 0;
  let total = 0;
  let size = 1;
  for (let i = 0; i < layers; i++) {
    sum += valueNoise(x / size, z / size, seed + i) * size;
    total += size;
    size /= 2;
  }
  return sum / total;
}

// ---- 地面と崖 ----

export const RIVER_HALF_WIDTH = 13;
export const WATER_LEVEL = 0;

export function riverCenterX(z) {
  return 9 * Math.sin(z / 95);
}

// 崖の足元の位置（谷の中央からの距離）。side は右が 1、左が -1
export function wallFootX(z, side) {
  return 80 + 16 * layeredNoise(z / 45, side * 50, SEED + 10);
}

// 地面の高さ。崖もこの関数に含む
export function groundHeight(x, z) {
  const side = x < 0 ? -1 : 1;
  const fromRiver = Math.abs(x - riverCenterX(z));
  const bank = smoothstep(RIVER_HALF_WIDTH - 4, RIVER_HALF_WIDTH + 12, fromRiver);
  const intoWall = Math.abs(x) - wallFootX(z, side);
  // 崖の足元には、崩れた岩がたまった斜面を作る
  const talus = 10 * smoothstep(-26, 2, intoWall) * layeredNoise(x / 15, z / 15, SEED + 21);
  const floor = lerp(-3, 1.5 + 5.5 * layeredNoise(x / 20, z / 20, SEED + 20) + talus, bank);

  if (intoWall <= 0) return floor;
  const top = 95 + 50 * layeredNoise(x / 70, z / 70, SEED + 30);
  // 崖の途中に段を作り、地層らしく見せる
  const lower = smoothstep(0, 9, intoWall) * 0.55;
  const upper = smoothstep(15, 25, intoWall) * 0.45;
  return floor + (top - floor) * (lower + upper);
}

// ---- 岩の柱・石の門・滝 ----

export const GATE_Z = -40;

// 岩の柱。r は凹凸のいちばん出っ張った所までの半径、top はてっぺんの高さ
export const PILLARS = [
  { x: 4, z: 92, r: 15, top: 78 },
  { x: -10, z: 150, r: 11, top: 52 },
  { x: 9, z: -128, r: 17, top: 92 },
  { x: -7, z: -172, r: 10, top: 46 },
  { x: 74, z: 48, r: 13, top: 66 },
  { x: -75, z: 118, r: 14, top: 74 },
  { x: -73, z: -98, r: 12, top: 60 },
  { x: 76, z: -150, r: 14, top: 82 },
];

// 門の中央の下で滝を支える、3段の岩
export const FALL_STEPS = [
  { x: 0, z: GATE_Z, r: 16, top: 22 },
  { x: 0, z: GATE_Z, r: 11, top: 44 },
  { x: 0, z: GATE_Z, r: 7, top: 74 },
];

// 谷をまたぐ、傾いた一枚岩（z 軸まわりに tilt だけ回した箱）と、両端を支える岩
export const GATE_SLAB = { x: 0, y: 77, z: GATE_Z, halfX: 96, halfY: 9, halfZ: 11, tilt: 0.1 };
export const GATE_LEGS = [
  { x: -82, z: GATE_Z, r: 16, top: 76 },
  { x: 82, z: GATE_Z, r: 16, top: 92 },
];

// 3段の滝（z が一定の、縦の板）
export const FALLS = [
  { x: 0, z: GATE_Z + 8, halfWidth: 4, bottom: 44, top: 72 },
  { x: 0, z: GATE_Z + 12, halfWidth: 5.5, bottom: 22, top: 44 },
  { x: 0, z: GATE_Z + 17, halfWidth: 7, bottom: 0, top: 22 },
];

// 角ばった岩が積み重なった形。角度と高さから、太さの割合（1 以下）と、割れ目の暗さ（0〜1）を返す
// height は「岩1個ぶん」を 1 とした高さ
export function stackedRock(angle, height, seed) {
  const block = Math.floor(height);
  const within = height - block;
  let size = 1;
  // 岩1個を、向きの違う平らな面で削り出す
  for (let k = 0; k < 7; k++) {
    const facing = ((k + 0.8 * latticeValue(block, k, seed)) / 7) * Math.PI * 2;
    const toward = Math.cos(angle - facing);
    if (toward > 0.15) size = Math.min(size, (0.56 + 0.42 * latticeValue(block, k, seed + 1)) / toward);
  }
  const edge = Math.min(within, 1 - within);
  const joint = smoothstep(0, 0.09, edge);
  return { size: size * (0.88 + 0.12 * joint), shade: 0.55 + 0.45 * joint };
}

// ---- 転がった岩 ----

export const BOULDER_MAX = 7.5;

// 岩が転がる所を決める。崖の足元・柱のまわり・川辺に多く集める。いつも同じ並びになる
export function boulderSpots(count) {
  const columns = [...PILLARS, ...FALL_STEPS.slice(0, 1), ...GATE_LEGS];
  return Array.from({ length: count }, (_, i) => {
    const random = (n) => latticeValue(i, n, SEED + 60);
    const z = (random(1) * 2 - 1) * 320;
    const side = random(2) < 0.5 ? -1 : 1;
    let spot;
    if (random(3) < 0.4) {
      spot = { x: side * (wallFootX(z, side) - 14 * random(4) + 2), z };
    } else if (random(3) < 0.7) {
      const c = columns[Math.floor(random(5) * columns.length)];
      const away = c.r * (0.85 + 0.75 * random(4));
      spot = { x: c.x + Math.cos(random(6) * 6.283) * away, z: c.z + Math.sin(random(6) * 6.283) * away };
    } else {
      spot = { x: riverCenterX(z) + side * (RIVER_HALF_WIDTH - 5 + 16 * random(4)), z };
    }
    // 崖の面は奥へへこませて描くので、崖の上に置くと宙に浮く。足元まで戻す
    const limit = wallFootX(spot.z, spot.x < 0 ? -1 : 1);
    if (Math.abs(spot.x) > limit) spot.x = Math.sign(spot.x) * (limit - 9 * random(4));
    // 小さい岩ほど多くする
    const size = 1 + (BOULDER_MAX - 1) * random(7) ** 2.2;
    return { ...spot, y: groundHeight(spot.x, spot.z), size, turn: random(8) * Math.PI * 2, lean: random(9) - 0.5, kind: i % 3 };
  });
}

// ---- 草木 ----

export const PLANT_HEIGHT = 8;

// 草木を植える所を決める。川・急な斜面・柱の中は避ける。いつも同じ並びになる
export function plantSpots(count) {
  const spots = [];
  for (let i = 0; spots.length < count && i < count * 40; i++) {
    const x = (latticeValue(i, 1, SEED + 40) * 2 - 1) * 150;
    const z = (latticeValue(i, 2, SEED + 40) * 2 - 1) * 330;
    if (Math.abs(x - riverCenterX(z)) < RIVER_HALF_WIDTH + 5) continue;
    // 茂みがまとまって生えるよう、生えにくい所を作る
    if (layeredNoise(x / 24, z / 24, SEED + 41, 2) < 0.47) continue;
    // 同じ理由で、木も谷底と、崖の上の平らな所だけにする
    const intoWall = Math.abs(x) - wallFootX(z, x < 0 ? -1 : 1);
    if (intoWall > -1 && intoWall < 48) continue;
    const y = groundHeight(x, z);
    const slope = Math.max(Math.abs(groundHeight(x + 1, z) - y), Math.abs(groundHeight(x - 1, z) - y));
    if (slope > 1) continue;
    if ([...PILLARS, ...FALL_STEPS, ...GATE_LEGS].some((c) => Math.hypot(x - c.x, z - c.z) < c.r + 2)) continue;
    spots.push({
      x, y, z,
      height: PLANT_HEIGHT * (0.25 + 0.75 * latticeValue(i, 3, SEED + 40) ** 2), // 低い茂みを多くする
      turn: latticeValue(i, 4, SEED + 40) * Math.PI * 2,
      shade: latticeValue(i, 5, SEED + 40),
    });
  }
  return spots;
}

// ---- カメラの道筋 ----

// 陸上のトラックの形（直線2本と半円2つ）を1周する
const LANE_X = 46;
const STRAIGHT = 300;
const LAP_LENGTH = 2 * STRAIGHT + 2 * Math.PI * LANE_X;

// 経過時間（秒）から位置を決める。描く速さが落ちても、1周の時間は変わらない
export function cameraPosition(seconds) {
  const lap = (((seconds / LAP_SECONDS) % 1) + 1) % 1;
  const y = 30 + 10 * Math.sin(lap * Math.PI * 4 + 0.6);
  let s = lap * LAP_LENGTH;

  if (s < STRAIGHT) return { x: LANE_X, y, z: STRAIGHT / 2 - s };
  s -= STRAIGHT;
  const arc = Math.PI * LANE_X;
  if (s < arc) {
    const a = s / LANE_X;
    return { x: LANE_X * Math.cos(a), y, z: -STRAIGHT / 2 - LANE_X * Math.sin(a) };
  }
  s -= arc;
  if (s < STRAIGHT) return { x: -LANE_X, y, z: -STRAIGHT / 2 + s };
  s -= STRAIGHT;
  const a = s / LANE_X;
  return { x: -LANE_X * Math.cos(a), y, z: STRAIGHT / 2 + LANE_X * Math.sin(a) };
}

// 少し先を見ることで、曲がり始めの向きの変わり方をなめらかにする
export function cameraTarget(seconds) {
  const ahead = cameraPosition(seconds + 2.5);
  return { x: ahead.x * 0.8, y: ahead.y - 2, z: ahead.z };
}

// 診断のときにカメラを止める2か所（滝の前・谷を見渡す所）
export const STILL_VIEWS = [
  { name: '滝の前', position: { x: 26, y: 26, z: 34 }, target: { x: 0, y: 40, z: GATE_Z } },
  { name: '谷を見渡す所', position: { x: -40, y: 44, z: 196 }, target: { x: 6, y: 34, z: -60 } },
];

// ---- 距離（道筋が岩や水に近づきすぎていないかのテスト用） ----

function distanceToCylinder(p, c) {
  const side = Math.max(0, Math.hypot(p.x - c.x, p.z - c.z) - c.r);
  const above = Math.max(0, p.y - c.top);
  return Math.hypot(side, above);
}

function distanceToSlab(p, b) {
  const cos = Math.cos(-b.tilt);
  const sin = Math.sin(-b.tilt);
  const dx = p.x - b.x;
  const dy = p.y - b.y;
  const ex = Math.max(0, Math.abs(dx * cos - dy * sin) - b.halfX);
  const ey = Math.max(0, Math.abs(dx * sin + dy * cos) - b.halfY);
  const ez = Math.max(0, Math.abs(p.z - b.z) - b.halfZ);
  return Math.hypot(ex, ey, ez);
}

function distanceToFall(p, f) {
  const ex = Math.max(0, Math.abs(p.x - f.x) - f.halfWidth);
  const ey = Math.max(0, f.bottom - p.y, p.y - f.top);
  return Math.hypot(ex, ey, p.z - f.z);
}

// まわり 8m を 1m 間隔で調べる。地面は「その高さまで詰まった柱」とみなすので、切り立った崖も見落とさない
function distanceToGround(p) {
  const reach = 8;
  let nearest = Infinity;
  for (let dx = -reach; dx <= reach; dx++) {
    for (let dz = -reach; dz <= reach; dz++) {
      const above = Math.max(0, p.y - groundHeight(p.x + dx, p.z + dz));
      nearest = Math.min(nearest, Math.hypot(dx, dz, above));
    }
  }
  return nearest;
}

// いちばん近い岩（地面・柱・門）と、いちばん近い水（滝・水面）までの距離。0 なら中に入っている
export function clearance(p) {
  const rocks = [...PILLARS, ...FALL_STEPS, ...GATE_LEGS].map((c) => distanceToCylinder(p, c));
  const water = FALLS.map((f) => distanceToFall(p, f));
  return {
    rock: Math.min(distanceToGround(p), distanceToSlab(p, GATE_SLAB), ...rocks),
    water: Math.min(Math.max(0, p.y - WATER_LEVEL), ...water),
  };
}
