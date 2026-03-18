'use strict'

const { app, BrowserWindow, ipcMain } = require('electron')
const path = require('path')
const os = require('os')
const pty = require('node-pty')

let mainWindow = null
let ptyProcess = null

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    frame: false,
    backgroundColor: '#0a0a0a',
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  })

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'))

  mainWindow.webContents.on('did-finish-load', () => {
    spawnPty()
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

function spawnPty() {
  const shell = process.env.SHELL || 'bash'

  ptyProcess = pty.spawn(shell, [], {
    name: 'xterm-256color',
    cols: 80,
    rows: 24,
    cwd: os.homedir(),
    env: Object.assign({}, process.env, { TERM: 'xterm-256color' }),
  })

  ptyProcess.onData((data) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('pty-data', data)
    }
  })

  ptyProcess.onExit(() => {
    ptyProcess = null
  })
}

// IPC handlers

ipcMain.on('pty-input', (_, data) => {
  if (ptyProcess) {
    ptyProcess.write(data)
  }
})

ipcMain.on('pty-resize', (_, { cols, rows }) => {
  if (ptyProcess) {
    ptyProcess.resize(cols, rows)
  }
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
  if (ptyProcess) {
    ptyProcess.kill()
    ptyProcess = null
  }
})
