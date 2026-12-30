// Themes: the same game drawn with different art. The choice is saved on this device only.
import { useSyncExternalStore } from 'react';
import { setWords } from './shared/helper.js';

// frame: solid card border of each tile. tint: resource colour in icons, docks and glows. deep: the space behind.
// hex: where the picture's hexagon sits in its image (centre, width, height; its own thin edge is trimmed off).
// A theme may also bring its own resource names, small icons, special cards and win scenes (special), standing figures
// for the piece that blocks a world and the docks (figures), jetty colour, and a sea in place of the stars.
// level: how bright each picture is shown. centre: how plain and dark it gets behind the number.
export const THEMES = [
  { id: 'alien', name: 'Alien', note: 'Dark, wild worlds', dir: '', deep: '#05070d',
    frame: ['#1a6b3e', '#a83216', '#c48424', '#66768c', '#157a84', '#343945'], tint: ['#4cc47a', '#f0703a', '#e3bd7e', '#9db8d6', '#3fcfc4', '#8d959e'],
    hex: [0.4996, 0.4998, 0.853, 0.742, 0.965], look: { level: [0.14, 0.14, 0.14, 0.14, 0.14, 0.056], contrast: 1.1, colour: 1.18, centre: 0.7 } },
  { id: 'terra', name: 'Terra', note: 'Bright and easy to read', dir: 'terra/', deep: '#0a1013',
    frame: ['#1f7a34', '#a32a1b', '#cdb083', '#2c62a6', '#4b4d55', '#b87420'], tint: ['#5ccf6b', '#ff6a50', '#ecd8ae', '#6fabf0', '#a8adba', '#e0a04a'],
    hex: [0.5, 0.5, 1, 1, 0.945], look: { level: [0.13, 0.13, 0.34, 0.17, 0.075, 0.24], contrast: 1, colour: 1.04, centre: 0.3 } },
  { id: 'island', name: 'Island', note: 'Sheep, wheat and sea', dir: 'island/', special: 'island/', deep: '#0b4552', sea: { deep: '#0a4756', shallow: '#2c9a9c', sand: '#dcbd86', foam: '#eaf6f1', haze: '#5f9ea3', sky: '#175468' }, jetty: '#a9763f', glow: '#ffd27a', figures: ['bandit', 'harbor'],
    frame: ['#2a5a1e', '#a8371a', '#7fae2a', '#d9920f', '#4d6080', '#cfa25a'], tint: ['#58b85c', '#f56f45', '#f1ead2', '#f7bf3c', '#93aedb', '#e6c78c'],
    names: ['Wood', 'Brick', 'Sheep', 'Wheat', 'Ore'], thief: 'bandit', barren: 'the desert',
    glyph: ['M12 1.500l6 8.500h-3l4.500 6.500h-6V22h-3v-5.500h-6L9 10H6z', null,
      'M9 6.500a3.300 3.300 0 0 1 5.500-1.300 3.300 3.300 0 0 1 5 2 3.500 3.500 0 0 1 1.500 6 3.300 3.300 0 0 1-4 4.300H9.500a3 3 0 0 1-2.800-2.500c1.900-.6 3-2.600 2.900-4.900 0-1.300-.2-2.500-.6-3.600zM9.500 18.700h2.300V22H9.500zM15.500 18.700h2.300V22h-2.300zM1.500 9.200C2.500 7.300 4.500 6.600 6 7c1.400.8 2 2.200 1.900 3.800-.1 1.900-1 3.200-2.500 3.300-1.300 0-1.900-1-2.100-2.200-.9-.3-1.600-1.200-1.800-2.700z',
      'M12 .8c1.700 1.800 1.700 4.400 0 6.200-1.700-1.800-1.700-4.400 0-6.200zM11 10.500C7.300 10.500 5 8 5 4.800c3.600 0 6 2.200 6 5.700zM13 10.500c3.700 0 6-2.500 6-5.700-3.600 0-6 2.200-6 5.700zM11 15.700c-3.700 0-6-2.500-6-5.700 3.600 0 6 2.200 6 5.700zM13 15.700c3.700 0 6-2.500 6-5.700-3.600 0-6 2.200-6 5.700zM11 21c-3.700 0-6-2.500-6-5.700 3.600 0 6 2.200 6 5.700zM13 21c3.700 0 6-2.500 6-5.700-3.600 0-6 2.200-6 5.700zM11.200 21.500h1.600v2h-1.600z',
      'M8.300 4L12 10.200 2.800 13zM10.200 3l7.300 1.300-3.700 5zM18.800 5.500L22.600 12l-7.700-1.400zM3 14.800l9.200-2.700L10.600 21H5.800zM14 12.400l8.300 1.500L19.600 21h-7.200z'],
    hex: [0.5, 0.5, 1, 1, 0.945], look: { level: [0.17, 0.2, 0.3, 0.32, 0.18, 0.4], contrast: 1, colour: 1.05, centre: 0.25 } },
];
const pick = (id) => THEMES.find((t) => t.id === id) ?? THEMES[0];
export let T = pick((() => { try { return localStorage.arcTheme; } catch { return null; } })());
const subs = new Set();
const speak = () => setWords(T.names ?? ['Forest', 'Brick', 'Rhino', 'Steel', 'Meteor'], T.thief ?? 'singularity', T.barren ?? 'the void'); speak();
export function setTheme(id) { T = pick(id); speak(); try { localStorage.arcTheme = id; } catch {} subs.forEach((f) => f()); }
export const useTheme = () => useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => T);
export const artUrl = (p) => `${import.meta.env.BASE_URL}art/${T.dir}${p}.webp`;
export const previewUrl = (id) => `${import.meta.env.BASE_URL}art/theme-${id}.webp`;
