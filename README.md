# Simple Chess

**A distraction-free, offline-first chess practice app that adapts to your skill—move by move and game by game.**

Built to make daily chess practice effortless on any device: no ads, no accounts, no cloud dependencies, and no manual difficulty sliders.

![Simple Chess 3D Classic Gameplay](docs/screenshots/gameplay-3d.png)

---

## Gameplay & Features

### 1. Adaptive Difficulty Grounded in Learning Science
Instead of asking players to pick "Easy / Medium / Hard," Simple Chess calibrates opponent strength automatically using two synchronized layers:

- **Zone of Proximal Development (85% Optimal Learning Rule):** Moves are evaluated for centipawn loss against the engine's top reply. Live strength dynamically targets **~82% accuracy** (`72%–86%` ZPD band)—accelerating upward when you sustain sharp play and easing slightly if repeated blunders drop you below the band.
- **Bayesian CAT Uncertainty Calibration (`±RD`):** Each player profile tracks a Glicko-style Rating Deviation. New or fluctuating profiles adjust faster to find their true level quickly, while established profiles remain steady against isolated slips or lucky games.
- **Career Baseline & Floor:** Finished games consolidate your performance, streaks, and in-game rating peaks into a permanent **Career Baseline** and rising **Career Floor** so every match picks up where you left off.

### 2. Switchable `3D Classic` & `2D Classic` Boards + Move Coach
- **Two Board Renderers:** Play on an interactive Three.js **3D Classic** board (warm ivory & charcoal Staunton geometry, drag-to-orbit camera) or switch anytime to the crisp **2D Classic** SVG board.
- **Instant Move Coaching:** Every move receives plain-English feedback (*Best Move*, *Strong*, *Inaccuracy*, *Mistake*, *Blunder*), an optional **Show Better Move** arrow on the board, and **Retry Move** to test alternatives immediately.
- **Move Sheet & Keyboard Shortcuts:** Click any move in algebraic notation to inspect that position, or scrub with `←` / `→` and press `F` to flip the board.

![2D Classic Mode with Live Move Coaching Arrow](docs/screenshots/gameplay-2d-coach.png)

### 3. SM-2 Spaced Retrieval Practice (`Recall Drills`)
Significant live-game errors (`75+` centipawn loss) are automatically saved to a per-profile **Recall Drills** queue:
- Replay your exact past mistakes directly on the 3D or 2D board to find the stronger continuation from memory.
- Scheduled with the **SM-2 spaced repetition** algorithm (`1 day → 3 days → expanding ease intervals`, or a `12-hour` requeue after a miss).
- Solving drills directly reinforces your **Opening**, **Tactics**, **Endgame**, and **Consistency** skill dimensions.

| Recall Drills (SM-2 Spaced Practice) | Progress & Skill Dimensions |
| :---: | :---: |
| ![SM-2 Recall Drills View](docs/screenshots/recall-drills.png) | ![Progress and Improvement Curve View](docs/screenshots/progress-view.png) |

### 4. Independent Family Profiles & 100% Offline Engine
- **Local Multi-Profile Storage:** Parent, child, or multiple learners can share one device—each profile keeps its own Career Baseline, Rating Deviation, Recall Drills queue, match archive, and paused mid-game board in `localStorage`.
- **On-Device Engine Only:** Powered by a fast **0x88 integer board & alpha-beta/PVS + quiescence search** (`1–6 ply`) with Zobrist threefold repetition tracking and `chess.js` rule validation running concurrently across 2 background **Web Workers** (one for your move coaching, one for the opponent reply).
- **Installable Offline PWA:** Includes a Workbox service worker, Web App Manifest, lazy-loaded Three.js **3D Classic** board, and synthesized Web Audio API sound effects. Check detected CPU workers, 3D graphics backend, and offline readiness anytime in **How It Adapts**.
- **Adaptive Internal Rating Scale (`550–2300`):** Rating numbers track your ZPD progression and search horizon rather than external FIDE/USCF Elo calibration.

---

## Installing Offline (PWA) & Optional Native Wrappers

