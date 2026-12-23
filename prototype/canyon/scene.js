// 試作の渓谷を組み立てる。形と位置は terrain.js、模様は materials.js が決める。
import * as THREE from '../../vendor/three/three.module.js';
import {
  FALLS, FALL_STEPS, GATE_LEGS, GATE_SLAB, PILLARS, RIVER_HALF_WIDTH, VALLEY_HALF_LENGTH,
  VALLEY_HALF_WIDTH, WATER_LEVEL, boulderSpots, groundHeight, layeredNoise, plantSpots,
  riverCenterX, stackedRock, wallFootX,
} from './terrain.js';
import {
  HORIZON_COLOR, createFallTexture, createLeafTexture, createRippleTexture, createSkyTexture,
  createSprayTexture,
} from './materials.js';

export const DRAW_DISTANCE = 2000;

const TILE = 19; // 岩の模様1枚の大きさ（m）
const FOG_NEAR = 20; // 霧がかかり始める距離と、空の色に溶け込む距離（m）。間は一定の割合で濃くなる
const FOG_FAR = 1200;
const SUN_POSITION = new THREE.Vector3(230, 290, 190);
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (t) => Math.min(1, Math.max(0, t));

// 三角形の数の段階。面の細かさと、岩・草木の数を変える
const DETAIL = {
  low: { mesh: 0.66, plants: 200, boulders: 165 },
  mid: { mesh: 1, plants: 400, boulders: 330 },
  high: { mesh: 1.4, plants: 800, boulders: 660 },
};

// ---- 形づくり ----

