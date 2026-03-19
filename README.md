# myTerm

> A retro terminal emulator inspired by 80s/90s sci-fi cinema and Japanese anime — built for developers who want their terminal to feel alive.

![myTerm screenshot](assets/screenshot.png)

---

## What is myTerm?

myTerm is a sci-fi terminal emulator that takes inspiration from [cool-retro-term](https://github.com/Swordfish90/cool-retro-term) and [eDEX-UI](https://github.com/GitSquared/edex-ui) — two of the most visually striking terminal emulators ever built — and tries to push further. Where cool-retro-term nails the warm nostalgia of CRT phosphor screens, and eDEX-UI delivers a cinematic sci-fi command center, myTerm aims to combine the best of both: an atmospheric, glowing aesthetic with real utility baked in.

The bloom effect is inspired by the light painting quality of Japanese anime like *Akira* — colors that bleed outward from the screen as if the pixels themselves are radioactive. The sound design draws from 80s and 90s sci-fi movies: every keystroke, every Enter, every Backspace is a small moment of theatre.

---

## Features

### Visual
- **Akira-style bloom** — multi-pass WebGL glow rendered as an additive screen-blend overlay; wide dreamy bloom + tight crisp bloom with chromatic aberration
- **Ice theme** — cold blue-white palette with a full 16-color ANSI set that pops under the bloom
- **CRT scanlines + vignette** — subtle horizontal scanline texture and edge darkening
- **Three-column layout** — live system stats on the left, terminal in the center, network on the right

### System panels
- Live clock and date
- System info: uptime, platform, arch, hostname, CPU model
- CPU sparkline graph with per-core usage bars
- RAM usage bar with used/total readout
- Top processes table (PID, name, CPU%, MEM%)
- Network status: interface, IPv4 address, online state
- Network traffic graph with live upload/download speeds

### Terminal
- **Multi-tab support** — up to 6 simultaneous shell sessions
- Tab bar with open, switch, and close controls
- Full PTY via node-pty (bash, zsh, fish — whatever your `$SHELL` is)
- xterm.js v5 rendering with 256-color and true color support

### Sound
- Fully procedural Web Audio synthesis — no audio files, works offline
- Per-key electronic tick with subtle pitch jitter
- Resonant dual-sine Enter confirm tone
- Descending sawtooth Backspace chirp
- Atmospheric convolver-reverb boot sequence

---

## Getting started

```sh
git clone https://github.com/MrMeisterLabs/myTerm.git
cd myTerm
npm install
npm run rebuild   # rebuilds node-pty native module for Electron
npm start
```

> **Note:** `npm run rebuild` is currently configured for arm64 macOS (Apple Silicon). For Intel or Linux, adjust the `--arch` flag in the rebuild script in `package.json`.

---

## Releases

| Version | Description |
|---------|-------------|
| [v0.2](https://github.com/MrMeisterLabs/myTerm/releases/tag/v0.2) | Ice theme, system panels, multi-tab terminal |
| [v0.1 Beta](https://github.com/MrMeisterLabs/myTerm/releases/tag/v0.1-beta) | Initial bloom effect, phosphor green theme, sci-fi sound engine |

---

## Inspiration

myTerm stands on the shoulders of two great open source projects:

- **[cool-retro-term](https://github.com/Swordfish90/cool-retro-term)** — the gold standard for CRT nostalgia; beautiful phosphor simulation and scanline rendering
- **[eDEX-UI](https://github.com/GitSquared/edex-ui)** — the sci-fi command center aesthetic; system panels, cinematic layout, the feeling of piloting a spaceship

myTerm draws from both and tries to take them further: richer bloom, procedural audio, and a design language rooted in anime and cinema rather than just retro computing.

---

## Contributing

Open source and open to ideas. Pull requests, issues, and feature suggestions are welcome.

## License

MIT
