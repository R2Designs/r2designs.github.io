import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { handle } from './src/shared/rooms.js';
import { memoryStore } from './src/shared/memory.js';

// Local stand-in for the Supabase room function, used only by `npm run dev`.
// Open the page with ?dev=Name to play as that person without signing in.
const localRooms = () => ({
  name: 'arc-local-rooms',
  configureServer(server) {
    const store = memoryStore();
    server.middlewares.use('/api/arc', (req, res) => {
      let raw = ''; req.on('data', (c) => (raw += c)); req.on('end', async () => {
        res.setHeader('content-type', 'application/json');
        const name = decodeURIComponent(req.headers['x-dev-user'] ?? '');
        try { if (!name) throw Object.assign(new Error('Sign in first'), { code: 'auth' }); res.end(JSON.stringify(await handle(store, { id: 'dev-' + name, name, avatar: null }, JSON.parse(raw)))); } catch (e) { res.statusCode = 400; res.end(JSON.stringify({ error: e.message, code: e.code ?? 'error' })); }
      });
    });
  },
});
export default defineConfig({ base: './', plugins: [react(), localRooms()], worker: { format: 'es' }, build: { chunkSizeWarningLimit: 1200 } });
