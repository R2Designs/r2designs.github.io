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

## Rematch, reactions and match history

- Rematch: the first person to ask opens a new room, and its id is kept in the old room's `config.next`, so the rest of the group follows with one tap and keeps their seats.
- Reactions: `SAY` in `src/ui/Say.jsx`. Only a number is sent. Add new ones at the end and raise `SAYS` in `rooms.js`.
- History: `supabase/migrations/arc_results.sql` holds one line per person per finished online game; `record()` in `rooms.js` turns them into totals. Create that table before publishing the function, and the function before the site.

## Turn on Google sign-in (once)

1. In Google Cloud Console, create an OAuth client of type "Web application".
2. Add this authorised redirect URI: `https://eilnzjezhpdvaukmgquw.supabase.co/auth/v1/callback`
3. In Supabase, open Authentication > Sign In / Providers > Google, turn it on, and paste the client ID and secret.
4. In Authentication > URL Configuration, add every site address (`https://cokoo.in/arc/` and `https://r2designs.github.io/arc/`) to the redirect URLs, and set the Site URL to `https://cokoo.in/arc/`.

The project address and public key live in `src/config.js`.

## Publish

The live game is the built site in the repository's `/arc/` folder on `main`. Run `npm run build`,
replace the contents of `/arc/` with `dist/`, and commit only that folder.

## Themes

`src/theme.js` lists the themes (art folder, border colours, icon colours, picture brightness). Alien art lives in `public/art/`, Terra art in `public/art/terra/`, Island art in `public/art/island/`. Island also has its own resource names, icons, special cards, bandit and harbour figures; the rules and saved games are the same, so two players in one room can use different themes. The choice is saved per device and never affects other players in a room.

## Player colours and names

Pieces are black, white, dark blue and dark orange (`PIECE` in `src/three/models.js`), with a lighter version of each for text on the dark screen (`COLORS`).
Names are typed in the solo setup or the room lobby, tidied by `cleanName` in `engine.js`, and kept on the device. Rooms accept them through `create`, `join` and `rename`, so publish the `arc` function before the site when this changes.

## Played cards

`src/ui/Cards.jsx` holds the special cards (art in `public/art/special/`, or a theme's own `special/` folder) and the reveal every player sees when a discovery is played or a bonus card changes hands. The `win-*` pictures there are the win screen's scenes. `useStage` in `Game.jsx` holds later moves back until the reveal ends, and `pause` in `play.js` makes automatic moves wait for it.
The game log carries what a Supply drop took (`res`) and who paid an Embargo (`by`). An older `arc` function leaves those out and the reveal falls back to a general sentence, so publish the function before the site.

## Coach a real board (parked)

Hidden since 31 December 2026. The code and its tests are kept, but nothing links to it and it is left out of the build. To bring it back, set `COACH` to `true` in `src/App.jsx` and put the first text below back in `public/privacy.html` and the second in `how-to-play/index.html`, after "With friends":

```html
<h2>Coaching a real board</h2>
<p>This uses your camera, and only after you allow it. The pictures are read on your own device. They are never sent, saved or recorded, and the camera turns off when you leave the screen.</p>
```

```html
<h3>At a real table</h3><p>Playing a hex trading game at home? Choose "Coach a real board", point your camera at it, and Arc suggests what to do. The pictures stay on your device.</p>
```

"Coach a real board" on the first screen opens the camera, reads a standard 19-tile Catan board and keeps telling you what to do. Everything runs on the device: no picture is uploaded and there is no AI key or cost.

- `src/coach/vision.js` finds the board by its round number tokens, lines it up with the printed borders, reads lands and numbers, spots pieces by colour and the robber by the number it hides, and follows the board as the phone moves. `digits.js` is the small trained number reader. `worker.js` runs all of it off the main thread.
- `src/coach/state.js` keeps the count: new pieces need several sightings, rolls add cards, builds take them away. `coach()` turns that into a game view, asks the same helper the game uses, and puts the answer in the words on the real box (Wood, Sheep, Ore, Wheat).
- `src/coach/Coach.jsx` is the screen: setup, camera, drawing on the picture, dice, cards, fixes, voice.
- The player enters dice rolls and trades. Harbours are added by hand. The 5-6 player board is not supported. Sculpted pieces from older sets can be mistaken for cities, so tap Fix to correct them.
- Browsers only allow the camera on https or localhost.

## Search and analytics

- The main address is `https://cokoo.in/arc/`. The copy at `https://r2designs.github.io/arc/` points search engines there (canonical links).
- `public/ga.js` holds the Google Analytics ID and sends visits. It only runs on those two addresses. Game events go through `src/track.js`: `game_start`, `game_end`, `room_create`, `room_join`, `invite_share`, `rematch`, `theme_pick`, `coach_start`, `login`. Never send names, emails or room codes.
- `how-to-play/index.html` is the public guide. Keep it in step with the rules in `src/shared/engine.js`, and update `public/sitemap.xml` when pages are added.

## Super AI

Five quick taps (within 3 seconds) on the hand button or the AI helper's title switch it on for the owner's Google account (`src/shared/owner.js`). It plays every option out many times (`src/shared/super.js`) and sees rivals' hands. It works in solo games and live multiplayer rooms, whether the owner hosts or joins. Only the server-verified owner can request that view, and only for a room they have joined (`mayPeek` in `src/shared/rooms.js`). Other accounts keep the usual hidden-hand view, even if they send `peek` or `owner` in a request. Switching it off restores the usual view.

In solo games, and in rooms where the owner is the only person, it also plays the seat by itself until it is switched off (`auto` in `src/ui/Game.jsx`). With other people in the room it never makes a move.

Publish this change to the `arc` Supabase function before publishing the built site: include the updated `rooms.js` beside `index.js`, plus `engine.js`, `bot.js`, and `owner.js`. Updating the site alone cannot enable Super AI in live rooms, because `App.jsx` waits for the server's `room.peek` confirmation before starting its worker.