Open the app in a modern browser and click **Install App** in the header (or use your browser's install / *Add to Home Screen* menu) on Windows, macOS, Linux, Android, or iOS/iPadOS to run standalone offline.

If you prefer native desktop or mobile installers (`.exe`, `.dmg`, `.AppImage`, `.apk`, `.ipa`), the static `dist/` output can be wrapped directly with [Tauri](https://tauri.app/), [Electron](https://www.electronjs.org/), or [Capacitor](https://capacitorjs.com/).

---

## Local Development & GitHub Pages

Requires [Node.js](https://nodejs.org/) v18+.

```bash
npm install        # Install dependencies
npm run dev        # Start local dev server at http://localhost:3000
npm run lint       # Type-check with TypeScript (tsc --noEmit)
npm test           # Run Vitest suite (perft, search, adaptive ZPD & SM-2)
npm run build      # Build offline-ready production bundle into dist/
npm run preview    # Preview the production build locally
```

To deploy to GitHub Pages, push to `main` and set **Settings → Pages → Source** to **GitHub Actions**; `.github/workflows/deploy-pages.yml` builds and publishes automatically.

---

## Project Structure

```text
├── index.html                        # App entry HTML, title & PWA/iOS meta tags
├── vite.config.ts                    # Vite, Tailwind CSS v4 & vite-plugin-pwa config
├── docs/screenshots/                 # Gameplay, coaching, Recall Drills & Progress captures
├── public/                           # App icons (SVG, 192/512 PNG, maskable, Apple touch)
└── src/
    ├── App.tsx                       # Workspace state, game loop, view switching & persistence
    ├── main.tsx                      # React root & offline service worker registration
    ├── index.css                     # Tailwind CSS v4 theme & typography
    ├── types/
    │   └── chess.ts                  # Shared interfaces for games, profiles, ZPD/CAT & drills
    ├── engine/
    │   ├── fastSearch.ts             # 0x88 board, PVS/NMP/LMR/quiescence & Zobrist repetition
    │   ├── chessEngine.ts            # Rating tiers, opening book, deterministic CPL & coaching
    │   ├── adaptiveSystem.ts         # ZPD (82% target), CAT (±RD) & backed-up multi-profile store
    │   ├── spacedRepetition.ts       # SM-2 Recall Drills queue & priority eviction logic
    │   ├── engineClient.ts           # Concurrent 2-worker coordinator with timeouts & fallback
    │   ├── engineWorker.ts           # Background Web Worker for non-blocking move search
    │   ├── gpuAccelerator.ts         # Hardware core count & WebGPU/WebGL2 display capability probe
    │   └── __tests__/                # Vitest perft, tactical, ZPD/floor & SM-2 unit tests
    ├── components/
    │   ├── AppHeader.tsx             # Header bar, tab navigation & due drills counter
    │   ├── ChessBoard.tsx            # Board switcher (lazy-loads 3D Classic Three.js bundle)
    │   ├── ChessBoard2D.tsx          # Classic 2D SVG board, coach arrows & promotion flow
    │   ├── ChessPiece.tsx            # Staunton SVG piece set (warm ivory & charcoal)
    │   ├── chess3d/                  # Three.js 3D board builder, camera, raycasting & pieces
    │   ├── GameInspectorAside.tsx    # Live strength, ZPD/RD readout, coach & move sheet
    │   ├── PracticeDrillView.tsx     # Interactive SM-2 Recall Drills board & spaced queue
    │   ├── ProgressView.tsx          # Career curve charts, skill dimensions & match history
    │   ├── ProfilesView.tsx          # Create, switch, rename & reset local player profiles
    │   ├── HowItAdaptsView.tsx       # Live calibration metrics & hardware acceleration view
    │   ├── EntryFlowOverlay.tsx      # Opening screen, profile switcher & quick start modal
    │   ├── GameOverModal.tsx         # Post-game summary, career shift & turning-point jump
    │   ├── PlayerStrip.tsx           # Material count, turn status & active player bar
    │   ├── PromotionModal.tsx        # Shared pawn promotion picker for 2D and 3D boards
    │   ├── SparklineChart.tsx        # Move-by-move & multi-game SVG progression charts
    │   ├── PWAInstallButton.tsx      # In-app PWA install trigger & iOS install guide
    │   └── OfflineIndicator.tsx      # Subtle offline status banner when disconnected
    ├── hooks/
    │   ├── usePWAInstall.ts          # Browser install prompt & standalone mode hook
    │   └── useOnlineStatus.ts        # Online/offline connectivity listener
    └── utils/
        ├── chessHelpers.ts           # Material calculation, initial board state & helpers
        └── sound.ts                  # Web Audio API synthesized wood-piece & check sounds
```

---

## Tech Stack

- **UI & 3D Graphics:** React 19, TypeScript, Tailwind CSS v4, Three.js (lazy-loaded), Lucide Icons
- **Chess & Learning Engine:** `chess.js`, custom 0x88 Web Worker PVS/quiescence search, ZPD + CAT (±RD) + SM-2 Recall Drills
- **Offline, Audio & Tests:** Vite 8, `vite-plugin-pwa` (Workbox), Web Audio API, Vitest

---

## License

Apache-2.0
