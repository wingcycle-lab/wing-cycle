// 渓谷の試作の入口。描画のくり返し・切り替えボタン・計測を受け持つ。
import * as THREE from '../../vendor/three/three.module.js';
import { LAP_SECONDS, STILL_VIEWS, cameraPosition, cameraTarget } from './terrain.js';
import { DRAW_DISTANCE, createCanyon } from './scene.js';
import { loadGroundTextures } from './materials.js';
import {
  compareEffect, frameTimes, isDeclining, isDriftTooLarge, isTimeToDraw, judgeLaps, pickDiagnosisScale,
  summarize,
} from './stats.js';

const $ = (id) => document.getElementById(id);

const EFFECTS = { fog: '霧', shadow: '影', spray: '水しぶき', plants: '草木', bumps: '岩の凹凸' };
const SCALES = { 1: '1.0', 1.5: '1.5', 2: '2.0' };
const DETAILS = { low: '低', mid: '中', high: '高' };
// 1秒に描く回数の上限。30 は、画面を無線で映すときに送る量を減らし、動きのばらつきを抑えるため
const RATES = { 60: '60回', 30: '30回' };
const START_SETTINGS = {
  fog: true, shadow: true, spray: true, plants: true, bumps: true, scale: 1.5, detail: 'mid', rate: 60,
};

// ?quick=1 は、計測の流れを確かめるための短縮版。数字は判断に使わない
const quick = new URLSearchParams(location.search).get('quick') === '1';
const speedUp = quick ? 30 : 1;
const LAPS = 10;
const LAP_MS = (LAP_SECONDS * 1000) / speedUp;
const SETTLE_MS = quick ? 200 : 2000;
const STILL_MS = 5000 / (quick ? 10 : 1); // 2か所に、この時間ずつ止まる

let settings = { ...START_SETTINGS };
let renderer;
let canyon;
let camera;
let lastTime = 0;
let recentTimes = [];
let recording = null; // いま測っている区間
let measuring = false;
let cameraAt = (time) => {
  const seconds = time / 1000;
  return { position: cameraPosition(seconds), target: cameraTarget(seconds) };
};
const freeFlight = cameraAt;

const realScale = (scale) => Math.min(window.devicePixelRatio, scale);

// ---- 描画 ----

function resize() {
  const { innerWidth: width, innerHeight: height } = window;
  if (!renderer || width === 0 || height === 0) return;
  renderer.setPixelRatio(realScale(settings.scale));
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}

function applySettings(next) {
  const scaleChanged = next.scale !== settings.scale;
  settings = next;
  canyon.apply(settings);
  if (scaleChanged) resize();
  showSwitches();
}

function draw(time) {
  if (!isTimeToDraw(time, lastTime, settings.rate)) return;
  const view = cameraAt(time);
  camera.position.copy(view.position);
  camera.lookAt(view.target.x, view.target.y, view.target.z);
  canyon.update(time / 1000, camera);
  renderer.render(canyon.scene, camera);

  recentTimes.push(time);
  while (recentTimes[0] < time - 5000) recentTimes.shift();
  lastTime = time;
  recording?.onFrame(time);
}

// ---- 計測 ----

class Interrupted extends Error {}

// 区間 [from, from + duration) で始まったコマを集める。終わりをまたぐコマを描き終えるまで待つ。from を省くと、次に描いたコマの SETTLE_MS 後から duration だけ測る
function record({ from, duration }) {
  return new Promise((resolve, reject) => {
    const times = from === undefined ? [] : [lastTime];
    let start = from;
    recording = {
      stop: (reason) => {
        recording = null;
        reject(new Interrupted(reason));
      },
      onFrame: (time) => {
        start ??= time + SETTLE_MS;
        times.push(time);
        if (time < start + duration) return;
        recording = null;
        resolve(summarize(frameTimes(times, start, start + duration)));
      },
    };
  });
}

const stopMeasuring = (reason) => recording?.stop(reason);

