// 同梱した three.js と素材の画像が、出典の一覧（assets/CREDITS.md）に記録した配布物と同じかを確かめる。
// 失敗したら: ファイルを書き換えていないか、版を上げて CREDITS を直し忘れていないかを見る。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const files = ['vendor/three/three.module.js', 'vendor/three/three.core.js'];

// CREDITS の表の「| `ファイル` | `SHA-256` |」の行から値を取り出す
function recordedHash(credits, file) {
  const line = credits.split(/\r?\n/).find((l) => l.startsWith(`| \`${file}\` |`));
  return line?.match(/`([0-9a-f]{64})`/)?.[1];
}

function checkAgainstCredits(names) {
  const credits = readFileSync(new URL('assets/CREDITS.md', root), 'utf8');
  for (const file of names) {
    const expected = recordedHash(credits, file);
    assert.ok(expected, `CREDITS に ${file} の SHA-256 が見つかりません`);
    const actual = createHash('sha256').update(readFileSync(new URL(file, root))).digest('hex');
    assert.equal(actual, expected, `${file} が CREDITS に記録した配布物と違います`);
  }
}

test('同梱した three.js が CREDITS に記録した配布物と一致する', () => {
  checkAgainstCredits(files);
});

test('置いてある素材の画像が、すべて CREDITS に記録され、中身も一致する', () => {
  const images = readdirSync(new URL('assets/textures/', root)).map((name) => `assets/textures/${name}`);
  assert.ok(images.length > 0);
  checkAgainstCredits(images);
});
