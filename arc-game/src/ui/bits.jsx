import { useEffect, useRef } from 'react';
import { COLORS, PIECE, glyph } from '../three/models.js';
import { track } from '../track.js';
import { T, THEMES, artUrl, previewUrl, setTheme, useTheme } from '../theme.js';
import { NAME_MAX, RES, sum } from '../shared/engine.js';
import { RNAME } from '../shared/helper.js';

const P = {
  back: 'M15 5l-7 7 7 7', close: 'M6 6l12 12M18 6L6 18', menu: 'M4 7h16M4 12h16M4 17h16', copy: 'M9 9h10v10H9zM5 15V5h10', check: 'M5 12.5l4.5 4.5L19 7.5', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14',
  spark: 'M12 3l1.9 5.6L19.5 10.5l-5.6 1.9L12 18l-1.9-5.6L4.5 10.5l5.6-1.9zM19 16v5M16.5 18.5h5', swap: 'M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4', card: 'M7 4h10v16H7zM10 9h4M10 13h4', cards: 'M8 6h10v14H8zM5 17V3h10', road: 'M4 18a8 8 0 0 1 16 0', fleet: 'M12 3l3 9-3 3-3-3zM6 14l6 7 6-7', eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5', out: 'M14 5h5v14h-5M10 8l-4 4 4 4M6 12h9', sound: 'M4 10v4h4l5 4V6L8 10zM17 9a4 4 0 0 1 0 6', mute: 'M4 10v4h4l5 4V6L8 10zM17 10l4 4M21 10l-4 4', log: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01', book: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM9 9h6M9 13h6', share: 'M12 15V4M8 8l4-4 4 4M5 13v6h14v-6',
  hand: 'M8 13V6a1.5 1.5 0 0 1 3 0v5M11 11V4.5a1.5 1.5 0 0 1 3 0V11M14 11V6a1.5 1.5 0 0 1 3 0v6M17 12V9a1.5 1.5 0 0 1 3 0v5.5a6.5 6.5 0 0 1-6.5 6.5H13a6 6 0 0 1-4.6-2.2L4.6 14.4a1.5 1.5 0 0 1 2.3-1.9L8 13.7',
  chat: 'M5 5h14a1.5 1.5 0 0 1 1.5 1.500v8a1.5 1.500 0 0 1-1.500 1.500h-7l-4.500 4v-4H5a1.500 1.500 0 0 1-1.500-1.500v-8A1.500 1.500 0 0 1 5 5zM8 10.500h.01M12 10.500h.01M16 10.500h.01',
  undo: 'M4 9h10a5 5 0 0 1 0 10H9M8 5L4 9l4 4', camera: 'M4 8h3.5L9 5.5h6L16.5 8H20v11H4zM12 10a3.2 3.2 0 1 1 0 6.400 3.200 3.200 0 0 1 0-6.400', dice: 'M5 5h14v14H5zM9 9h.01M15 9h.01M12 12h.01M9 15h.01M15 15h.01',
  orbit: 'M4 14l8-5 8 5-8 5zM12 4v2', top: 'M12 4l7 4v8l-7 4-7-4V8z', side: 'M3 15h18M6 15l3-6h6l3 6', surface: 'M3 19h18M8 19v-5a4 4 0 0 1 8 0v5M12 10V5', cinema: 'M4 7h11v10H4zM15 11l5-3v8l-5-3',
};
export const Icon = ({ n, s = 20 }) => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={P[n]} /></svg>;
export const Mark = ({ s = 32 }) => <svg width={s} height={s} viewBox="0 0 32 32" aria-hidden="true"><path d="M5 23a11 11 0 0 1 22 0" fill="none" stroke="#67E8F9" strokeWidth="4.5" strokeLinecap="round" /><circle cx="16" cy="23" r="3.2" fill="#fff" /></svg>;
export const Google = () => <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3A12 12 0 1 1 32 15l5.7-5.7A20 20 0 1 0 44 24c0-1.200-.1-2.300-.4-3.500z" /><path fill="#FF3D00" d="M6.300 14.700l6.600 4.800A12 12 0 0 1 32 15l5.700-5.700A20 20 0 0 0 6.300 14.700z" /><path fill="#4CAF50" d="M24 44a20 20 0 0 0 13.400-5.200l-6.200-5.200A12 12 0 0 1 12.700 28l-6.500 5A20 20 0 0 0 24 44z" /><path fill="#1976D2" d="M43.600 20.500H42V20H24v8h11.300a12 12 0 0 1-4.100 5.600l6.200 5.200C37 39.200 44 34 44 24c0-1.200-.1-2.300-.4-3.500z" /></svg>;