// 縦横に並んだ点から面を作る。pointAt(i, j) は [x, y, z, u, v, 明るさ] を返す
function gridGeometry(rows, columns, pointAt) {
  const count = (rows + 1) * (columns + 1);
  const positions = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const colors = new Float32Array(count * 3);
  const index = [];
  for (let i = 0; i <= rows; i++) {
    for (let j = 0; j <= columns; j++) {
      const n = i * (columns + 1) + j;
      const [x, y, z, u, v, light = 1] = pointAt(i, j);
      positions.set([x, y, z], n * 3);
      uvs.set([u, v], n * 2);
      colors.set([light, light, light], n * 3);
      if (i < rows && j < columns) {
        const next = n + columns + 1;
        index.push(n, next, n + 1, next, next + 1, n + 1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

// 筒の合わせ目で光の当たり方が切れないように、両端の向きをそろえる
function joinSeam(geometry, rows, columns) {
  const normals = geometry.attributes.normal;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  for (let i = 0; i <= rows; i++) {
    const first = i * (columns + 1);
    const last = first + columns;
    a.fromBufferAttribute(normals, first).add(b.fromBufferAttribute(normals, last)).normalize();
    normals.setXYZ(first, a.x, a.y, a.z);
    normals.setXYZ(last, a.x, a.y, a.z);
  }
  return geometry;
}

// 地面と崖。崖のところほど点を細かく並べる
function createGroundChunks(mesh) {
  const rows = Math.round(328 * mesh / 8) * 8;
  const floorSteps = Math.round(12 * mesh);
  const wallSteps = Math.round(20 * mesh);
  const topSteps = Math.round(4 * mesh);
  const half = floorSteps + wallSteps + topSteps;

  const geometry = gridGeometry(rows, half * 2, (i, j) => {
    const z = lerp(-VALLEY_HALF_LENGTH, VALLEY_HALF_LENGTH, i / rows);
    const side = j < half ? -1 : 1;
    const k = Math.abs(j - half);
    const foot = wallFootX(z, side);
    let away;
    if (k <= floorSteps) away = foot * (k / floorSteps);
    else if (k <= floorSteps + wallSteps) away = foot + 27 * ((k - floorSteps) / wallSteps);
    else away = lerp(foot + 27, VALLEY_HALF_WIDTH, (k - floorSteps - wallSteps) / topSteps);

    const y = groundHeight(side * away, z);
    // 崖を、大きさの違う岩のかたまりに分けて段差をつける
    // 谷の側へは出さず奥へだけ動かすので、道筋の余裕は減らない
    const onWall = clamp01((away - foot) / 3) * (k < half ? 1 : 0);
    const layer = y / 15 + 0.7 * layeredNoise(z / 40, side * 9, 502, 2);
    const across = z / 19 + 0.43 * Math.floor(layer) + 0.5 * layeredNoise(z / 25, y / 25, 503, 2);
    const block = stackedRock(across * 0.9, layer, 510 + side);
    const between = Math.min(across - Math.floor(across), 1 - (across - Math.floor(across)));
    const crack = clamp01(between / 0.1);
    const push = layeredNoise(Math.floor(across) * 3.7 + 50, Math.floor(layer) * 5.3 + side * 40, 504, 1);
    const dent = onWall * (9 * push + 6 * (1 - block.size) + 3 * (1 - crack) + 3 * layeredNoise(z / 6, y / 6, 501));
    const light = lerp(1, Math.min(block.shade, 0.5 + 0.5 * crack), onWall) * lerp(0.72, 1, clamp01(Math.abs(away - foot) / 7));
    return [side * (away + dent), y, z, z, away + y, light];
  });

  // 見えない所を描かずに済むよう、奥行きで8つに分ける（点のデータは共有する）
  const perChunk = geometry.index.count / 8;
  return Array.from({ length: 8 }, (_, c) => {
    const chunk = new THREE.BufferGeometry();
    for (const name of ['position', 'uv', 'normal', 'color']) chunk.setAttribute(name, geometry.attributes[name]);
    chunk.setIndex(new THREE.BufferAttribute(geometry.index.array.slice(c * perChunk, (c + 1) * perChunk), 1));
    const length = (VALLEY_HALF_LENGTH * 2) / 8;
    const center = new THREE.Vector3(0, 70, -VALLEY_HALF_LENGTH + length * (c + 0.5));
    chunk.boundingSphere = new THREE.Sphere(center, Math.hypot(VALLEY_HALF_WIDTH + 22, 80, length / 2));
    return chunk;
  });
}

// 岩の柱。角ばった岩を積み重ねた形で、半径は column.r を超えない
function createColumn(column, mesh) {
  const rings = Math.round(34 * mesh);
  const around = Math.round(28 * mesh);
  const capRings = Math.max(3, Math.round(4 * mesh));
  const rows = rings + capRings;
  const bottom = -5;
  const seed = 620 + Math.round(column.x * 3 + column.z);
  const tiles = Math.max(1, Math.round((2 * Math.PI * column.r) / TILE)) * TILE;

  const geometry = gridGeometry(rows, around, (i, j) => {
    const angle = (j / around) * Math.PI * 2;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const up = Math.min(1, i / rings);
    const y = lerp(bottom, column.top, up);
    // 積み目を少し傾けて、輪切りに見えないようにする
    const tilt = 0.22 * Math.cos(angle - seed) + 0.25 * layeredNoise(cos + 5, sin + 5, seed, 2);
    // 岩1個の高さをまちまちにする
    const uneven = 1.5 * layeredNoise(y / (column.r * 1.7) + 3, seed * 0.37, seed + 7, 1);
    const block = stackedRock(angle, y / (column.r * 1.9) + uneven + tilt + 20, seed);
    const rough = layeredNoise(cos * 4 + column.x, sin * 4 + y / 5, 601, 3);
    // 下ほど太く、途中は岩ごとに太さを変える
    const girth = lerp(1, 0.8, up) * (0.88 + 0.12 * layeredNoise(y / column.r, seed, 603, 1));
    let radius = column.r * block.size * girth * (0.9 + 0.1 * rough);
    let height = y;
    if (i > rings) {
      const inward = (i - rings) / capRings;
      radius *= 1 - inward;
      height = column.top - 0.16 * column.r * layeredNoise(cos * 2 + inward * 3 + 9, sin * 2 + column.z, 604);
    }
    const nearGround = lerp(0.6, 1, clamp01((y - 2) / 12));
    return [
      column.x + cos * radius, height, column.z + sin * radius,
      (j / around) * tiles, y + (i > rings ? column.r * ((i - rings) / capRings) : 0),
      (i > rings ? 1 : block.shade) * nearGround,
    ];
  });
  return joinSeam(geometry, rows, around);
}

// 谷をまたぐ、傾いた一枚岩。箱の大きさは超えない
function createSlab(slab, mesh) {
  const rows = Math.round(70 * mesh);
  const around = Math.round(26 * mesh);
  const [cosTilt, sinTilt] = [Math.cos(slab.tilt), Math.sin(slab.tilt)];
  const geometry = gridGeometry(rows, around, (i, j) => {
    const along = lerp(-slab.halfX, slab.halfX, i / rows);
    const angle = (j / around) * Math.PI * 2;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const boxy = (v) => Math.sign(v) * Math.abs(v) ** 0.6;
    const block = stackedRock(angle, along / 27 + 0.3 * sin + 0.2 * cos + 30, 701);
    const end = i === 0 || i === rows ? 0 : 1;
    // 中央の下側をえぐって、丸太ではなく、崩れ残った岩のアーチに見せる
    const hollow = cos < 0 ? 1 - 0.45 * (1 - (along / slab.halfX) ** 2) * -cos : 1;
    const rough = end * block.size * (0.86 + 0.14 * layeredNoise(along / 6 + cos + 40, sin * 2 + 9, 702));
    const localY = slab.halfY * boxy(cos) * rough * hollow;
    return [
      slab.x + along * cosTilt - localY * sinTilt,
      slab.y + along * sinTilt + localY * cosTilt,
      slab.z - slab.halfZ * boxy(sin) * rough,
      along, (j / around) * TILE * 5,
      block.shade * (cos < 0 ? 0.8 : 1),
    ];
  });
  return joinSeam(geometry, rows, around);
}

// 転がった岩。平らな面で削った、角ばったかたまり（半径 1）を3種類作って使い回す
function createBoulderShape(kind) {
  const geometry = new THREE.IcosahedronGeometry(1, 1);
  const p = geometry.attributes.position;
  const uvs = geometry.attributes.uv;
  const random = (n) => layeredNoise(kind * 17 + n * 7.7, n * 3.3 + kind, 951, 1);
  const cuts = Array.from({ length: 9 }, (_, k) => ({
    facing: new THREE.Vector3(random(k * 3) - 0.5, random(k * 3 + 1) - 0.5, random(k * 3 + 2) - 0.5).normalize(),
    depth: 0.55 + 0.35 * random(k + 40),
  }));
  const v = new THREE.Vector3();
  const colors = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let size = 1;
    for (const { facing, depth } of cuts) {
      const toward = v.dot(facing);
      if (toward > 0.1) size = Math.min(size, depth / toward);
    }
    v.multiplyScalar(size);
    p.setXYZ(i, v.x, v.y * 0.8, v.z);
    const light = lerp(0.5, 1, clamp01(v.y + 0.7));
    colors.set([light, light, light], i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  // 面ごとに、いちばん向いている方向から模様を貼る
  const n = geometry.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const [nx, ny, nz] = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))];
    const [x, y, z] = [p.getX(i) * 4, p.getY(i) * 4, p.getZ(i) * 4];
    if (ny > nx && ny > nz) uvs.setXY(i, x, z);
    else if (nx > nz) uvs.setXY(i, z, y);
    else uvs.setXY(i, x, y);
  }
  return geometry;
}

function createBoulders(count, material) {
  const spots = boulderSpots(count);
  const helper = new THREE.Object3D();
  const color = new THREE.Color();
  return [0, 1, 2].map((kind) => {
    const mine = spots.filter((s) => s.kind === kind);
    const rocks = new THREE.InstancedMesh(createBoulderShape(kind), material, mine.length);
    mine.forEach((s, i) => {
      helper.position.set(s.x, s.y + s.size * 0.15, s.z);
      helper.rotation.set(s.lean * 0.7, s.turn, s.lean * 0.5);
      helper.scale.set(s.size, s.size * (0.75 + 0.5 * Math.abs(s.lean)), s.size * 0.9);
      helper.updateMatrix();
      rocks.setMatrixAt(i, helper.matrix);
      rocks.setColorAt(i, color.setScalar(0.82 + 0.3 * Math.abs(s.lean)));
    });
    return rocks;
  });
}

function createRiver() {
  const rows = 130;
  const width = RIVER_HALF_WIDTH + 6;
  const reach = 1000; // 谷の外まで流れて、かすみの中へ消える
  return gridGeometry(rows, 1, (i, j) => {
    const z = lerp(-reach, reach, i / rows);
    const x = riverCenterX(z) + (j ? width : -width);
    return [x, WATER_LEVEL, z, x / 14, z / 14];
  });
}

// 谷の両端の奥にそびえる岩山（近い順）
const MOUNTAINS = [
  { x: -205, z: -545, r: 85, top: 135 }, { x: 200, z: -570, r: 90, top: 150 },
  { x: 205, z: 550, r: 85, top: 140 }, { x: -200, z: 575, r: 90, top: 130 },
  { x: -170, z: -720, r: 120, top: 190 }, { x: 130, z: -790, r: 140, top: 250 },
  { x: -330, z: -1010, r: 180, top: 400 }, { x: 20, z: -1090, r: 150, top: 310 },
  { x: 340, z: -1040, r: 190, top: 450 },
  { x: -150, z: -1450, r: 230, top: 680 }, { x: 240, z: -1480, r: 200, top: 540 },
  { x: 180, z: 730, r: 130, top: 220 }, { x: -140, z: 800, r: 130, top: 180 },
  { x: -300, z: 1030, r: 190, top: 430 }, { x: 60, z: 1110, r: 160, top: 340 },
  { x: 360, z: 1010, r: 170, top: 380 },
  { x: 170, z: 1460, r: 230, top: 660 }, { x: -230, z: 1490, r: 200, top: 520 },
];
const MOUNTAIN_TILE = 230; // 遠くから見るので、模様を大きく貼る（m）

// 岩山1つ。手前の岩の柱と同じ削り方で作り、ふもとほど太く広げる
function createMountain({ x, z, r, top }) {
  const rings = 20;
  const capRings = 4;
  const around = 26;
  const bottom = -40;
  const seed = 900 + Math.round(Math.abs(x) + Math.abs(z));
  const tiles = Math.max(1, Math.round((2 * Math.PI * r) / MOUNTAIN_TILE)) * MOUNTAIN_TILE;
  const geometry = gridGeometry(rings + capRings, around, (i, j) => {
    const angle = (j / around) * Math.PI * 2;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const up = Math.min(1, i / rings);
    const inward = i > rings ? (i - rings) / capRings : 0;
    const block = stackedRock(angle, up * 2.6 + 0.8 * layeredNoise(cos + 5, sin + 5, seed, 2) + 7, seed);
    // 谷筋と尾根。上下に通すので、日なたと陰がはっきり分かれる
    const ridge = layeredNoise(cos * 3.2 + 30, sin * 3.2 + 30 + up * 0.6, seed + 3, 4);
    const flare = lerp(1.75, 0.72, up ** 0.55); // ふもとの斜面
    const radius = r * flare * (0.55 + 0.45 * block.size) * (0.6 + 0.8 * ridge) * (1 - inward);
    const crest = 0.8 + 0.2 * layeredNoise(cos * 2.2 + 9, sin * 2.2 + 9, seed + 4, 3);
    const y = lerp(bottom, top * crest, up) + 0.09 * top * inward * layeredNoise(cos * 2 + 20, sin * 2 + 20, seed + 5, 2);
    return [x + cos * radius, y, z + sin * radius, (j / around) * tiles, y + r * inward];
  });
  return joinSeam(geometry, rings + capRings, around);
}

// かすみは「岩の色を弱めて、空の色を足す」ことで表す。足す量は、ふもとほど多い
function createMountains(rockTexture) {
  const map = rockTexture.clone();
  map.repeat.setScalar(1 / MOUNTAIN_TILE);
  const material = new THREE.MeshLambertMaterial({
    map, vertexColors: true, fog: false, emissive: HORIZON_COLOR, emissiveMap: createVeilTexture(),
  });
  const group = new THREE.Group();
  for (const peak of MOUNTAINS) {
    const geometry = createMountain(peak);
    const { position, color } = geometry.attributes;
    const veils = new Float32Array(position.count * 2);
    for (let n = 0; n < position.count; n++) {
      // 谷の中央からの距離で決める。手前の霧からなめらかにつながり、奥ほど少しずつ濃くなる
      const away = Math.hypot(position.getX(n), position.getZ(n));
      const foot = 0.2 * clamp01(1 - position.getY(n) / 160);
      const veil = clamp01(1 - Math.exp(-away / 1650) + foot);
      const strength = 1.55 * (1 - veil);
      color.setXYZ(n, strength * 0.68, strength * 0.97, strength * 1.5); // 赤みをおさえ、手前の岩にそろえる
      veils[n * 2] = 0.5;
      veils[n * 2 + 1] = veil;
    }
    geometry.setAttribute('uv1', new THREE.BufferAttribute(veils, 2));
    group.add(new THREE.Mesh(geometry, material));
  }
  return group;
}

// 谷の外へ続く草地。山のふもとまで地面をつなぐ
function createPlain(grassTexture) {
  const map = grassTexture.clone();
  map.repeat.setScalar(60);
  const plain = new THREE.Mesh(
    new THREE.CircleGeometry(1700, 40).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ map, color: new THREE.Color(0.72, 1.1, 0.74) }),
  );
  plain.position.y = -1.5;
  return plain;
}

