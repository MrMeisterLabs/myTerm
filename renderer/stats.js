window.Stats = (function () {
  'use strict'

  const os = require('os')
  const { exec } = require('child_process')

  // ── CPU tracking ──────────────────────────────────────────────────────────

  let lastCpuTimes = null
  const cpuHistory = []   // array of avg % values, max 80 points

  function getCpuUsage() {
    const cpus = os.cpus()
    const current = cpus.map(cpu => ({
      idle: cpu.times.idle,
      total: Object.values(cpu.times).reduce((a, b) => a + b, 0)
    }))

    if (!lastCpuTimes) {
      lastCpuTimes = current
      return { avg: 0, cores: cpus.map(() => 0) }
    }

    const deltas = current.map((c, i) => ({
      idle:  c.idle  - lastCpuTimes[i].idle,
      total: c.total - lastCpuTimes[i].total
    }))
    lastCpuTimes = current

    const usages = deltas.map(d => d.total === 0 ? 0 : (1 - d.idle / d.total) * 100)
    const avg = usages.reduce((a, b) => a + b, 0) / usages.length
    return { avg, cores: usages }
  }

  // ── Memory ────────────────────────────────────────────────────────────────

  function getMemory() {
    const total = os.totalmem()
    const free  = os.freemem()
    const used  = total - free
    return {
      total,
      used,
      free,
      pct:      (used / total) * 100,
      usedStr:  formatBytes(used),
      totalStr: formatBytes(total)
    }
  }

  // ── Uptime ────────────────────────────────────────────────────────────────

  function getUptime() {
    const s   = os.uptime()
    const h   = Math.floor(s / 3600)
    const m   = Math.floor((s % 3600) / 60)
    const sec = Math.floor(s % 60)
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
  }

  // ── Processes (macOS/Linux) ───────────────────────────────────────────────

  function getProcesses(cb) {
    const cmd = process.platform === 'darwin'
      ? 'ps -eo pid,comm,pcpu,pmem -r | head -7'
      : 'ps -eo pid,comm,pcpu,pmem --sort=-pcpu | head -7'
    exec(cmd, (err, stdout) => {
      if (err) return cb([])
      const lines = stdout.trim().split('\n').slice(1)
      const procs = lines.map(line => {
        const parts = line.trim().split(/\s+/)
        return {
          pid:  parts[0],
          name: (parts[1] || '').slice(0, 14),
          cpu:  parseFloat(parts[2] || 0).toFixed(1),
          mem:  parseFloat(parts[3] || 0).toFixed(1)
        }
      }).filter(p => p.pid)
      cb(procs)
    })
  }

  // ── Network interfaces ────────────────────────────────────────────────────

  function getNetworkInfo() {
    const ifaces = os.networkInterfaces()
    for (const [name, addrs] of Object.entries(ifaces)) {
      const ipv4 = addrs.find(a => a.family === 'IPv4' && !a.internal)
      if (ipv4) return { name, address: ipv4.address }
    }
    return { name: 'lo', address: '127.0.0.1' }
  }

  // ── Network traffic ───────────────────────────────────────────────────────

  let lastNetStats = null
  const netUpHistory   = []   // KB/s history, max 80 points
  const netDownHistory = []

  function getNetTraffic(cb) {
    if (process.platform === 'darwin') {
      exec("netstat -ib | awk 'NR>1 && /^en/ {print $1, $7, $10; exit}'", (err, stdout) => {
        if (err || !stdout.trim()) return cb({ up: 0, down: 0, totalUp: 0, totalDown: 0 })
        const parts  = stdout.trim().split(/\s+/)
        const ibytes = parseInt(parts[1] || 0)
        const obytes = parseInt(parts[2] || 0)

        const now = Date.now()
        if (lastNetStats) {
          const dt   = (now - lastNetStats.time) / 1000
          const up   = Math.max(0, (obytes - lastNetStats.obytes) / dt)
          const down = Math.max(0, (ibytes - lastNetStats.ibytes) / dt)
          lastNetStats = { time: now, ibytes, obytes }
          cb({ up, down, totalUp: obytes, totalDown: ibytes })
        } else {
          lastNetStats = { time: now, ibytes, obytes }
          cb({ up: 0, down: 0, totalUp: obytes, totalDown: ibytes })
        }
      })
    } else {
      exec("cat /proc/net/dev | awk 'NR>2 && !/lo/{print $2, $10; exit}'", (err, stdout) => {
        if (err) return cb({ up: 0, down: 0, totalUp: 0, totalDown: 0 })
        const parts  = stdout.trim().split(/\s+/)
        const ibytes = parseInt(parts[0] || 0)
        const obytes = parseInt(parts[1] || 0)
        const now    = Date.now()
        if (lastNetStats) {
          const dt   = (now - lastNetStats.time) / 1000
          const up   = Math.max(0, (obytes - lastNetStats.obytes) / dt)
          const down = Math.max(0, (ibytes - lastNetStats.ibytes) / dt)
          lastNetStats = { time: now, ibytes, obytes }
          cb({ up, down, totalUp: obytes, totalDown: ibytes })
        } else {
          lastNetStats = { time: now, ibytes, obytes }
          cb({ up: 0, down: 0, totalUp: obytes, totalDown: ibytes })
        }
      })
    }
  }

  // ── Formatters ────────────────────────────────────────────────────────────

  function formatBytes(b) {
    if (b >= 1e9) return (b / 1e9).toFixed(1) + ' GB'
    if (b >= 1e6) return (b / 1e6).toFixed(1) + ' MB'
    if (b >= 1e3) return (b / 1e3).toFixed(1) + ' KB'
    return b + ' B'
  }

  function formatSpeed(bps) {
    return formatBytes(bps) + '/s'
  }

  // ── Canvas sparkline helper ───────────────────────────────────────────────

  function drawSparkline(canvas, data, color, fillColor) {
    const ctx = canvas.getContext('2d')
    const w   = canvas.offsetWidth || canvas.width
    const h   = canvas.height
    canvas.width = w
    ctx.clearRect(0, 0, w, h)
    if (data.length < 2) return

    const max = Math.max(...data, 1)
    ctx.beginPath()
    data.forEach((v, i) => {
      const x = (i / (data.length - 1)) * w
      const y = h - (v / max) * (h - 2) - 1
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)
    })
    ctx.strokeStyle = color
    ctx.lineWidth = 1.5
    ctx.stroke()

    ctx.lineTo(w, h)
    ctx.lineTo(0, h)
    ctx.closePath()
    ctx.fillStyle = fillColor
    ctx.fill()
  }

  // ── DOM update ────────────────────────────────────────────────────────────

  function updateDOM(cpuData, memData, processes, netInfo, netTraffic) {
    // Clock
    const now     = new Date()
    const clockEl = document.getElementById('clock')
    if (clockEl) clockEl.textContent = now.toTimeString().slice(0, 8)
    const dateEl  = document.getElementById('date-line')
    if (dateEl)  dateEl.textContent  = now.toDateString().toUpperCase()

    // Uptime
    const uptimeEl = document.getElementById('si-uptime')
    if (uptimeEl) uptimeEl.textContent = getUptime()

    // CPU avg
    const cpuAvgEl = document.getElementById('cpu-avg')
    if (cpuAvgEl) cpuAvgEl.textContent = cpuData.avg.toFixed(1) + '%'

    // CPU history graph
    cpuHistory.push(cpuData.avg)
    if (cpuHistory.length > 80) cpuHistory.shift()
    const cpuGraph = document.getElementById('cpu-graph')
    if (cpuGraph) drawSparkline(cpuGraph, cpuHistory, '#29b6f6', 'rgba(41,182,246,0.1)')

    // Per-core bars
    const coresEl = document.getElementById('cpu-cores')
    if (coresEl) {
      coresEl.innerHTML = cpuData.cores.map((pct, i) => `
        <div style="display:flex;align-items:center;gap:4px;margin-bottom:3px;font-size:9px">
          <span style="color:var(--text-dim);width:20px">C${i}</span>
          <div style="flex:1;height:5px;background:var(--bg-panel-alt);border:1px solid var(--border);overflow:hidden;border-radius:1px">
            <div style="width:${Math.min(100, pct).toFixed(1)}%;height:100%;background:var(--accent);transition:width 0.4s"></div>
          </div>
          <span style="color:var(--text);width:32px;text-align:right">${pct.toFixed(0)}%</span>
        </div>
      `).join('')
    }

    // Memory
    const ramFill = document.getElementById('ram-fill')
    if (ramFill) ramFill.style.width = memData.pct.toFixed(1) + '%'
    const ramVal  = document.getElementById('ram-val')
    if (ramVal)  ramVal.textContent  = `${memData.usedStr} / ${memData.totalStr}`

    // Processes
    const tbody = document.getElementById('proc-tbody')
    if (tbody) {
      tbody.innerHTML = processes.map((p, i) => `
        <tr style="${i % 2 === 1 ? 'background:var(--bg-panel-alt)' : ''}">
          <td>${p.pid}</td>
          <td style="max-width:72px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${p.name}</td>
          <td style="color:${parseFloat(p.cpu) > 20 ? 'var(--yellow)' : 'var(--text)'}">${p.cpu}%</td>
          <td>${p.mem}%</td>
        </tr>
      `).join('')
    }

    // Network status
    const netIfaceEl = document.getElementById('net-iface-name')
    if (netIfaceEl) netIfaceEl.textContent = netInfo.name
    const netIpv4El  = document.getElementById('net-ipv4')
    if (netIpv4El)  netIpv4El.textContent  = netInfo.address
    const netStateEl = document.getElementById('net-state')
    if (netStateEl) {
      netStateEl.textContent  = 'ONLINE'
      netStateEl.style.color  = 'var(--green)'
    }

    // Network traffic labels
    const netUpEl   = document.getElementById('net-up-val')
    if (netUpEl)   netUpEl.textContent   = formatSpeed(netTraffic.up)
    const netDownEl = document.getElementById('net-down-val')
    if (netDownEl) netDownEl.textContent = formatSpeed(netTraffic.down)
    const netTotalEl = document.getElementById('net-total-val')
    if (netTotalEl) netTotalEl.textContent = `↑${formatBytes(netTraffic.totalUp)} ↓${formatBytes(netTraffic.totalDown)}`

    // Network graph
    netUpHistory.push(netTraffic.up / 1024)
    netDownHistory.push(netTraffic.down / 1024)
    if (netUpHistory.length   > 80) netUpHistory.shift()
    if (netDownHistory.length > 80) netDownHistory.shift()

    const netGraph = document.getElementById('net-graph')
    if (netGraph) {
      const ctx    = netGraph.getContext('2d')
      const w      = netGraph.offsetWidth || netGraph.width || 196
      const h      = netGraph.height
      netGraph.width = w
      ctx.clearRect(0, 0, w, h)

      const maxVal = Math.max(...netUpHistory, ...netDownHistory, 1)

      function drawArea(data, strokeColor, fillColor) {
        if (data.length < 2) return
        ctx.beginPath()
        data.forEach((v, i) => {
          const x = (i / (data.length - 1)) * w
          const y = h - (v / maxVal) * (h - 2) - 1
          i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)
        })
        ctx.strokeStyle = strokeColor
        ctx.lineWidth   = 1.5
        ctx.stroke()
        ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath()
        ctx.fillStyle = fillColor
        ctx.fill()
      }

      drawArea(netDownHistory, '#29b6f6', 'rgba(41,182,246,0.12)')
      drawArea(netUpHistory,   '#64ffda', 'rgba(100,255,218,0.12)')
    }
  }

  // ── Static system info (set once) ────────────────────────────────────────

  function initStaticInfo() {
    const cpus    = os.cpus()
    const setProp = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val }
    setProp('si-platform', os.platform().toUpperCase())
    setProp('si-arch',     os.arch().toUpperCase())
    setProp('si-hostname', os.hostname().split('.')[0].toUpperCase())
    setProp('si-cpus',     cpus.length + 'x ' + (cpus[0] && cpus[0].model ? cpus[0].model.split(' ').slice(-1)[0] : 'CPU'))
  }

  // ── Polling loop ──────────────────────────────────────────────────────────

  function start() {
    initStaticInfo()

    const netInfo = getNetworkInfo()

    function tick() {
      const cpuData = getCpuUsage()
      const memData = getMemory()

      getProcesses(processes => {
        getNetTraffic(netTraffic => {
          updateDOM(cpuData, memData, processes, netInfo, netTraffic)
        })
      })
    }

    tick()
    setInterval(tick, 1000)
  }

  return { start }
})()