// The same solid blocks as on the board: front face, then the shaded side.
const SHAPES = { road: ['M6 27h46v12H6z', 'M6 27l5-5h46l-5 5zM52 27l5-5v12l-5 5z'], settle: ['M12 54V31l15-15 15 15v23z', 'M27 16l9-5 16 15v22l-10 6V31z'], city: ['M5 55V25l13-14 13 14v10h20v20z', 'M18 11l7-4 12 14v14h-6V25zM31 35l7-5h20l-7 5zM51 35l7-5v20l-7 5z'] };
export const PieceIcon = ({ k, color }) => <svg className="pi" viewBox="0 0 64 64" fill={PIECE[color]} stroke={color === 1 ? 'none' : '#e6e4dd'} strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d={SHAPES[k][0]} /><path d={SHAPES[k][1]} style={{ filter: 'brightness(.7)' }} /></svg>;
export const ResIcon = ({ r, s = 24 }) => s <= 20
  ? <svg className="rg" viewBox="0 0 24 24" width={s} height={s} role="img" aria-label={RNAME[r]}><path d={glyph(r)} fill={T.tint[r]} fillRule="evenodd" /></svg>
  : <span className="ri" style={{ width: s, height: s, '--t': T.tint[r], backgroundImage: `url(${artUrl('cards/card-' + RES[r])})` }} role="img" aria-label={RNAME[r]} />;
const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
export const Die = ({ n }) => <svg className="die" viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="6" fill="#f3efe4" />{PIPS[n].map((i) => <circle key={i} cx={6 + (i % 3) * 6} cy={6 + Math.floor(i / 3) * 6} r="2.3" fill="#10131d" />)}</svg>;
export const Bundle = ({ a, s = 24 }) => <span className="bundle">{a.map((n, r) => n > 0 && <span key={r} className="bundle__i"><ResIcon r={r} s={s} />{n > 1 && <b>{n}</b>}</span>)}{!sum(a) && <span className="muted">Nothing</span>}</span>;
export const Avatar = ({ p, src, s = 32 }) => <span className="avatar" style={{ width: s, height: s, '--c': COLORS[p.color ?? 1], '--p': PIECE[p.color ?? 1], '--on': p.color === 1 || p.color == null ? '#14151a' : '#fff', fontSize: s * 0.42 }}>{src ? <img src={src} alt="" referrerPolicy="no-referrer" /> : p.name?.[0]?.toUpperCase()}</span>;

export function Sheet({ title, onClose, children, wide, side }) {
  const ref = useRef(null), close = useRef(onClose); close.current = onClose;
  useEffect(() => { const old = document.activeElement; ref.current?.focus(); const k = (e) => { if (e.key === 'Escape') close.current?.(); }; addEventListener('keydown', k); return () => { removeEventListener('keydown', k); old?.focus?.(); }; }, []);
  return <div className={'veil' + (side ? ' veil--side' : '')} onPointerDown={(e) => e.target === e.currentTarget && onClose?.()}>
    <section ref={ref} tabIndex={-1} role="dialog" aria-label={title} className={'sheet glass' + (wide ? ' sheet--wide' : '')}>
      <header className="sheet__head"><h2>{title}</h2>{onClose && <button className="ib" onClick={onClose} aria-label="Close"><Icon n="close" /></button>}</header>{children}
    </section></div>;
}
export const NameField = ({ label, value, onChange, placeholder, hide, ...rest }) => <label className="field"><span className={hide ? 'sr' : ''}>{label}</span><input type="text" value={value} placeholder={placeholder} maxLength={NAME_MAX} autoComplete="off" autoCapitalize="words" spellCheck="false" enterKeyHint="done" onChange={(e) => onChange(e.target.value)} {...rest} /></label>;
export const Choice = ({ label, value, onChange, items }) => <fieldset className="choice"><legend>{label}</legend><div className="seg">{items.map(([v, t]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{t}</button>)}</div></fieldset>;
// Which art the board and cards are drawn with.
export function ThemePick({ bare }) { const t = useTheme(); return <fieldset className="choice" aria-label="Theme">{!bare && <legend>Theme</legend>}<div className="themes">{THEMES.map((x) => <button key={x.id} type="button" aria-pressed={x.id === t.id} onClick={() => { setTheme(x.id); track('theme_pick', { theme: x.id }); }}><img src={previewUrl(x.id)} alt="" /><b>{x.name}</b><small>{x.note}</small></button>)}</div></fieldset>; }
// A row of five resources, each with a count the player can raise or lower.
export const Picker = ({ value, max, onChange, label, note }) => <div className="picker" role="group" aria-label={label}>{value.map((n, r) => <div key={r} className={'pick' + (n ? ' pick--on' : '') + (max[r] < 1 && !n ? ' pick--off' : '')}>
  <button className="pick__main" disabled={n >= max[r]} onClick={() => onChange(value.map((x, i) => (i === r ? x + 1 : x)))} aria-label={`Add ${RNAME[r]}`}><ResIcon r={r} s={48} /><b>{n}</b></button>
  <button className="pick__less" disabled={!n} onClick={() => onChange(value.map((x, i) => (i === r ? x - 1 : x)))} aria-label={`Remove ${RNAME[r]}`}><Icon n="minus" s={16} /></button>{note && <small>{note(r)}</small>}</div>)}</div>;
