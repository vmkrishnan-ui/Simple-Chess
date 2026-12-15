# Simple Chess

**A distraction-free, offline-first chess practice app that grows with you—move by move and game by game.**

---

## Why I Started This Project

I started **Simple Chess** to help my son practice chess regularly without friction.

Online platforms like Chess.com require an internet connection, accounts, and come with menus, ads, and distractions. On the other hand, traditional desktop chess apps often require manual installers, separate chess engine binaries (like UCI engines), and extra local dependencies just to get a game running.

The goal was simple: build a clean, self-contained **Simple Chess** app that opens immediately, runs 100% offline on any computer or phone, tracks each player's progress separately, and gently pushes a player to improve over time without ever needing to fiddle with difficulty sliders.

---

## Core Goals & Features

### 1. Real-Time & Multi-Game Adaptive Difficulty (No Difficulty Selector)
Instead of choosing "Easy / Medium / Hard" before a match, Simple Chess calibrates itself automatically on two synchronized layers:
- **Within Every Game (Real-Time Pressure):** After each move you make, the engine measures centipawn loss against the strongest tactical reply. Playing accurately or building a material lead triggers a live in-game rating surge—so if you play a sharp opening, the opponent tightens its search and fights back harder in the middlegame.
- **Across Multiple Games (Career Growth):** When a game finishes, part of your in-game surge, accuracy, experience, and win streaks consolidates permanently into your **Career Baseline** and **Career Floor**. Even after tough losses, your baseline steps upward over time so every new game starts stronger than where you began weeks ago.

### 2. Independent Player Profiles
Designed so family members (such as a parent and child sharing a laptop or tablet) can each maintain their own journey:
- Quick opening flow with **New Game** (choose an existing profile or create a new one) and **New Profile** (create a player and launch straight into a new board).
- Every profile independently stores its own Career Baseline, Career Floor, live strength, match history, skill breakdown (*Opening*, *Tactics*, *Endgame*, *Consistency*), and saved mid-game board state.
- All profile data is stored locally in the browser (`localStorage`)—no sign-ups, no cloud accounts, and no telemetry.

### 3. Built-In Practice Coach
- Instant move feedback (*Best Move*, *Strong*, *Inaccuracy*, *Mistake*, *Blunder*) with plain-English tips.
- **Show Better Move** overlays a coaching arrow directly on the board so a learner can see the missed idea visually.
- **Retry Move** lets players step back and try a different idea during practice.
- Full algebraic notation move sheet with click-to-review and keyboard scrubbing (`←`, `→`, and `F` to flip the board).
- Post-game summary highlighting your accuracy, career rating climb, and the key turning point of the match.

### 4. 100% Offline Engine Using Local CPU & GPU
Simple Chess does **not** call any cloud server or external LLM API to play chess. Everything executes locally on your device:
- **Local Alpha-Beta Engine:** Custom TypeScript chess engine powered by `chess.js` for legal move generation, piece-square tables, opening book principles, MVV-LVA move ordering, and tactical quiescence search.
- **Multi-Core CPU Worker Pool:** Splits root move evaluation across multiple Web Workers based on your device's logical CPU cores (`navigator.hardwareConcurrency`), keeping the UI responsive on both desktop and mobile.
- **Local GPU Acceleration:** Uses a native **WebGPU** WGSL compute shader (`@compute @workgroup_size(64)`) to batch-evaluate legal successor positions in parallel for root move ordering when available, falling back smoothly to **WebGL2** hardware compositing.
- **Offline PWA Support:** Includes a Workbox service worker and Web App Manifest so the app caches its assets locally and works completely offline once visited or installed.

---

## Installing & Playing Offline (No Extra Dependencies)

Simple Chess is built as a **Progressive Web App (PWA)** so it can be installed directly from the browser without needing external engines or runtime dependencies:

- **Windows / macOS / Linux (Chrome, Edge, Brave):** Open the app and click **Install App** in the top header (or the install icon in the browser address bar). It installs as a standalone desktop window that works offline.
- **Android (Chrome / Edge):** Open the app and tap **Install App** in the header (or **Menu → Add to Home screen / Install app**).
- **iOS / iPadOS (Safari):** Open the app in Safari, tap the **Install App** button for guided steps, or tap **Share → Add to Home Screen**.

You can check your device's detected CPU worker pool, GPU acceleration mode, and offline readiness at any time inside the **How It Adapts** tab.

---

## Hosting on GitHub Pages

