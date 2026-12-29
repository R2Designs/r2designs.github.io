import { playout } from './shared/helper.js';
let job = 0;
onmessage = ({ data: view }) => {
  const id = ++job, wins = view.players.map(() => 0); let n = 0;
  const run = () => {
    if (id !== job) return;
    const t = performance.now();
    while (performance.now() - t < 60) { const w = playout(view); if (w >= 0) wins[w]++; n++; }
    postMessage({ v: view.v, n, odds: wins.map((w) => w / n) });
    if (n < 500) setTimeout(run, 20);
  };
  run();
};
