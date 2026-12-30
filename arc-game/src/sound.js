// Small synthesised sounds, so there is nothing to download.
let ctx, on = localStorage.arcSound !== 'off';
export const soundOn = () => on;
export const setSound = (v) => { on = v; localStorage.arcSound = v ? 'on' : 'off'; };
function tone(f, t = 0, d = 0.16, type = 'sine', g = 0.07, to = f) {
  const o = ctx.createOscillator(), a = ctx.createGain(), s = ctx.currentTime + t; o.type = type; o.frequency.setValueAtTime(f, s); o.frequency.exponentialRampToValueAtTime(to, s + d);
  a.gain.setValueAtTime(0.0001, s); a.gain.exponentialRampToValueAtTime(g, s + 0.012); a.gain.exponentialRampToValueAtTime(0.0001, s + d); o.connect(a).connect(ctx.destination); o.start(s); o.stop(s + d + 0.02);
}
const S = {
  tap: () => tone(620, 0, 0.06, 'triangle', 0.04), dice: () => [0, 0.09, 0.2, 0.36, 0.55].forEach((t, i) => tone(190 + (i % 2) * 70, t, 0.05, 'square', 0.03)),
  gain: () => [523, 659, 784].forEach((f, i) => tone(f, i * 0.06, 0.2, 'sine', 0.05)), build: () => { tone(140, 0, 0.22, 'triangle', 0.12, 70); tone(880, 0.06, 0.3, 'sine', 0.04, 1320); },
  turn: () => [587, 880].forEach((f, i) => tone(f, i * 0.12, 0.3, 'sine', 0.06)), rift: () => tone(220, 0, 0.9, 'sawtooth', 0.05, 45), no: () => tone(180, 0, 0.16, 'square', 0.03, 120),
  card: () => { tone(300, 0, 0.5, 'sine', 0.06, 1200); [784, 1175, 1568].forEach((f, i) => tone(f, 0.28 + i * 0.07, 0.5, 'sine', 0.035)); }, arcs: () => [0, 0.16].forEach((t) => tone(330, t, 0.7, 'triangle', 0.05, 1320)), grab: () => [0, 0.08, 0.16].forEach((t) => tone(520, t, 0.18, 'triangle', 0.04, 260)),
  say: () => [880, 1175].forEach((f, i) => tone(f, i * 0.06, 0.1, 'sine', 0.04)),
  win: () => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, i * 0.13, 0.6, 'triangle', 0.07)),
};
export function play(k) { if (!on || document.hidden) return; try { ctx ??= new AudioContext(); if (ctx.state === 'suspended') ctx.resume(); S[k]?.(); } catch { /* no audio available */ } }
