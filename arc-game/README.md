# Arc

A 3D space strategy board game for 1 to 4 players, inspired by classic hex-settlement games.
Play solo against AI, or create a room and invite friends with a 6-digit code or link.

## Run it

    npm install
    npm run dev      # http://localhost:5173
    npm test         # rules, AI, helper and room tests
    npm run build    # static site in dist/

In development, open `?dev=Asha` and `?dev=Ben` in two tabs to test rooms without signing in.
That shortcut and its local room server do not exist in the built site.

## How it fits together

- `src/shared/engine.js`: the rules. Used by the browser, the odds simulator and the server.
- `src/shared/bot.js`: strategy for AI players. Sees only what a player in that seat could see.
- `src/shared/helper.js`: advice, statistics and win-odds simulations.
- `src/shared/rooms.js`: rooms, AI cover for absent players, the 5-minute return window.
- `src/three/`: board, models, space and cameras. `src/ui/`: screens and controls.
- `supabase/`: tables and the `arc` function. The function deploys with `rooms.js`, `engine.js`
  and `bot.js` beside its `index.js`; redeploy it whenever any of those change.
  It checks every login itself, so its "Verify JWT with legacy secret" setting must be off:
  that older check cannot read this project's logins and would block every online game.

## Turn on Google sign-in (once)

1. In Google Cloud Console, create an OAuth client of type "Web application".
2. Add this authorised redirect URI: `https://eilnzjezhpdvaukmgquw.supabase.co/auth/v1/callback`
3. In Supabase, open Authentication > Sign In / Providers > Google, turn it on, and paste the client ID and secret.
4. In Authentication > URL Configuration, add the site address (for example `https://r2designs.github.io/arc/`) to the redirect URLs.

The project address and public key live in `src/config.js`.

## Publish

The live game is the built site in the repository's `/arc/` folder on `main`. Run `npm run build`,
replace the contents of `/arc/` with `dist/`, and commit only that folder.

## Themes

`src/theme.js` lists the themes (art folder, border colours, icon colours, picture brightness). Alien art lives in `public/art/`, Terra art in `public/art/terra/`. The choice is saved per device and never affects other players in a room.

## Player colours and names

Pieces are black, white, dark blue and dark orange (`PIECE` in `src/three/models.js`), with a lighter version of each for text on the dark screen (`COLORS`).
Names are typed in the solo setup or the room lobby, tidied by `cleanName` in `engine.js`, and kept on the device. Rooms accept them through `create`, `join` and `rename`, so publish the `arc` function before the site when this changes.
