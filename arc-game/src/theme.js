// Themes: the same game drawn with different art. The choice is saved on this device only.
import { useSyncExternalStore } from 'react';

// frame: solid card border of each tile. tint: resource colour in icons, docks and glows. deep: the space behind.
// hex: where the picture's hexagon sits in its image (centre, width, height; its own thin edge is trimmed off).
// window: where the picture sits inside a resource card's frame (left, top, width, height in %).
// level: how bright each picture is shown. centre: how plain and dark it gets behind the number.
export const THEMES = [
  { id: 'alien', name: 'Alien', note: 'Dark, wild worlds', dir: '', deep: '#05070d',
    frame: ['#1a6b3e', '#a83216', '#c48424', '#66768c', '#157a84', '#343945'], tint: ['#4cc47a', '#f0703a', '#e3bd7e', '#9db8d6', '#3fcfc4', '#8d959e'],
    window: [7.6, 7, 86.2, 65.6], hex: [0.4996, 0.4998, 0.853, 0.742, 0.965], look: { level: [0.14, 0.14, 0.14, 0.14, 0.14, 0.056], contrast: 1.1, colour: 1.18, centre: 0.7 } },
  { id: 'terra', name: 'Terra', note: 'Bright and easy to read', dir: 'terra/', deep: '#0a1013',
    frame: ['#1f7a34', '#a32a1b', '#cdb083', '#2c62a6', '#4b4d55', '#b87420'], tint: ['#5ccf6b', '#ff6a50', '#ecd8ae', '#6fabf0', '#a8adba', '#e0a04a'],
    window: [7.2, 5.4, 86.2, 69.4], hex: [0.5, 0.5, 1, 1, 0.945], look: { level: [0.13, 0.13, 0.34, 0.17, 0.075, 0.24], contrast: 1, colour: 1.04, centre: 0.3 } },
];
const pick = (id) => THEMES.find((t) => t.id === id) ?? THEMES[0];
export let T = pick((() => { try { return localStorage.arcTheme; } catch { return null; } })());
const subs = new Set();
export function setTheme(id) { T = pick(id); try { localStorage.arcTheme = id; } catch {} subs.forEach((f) => f()); }
export const useTheme = () => useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => T);
export const artUrl = (p) => `${import.meta.env.BASE_URL}art/${T.dir}${p}.webp`;
export const previewUrl = (id) => `${import.meta.env.BASE_URL}art/theme-${id}.webp`;
