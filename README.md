# Project Subspace

**Subspace** is a polished, playable browser game inspired by the spirit of *Fractal Space* (Haze Games) — a first-person flight through a collapsing fractal station where you dodge deadly laser gates, spinning blade rings, and shifting barriers while collecting energy cores to keep your shield alive.

Built as a self-contained web app: no build step, no external runtime dependencies, and its own bundled assets (including fonts).

## Play

Open `index.html` in a modern browser, or serve the folder locally:

```bash
python3 -m http.server 8765 --bind 0.0.0.0
```

Then visit `http://localhost:8765`.

## Controls

**Desktop**
- `W A S D` / Arrow keys — move
- `Space` / `Shift` — boost
- `Esc` — pause
- `Enter` — start / retry

**Mobile / Touch**
- Drag the left joystick — move
- Tap **BOOST** — dash

## Features

- First-person 3D tunnel-runner with a Fractal Space-inspired neon hazard aesthetic
- Tight, responsive controls for both keyboard and touch
- Core loop that is fun within the first 10 seconds
- Procedural audio (Web Audio API) — no external sound files
- Screen shake, particle bursts, boost trails, and hit feedback
- Start screen with a live 3D background and in-menu settings
- Persistent best depth and settings (localStorage)
- Runs smoothly at 60fps on desktop and mobile

## Project structure

```
.
├── index.html          # Game shell and UI
├── style.css           # Visual system / UI styling
├── favicon.svg         # App icon
├── js/
│   ├── game.js         # Main game loop, rendering, gameplay
│   ├── audio.js        # Procedural audio manager
│   ├── three.module.js # Vendored Three.js (r160) runtime
│   └── THREE-LICENSE.txt
└── assets/
    └── fonts/
        ├── orbitron-latin-400-normal.woff2
        ├── orbitron-latin-700-normal.woff2
        ├── orbitron-latin-900-normal.woff2
        └── OFL-LICENSE.txt
```

## Tech

- [Three.js](https://threejs.org/) (vendored, MIT license) for 3D rendering
- [Orbitron](https://fonts.google.com/specimen/Orbitron) (SIL Open Font License) for typography
- Vanilla JavaScript ES modules, HTML, and CSS — no bundler required

## Notes

The original request asked for a native C++ build if possible. A web-based implementation was chosen as the reliable, portable option that runs everywhere (desktop and mobile browsers) while still delivering a polished, 3D, 60fps experience.
