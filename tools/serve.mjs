// 手元の簡易サーバー（PC で動かすとき用）。
// ES モジュールはファイルを直接開くと動かないため、プロジェクトのフォルダをブラウザに配る。
// Node.js の標準機能だけで書いている（追加の部品なし）。このパソコンの中（127.0.0.1）だけで待ち受ける。

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HOST = '127.0.0.1';
const DEFAULT_PORT = 8000;

// 配る場所 = tools/ の1つ上（リポジトリ直下。GitHub Pages と同じ）。シンボリックリンクをたどった実パスにしておく
const rootReal = fs.realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json; charset=utf-8',
  '.bin': 'application/octet-stream',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
};

function parsePort(value) {
  if (value === undefined || value === '') return DEFAULT_PORT;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 65535) {
    console.error(`PORT の値が正しくありません（1〜65535 の数字にしてください）: ${value}`);
    process.exit(1);
  }
  return n;
}

// パスの実パスを求め、配る場所の中にあるときだけ返す。
// 戻り値: { real } / { status: 404 } / { status: 403 }
// 判定に使った実パスをそのまま読むこと（判定と読み取りで別のパスを使わない）
async function resolveInside(candidate) {
  let real;
  try {
    real = await fs.promises.realpath(candidate);
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return { status: 404 };
    return { status: 403 };
  }
  const rel = path.relative(rootReal, real);
  // 文字列の前方一致ではなく、相対パスで判定する（別ドライブなら絶対パスが返る）
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    return { status: 403 };
  }
  return { real };
}

function sendText(res, status, message, headers = {}) {
  const body = `${status} ${message}\n`;
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(res.req.method === 'HEAD' ? undefined : body);
}

async function sendFile(res, real, size) {
  const type = MIME[path.extname(real).toLowerCase()] ?? 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': size,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  if (res.req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = fs.createReadStream(real);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

async function handle(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendText(res, 405, 'Method Not Allowed', { Allow: 'GET, HEAD' });
  }

  // URL の解析器は使わない（/%2e%2e/ などを勝手に正規化するため）。? と # より前だけを使う
  const raw = req.url ?? '';
  const cut = raw.search(/[?#]/);
  const rawPath = cut === -1 ? raw : raw.slice(0, cut);
  if (!rawPath.startsWith('/')) return sendText(res, 400, 'Bad Request');

  // デコードは1回だけ
  let decoded;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return sendText(res, 400, 'Bad Request');
  }

  // NUL・バックスラッシュ・コロン（ドライブ名や代替データストリーム）は受け付けない
  if (/[\0\\:]/.test(decoded)) return sendText(res, 400, 'Bad Request');

  const segments = decoded.split('/');
  if (segments.includes('..')) return sendText(res, 403, 'Forbidden');
  const parts = segments.filter((s) => s !== '' && s !== '.');

  const target = await resolveInside(path.join(rootReal, ...parts));
  if (target.status === 404) return sendText(res, 404, 'Not Found');
  if (target.status === 403) return sendText(res, 403, 'Forbidden');

  const stat = await fs.promises.stat(target.real);

  if (stat.isDirectory()) {
    if (!decoded.endsWith('/')) {
      // 相対パスがずれないよう、末尾に / を付けた URL へ移す。
      // 移し先は整えた部品から組み立てる（//host のような別サイトへの移動を起こさない）
      const location = `/${parts.map(encodeURIComponent).join('/')}${parts.length ? '/' : ''}`;
      return sendText(res, 301, 'Moved Permanently', { Location: location });
    }
    // フォルダの index.html にも同じ判定をもう一度かける
    const index = await resolveInside(path.join(target.real, 'index.html'));
    if (index.status === 404) return sendText(res, 404, 'Not Found');
    if (index.status === 403) return sendText(res, 403, 'Forbidden');
    const indexStat = await fs.promises.stat(index.real);
    if (!indexStat.isFile()) return sendText(res, 404, 'Not Found');
    return sendFile(res, index.real, indexStat.size);
  }

  if (!stat.isFile()) return sendText(res, 404, 'Not Found');
  return sendFile(res, target.real, stat.size);
}

const port = parsePort(process.env.PORT);

const server = http.createServer((req, res) => {
  res.on('finish', () => {
    console.log(`${req.method} ${req.url} → ${res.statusCode}`);
  });
  handle(req, res).catch((err) => {
    console.error('サーバーの中でエラーが起きました:', err.message);
    if (!res.headersSent) sendText(res, 500, 'Internal Server Error');
    else res.destroy();
  });
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`ポート ${port} は、ほかのプログラムが使っています。`);
    console.error('別のポートで起動してください:');
    console.error('  Mac / Git Bash:     PORT=8080 npm start');
    console.error('  Windows PowerShell: $env:PORT=8080; npm.cmd start');
  } else {
    console.error('サーバーを起動できませんでした:', err.message);
  }
  process.exit(1);
});

server.listen(port, HOST, () => {
  console.log('Wing Cycle の手元の簡易サーバーを起動しました。');
  console.log(`ブラウザで開く: http://localhost:${port}/`);
  console.log('止めるときは Ctrl+C を押してください。');
});
