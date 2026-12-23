# Monsoon Bay Kart Grand Prix

![make.fun](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)
![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/yiyirosilah0/best-kart-racer-game-20261222-1600-v2/rank.svg)
![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/yiyirosilah0/best-kart-racer-game-20261222-1600-v2/reward.svg)

A sunset kart race around a tropical bay, built for the make.fun
[best kart racer game](https://make.fun/bounty/best-kart-racer-game-20261222-1600) bounty.
Eight karts on the grid, three laps past the harbour wall, palm esses, a
lantern village and a hairpin climb — grab item crates, drift the bends for
boost, and cross the chequered finish first.

## Play

Open `game/index.html` in a desktop browser, or serve it locally:

```sh
node serve.ts
# http://localhost:8080
```

No build step, no network requests, no assets — the bay, karts and engine
sound are drawn and sounded in code (canvas + WebAudio).

## How to play

- **↑ / W** drive · **← → / A D** steer · **↓ / S** brake
- **Shift + steer** drift through a bend, release for a drift boost
- **Space** use your item: 🌶 chili boost, 🥥 coconut (hits the kart ahead),
  ☂ umbrella shield, 🍌 banana peel (dropped behind you)
- **P** pause · **R** restart · **M** mute · touch: left / centre / right thirds

The HUD shows position (P1–P8), lap, race time, speed, your item slot and a
live minimap with every rival. Rivals rubber-band gently, spin out on peels
and coconuts, and the results screen records your race and best lap.

## Layout

- `game/` — the playable static game (`index.html` + `game.js`)
- `screenshots/` — four real renders of the game's own code
- `main.ts` — hand-in program: copies the game out and writes the dossier
- `vendor/makefun-game.ts` — the kit library, copied unchanged
- `shots.json` — the screenshot scenes (`?shot=1` … `?shot=4`)

MIT licensed.