This repository includes an automatic GitHub Actions workflow (`.github/workflows/deploy-pages.yml`) that builds the offline PWA with the repository subpath automatically:

1. Push the repository to GitHub (branch `main`).
2. In your GitHub repo, open **Settings → Pages**.
3. Under **Build and deployment → Source**, choose **GitHub Actions**.
4. Push a commit (or click **Actions → Deploy Simple Chess to GitHub Pages → Run workflow**).
5. Once the workflow finishes, your live mobile-ready URL will be:
   `https://<your-username>.github.io/<your-repo-name>/`

---

## Local Development

### Prerequisites
- [Node.js](https://nodejs.org/) (v18 or newer)

### Setup & Commands

```bash
# 1. Install dependencies
npm install

# 2. Start the local development server (http://localhost:3000)
npm run dev

# 3. Type-check the codebase
npm run lint

# 4. Build the production offline-ready bundle (outputs to dist/)
npm run build

# 5. Preview the production build locally
npm run preview
```

---

## Optional: Building Native `.exe`, `.dmg`, `.AppImage`, or `.apk` Packages

Because the entire app is static HTML/JS/CSS with a 100% local chess engine, you can optionally wrap the built `dist/` folder into standalone native installers on your own machine:

- **Windows (`.exe`), macOS (`.dmg`), Linux (`.AppImage` / `.deb`):** Wrap `dist/` with [Tauri](https://tauri.app/) (lightweight native webview) or [Electron](https://www.electronjs.org/).
- **Android (`.apk` / `.aab`) & iOS (`.ipa`):** Wrap `dist/` with [Capacitor](https://capacitorjs.com/) and build via Android Studio or Xcode.

---

## Project Structure

```text
├── index.html                        # App entry HTML & PWA/iOS meta tags
├── vite.config.ts                    # Vite + Tailwind + vite-plugin-pwa configuration
├── public/                           # App icons (SVG, PNG 192/512, maskable, Apple touch icon)
└── src/
    ├── App.tsx                       # Main workspace, game loop, navigation & profile state
    ├── main.tsx                      # React mount & service worker registration
    ├── index.css                     # Tailwind CSS theme & typography setup
    ├── types/
    │   └── chess.ts                  # Shared TypeScript interfaces for games, profiles & engine
    ├── engine/
    │   ├── chessEngine.ts            # Alpha-beta search, quiescence, opening book & move coaching
    │   ├── adaptiveSystem.ts         # Real-time & multi-game rating progression + profile storage
    │   ├── engineClient.ts           # Multi-core CPU Web Worker pool coordinator + GPU pre-scoring
    │   ├── engineWorker.ts           # Background Web Worker for non-blocking move search
    │   └── gpuAccelerator.ts         # WebGPU WGSL compute pre-evaluator & WebGL2 capability detection
    ├── components/
    │   ├── ChessBoard.tsx            # Interactive drag/click board with GPU-composited pieces
    │   ├── ChessPiece.tsx            # Crisp Staunton SVG chess piece set
    │   ├── EntryFlowOverlay.tsx      # Opening screen, Select Profile & Create Profile modal flow
    │   ├── GameOverModal.tsx         # Post-game summary, rating climb & turning-point jump
    │   ├── ProgressView.tsx          # Multi-game progression charts, skill breakdown & match log
    │   ├── ProfilesView.tsx          # Create, switch, rename & manage local player profiles
    │   ├── HowItAdaptsView.tsx       # Live calibration metrics + local CPU/GPU/offline status
    │   ├── SparklineChart.tsx        # Session & career rating trend charts
    │   ├── PWAInstallButton.tsx      # In-app install trigger (Chromium + iOS Safari guide)
    │   └── OfflineIndicator.tsx      # Subtle offline status badge when disconnected
    ├── hooks/
    │   ├── usePWAInstall.ts          # Browser install prompt & standalone display detection
    │   └── useOnlineStatus.ts        # Online/offline connectivity listener
    └── utils/
        └── sound.ts                  # Web Audio API synthesized wood-piece & check sounds
```

---

## Tech Stack

- **UI & Styling:** React 19, TypeScript, Tailwind CSS v4, Lucide Icons
- **Chess Rules & Engine:** `chess.js` + custom multi-threaded TypeScript alpha-beta engine + WebGPU WGSL compute shader
- **Offline & Packaging:** Vite 8, `vite-plugin-pwa` (Workbox)
- **Audio:** Zero-asset Web Audio API procedural sound effects

---

## License

Apache-2.0