// 0 から 1 までの値が縦に並んだ小さな画像。かすみの量を、点ごとに uv1 で指定するために使う
function createVeilTexture() {
  const steps = 64;
  const data = new Uint8Array(steps * 4);
  for (let i = 0; i < steps; i++) data.fill(Math.round((i / (steps - 1)) * 255), i * 4, i * 4 + 4);
  const veil = new THREE.DataTexture(data, 1, steps);
  veil.magFilter = veil.minFilter = THREE.LinearFilter;
  veil.channel = 1;
  veil.needsUpdate = true;
  return veil;
}

// ---- 材質 ----

// 標準の材質に、上を向いた面ほど苔と草を混ぜる処理だけを書き足す
function createGroundMaterial(textures) {
  const material = new THREE.MeshStandardMaterial({
    map: textures.rock, normalMap: textures.rockNormal, roughness: 0.95, metalness: 0, vertexColors: true,
  });
  material.normalScale.set(1.3, 1.3);
  textures.rock.repeat.setScalar(1 / TILE);
  textures.rockNormal.repeat.setScalar(1 / TILE);

  material.onBeforeCompile = (shader) => {
    shader.uniforms.grassMap = { value: textures.grass };
    shader.uniforms.grassNormalMap = { value: textures.grassNormal };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPlace;\nvarying float vUpward;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vPlace = (instanceMatrix * vec4(position, 1.0)).xyz;
          vUpward = normalize(mat3(instanceMatrix) * normal).y;
        #else
          vPlace = position;
          vUpward = normal.y;
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D grassMap;
        uniform sampler2D grassNormalMap;
        varying vec3 vPlace;
        varying float vUpward;
        float grassAmount;`)
      // 大小2つの縮尺を重ねて、模様のくり返しを目立たなくする
      .replace('#include <map_fragment>', `
        vec3 rockNear = texture2D(map, vMapUv).rgb;
        vec3 rockFar = texture2D(map, vMapUv * 0.29 + 0.37).rgb;
        vec3 rock = mix(rockNear, rockFar, 0.4) * (1.15 + 2.4 * rockFar.g);
        // 赤みをおさえ、灰色がかった岩に寄せる
        rock = mix(vec3(dot(rock, vec3(0.35, 0.5, 0.15))) * vec3(1.05, 1.0, 0.9), rock, 0.36);
        vec3 grassNear = texture2D(grassMap, vPlace.xz / 13.0).rgb;
        vec3 grassFar = texture2D(grassMap, vPlace.xz / 61.0).rgb;
        // 草の間から岩や土がのぞく、まだらな生え方にする
        grassAmount = smoothstep(0.62, 0.8, vUpward + (rockFar.g - 0.3) * 0.5)
          * smoothstep(-0.02, 0.13, grassFar.g + 0.35 * (grassNear.g - 0.2));
        // 素材の草は黄土色なので、緑に寄せる
        vec3 grass = grassNear * vec3(0.78, 1.2, 0.8) * (0.6 + 1.5 * grassFar.g);
        diffuseColor.rgb *= mix(rock, grass, grassAmount);`)
      .replace('#include <normal_fragment_maps>', `
        #ifdef USE_NORMALMAP_TANGENTSPACE
          vec3 rockBump = texture2D(normalMap, vNormalMapUv).xyz;
          vec3 grassBump = texture2D(grassNormalMap, vPlace.xz / 13.0).xyz;
          vec3 mapN = mix(rockBump, grassBump, grassAmount) * 2.0 - 1.0;
          mapN.xy *= normalScale;
          normal = normalize(tbn * mapN);
        #endif`);
  };
  return material;
}

