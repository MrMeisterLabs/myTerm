;(function () {
  'use strict'

  const { Terminal }  = require('@xterm/xterm')
  const { FitAddon }  = require('@xterm/addon-fit')
  const { ipcRenderer } = require('electron')

  // ── Color theme ───────────────────────────────────────────────────────────

  const ICE_THEME = {
    background:          '#080b10',
    foreground:          '#a8d8f0',
    cursor:              '#29b6f6',
    cursorAccent:        '#080b10',
    selectionBackground: 'rgba(41, 182, 246, 0.2)',
    black:               '#0d1117',
    brightBlack:         '#1e3a5f',
    red:                 '#ff5252',
    brightRed:           '#ff867f',
    green:               '#64ffda',
    brightGreen:         '#a7ffeb',
    yellow:              '#ffd740',
    brightYellow:        '#ffe57f',
    blue:                '#29b6f6',
    brightBlue:          '#80d8ff',
    magenta:             '#b388ff',
    brightMagenta:       '#e040fb',
    cyan:                '#18ffff',
    brightCyan:          '#84ffff',
    white:               '#cfd8dc',
    brightWhite:         '#ffffff',
  }

  // ── Session state ─────────────────────────────────────────────────────────

  // Each session: { id, term, fitAddon, pane }
  const sessions = []
  let activeId   = null

  // ── Tab creation ──────────────────────────────────────────────────────────

  function createTab(id) {
    const term = new Terminal({
      fontFamily:    'Menlo, Monaco, "Cascadia Code", "Fira Code", "DejaVu Sans Mono", monospace',
      fontSize:      14,
      lineHeight:    1.2,
      letterSpacing: 0,
      theme:         ICE_THEME,
      cursorBlink:   true,
      cursorStyle:   'block',
      scrollback:    5000,
    })

    const fitAddon = new FitAddon()
    term.loadAddon(fitAddon)

    // Create DOM pane
    const pane = document.createElement('div')
    pane.className = 'terminal-pane'
    pane.dataset.sessionId = id
    document.getElementById('terminal-stack').appendChild(pane)

    term.open(pane)

    // Wire PTY data for this session
    term.onData(data => {
      ipcRenderer.send('pty-input', { sessionId: id, data })
    })

    // Keystroke sounds
    term.onKey(({ domEvent }) => {
      if (domEvent.key === 'Enter') {
        window.SoundEngine.playEnter()
      } else if (domEvent.key === 'Backspace' || domEvent.key === 'Delete') {
        window.SoundEngine.playBackspace()
      } else {
        window.SoundEngine.playKey()
      }
    })

    const session = { id, term, fitAddon, pane }
    sessions.push(session)
    return session
  }

  // ── Tab activation ────────────────────────────────────────────────────────

  function activateTab(id) {
    activeId = id
    sessions.forEach(s => {
      if (s.id === id) {
        s.pane.classList.add('active')
        // Refit after the pane is visible
        requestAnimationFrame(() => {
          try { s.fitAddon.fit() } catch (_e) {}
          const { cols, rows } = s.term
          ipcRenderer.send('pty-resize', { sessionId: id, cols, rows })
          s.term.focus()
        })
      } else {
        s.pane.classList.remove('active')
      }
    })
    renderTabBar()
  }

  // ── Add a new tab ─────────────────────────────────────────────────────────

  function addTab() {
    if (sessions.length >= 6) return   // cap at 6 tabs
    const id = String(Date.now())
    ipcRenderer.send('pty-spawn', { sessionId: id })
    createTab(id)
    activateTab(id)
  }

  // ── Remove a tab ──────────────────────────────────────────────────────────

  function removeTab(id) {
    if (sessions.length <= 1) return   // never close the last tab

    const idx = sessions.findIndex(s => s.id === id)
    if (idx === -1) return

    const session = sessions[idx]
    ipcRenderer.send('pty-kill', { sessionId: id })
    session.term.dispose()
    session.pane.remove()
    sessions.splice(idx, 1)

    // Activate a neighbouring tab
    if (activeId === id) {
      const next = sessions[Math.min(idx, sessions.length - 1)]
      activateTab(next.id)
    } else {
      renderTabBar()
    }
  }

  // ── Tab bar rendering ─────────────────────────────────────────────────────

  function renderTabBar() {
    const bar = document.getElementById('tab-bar')
    bar.innerHTML = ''

    sessions.forEach((s, idx) => {
      const btn       = document.createElement('button')
      btn.className   = 'tab-btn' + (s.id === activeId ? ' active' : '')
      btn.textContent = s.id === '0' ? 'bash' : `bash ${idx + 1}`
      btn.onclick     = () => activateTab(s.id)

      if (sessions.length > 1) {
        const x         = document.createElement('span')
        x.textContent   = ' ×'
        x.style.cssText = 'opacity:0.4;margin-left:4px'
        x.onclick = (e) => { e.stopPropagation(); removeTab(s.id) }
        btn.appendChild(x)
      }
      bar.appendChild(btn)
    })

    const addBtn    = document.createElement('button')
    addBtn.className = 'tab-btn'
    addBtn.id        = 'tab-new-btn'
    addBtn.textContent = '+'
    addBtn.title     = 'New tab'
    addBtn.onclick   = addTab
    bar.appendChild(addBtn)
  }

  // ── PTY data routing ──────────────────────────────────────────────────────

  ipcRenderer.on('pty-data', (_, { sessionId, data }) => {
    const session = sessions.find(s => s.id === sessionId)
    if (session) session.term.write(data)
  })

  ipcRenderer.on('pty-exit', (_, { sessionId }) => {
    // Optionally handle session exit — remove tab if it wasn't the last
    if (sessions.length > 1) {
      removeTab(sessionId)
    }
  })

  // ── Resize handling ───────────────────────────────────────────────────────

  function refitActive() {
    const session = sessions.find(s => s.id === activeId)
    if (!session) return
    try { session.fitAddon.fit() } catch (_e) {}
    const { cols, rows } = session.term
    ipcRenderer.send('pty-resize', { sessionId: activeId, cols, rows })

    if (window.BloomRenderer) {
      const bc = document.getElementById('bloom-canvas')
      window.BloomRenderer.resize(bc.clientWidth, bc.clientHeight)
    }
  }

  window.addEventListener('resize', refitActive)

  const termStack = document.getElementById('terminal-stack')
  if (window.ResizeObserver) {
    new ResizeObserver(refitActive).observe(termStack)
  }

  // ── Bootstrap ─────────────────────────────────────────────────────────────

  // Session '0' was already spawned by main.js on did-finish-load
  createTab('0')
  activateTab('0')

  // Initial fit after a tick
  setTimeout(refitActive, 50)

  // Boot sound
  setTimeout(() => window.SoundEngine.playBoot(), 300)

  // Init bloom + stats after xterm has rendered
  setTimeout(() => {
    const termStack  = document.getElementById('terminal-stack')
    const bloomCanvas = document.getElementById('bloom-canvas')
    window.BloomRenderer.init(termStack, bloomCanvas)
    window.Stats.start()
  }, 150)

  // ── Window controls ───────────────────────────────────────────────────────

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
