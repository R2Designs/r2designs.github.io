// Counts what players do. public/ga.js does the sending; without it (tests, blockers) this does nothing.
export const track = (name, details) => window.track?.(name, details);
