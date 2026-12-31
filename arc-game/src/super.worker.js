// Runs the Super AI away from the board, so the picture never stutters. A newer position cancels the old one.
import { best } from './shared/super.js';
let job = 0;
onmessage = async ({ data: { S, me, ms } }) => {
  const id = ++job, act = await best(S, me, ms, () => new Promise((r) => setTimeout(r)), () => id !== job);
  if (id === job) postMessage({ v: S.v, act });
};
