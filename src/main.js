// Wing Cycle の入口。漕ぐ速さで、単純な形だけの空間を飛ぶ（見た目は仮のもの）。
import * as THREE from '../vendor/three/three.module.js';
import { setupConnect } from './ui/connect.js';
import { createFrameDelta, createSpeedSource } from './game/speed-source.js';
import { createFlight } from './game/flight.js';
import { createControls } from './game/controls.js';
import { createWorld } from './game/world.js';
import { isDebug, setupDebugPanel } from './input/debug.js';

// 画素の倍率の上限。高すぎると iPhone が発熱する（本格的な調整はこのあと行う）
const MAX_PIXEL_RATIO = 2;
const CAMERA_FAR = 400; // 霧で見えなくなる 300 m より少し遠くまで描く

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
const flight = createFlight();
// 操縦の入口。キー・タッチ・ゲームパッドはこのあと、ここへ値を入れる（今はいつもまっすぐ）
const controls = createControls();
const debugPanel = debug ? setupDebugPanel(document, window, speedSource, undefined, () => flight.state) : null;
const frameDelta = createFrameDelta();

// 毎フレーム1回だけ呼ぶ。dtSeconds は前のフレームとの時間差（秒）
function tick(dtSeconds) {
  speedSource.update(dtSeconds);
  flight.update(dtSeconds, speedSource.speedKmh, controls.axes);
  debugPanel?.render();
}

function start(renderer) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, CAMERA_FAR);
  const world = createWorld(THREE, scene, camera);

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
    const dt = frameDelta(timeMs); // 1フレームに1回だけ求める
    tick(dt);
    world.update(flight.state, dt);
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
  // 3D が無くても、試し用の速度と飛行の数字は動くようにする
  const loop = (timeMs) => {
    tick(frameDelta(timeMs));
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