// ---- 草木 ----

// 葉の絵を貼った板を、向きを変えて何枚も重ねた木の葉の部分（高さ 1 の木に合わせた大きさ）
function createCrown() {
  const cards = 16;
  const positions = [];
  const normals = [];
  const uvs = [];
  const colors = [];
  const index = [];
  const center = new THREE.Vector3();
  const [right, up, corner, outward] = Array.from({ length: 4 }, () => new THREE.Vector3());
  for (let i = 0; i < cards; i++) {
    const random = (n) => layeredNoise(i * 5.7 + n * 13, n * 3.1, 801, 1);
    const angle = i * 2.4; // 重なりにくい並び
    const level = (i + 0.5) / cards;
    const reach = 0.29 * Math.sin(Math.PI * (0.2 + 0.72 * level)) * (0.65 + 0.6 * random(1));
    center.set(Math.cos(angle) * reach, 0.24 + 0.58 * level, Math.sin(angle) * reach);
    const turn = angle + (random(2) - 0.5) * 2;
    right.set(-Math.sin(turn), (random(3) - 0.5) * 0.8, Math.cos(turn)).normalize();
    up.set(Math.cos(turn) * -0.6, 0.8, Math.sin(turn) * -0.6).normalize();
    const size = 0.14 + 0.1 * random(4);
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b]) => {
      corner.copy(center).addScaledVector(right, a * size).addScaledVector(up, b * size);
      positions.push(corner.x, corner.y, corner.z);
      // 板の向きではなく、木の中心から外への向きにすると、丸い木のように光が当たる
      outward.set(corner.x, (corner.y - 0.4) * 0.9, corner.z).normalize();
      normals.push(outward.x, outward.y, outward.z);
      uvs.push((a + 1) / 2, (b + 1) / 2);
      const light = lerp(0.3, 1, clamp01((corner.y - 0.15) / 0.7)); // 下ほど暗く
      colors.push(light, light, light);
    });
    const n = i * 4;
    // 裏からも同じ明るさに見えるよう、裏向きの面も足す（材質の両面表示だと、裏は光の向きが逆になって黒くなる）
    index.push(n, n + 1, n + 2, n, n + 2, n + 3, n, n + 2, n + 1, n, n + 3, n + 2);
  }
  const geometry = new THREE.BufferGeometry();
  for (const [name, values, size] of [['position', positions, 3], ['normal', normals, 3], ['uv', uvs, 2], ['color', colors, 3]]) {
    geometry.setAttribute(name, new THREE.Float32BufferAttribute(values, size));
  }
  geometry.setIndex(index);
  return geometry;
}

