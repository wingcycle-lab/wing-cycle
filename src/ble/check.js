// Web Bluetooth が使えるか、フィットネスバイクが候補に出るかの確認。
// 選択画面を開くだけで、バイクにはつながない・何も送らない。
// 選んだ機器の名前や ID は、画面にも記録にも出さない。

// フィットネス機器に共通のサービス（Fitness Machine Service）
export const FITNESS_MACHINE_SERVICE = 0x1826;

// 画面に出してよいエラーの種類。これ以外は「不明」にまとめる
const KNOWN_ERRORS = ['SecurityError', 'NotAllowedError', 'InvalidStateError'];

export function bluetoothSupported(nav) {
  return typeof nav?.bluetooth?.requestDevice === 'function';
}

// 必ずボタンのタップの中で呼ぶこと（ブラウザの決まり）
export async function openBikePicker(nav) {
  try {
    await nav.bluetooth.requestDevice({ filters: [{ services: [FITNESS_MACHINE_SERVICE] }] });
    return { result: 'selected' };
  } catch (err) {
    // 自分で閉じたときも、機器が見つからなかったときも同じエラーになり、区別できない
    if (err?.name === 'NotFoundError') return { result: 'closed' };
    return { result: 'failed', reason: KNOWN_ERRORS.includes(err?.name) ? err.name : '不明' };
  }
}
