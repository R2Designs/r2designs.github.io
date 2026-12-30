// In-memory room storage for local development and tests.
export function memoryStore(onPing = () => {}, onSay = () => {}) {
  const rooms = new Map(), mem = [], bad = [], done = []; let id = 0; const copy = (x) => (x ? structuredClone(x) : null);
  return {
    seed: () => (Math.random() * 2 ** 31) | 0,
    ping: async (r, v) => onPing(r, v),
    say: async (r, x) => onSay(r, x),
    saveResults: async (l) => { for (const x of l) if (!done.some((d) => d.game_id === x.game_id && d.user_id === x.user_id)) done.push(structuredClone(x)); },
    results: async (u) => { const g = new Set(done.filter((d) => d.user_id === u).map((d) => d.game_id)); return copy(done.filter((d) => g.has(d.game_id))); },
    room: async (r) => copy(rooms.get(r)),
    roomByCode: async (c) => copy([...rooms.values()].find((r) => r.code === c && r.status !== 'over')),
    createRoom: async ({ host, config, now }) => { const r = { id: 'local-' + ++id, code: String(100000 + Math.floor(Math.random() * 900000)), host, config, status: 'lobby', state: null, version: 1, updated_at: now }; rooms.set(r.id, r); return copy(r); },
    updateRoom: async (r, v, patch) => { const x = rooms.get(r); if (!x || x.version !== v) return false; Object.assign(x, structuredClone(patch)); return true; },
    deleteRoom: async (r) => rooms.delete(r),
    members: async (r) => copy(mem.filter((m) => m.room_id === r)),
    addMember: async (m) => { if (mem.some((x) => x.room_id === m.room_id && (x.seat === m.seat || x.user_id === m.user_id))) return false; mem.push({ left_at: null, forfeited: false, ...m }); return true; },
    removeMember: async (r, u) => { const i = mem.findIndex((m) => m.room_id === r && m.user_id === u); if (i >= 0) mem.splice(i, 1); },
    touch: async (r, u, patch) => Object.assign(mem.find((m) => m.room_id === r && m.user_id === u) ?? {}, patch),
    leaveLobbies: async (u) => { for (const m of [...mem]) if (m.user_id === u && rooms.get(m.room_id)?.status === 'lobby') { mem.splice(mem.indexOf(m), 1); if (!mem.some((x) => x.room_id === m.room_id)) rooms.delete(m.room_id); } },
    activeRoom: async (u) => copy(mem.filter((m) => m.user_id === u && !m.forfeited).map((m) => rooms.get(m.room_id)).filter((r) => r && r.status !== 'over').at(-1)),
    misses: async (u, since) => bad.filter((b) => b[0] === u && b[1] > since).length,
    miss: async (u, t) => bad.push([u, t]),
  };
}