function createPlants(count, leaves) {
  const crown = createCrown();
  const trunk = new THREE.CylinderGeometry(0.02, 0.04, 0.6, 5, 1, true).translate(0, 0.25, 0);

  const crowns = new THREE.InstancedMesh(crown, new THREE.MeshLambertMaterial({
    map: leaves, alphaTest: 0.45, vertexColors: true,
  }), count);
  const trunks = new THREE.InstancedMesh(trunk, new THREE.MeshLambertMaterial({ color: 0x4a3b2e }), count);
  const helper = new THREE.Object3D();
  const color = new THREE.Color();
  plantSpots(count).forEach((spot, i) => {
    helper.position.set(spot.x, spot.y - 0.2, spot.z);
    helper.rotation.y = spot.turn;
    // 低いものほど横に広げて、茂みにする
    const wide = spot.height * lerp(1.9, 1, clamp01((spot.height - 2) / 4));
    helper.scale.set(wide, spot.height, wide);
    helper.updateMatrix();
    crowns.setMatrixAt(i, helper.matrix);
    trunks.setMatrixAt(i, helper.matrix);
    crowns.setColorAt(i, color.setHSL(0.15 + 0.08 * spot.shade, 0.16, 0.42 + 0.22 * spot.shade));
  });
  const group = new THREE.Group();
  group.add(crowns, trunks);
  return group;
}