// 計測の前後の片付けと、途中でやめたときの扱いをまとめる
async function runMeasurement(title, body, used = settings) {
  if (measuring) return;
  measuring = true;
  const before = settings;
  const rows = [];
  let note;
  $('panel').hidden = true;
  $('open').hidden = true;
  $('stop').hidden = false;
  try {
    note = await body(rows);
  } catch (error) {
    const expected = error instanceof Interrupted;
    if (!expected) console.error('計測の途中で問題が起きました:', error);
    note = `中断しました（${expected ? error.message : 'プログラムの問題'}）。数字は途中までのものです。はじめからやり直してください`;
  } finally {
    measuring = false;
    recording = null;
    cameraAt = freeFlight;
    $('stop').hidden = true;
  }
  // 診断では「基準」、10分計測では1周目のコマの重さを出す
  const measured = rows.find((r) => r.label === '基準') ?? rows.find((r) => r.load);
  const scale = measured?.scale ?? used.scale;
  const lost = renderer.getContext().isContextLost(); // 描画が止まったあとは、画面の情報を読みにいかない
  const load = measured?.load ?? (lost ? '記録なし' : currentLoad());
  showResult(title, note, rows, describeConditions({ ...used, scale }, load));
  if (!lost) applySettings(before);
}

const LAP_NOTES = {
  target: '目標（60fps）を達成',
  minimum: '最低ライン（安定した 30fps）だけ達成',
  below: 'どちらにも届かない',
  unknown: '判定できない（コマが記録されていない周がある）',
};

async function measureLaps(rows) {
  const start = lastTime;
  cameraAt = (time) => freeFlight((time - start) * speedUp);
  for (let lap = 0; lap < LAPS; lap++) {
    showProgress(`計測中 ${lap + 1} / ${LAPS} 周`);
    const result = await record({ from: start + lap * LAP_MS, duration: LAP_MS });
    rows.push({ label: `${lap + 1} 周目`, result, load: currentLoad() });
  }
  const laps = rows.map((r) => r.result);
  const declining = isDeclining(laps) ? '。後半に下がり続けている' : '';
  const verdict = settings.rate === 60 ? LAP_NOTES[judgeLaps(laps)] : '1秒に30回までに抑えているため、判定はしない';
  return `${verdict}${declining}（熱さとテレビ側の滑らかさは、別に確かめる）`;
}

const EFFECT_NOTES = {
  capped: '測れなかった（頭打ち）',
  unclear: '判定できない',
};

async function diagnose(rows) {
  const base = { ...START_SETTINGS };
  let step = 0;

  async function measure(label, change) {
    step += 1;
    showProgress(`診断中 ${step} / 16`);
    applySettings({ ...base, ...change });
    let begin;
    cameraAt = (time) => {
      begin ??= time + SETTLE_MS + STILL_MS;
      return STILL_VIEWS[time < begin ? 0 : 1];
    };
    const result = await record({ duration: STILL_MS * 2 });
    const row = { label, scale: settings.scale, result, load: currentLoad() };
    rows.push(row);
    return row;
  }

  // 1. 画面の細かさ
  const scaleRows = [];
  for (const scale of [1, 1.5, 2]) {
    const same = scaleRows.some((r) => realScale(r.scale) === realScale(scale));
    if (same) {
      step += 1;
      rows.push({ label: `細かさ ${SCALES[scale]}`, scale, note: '同じ設定のため測っていない' });
      continue;
    }
    const { result } = await measure(`細かさ ${SCALES[scale]}`, { scale });
    scaleRows.push({ scale, fps: result?.fps ?? 0 });
  }
  base.scale = pickDiagnosisScale(scaleRows);

  // 2. 効果を1つずつ切り、前後を基準ではさむ
  const bases = [await measure('基準', {})];
  const offs = [];
  for (const [name, label] of Object.entries(EFFECTS)) {
    offs.push(await measure(`${label}を切る`, { [name]: false }));
    bases.push(await measure('基準', {}));
  }

  // 3. 三角形の数
  await measure('三角形 低', { detail: 'low' });
  await measure('三角形 高', { detail: 'high' });

  const fps = (row) => row.result?.fps ?? 0;
  const drifted = isDriftTooLarge(fps(bases[0]), fps(bases.at(-1)));
  offs.forEach((off, i) => {
    const compared = drifted ? { result: 'unclear' } : compareEffect(fps(bases[i]), fps(off), fps(bases[i + 1]));
    off.note = compared.result === 'measured'
      ? `${compared.difference >= 0 ? '+' : ''}${compared.difference.toFixed(1)} fps`
      : EFFECT_NOTES[compared.result];
  });

  const heavier = base.scale > START_SETTINGS.scale ? '。本番より重い条件での差' : '';
  const drift = drifted ? '。最初と最後の基準が違いすぎるため、効果は比べられない' : '';
  return `頭打ちを避けるため、細かさ ${SCALES[base.scale]} で比べた${heavier}${drift}（参考値）`;
}

