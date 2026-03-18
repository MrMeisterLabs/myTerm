'use strict'

const { app, BrowserWindow, ipcMain } = require('electron')
const path = require('path')
const os = require('os')
const pty = require('node-pty')

let mainWindow = null

// Map of sessionId -> ptyProcess
const ptySessions = new Map()

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    frame: false,
    backgroundColor: '#080b10',
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  })

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'))

  mainWindow.webContents.on('did-finish-load', () => {
    spawnPty('0')
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

function spawnPty(sessionId) {
  const shell = process.env.SHELL || 'bash'

  const ptyProcess = pty.spawn(shell, [], {
    name: 'xterm-256color',
    cols: 80,
    rows: 24,
    cwd: os.homedir(),
    env: Object.assign({}, process.env, { TERM: 'xterm-256color' }),
  })

  ptySessions.set(sessionId, ptyProcess)

  ptyProcess.onData((data) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('pty-data', { sessionId, data })
    }
  })

  ptyProcess.onExit(() => {
    ptySessions.delete(sessionId)
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('pty-exit', { sessionId })
    }
  })
}

// IPC handlers

ipcMain.on('pty-spawn', (_, { sessionId }) => {
  if (!ptySessions.has(sessionId)) {
    spawnPty(sessionId)
  }
})

ipcMain.on('pty-kill', (_, { sessionId }) => {
  const p = ptySessions.get(sessionId)
  if (p) {
    try { p.kill() } catch (_e) {}
    ptySessions.delete(sessionId)
  }
})

ipcMain.on('pty-input', (_, { sessionId, data }) => {
  const p = ptySessions.get(sessionId)
  if (p) p.write(data)
})

ipcMain.on('pty-resize', (_, { sessionId, cols, rows }) => {
  const p = ptySessions.get(sessionId)
  if (p) p.resize(cols, rows)
})

ipcMain.on('window-close', () => {
  if (mainWindow) {
    mainWindow.close()
  }
})

ipcMain.on('window-minimize', () => {
  if (mainWindow) {
    mainWindow.minimize()
  }
})

ipcMain.on('window-maximize', () => {
  if (mainWindow) {
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize()
    } else {
      mainWindow.maximize()
    }
  }
})

// App lifecycle

app.whenReady().then(() => {
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('will-quit', () => {
  for (const [, ptyProcess] of ptySessions) {
    try { ptyProcess.kill() } catch (_e) {}
  }
  ptySessions.clear()
})
