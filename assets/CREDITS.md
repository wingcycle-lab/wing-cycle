# 素材とライブラリの出典

Wing Cycle で使っている、ほかの人が作ったものの一覧です。

## ライブラリ

### three.js

| 項目 | 内容 |
|---|---|
| 用途 | 3D の描画 |
| 版 | 0.187.0（r187・2026-10-30 公開） |
| 作者 | three.js authors |
| ライセンス | MIT License（全文: [vendor/three/LICENSE](../vendor/three/LICENSE)） |
| 公式サイト | https://threejs.org/ |
| ソースコード | https://github.com/mrdoob/three.js |
| 入手元 | https://registry.npmjs.org/three/-/three-0.187.0.tgz （npm の公式配布物） |
| 変更 | なし（配布物の `build/` から2ファイルをそのまま写した） |

同梱したファイルの照合値（SHA-256）:

| ファイル | SHA-256 |
|---|---|
| `vendor/three/three.module.js` | `104f56145899722094556490d787aae0617cc2fc3382f31df02d724ea1aee341` |
| `vendor/three/three.core.js` | `613e370f76638fdef83926642bf256dc9615684922de1ce1f63a8583e5d78578` |

## 素材（3D モデル・画像・音）

### 岩と草の画像（Poly Haven）

渓谷の試作（`prototype/canyon/`）で使っています。利用条件は CC0（表記は不要・再配布も可）です: https://polyhaven.com/license

| 素材 | 用途 | 作者 | 入手元 |
|---|---|---|---|
| Cliff Side | 崖と岩の表面 | James Ray Cock、Jenelle van Heerden、Dario Barresi | https://polyhaven.com/a/cliff_side |
| Aerial Grass Rock | 草と苔 | Rob Tuytel | https://polyhaven.com/a/aerial_grass_rock |

- 入手日: 2026-12-23。1K（1024×1024）の JPG を、配布されたまま変えずに置いた（色合いは、描くときにプログラムで調整している）
- `diff` は色、`nor_gl` は凹凸の画像

置いたファイルの照合値（SHA-256）:

| ファイル | SHA-256 |
|---|---|
| `assets/textures/cliff_side_diff_1k.jpg` | `5c6858541108fc34e5726ecf4d8d942d6301155c489e7341619260f2909570c5` |
| `assets/textures/cliff_side_nor_gl_1k.jpg` | `28583860810a7d6d8ffddeaaff463408fc580338fd5a92c67b058207e75375a3` |
| `assets/textures/aerial_grass_rock_diff_1k.jpg` | `57b8041bfe0d0f01430e4dbaad45e7ddddf0a9fc97317f90dbc51f7b0d9e1b5d` |
| `assets/textures/aerial_grass_rock_nor_gl_1k.jpg` | `1aa3e23bff453f152e089b9f83aa36b4901651e019f7e2ca01d5331a9bbbda78` |

3D モデルと音は、まだありません。
