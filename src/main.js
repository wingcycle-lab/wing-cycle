// Wing Cycle の入口。今は three.js が動くことの確認だけ（飛行の空間はこのあと作る）。
import * as THREE from '../vendor/three/three.module.js';
import { setupConnect } from './ui/connect.js';
import { createFrameDelta, createSpeedSource } from './game/speed-source.js';
import { isDebug, setupDebugPanel } from './input/debug.js';

// 画素の倍率の上限。高すぎると iPhone が発熱する（本格的な調整はこのあと行う）
const MAX_PIXEL_RATIO = 2;

const canvas = document.getElementById('view');
const statusText = document.getElementById('status');

function createRenderer() {
  try {
    return new THREE.WebGLRenderer({ canvas, antialias: true });
  } catch (err) {
    console.error('WebGL を開始できませんでした:', err);
    return null;
  }
}

// 速度の元（?debug=1 のときは試し用の速度、それ以外はバイクの速度）
const debug = isDebug(window.location.search);
const speedSource = createSpeedSource({ debug });
const debugPanel = debug ? setupDebugPanel(document, window, speedSource) : null;
const frameDelta = createFrameDelta();

// 毎フレーム1回だけ呼ぶ。dtSeconds は前のフレームとの時間差（秒）
function tick(dtSeconds) {
  speedSource.update(dtSeconds);
  debugPanel?.render();
}

function start(renderer) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0e2233);

  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
  camera.position.set(0, 0, 6);

  const box = new THREE.Mesh(
    new THREE.BoxGeometry(1.6, 1.6, 1.6),
    new THREE.MeshStandardMaterial({ color: 0xf2a541 }),
  );
  scene.add(box);

  const sun = new THREE.DirectionalLight(0xffffff, 2.5);
  sun.position.set(3, 4, 5);
  scene.add(sun, new THREE.AmbientLight(0xffffff, 0.8));

  function resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    if (width === 0 || height === 0) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
    // 見た目の大きさは CSS が決めるので、描く画素数だけを変える（第3引数 false）
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  let firstFrame = true;
  renderer.setAnimationLoop((timeMs) => {
    tick(frameDelta(timeMs));
    // 経過時間から角度を決めるので、フレームレートが変わっても回る速さは同じ
    const seconds = timeMs / 1000;
    box.rotation.set(seconds * 0.5, seconds * 0.8, 0);
    renderer.render(scene, camera);
    if (firstFrame) {
      firstFrame = false;
      statusText.textContent = `3D 表示 OK（three.js r${THREE.REVISION}）`;
    }
  });
}

// 3D が使えなくても、バイクにはつなげるようにする
setupConnect(navigator, document, {
  onSpeed: (kmh) => speedSource.setBikeSpeed(kmh),
  onRaw: debugPanel?.onRaw, // 試し用のときだけ、届いた中身を記録に出す
});

const renderer = createRenderer();
if (renderer) {
  start(renderer);
} else {
  statusText.textContent = 'この端末では 3D を表示できません';
  // 3D が無くても、試し用の速度は動くようにする
  const loop = (timeMs) => {
    tick(frameDelta(timeMs));
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