// ---- 水しぶき ----

function createSpray() {
  const perFall = 60;
  const seeds = FALLS.flatMap((fall, f) => Array.from({ length: perFall }, (_, i) => {
    const random = (n) => layeredNoise(i * 7.3 + n * 31, f * 17 + n, 901, 1);
    return { fall, start: random(1), side: random(2) * 2 - 1, out: random(3), rise: 3 + 6 * random(4) };
  }));
  const positions = new THREE.BufferAttribute(new Float32Array(seeds.length * 3), 3);
  const geometry = new THREE.BufferGeometry().setAttribute('position', positions);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(FALLS[0].x, 30, FALLS[0].z), 60);
  const points = new THREE.Points(geometry, new THREE.PointsMaterial({
    map: createSprayTexture(), size: 8, transparent: true, opacity: 0.2, depthWrite: false,
  }));
  points.userData.update = (seconds) => {
    seeds.forEach((s, i) => {
      const life = (seconds * 0.35 + s.start) % 1;
      positions.setXYZ(
        i,
        s.fall.x + s.side * s.fall.halfWidth * (0.8 + life * 0.6),
        s.fall.bottom + s.rise * Math.sin(life * Math.PI),
        s.fall.z + 0.5 + s.out * 6 * life,
      );
    });
    positions.needsUpdate = true;
  };
  return points;
}

