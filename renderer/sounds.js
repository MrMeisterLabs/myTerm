window.SoundEngine = (function () {
  let ctx = null
  let masterGain = null
  let initialized = false

  function init() {
    if (initialized) return
    ctx = new (window.AudioContext || window.webkitAudioContext)()
    masterGain = ctx.createGain()
    masterGain.gain.value = 0.18 // tasteful volume
    masterGain.connect(ctx.destination)
    initialized = true
  }

  // Play a regular keystroke: sharp electronic tick
  // Freq ~1800Hz square wave → bandpass, very short
  function playKey() {
    init()
    const t = ctx.currentTime

    // Primary oscillator
    const osc = ctx.createOscillator()
    const filter = ctx.createBiquadFilter()
    const gain = ctx.createGain()

    osc.type = 'square'
    osc.frequency.setValueAtTime(1800 + (Math.random() - 0.5) * 200, t) // slight pitch variation
    osc.frequency.exponentialRampToValueAtTime(900, t + 0.025)

    filter.type = 'bandpass'
    filter.frequency.value = 2200
    filter.Q.value = 2.5

    gain.gain.setValueAtTime(0.0, t)
    gain.gain.linearRampToValueAtTime(1.0, t + 0.001)
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.045)

    osc.connect(filter)
    filter.connect(gain)
    gain.connect(masterGain)

    osc.start(t)
    osc.stop(t + 0.05)
  }

  // Enter key: resonant "confirm" — two tones, slight tail
  function playEnter() {
    init()
    const t = ctx.currentTime

    // Low tone
    const osc1 = ctx.createOscillator()
    const osc2 = ctx.createOscillator()
    const gain = ctx.createGain()

    osc1.type = 'sine'
    osc1.frequency.setValueAtTime(320, t)
    osc1.frequency.exponentialRampToValueAtTime(280, t + 0.15)

    osc2.type = 'sine'
    osc2.frequency.setValueAtTime(640, t)
    osc2.frequency.exponentialRampToValueAtTime(560, t + 0.12)

    gain.gain.setValueAtTime(0.0, t)
    gain.gain.linearRampToValueAtTime(0.8, t + 0.003)
    gain.gain.setValueAtTime(0.8, t + 0.04)
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22)

    osc1.connect(gain)
    osc2.connect(gain)
    gain.connect(masterGain)

    osc1.start(t); osc1.stop(t + 0.25)
    osc2.start(t); osc2.stop(t + 0.25)
  }

  // Backspace: descending chirp, soft "erase"
  function playBackspace() {
    init()
    const t = ctx.currentTime

    const osc = ctx.createOscillator()
    const filter = ctx.createBiquadFilter()
    const gain = ctx.createGain()

    osc.type = 'sawtooth'
    osc.frequency.setValueAtTime(1100, t)
    osc.frequency.exponentialRampToValueAtTime(500, t + 0.055)

    filter.type = 'lowpass'
    filter.frequency.value = 1500

    gain.gain.setValueAtTime(0.0, t)
    gain.gain.linearRampToValueAtTime(0.6, t + 0.002)
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.06)

    osc.connect(filter)
    filter.connect(gain)
    gain.connect(masterGain)

    osc.start(t)
    osc.stop(t + 0.07)
  }

  // Boot sequence: atmospheric startup tone
  function playBoot() {
    init()
    const t = ctx.currentTime

    // Slow rising sweep from 80Hz to 200Hz
    const osc1 = ctx.createOscillator()
    const osc2 = ctx.createOscillator()
    const filter = ctx.createBiquadFilter()
    const gain = ctx.createGain()
    const reverb = ctx.createConvolver()

    // Generate impulse response for short reverb
    const reverbTime = 0.8
    const sampleRate = ctx.sampleRate
    const reverbBuffer = ctx.createBuffer(2, sampleRate * reverbTime, sampleRate)
    for (let ch = 0; ch < 2; ch++) {
      const channelData = reverbBuffer.getChannelData(ch)
      for (let i = 0; i < channelData.length; i++) {
        channelData[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / channelData.length, 3)
      }
    }
    reverb.buffer = reverbBuffer

    osc1.type = 'sine'
    osc1.frequency.setValueAtTime(80, t)
    osc1.frequency.exponentialRampToValueAtTime(220, t + 1.2)

    osc2.type = 'sine'
    osc2.frequency.setValueAtTime(160, t)
    osc2.frequency.exponentialRampToValueAtTime(440, t + 1.0)

    filter.type = 'lowpass'
    filter.frequency.value = 800

    gain.gain.setValueAtTime(0.0, t)
    gain.gain.linearRampToValueAtTime(0.4, t + 0.3)
    gain.gain.setValueAtTime(0.4, t + 0.9)
    gain.gain.exponentialRampToValueAtTime(0.001, t + 1.5)

    osc1.connect(filter)
    osc2.connect(filter)
    filter.connect(reverb)
    reverb.connect(gain)
    filter.connect(gain) // dry signal too
    gain.connect(masterGain)

    osc1.start(t); osc1.stop(t + 1.6)
    osc2.start(t + 0.1); osc2.stop(t + 1.4)
  }

  return { playKey, playEnter, playBackspace, playBoot }
})()
