// 単純な形だけの空間（空・霧・地面・格子・目印）と、仮の機体と、後ろから追うカメラ。
// 飛行の計算（flight.js）が出した位置を、毎フレーム three.js の部品へ写すだけで、計算はしない。
// 見た目は仮のもので、素材・光・影はあとで作り直す。
import { smoothToward } from './speed-source.js';
import { TILE_METERS, createMarkerLayout, nearestCopy } from './marker-layout.js';

const SKY_COLOR = 0x9cc4e4;
const FOG_NEAR = 60;
const FOG_FAR = 300; // ここで完全に見えなくなる。目印を置き直すのはこれより遠く（TILE_METERS の半分）
const GROUND_SIZE = 2000;
const GRID_SIZE = 1200;
const GRID_STEP = 20; // 地面と格子は、この単位でずらして機体についてくる（格子が飛んで見えない）
const CAMERA_BACK = 12;
const CAMERA_UP = 4;
const CAMERA_LOOK_AHEAD = 6;
const CAMERA_SMOOTHING_SECONDS = 0.25;
const CAMERA_MIN_HEIGHT = 1;

const MAX_DT_SECONDS = 0.25; // 飛行の計算と同じく、長い時間差は切る

const snap = (value, step) => Math.round(value / step) * step;
const safeDt = (dt) => (typeof dt === 'number' && Number.isFinite(dt) ? Math.min(MAX_DT_SECONDS, Math.max(0, dt)) : 0);

function createAircraft(THREE) {
  // 部品は3つ（胴・主翼・尾翼）。どの既存の機体にも似せない、ただの箱の組み合わせ
  const group = new THREE.Group();
  group.rotation.order = 'YXZ'; // 向き → 機首の上げ下げ → 傾き の順に回す
  const material = new THREE.MeshStandardMaterial({ color: 0xf2a541 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.6, 3), material);
  const wing = new THREE.Mesh(new THREE.BoxGeometry(5, 0.12, 1.1), material);
  wing.position.set(0, 0, -0.2);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.9, 0.7), material);
  tail.position.set(0, 0.6, 1.2);
  group.add(body, wing, tail);
  return group;
}

function createMarkers(THREE, layout) {
  const boxes = layout.filter((m) => m.kind === 'box');
  const cones = layout.filter((m) => m.kind === 'cone');
  const make = (geometry, color, list) => {
    const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ color }), list.length);
    mesh.frustumCulled = false; // 写しの位置が動くので、まとめて見えない扱いにされないようにする
    return { mesh, list, lastX: [], lastZ: [] };
  };
  return [
    make(new THREE.BoxGeometry(1, 1, 1), 0xd9d4c7, boxes),
    make(new THREE.ConeGeometry(0.5, 1, 12), 0x4f8a5b, cones),
  ];
}

export function createWorld(THREE, scene, camera) {
  scene.background = new THREE.Color(SKY_COLOR);
  scene.fog = new THREE.Fog(SKY_COLOR, FOG_NEAR, FOG_FAR);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE),
    new THREE.MeshStandardMaterial({ color: 0x7a9a5c }),
  );
  ground.rotation.x = -Math.PI / 2;
  const grid = new THREE.GridHelper(GRID_SIZE, GRID_SIZE / GRID_STEP, 0x5d7a45, 0x5d7a45);
  grid.position.y = 0.05; // 地面と重なってちらつかないよう、少しだけ浮かせる

  const markers = createMarkers(THREE, createMarkerLayout());
  const aircraft = createAircraft(THREE);
  scene.add(ground, grid, aircraft, ...markers.map((m) => m.mesh));

  const placer = new THREE.Object3D();
  const cameraPos = new THREE.Vector3();
  const lookAt = new THREE.Vector3();
  let firstUpdate = true;

  // 目印を、機体にいちばん近い写しへ置く。位置が変わった目印があるときだけ書き換えを知らせる
  function placeMarkers(state) {
    for (const group of markers) {
      let changed = false;
      group.list.forEach((m, i) => {
        const x = nearestCopy(m.x, state.x, TILE_METERS);
        const z = nearestCopy(m.z, state.z, TILE_METERS);
        if (group.lastX[i] === x && group.lastZ[i] === z) return;
        group.lastX[i] = x;
        group.lastZ[i] = z;
        const height = m.kind === 'box' ? m.size : m.size * 1.6;
        placer.position.set(x, height / 2, z);
        placer.scale.set(m.size, height, m.size);
        placer.updateMatrix();
        group.mesh.setMatrixAt(i, placer.matrix);
        changed = true;
      });
      if (changed) group.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  // state は flight.js の state。dtSeconds はカメラを近づけるための時間差
  function update(state, dtSeconds) {
    aircraft.position.set(state.x, state.y, state.z);
    aircraft.rotation.set(state.pitch, state.heading, state.bank);

    ground.position.set(snap(state.x, GRID_STEP), 0, snap(state.z, GRID_STEP));
    grid.position.x = ground.position.x;
    grid.position.z = ground.position.z;
    placeMarkers(state);

    // 機体の後ろ・少し上を目標にして、なめらかに近づく。傾きはカメラに写さない（酔いにくくするため）
    const backX = Math.sin(state.heading);
    const backZ = Math.cos(state.heading);
    const targetX = state.x + backX * CAMERA_BACK;
    const targetY = Math.max(CAMERA_MIN_HEIGHT, state.y + CAMERA_UP);
    const targetZ = state.z + backZ * CAMERA_BACK;
    if (firstUpdate) {
      cameraPos.set(targetX, targetY, targetZ);
      firstUpdate = false;
    } else {
      const dt = safeDt(dtSeconds);
      cameraPos.set(
        smoothToward(cameraPos.x, targetX, dt, CAMERA_SMOOTHING_SECONDS),
        smoothToward(cameraPos.y, targetY, dt, CAMERA_SMOOTHING_SECONDS),
        smoothToward(cameraPos.z, targetZ, dt, CAMERA_SMOOTHING_SECONDS),
      );
    }
    camera.position.copy(cameraPos);
    lookAt.set(state.x - backX * CAMERA_LOOK_AHEAD, state.y, state.z - backZ * CAMERA_LOOK_AHEAD);
    camera.lookAt(lookAt);
  }

  return { aircraft, update };
}