// ---- 場面 ----

export function createCanyon(renderer, textures) {
  const scene = new THREE.Scene();
  const fog = new THREE.Fog(HORIZON_COLOR, FOG_NEAR, FOG_FAR);

  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false; // 場面が動かないので、必要なときに1回だけ計算する

  const skyTexture = createSkyTexture();
  skyTexture.mapping = THREE.EquirectangularReflectionMapping; // 水面に映すときの読み方
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(DRAW_DISTANCE * 0.9, 32, 16),
    new THREE.MeshBasicMaterial({ map: skyTexture, side: THREE.BackSide, fog: false, depthWrite: false }),
  );
  sky.renderOrder = -1;
  scene.add(sky);

  // 低めの暖かい日差しと、青い空からの弱い光で、日なたと日陰の差をはっきりさせる
  const sun = new THREE.DirectionalLight(0xffdfb0, 5);
  sun.position.copy(SUN_POSITION);
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -330, right: 330, top: 330, bottom: -330, near: 20, far: 900 });
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.7;
  scene.add(sun, sun.target, new THREE.HemisphereLight(0xa9c6e8, 0x7a6c58, 2.5));

  scene.add(createPlain(textures.grass), createMountains(textures.rock));

  const ripples = createRippleTexture();
  const river = new THREE.Mesh(createRiver(), new THREE.MeshPhongMaterial({
    color: 0x2c4f4c, specular: 0x4a4a45, shininess: 70, normalMap: ripples,
    normalScale: new THREE.Vector2(0.35, 0.35),
    envMap: skyTexture, combine: THREE.MixOperation, reflectivity: 0.34, // 空を映す
  }));
  river.receiveShadow = true;
  scene.add(river);

  const fallTexture = createFallTexture();
  const fallMaterial = new THREE.MeshLambertMaterial({
    map: fallTexture, transparent: true, depthWrite: false, side: THREE.DoubleSide, emissive: 0x33444c,
  });
  for (const fall of FALLS) {
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(fall.halfWidth * 2, fall.top - fall.bottom), fallMaterial);
    plate.position.set(fall.x, (fall.top + fall.bottom) / 2, fall.z);
    scene.add(plate);
  }

  const spray = createSpray();
  scene.add(spray);

  const groundMaterial = createGroundMaterial(textures);
  const leafTexture = createLeafTexture();
  let solid = null; // 三角形の数を変えるたびに作り直すもの（岩・地面・草木）
  let plants = null;
  let current = {};

  function rebuild(detail) {
    if (solid) {
      scene.remove(solid);
      solid.traverse((o) => {
        o.geometry?.dispose();
        if (o.isInstancedMesh) {
          if (o.material !== groundMaterial) o.material.dispose();
          o.dispose();
        }
      });
    }
    const { mesh, plants: plantCount, boulders } = DETAIL[detail];
    solid = new THREE.Group();
    const geometries = [
      ...createGroundChunks(mesh),
      ...[...PILLARS, ...FALL_STEPS, ...GATE_LEGS].map((c) => createColumn(c, mesh)),
      createSlab(GATE_SLAB, mesh),
    ];
    for (const geometry of geometries) solid.add(new THREE.Mesh(geometry, groundMaterial));
    solid.add(...createBoulders(boulders, groundMaterial));
    plants = createPlants(plantCount, leafTexture);
    solid.add(plants);
    solid.traverse((o) => {
      if (o.isMesh) o.castShadow = o.receiveShadow = true;
    });
    scene.add(solid);
  }

  // 設定を場面に反映する。影は、形や影の設定が変わったときだけ計算し直す
  function apply(settings) {
    const changed = (name) => settings[name] !== current[name];
    if (changed('detail')) rebuild(settings.detail);
    plants.visible = settings.plants;
    spray.visible = settings.spray;
    sun.castShadow = settings.shadow;
    scene.fog = settings.fog ? fog : null;
    if (changed('bumps')) {
      groundMaterial.normalMap = settings.bumps ? textures.rockNormal : null;
      groundMaterial.needsUpdate = true;
    }
    if (settings.shadow && (changed('detail') || changed('plants') || changed('shadow'))) {
      scene.updateMatrixWorld(true);
      renderer.shadowMap.needsUpdate = true;
    }
    current = { ...settings };
  }

  function update(seconds, camera) {
    sky.position.copy(camera.position);
    ripples.offset.set(seconds * 0.01, seconds * 0.09);
    fallTexture.offset.y = (seconds * 0.55) % 1;
    if (spray.visible) spray.userData.update(seconds);
  }

  return { scene, apply, update };
}
