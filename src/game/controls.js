// 操縦の入口。キー・タッチ・ゲームパッドなどの入力の元ごとに「左右 -1〜1・上下 -1〜1」を受け取り、
// 全部を足して -1〜1 に切ったものを返す。ブラウザの機能は使わない。
// タッチとの約束: タッチは pitch をいつも 0 で入れる（タッチでは上下を操縦しない）。
// 左右を同時に押したときはタッチの側で turn: 0 を入れる。指を離したら turn: 0 を入れるか clear する。

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const axis = (value) => (typeof value === 'number' && Number.isFinite(value) ? clamp(value, -1, 1) : 0);

export function createControls() {
  const sources = new Map(); // 入力の元の名前 → { turn, pitch }

  return {
    // turn が +1 で右、pitch が +1 で上。数でない値は 0、範囲の外は切る
    set(sourceName, { turn, pitch } = {}) {
      sources.set(sourceName, { turn: axis(turn), pitch: axis(pitch) });
    },
    clear(sourceName) {
      sources.delete(sourceName);
    },
    get axes() {
      let turn = 0;
      let pitch = 0;
      for (const value of sources.values()) {
        turn += value.turn;
        pitch += value.pitch;
      }
      return { turn: clamp(turn, -1, 1), pitch: clamp(pitch, -1, 1) };
    },
  };
}