// ---- 表示 ----

function showProgress(text) {
  $('readout').textContent = text;
}

function showFps() {
  if (measuring || document.hidden) return;
  const now = summarize(frameTimes(recentTimes));
  const minutes = Math.floor(lastTime / 60000);
  const seconds = String(Math.floor(lastTime / 1000) % 60).padStart(2, '0');
  $('readout').textContent = `${now ? now.fps.toFixed(0) : '–'} fps　${minutes}:${seconds}`;
}

// いま描いているコマの重さ（設定の名前からではなく、実際の値を読む）
function currentLoad() {
  const { triangles, calls } = renderer.info.render;
  const { drawingBufferWidth: width, drawingBufferHeight: height } = renderer.getContext();
  return `三角形 ${triangles.toLocaleString()}、描画 ${calls} 回、${width}×${height} 画素`;
}

function describeConditions(used, load) {
  const effects = Object.entries(EFFECTS).map(([name, label]) => `${label} ${used[name] ? '入' : '切'}`);
  return [
    quick ? '【短縮版：動作の確認用。判断には使わない】' : '',
    renderer.getContext() instanceof WebGL2RenderingContext ? 'WebGL2' : 'WebGL2 ではない（判断には使わない）',
    `細かさ ${SCALES[used.scale]}（実際の倍率 ${realScale(used.scale).toFixed(2)}）`,
    `三角形 ${DETAILS[used.detail]}`,
    used.rate === 60 ? '描く回数は抑えない' : `描く回数は1秒に ${RATES[used.rate]}まで`,
    effects.join('・'),
    `1コマの重さ: ${load}`,
    `描画距離 ${DRAW_DISTANCE}m`,
  ].filter(Boolean).join(' ／ ');
}

function showResult(title, note, rows, conditions) {
  const cell = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
  const line = (tag, texts) => {
    const tr = document.createElement('tr');
    tr.append(...texts.map((t) => cell(tag, t)));
    return tr;
  };
  const hasNotes = rows.some((r) => r.note);
  const table = rows.map(({ label, scale, result, note: rowNote }) => line('td', [
    scale ? `${label}（${SCALES[scale]}）` : label,
    result ? result.fps.toFixed(1) : '–',
    result ? result.p95.toFixed(1) : '–',
    result ? `${(result.slowShare * 100).toFixed(1)}%` : '–',
    result ? String(result.hitches) : '–',
    ...(hasNotes ? [rowNote ?? ''] : []),
  ]));
  $('result-table').replaceChildren(
    line('th', ['', '平均 fps', '95% のコマ（ミリ秒）', 'カクつき', '引っかかり', ...(hasNotes ? ['効果の差'] : [])]),
    ...table,
  );
  $('result-title').textContent = title;
  $('result-note').textContent = note;
  $('result-conditions').textContent = conditions;
  $('result').hidden = false;
  $('result').scrollTop = 0;
  $('result').focus();
}

