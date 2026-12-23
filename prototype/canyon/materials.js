// 場面で使う模様（画像）を用意する。岩と草は素材の画像、ほかはここで計算して描く。
import * as THREE from '../../vendor/three/three.module.js';
import { layeredNoise } from './terrain.js';

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (t) => Math.min(1, Math.max(0, t));

// 1画素ずつ計算した絵を作る。paint(x, y) は [赤, 緑, 青, 不透明度]（0〜255）を返す
function paintCanvas(width, height, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  const image = context.createImageData(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) image.data.set(paint(x, y), (y * width + x) * 4);
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

function toTexture(canvas, { color = false, repeat = true } = {}) {
  const texture = new THREE.CanvasTexture(canvas);
  if (color) texture.colorSpace = THREE.SRGBColorSpace;
  if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

// 端どうしがつながる凹凸（0〜1）。u・v は 0〜1
function tileNoise(u, v, cellsU, cellsV, seed) {
  const at = (x, y) => layeredNoise(x * cellsU + 100, y * cellsV + 100, seed, 5);
  return lerp(lerp(at(u, v), at(u - 1, v), u), lerp(at(u, v - 1), at(u - 1, v - 1), u), v);
}

// 高さの並びから、光の当たり方を決める凹凸の画像を作る
function normalCanvas(size, heightAt, strength) {
  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) heights[y * size + x] = heightAt(x / size, y / size);
  }
  const h = (x, y) => heights[((y + size) % size) * size + ((x + size) % size)];
  return paintCanvas(size, size, (x, y) => {
    const dx = (h(x - 1, y) - h(x + 1, y)) * strength;
    const dy = (h(x, y + 1) - h(x, y - 1)) * strength;
    const length = Math.hypot(dx, dy, 1);
    return [127.5 + (127.5 * dx) / length, 127.5 + (127.5 * dy) / length, 127.5 + 127.5 / length, 255];
  });
}

// 素材の画像（assets/textures/）を読む。出典は assets/CREDITS.md
async function loadImage(name, color) {
  const url = new URL(`../../assets/textures/${name}`, import.meta.url);
  const texture = await new THREE.TextureLoader().loadAsync(url.href);
  if (color) texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

export async function loadGroundTextures() {
  const [rock, rockNormal, grass, grassNormal] = await Promise.all([
    loadImage('cliff_side_diff_1k.jpg', true),
    loadImage('cliff_side_nor_gl_1k.jpg', false),
    loadImage('aerial_grass_rock_diff_1k.jpg', true),
    loadImage('aerial_grass_rock_nor_gl_1k.jpg', false),
  ]);
  return { rock, rockNormal, grass, grassNormal };
}

// 水面のさざ波（凹凸の画像）
export function createRippleTexture() {
  return toTexture(normalCanvas(256, (u, v) => tileNoise(u, v, 9, 9, 91), 5));
}

// 滝の筋。縦につながるので、下へずらし続けると流れて見える
export function createFallTexture() {
  return toTexture(paintCanvas(128, 256, (x, y) => {
    const u = x / 128;
    const streak = tileNoise(u, y / 256, 22, 3, 95);
    const edge = clamp01(Math.min(u, 1 - u) * 7);
    return [232, 242, 246, 255 * edge * clamp01(0.25 + (streak - 0.35) * 2.6)];
  }), { color: true });
}

// 小さな葉を散らした絵。木の葉の板に貼る
export function createLeafTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d');
  for (let i = 0; i < 190; i++) {
    const random = (n) => layeredNoise(i * 3.7 + n * 19, n * 7.3 + i * 0.9, 97, 1);
    const angle = i * 2.4;
    const away = (28 + 34 * random(5)) * Math.sqrt(i / 190); // ふちをふぞろいにして、円盤に見せない
    const light = 130 + 95 * random(1);
    context.save();
    context.translate(64 + Math.cos(angle) * away, 64 + Math.sin(angle) * away);
    context.rotate(random(2) * 12);
    context.fillStyle = `rgb(${light * 0.86} ${light} ${light * 0.48})`;
    context.beginPath();
    context.ellipse(0, 0, 4 + 5 * random(3), 1.5 + 1.6 * random(4), 0, 0, Math.PI * 2);
    context.fill();
    context.restore();
  }
  return toTexture(canvas, { color: true, repeat: false });
}

// 水しぶきの1粒（ふちがぼけた丸）
export function createSprayTexture() {
  return toTexture(paintCanvas(64, 64, (x, y) => {
    const away = Math.hypot(x - 31.5, y - 31.5) / 31.5;
    return [255, 255, 255, 255 * clamp01(1 - away) ** 2];
  }), { color: true, repeat: false });
}

// 空と雲。起動時に1回だけ描いて、あとは大きな球の内側に貼る
export const HORIZON_COLOR = 0x86a6c6;

export function createSkyTexture() {
  const width = 2048;
  const height = 1024;
  const horizon = [134, 166, 198];
  const zenith = [52, 98, 156];
  return toTexture(paintCanvas(width, height, (x, y) => {
    const up = Math.sin((0.5 - (y + 0.5) / height) * Math.PI);
    if (up <= 0) return [...horizon, 255];
    const base = horizon.map((c, i) => lerp(c, zenith[i], up ** 0.55));
    if (up < 0.03) return [...base, 255];
    // 頭上の平らな雲の層を見上げた形にする。地平線の近くでは薄くする
    const angle = ((x + 0.5) / width) * Math.PI * 2;
    const reach = Math.sqrt(1 - up * up) / (up + 0.12);
    const cloud = layeredNoise(Math.cos(angle) * reach * 1.7 + 40, Math.sin(angle) * reach * 1.7 + 40, 33, 6);
    const amount = clamp01((cloud - 0.52) * 4.2) * clamp01((up - 0.03) * 7) * 0.88;
    const shade = lerp(255, 214, clamp01((cloud - 0.62) * 4));
    return [...base.map((c) => lerp(c, shade, amount)), 255];
  }), { color: true, repeat: false });
}
