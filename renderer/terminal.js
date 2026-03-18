;(function () {
  'use strict'

  const { Terminal } = require('@xterm/xterm')
  const { FitAddon } = require('@xterm/addon-fit')
  const { ipcRenderer } = require('electron')

  // ---------------------------------------------------------------------------
  // Color theme — the heart of the retro aesthetic
  // ---------------------------------------------------------------------------

  const RETRO_THEME = {
    background: '#0a0a0a',
    foreground: '#00ff41',       // classic phosphor green
    cursor: '#00ff41',
    cursorAccent: '#0a0a0a',
    selectionBackground: 'rgba(0, 255, 65, 0.2)',
    black: '#0a0a0a',
    brightBlack: '#1a2e1a',
    red: '#ff2851',
    brightRed: '#ff6b8a',
    green: '#00ff41',
    brightGreen: '#39ff14',
    yellow: '#ffd700',
    brightYellow: '#ffe85c',
    blue: '#0080ff',
    brightBlue: '#4db8ff',
    magenta: '#ff00ff',
    brightMagenta: '#ff66ff',
    cyan: '#00e5ff',
    brightCyan: '#66f5ff',
    white: '#c8ffc8',
    brightWhite: '#ffffff',
  }

  // ---------------------------------------------------------------------------
  // Create terminal instance
  // ---------------------------------------------------------------------------

  const term = new Terminal({
    fontFamily: 'Menlo, Monaco, "Cascadia Code", "Fira Code", "DejaVu Sans Mono", monospace',
    fontSize: 14,
    lineHeight: 1.2,
    letterSpacing: 0,
    theme: RETRO_THEME,
    cursorBlink: true,
    cursorStyle: 'block',
    scrollback: 5000,
  })

  const fitAddon = new FitAddon()
  term.loadAddon(fitAddon)

  // ---------------------------------------------------------------------------
  // Mount terminal
  // ---------------------------------------------------------------------------

  const container = document.getElementById('terminal-container')
  term.open(container)
  fitAddon.fit()
  term.focus()

  // Expose focus function for the overlay click handler
  window._mytermFocus = () => term.focus()

  // ---------------------------------------------------------------------------
  // Initialize BloomRenderer after xterm has rendered
  // ---------------------------------------------------------------------------

  const bloomCanvas = document.getElementById('bloom-canvas')

  setTimeout(() => {
    window.BloomRenderer.init(container, bloomCanvas)
  }, 100)

  // ---------------------------------------------------------------------------
  // Boot sound
  // ---------------------------------------------------------------------------

  setTimeout(() => window.SoundEngine.playBoot(), 300)

  // ---------------------------------------------------------------------------
  // PTY communication
  // ---------------------------------------------------------------------------

  ipcRenderer.on('pty-data', (_, data) => {
    term.write(data)
  })

  term.onData((data) => {
    ipcRenderer.send('pty-input', data)
  })

  // ---------------------------------------------------------------------------
  // Keystroke sounds
  // ---------------------------------------------------------------------------

  term.onKey(({ key, domEvent }) => {
    if (domEvent.key === 'Enter') {
      window.SoundEngine.playEnter()
    } else if (domEvent.key === 'Backspace' || domEvent.key === 'Delete') {
      window.SoundEngine.playBackspace()
    } else {
      window.SoundEngine.playKey()
    }
  })

  // ---------------------------------------------------------------------------
  // Resize handling
  // ---------------------------------------------------------------------------

  function handleResize() {
    fitAddon.fit()
    const { cols, rows } = term
    ipcRenderer.send('pty-resize', { cols, rows })
    if (window.BloomRenderer) {
      const bc = document.getElementById('bloom-canvas')
      window.BloomRenderer.resize(bc.clientWidth, bc.clientHeight)
    }
  }

  window.addEventListener('resize', handleResize)

  // Initial fit after a tick
  setTimeout(handleResize, 50)

  // ---------------------------------------------------------------------------
  // Window control buttons
  // ---------------------------------------------------------------------------

  document.getElementById('btn-close').addEventListener('click', () => {
    ipcRenderer.send('window-close')
  })

  document.getElementById('btn-min').addEventListener('click', () => {
    ipcRenderer.send('window-minimize')
  })

  document.getElementById('btn-max').addEventListener('click', () => {
    ipcRenderer.send('window-maximize')
  })
})()