function closeResult() {
  $('result').hidden = true;
  $('open').hidden = false;
  $('open').focus();
}

function showMessage(text) {
  $('message').textContent = text;
  $('message').hidden = false;
}

// 切り替えボタンを作る。選んでいるものは aria-pressed で表す
function buildSwitches() {
  const button = (label, name, value) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: label });
    b.dataset.name = name;
    if (value !== undefined) b.dataset.value = value;
    b.addEventListener('click', () => {
      const chosen = value === undefined ? !settings[name] : value;
      applySettings({ ...settings, [name]: chosen });
    });
    return b;
  };
  const group = (title, className, buttons) => {
    const fieldset = document.createElement('fieldset');
    const legend = Object.assign(document.createElement('legend'), { textContent: title });
    const box = Object.assign(document.createElement('div'), { className });
    box.append(...buttons);
    fieldset.append(legend, box);
    return fieldset;
  };
  $('switches').append(
    group('効果', 'effects', Object.entries(EFFECTS).map(([name, label]) => button(label, name))),
    group('1秒に描く回数', 'choices', [60, 30].map((r) => button(RATES[r], 'rate', r))),
    group('画面の細かさ', 'choices', [1, 1.5, 2].map((s) => button(SCALES[s], 'scale', s))),
    group('三角形の数', 'choices', Object.entries(DETAILS).map(([d, label]) => button(label, 'detail', d))),
  );
}

function showSwitches() {
  for (const b of $('switches').querySelectorAll('button')) {
    const { name, value } = b.dataset;
    b.setAttribute('aria-pressed', String(value === undefined ? settings[name] : String(settings[name]) === value));
  }
}

function setPanel(open) {
  $('panel').hidden = !open;
  $('open').hidden = open;
}

// ---- 起動 ----

function connectControls() {
  $('run-laps').addEventListener('click', () => runMeasurement('10分計測の結果', measureLaps));
  $('run-diagnosis').addEventListener('click', () => runMeasurement('診断の結果', diagnose, START_SETTINGS));
  $('stop').addEventListener('click', () => stopMeasuring('自分でやめた'));
  $('hide').addEventListener('click', () => setPanel(false));
  $('open').addEventListener('click', () => setPanel(true));
  $('close').addEventListener('click', closeResult);
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !$('result').hidden) closeResult();
  });

  document.addEventListener('visibilitychange', () => {
    recentTimes = [];
    if (document.hidden) stopMeasuring('ページが隠れた');
  });
  const landscape = window.matchMedia('(orientation: landscape)');
  landscape.addEventListener('change', () => {
    stopMeasuring('画面の向きが変わった');
    setTimeout(resize, 400); // iPhone では、画面の大きさの値が少し遅れて変わることがある
  });
  window.addEventListener('resize', resize);

  $('view').addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    renderer.setAnimationLoop(null);
    stopMeasuring('描画が止まった');
    showMessage('描画が止まりました。ページを開き直してください');
  });
}

async function start() {
  try {
    renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true, powerPreference: 'high-performance' });
  } catch (error) {
    console.error('WebGL を開始できませんでした:', error);
    $('readout').hidden = true;
    showMessage('この端末では 3D を表示できません');
    return;
  }

  let textures;
  try {
    textures = await loadGroundTextures();
  } catch (error) {
    console.error('画像を読めませんでした:', error);
    $('readout').hidden = true;
    showMessage('岩と草の画像を読めませんでした。通信を確かめて、開き直してください');
    return;
  }

  camera = new THREE.PerspectiveCamera(62, 1, 0.5, DRAW_DISTANCE);
  canyon = createCanyon(renderer, textures);
  buildSwitches();
  connectControls();
  applySettings(settings);
  resize();
  renderer.setAnimationLoop(draw);
  setInterval(showFps, 1000);
  setPanel(true);
}

start();
