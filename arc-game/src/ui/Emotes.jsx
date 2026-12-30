// Arc's own reactions, drawn like the pieces on the board: a flat front, a shaded side and a rim.
// Helmets and gloves take the sender's colour. Parts with an `e-` class move (see "reactions" in styles.css).
const FRONT = ['#3b3d46', '#f6f5f0', '#2348bd', '#dd5a06'], SIDE = ['#25262d', '#c9c7bd', '#162f83', '#a03f00'], RIM = ['#f1efe8', '#14151a', '#f1efe8', '#f1efe8'];
const GLOW = '#67e8f9', TEAR = '#8bd8ff', GOLD = '#ffd166';
const glow = { fill: 'none', stroke: GLOW, strokeWidth: 5, strokeLinecap: 'round', strokeLinejoin: 'round' };

const Helmet = ({ children, over }) => <g className="e-head">
  <path d="M48 14V6" stroke="var(--s)" strokeWidth="4" strokeLinecap="round" /><circle cx="48" cy="6" r="4" fill={GLOW} stroke="var(--s)" className="e-lamp" />
  <rect x="5" y="40" width="14" height="24" rx="5" className="b" /><rect x="77" y="40" width="14" height="24" rx="5" className="b" />
  <path d="M34 14h28l20 18v34L64 86H32L14 66V32z" className="a" /><path d="M62 14l20 18v34L64 86h-8l16-22V34z" className="b" stroke="none" /><path d="M34 14h28l20 18v34L64 86H32L14 66V32z" fill="none" />
  <path d="M30 28h36l8 9v24l-9 11H31l-9-11V37z" fill="#0c0e17" /><path d="M31 33h12L29 47v-9z" fill="#fff" opacity=".14" stroke="none" />
  <g stroke="none">{children}</g>{over}</g>;

// The back of a glove with the middle finger up.
const Finger = () => <>
  <g className="e-up"><rect x="39" y="5" width="16" height="54" rx="7" className="a" /><path d="M50 7q3 1 3 6v40h-4V7z" className="b" stroke="none" /><path d="M43 24h8" /></g>
  <rect x="24" y="36" width="16" height="30" rx="7" className="a" /><rect x="54" y="38" width="15" height="28" rx="7" className="a" /><rect x="68" y="43" width="13" height="24" rx="6" className="b" />
  <path d="M24 52h57v14L70 79H36L24 67z" className="a" /><path d="M81 52v14L70 79H58l10-13V52z" className="b" stroke="none" /><path d="M24 52v15l12 12h34l11-13V52" fill="none" />
  <path d="M25 72L12 56q-3-5 1-9 5-3 9 1l9 11z" className="a" /><path d="M39 57v5M54 57v5M68 57v5" />
  <rect x="32" y="77" width="42" height="14" rx="4" className="b" /><path d="M35 84h36" stroke={GLOW} strokeWidth="3" /></>;

// An open glove, seen from the side of the palm.
const Palm = () => <>
  <rect x="27" y="17" width="12" height="36" rx="6" className="a" /><rect x="38" y="10" width="12" height="42" rx="6" className="a" /><rect x="49" y="13" width="12" height="40" rx="6" className="a" /><rect x="60" y="22" width="11" height="32" rx="5.500" className="b" />
  <path d="M27 45h44v21L60 78H38L27 67z" className="a" /><path d="M71 45v21L60 78h-9l9-13V45z" className="b" stroke="none" /><path d="M27 45v22l11 11h22l11-12V45" fill="none" /><path d="M29 68L15 53q-3-5 1-8 4-3 8 1l8 10z" className="a" />
  <rect x="33" y="76" width="32" height="13" rx="4" className="b" /><path d="M36 82.500h26" stroke={GLOW} strokeWidth="3" /></>;
const Sparks = ({ d }) => <path className="e-sparks" d={d} stroke={GOLD} strokeWidth="5" strokeLinecap="round" fill="none" />;

const ART = {
  clap: () => <><g className="e-left"><g transform="translate(-9 20) scale(.8) rotate(17 48 88)"><Palm /></g></g><g className="e-right"><g transform="translate(105 20) scale(-.8 .8) rotate(17 48 88)"><Palm /></g></g><Sparks d="M48 11V1M31 13l-6-8M65 13l6-8" /></>,
  laugh: () => <Helmet over={<g className="e-drops" fill={TEAR} stroke="none"><path d="M19 50q-9 9-3 14 7 3 8-5z" /><path d="M77 50q9 9 3 14-7 3-8-5z" /></g>}><path d="M29 46l6-6 6 6M55 46l6-6 6 6" {...glow} /><path d="M33 52h30q-2 15-15 15T33 52z" fill={GLOW} className="e-mouth" /><path d="M40 62q8-5 16 0-8 7-16 0z" fill="#ff8a7a" /></Helmet>,
  wow: () => <><Helmet><g className="e-eyes"><circle cx="35" cy="45" r="7.500" {...glow} /><circle cx="61" cy="45" r="7.500" {...glow} /></g><ellipse cx="48" cy="62" rx="5.500" ry="6.500" fill={GLOW} className="e-mouth" /></Helmet><Sparks d="M10 22L3 15M86 22l7-7M8 34H1M88 34h7" /></>,
  cry: () => <Helmet over={<g fill={TEAR} stroke="none"><path className="e-stream" d="M30 51h9v30q-4.500 8-9 0z" /><path className="e-stream e-stream--b" d="M57 51h9v30q-4.500 8-9 0z" /></g>}><path d="M27 43q7 7 14 1M55 44q7 6 14-1" {...glow} /><path d="M41 65q7-9 14 0" {...glow} className="e-mouth" /></Helmet>,
  fire: () => <g stroke="none"><path className="e-flame" d="M50 4c4 14 26 24 26 50a28 28 0 0 1-56 0c0-13 8-18 10-29 6 3 9 8 9 14 7-8 12-20 11-35z" fill="#f04a1d" stroke="#f1efe8" strokeWidth="3.500" strokeLinejoin="round" /><path className="e-flame e-flame--b" d="M50 30c3 11 16 17 16 32a18 18 0 0 1-36 0c0-9 6-12 7-19 4 2 6 5 6 8 5-5 8-12 7-21z" fill="#ff9d1f" /><path className="e-flame e-flame--c" d="M49 52c2 6 9 9 9 17a10 10 0 0 1-20 0c0-7 8-9 11-17z" fill="#ffe9a3" /></g>,
  look: () => <Helmet><path d="M26 43h19v10a9.500 9.500 0 0 1-19 0zM51 43h19v10a9.500 9.500 0 0 1-19 0z" fill={GLOW} /><g className="e-pupils" fill="#0c0e17"><circle cx="39.500" cy="51" r="5" /><circle cx="64.500" cy="51" r="5" /></g><path d="M25 40h21M50 40h21" {...glow} /></Helmet>,
  finger: () => <g className="e-fist"><Finger /></g>,
  fingers: () => <><g className="e-fist"><g transform="translate(-14 17) scale(.8) rotate(-9 48 88)"><Finger /></g></g><g className="e-fist e-fist--b"><g transform="translate(110 17) scale(-.8 .8) rotate(-9 48 88)"><Finger /></g></g></>,
};
export const Emote = ({ n, color = 1, live }) => { const Art = ART[n]; return <svg viewBox="-4 -4 104 104" className={'emote emote--' + n + (live ? ' is-live' : '')} style={{ '--a': FRONT[color], '--b': SIDE[color], '--r': RIM[color], '--s': color === 1 ? SIDE[1] : RIM[color] }} stroke="var(--r)" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><Art /></svg>; };
