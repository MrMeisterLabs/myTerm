window.BloomRenderer = (function () {
  // -------------------------------------------------------------------------
  // GLSL source strings
  // -------------------------------------------------------------------------

  const VERT_SRC = `
attribute vec2 a_position;
attribute vec2 a_texCoord;
varying vec2 v_texCoord;
void main() {
    gl_Position = vec4(a_position, 0.0, 1.0);
    v_texCoord = a_texCoord;
}
`

  const BRIGHT_PASS_FRAG = `
precision highp float;
varying vec2 v_texCoord;
uniform sampler2D u_source;
uniform float u_threshold;

float luma(vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

void main() {
    vec4 color = texture2D(u_source, v_texCoord);
    float brightness = luma(color.rgb);
    float lumContrib = smoothstep(u_threshold - 0.05, u_threshold + 0.3, brightness);
    float saturation = length(color.rgb - vec3(luma(color.rgb)));
    float satContrib = smoothstep(0.08, 0.5, saturation) * 0.7;
    float contrib = max(lumContrib, satContrib);
    gl_FragColor = vec4(color.rgb * contrib * 2.0, 1.0);
}
`

  const BLUR_FRAG = `
precision highp float;
varying vec2 v_texCoord;
uniform sampler2D u_source;
uniform vec2 u_direction;
uniform vec2 u_texelSize;
uniform float u_scale;

void main() {
    vec2 d = u_direction * u_texelSize * u_scale;
    vec4 color = vec4(0.0);
    color += texture2D(u_source, v_texCoord + d * -4.0) * 0.0162;
    color += texture2D(u_source, v_texCoord + d * -3.0) * 0.0540;
    color += texture2D(u_source, v_texCoord + d * -2.0) * 0.1216;
    color += texture2D(u_source, v_texCoord + d * -1.0) * 0.1945;
    color += texture2D(u_source, v_texCoord           ) * 0.2270;
    color += texture2D(u_source, v_texCoord + d *  1.0) * 0.1945;
    color += texture2D(u_source, v_texCoord + d *  2.0) * 0.1216;
    color += texture2D(u_source, v_texCoord + d *  3.0) * 0.0540;
    color += texture2D(u_source, v_texCoord + d *  4.0) * 0.0162;
    gl_FragColor = color;
}
`

  // Composite: outputs ONLY the bloom glow (no source image).
  // Rendered on a canvas with mix-blend-mode: screen, so black = invisible.
  const COMPOSITE_FRAG = `
precision highp float;
varying vec2 v_texCoord;
uniform sampler2D u_bloomWide;
uniform sampler2D u_bloomTight;

void main() {
    vec2 uv = v_texCoord;

    // Slight chromatic aberration on the bloom
    float ca = 0.0014;

    vec3 bloomW;
    bloomW.r = texture2D(u_bloomWide, uv + vec2(ca, 0.0)).r;
    bloomW.g = texture2D(u_bloomWide, uv).g;
    bloomW.b = texture2D(u_bloomWide, uv - vec2(ca, 0.0)).b;

    vec3 bloomT;
    bloomT.r = texture2D(u_bloomTight, uv + vec2(ca * 0.5, 0.0)).r;
    bloomT.g = texture2D(u_bloomTight, uv).g;
    bloomT.b = texture2D(u_bloomTight, uv - vec2(ca * 0.5, 0.0)).b;

    // Combine wide (dreamy) + tight (crisp) bloom
    vec3 glow = bloomW * 1.2 + bloomT * 0.7;

    // Warm amber push on the glow edges (Akira phosphor feel)
    float glowLuma = dot(glow, vec3(0.333));
    glow += vec3(0.05, 0.025, -0.01) * glowLuma;

    // Soft Reinhard so very bright areas don't blow out
    glow = glow / (glow + vec3(0.7));

    // Output pure glow — black pixels are "invisible" via mix-blend-mode: screen
    gl_FragColor = vec4(glow, 1.0);
}
`

  // -------------------------------------------------------------------------
  // State
  // -------------------------------------------------------------------------

  let gl = null
  let xtermContainer = null
  let outputCanvas = null
  let captureCanvas = null
  let captureCtx = null

  // Programs
  let brightPassProg = null
  let blurProg = null
  let compositeProg = null

  // Geometry
  let quadBuffer = null
  let texCoordBuffer = null

  // Framebuffers: A, B, C, D
  let fboA = null, fboB = null, fboC = null, fboD = null

  // Source texture (uploaded from capture canvas)
  let sourceTex = null

  // Bright-pass reference texture (kept for tight blur input)
  // The bright pass renders into fboA; we re-read it for the tight path too.

  let pixelW = 0
  let pixelH = 0
  let startTime = Date.now()
  let rafId = null

  // -------------------------------------------------------------------------
  // Shader helpers
  // -------------------------------------------------------------------------

  function compileShader(type, src) {
    const s = gl.createShader(type)
    gl.shaderSource(s, src)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      console.error('Shader compile error:', gl.getShaderInfoLog(s))
      gl.deleteShader(s)
      return null
    }
    return s
  }

  function createProgram(vertSrc, fragSrc) {
    const vert = compileShader(gl.VERTEX_SHADER, vertSrc)
    const frag = compileShader(gl.FRAGMENT_SHADER, fragSrc)
    if (!vert || !frag) return null
    const prog = gl.createProgram()
    gl.attachShader(prog, vert)
    gl.attachShader(prog, frag)
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error('Program link error:', gl.getProgramInfoLog(prog))
      return null
    }
    gl.deleteShader(vert)
    gl.deleteShader(frag)
    return prog
  }

  // -------------------------------------------------------------------------
  // FBO helpers
  // -------------------------------------------------------------------------

  function createFBO(w, h, linear) {
    const filter = linear ? gl.LINEAR : gl.NEAREST
    const tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

    const fb = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)

    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.bindTexture(gl.TEXTURE_2D, null)

    return { fb, tex, w, h }
  }

  function deleteFBO(fbo) {
    if (!fbo) return
    gl.deleteFramebuffer(fbo.fb)
    gl.deleteTexture(fbo.tex)
  }

  // -------------------------------------------------------------------------
  // Geometry
  // -------------------------------------------------------------------------

  function createQuad() {
    // Full-screen quad: positions in NDC, tex coords [0,1]
    const positions = new Float32Array([
      -1, -1,
       1, -1,
      -1,  1,
       1,  1,
    ])
    const texCoords = new Float32Array([
      0, 0,
      1, 0,
      0, 1,
      1, 1,
    ])

    quadBuffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer)
    gl.bufferData(gl.ARRAY_BUFFER, positions, gl.STATIC_DRAW)

    texCoordBuffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, texCoordBuffer)
    gl.bufferData(gl.ARRAY_BUFFER, texCoords, gl.STATIC_DRAW)
  }

  // -------------------------------------------------------------------------
  // Draw helpers
  // -------------------------------------------------------------------------

  function bindQuad(prog) {
    const posLoc = gl.getAttribLocation(prog, 'a_position')
    const texLoc = gl.getAttribLocation(prog, 'a_texCoord')

    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer)
    gl.enableVertexAttribArray(posLoc)
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0)

    gl.bindBuffer(gl.ARRAY_BUFFER, texCoordBuffer)
    gl.enableVertexAttribArray(texLoc)
    gl.vertexAttribPointer(texLoc, 2, gl.FLOAT, false, 0, 0)
  }

  function drawToFBO(targetFBO, prog, setupFn) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, targetFBO ? targetFBO.fb : null)
    const w = targetFBO ? targetFBO.w : pixelW
    const h = targetFBO ? targetFBO.h : pixelH
    gl.viewport(0, 0, w, h)
    gl.useProgram(prog)
    bindQuad(prog)
    if (setupFn) setupFn(prog, w, h)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  function bindTex(prog, name, unit, tex) {
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.uniform1i(gl.getUniformLocation(prog, name), unit)
  }

  // -------------------------------------------------------------------------
  // Capture: composite xterm canvas layers onto captureCanvas
  // -------------------------------------------------------------------------

  function captureXterm() {
    if (!xtermContainer || !captureCtx) return

    // Fill with terminal background so transparent xterm pixels don't read as black
    captureCtx.fillStyle = '#0a0a0a'
    captureCtx.fillRect(0, 0, captureCanvas.width, captureCanvas.height)

    // xterm renders into multiple <canvas> elements inside its viewport element
    const canvases = xtermContainer.querySelectorAll('canvas')
    canvases.forEach((c) => {
      if (c.width > 0 && c.height > 0) {
        try {
          captureCtx.drawImage(c, 0, 0, captureCanvas.width, captureCanvas.height)
        } catch (e) {
          // Tainted canvas or not-yet-ready — skip silently
        }
      }
    })
  }

  function uploadSourceTexture() {
    gl.bindTexture(gl.TEXTURE_2D, sourceTex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, captureCanvas)
    gl.bindTexture(gl.TEXTURE_2D, null)
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  function init(container, canvas) {
    xtermContainer = container
    outputCanvas = canvas

    const dpr = window.devicePixelRatio || 1
    const cssW = canvas.clientWidth || canvas.offsetWidth || 800
    const cssH = canvas.clientHeight || canvas.offsetHeight || 600

    pixelW = Math.floor(cssW * dpr)
    pixelH = Math.floor(cssH * dpr)

    // Size the output canvas
    canvas.width = pixelW
    canvas.height = pixelH
    canvas.style.width = cssW + 'px'
    canvas.style.height = cssH + 'px'

    // Capture canvas (same pixel dims as output)
    captureCanvas = document.createElement('canvas')
    captureCanvas.width = pixelW
    captureCanvas.height = pixelH
    captureCtx = captureCanvas.getContext('2d', { willReadFrequently: true })

    // WebGL context
    gl = canvas.getContext('webgl', {
      antialias: false,
      alpha: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
    })

    if (!gl) {
      console.error('BloomRenderer: WebGL not available')
      return
    }

    // Compile programs
    brightPassProg = createProgram(VERT_SRC, BRIGHT_PASS_FRAG)
    blurProg = createProgram(VERT_SRC, BLUR_FRAG)
    compositeProg = createProgram(VERT_SRC, COMPOSITE_FRAG)

    // Geometry
    createQuad()

    // Source texture (NEAREST — keep terminal text sharp)
    sourceTex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, sourceTex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, pixelW, pixelH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.bindTexture(gl.TEXTURE_2D, null)

    // FBOs (LINEAR for blur passes)
    fboA = createFBO(pixelW, pixelH, true)
    fboB = createFBO(pixelW, pixelH, true)
    fboC = createFBO(pixelW, pixelH, true)
    fboD = createFBO(pixelW, pixelH, true)

    startTime = Date.now()

    // Start render loop
    if (rafId) cancelAnimationFrame(rafId)
    ;(function loop() {
      render()
      rafId = requestAnimationFrame(loop)
    })()
  }

  function render() {
    if (!gl) return

    // 1. Capture xterm canvases → captureCanvas
    captureXterm()

    // 2. Upload to GL source texture
    uploadSourceTexture()

    const tw = 1.0 / pixelW
    const th = 1.0 / pixelH
    const time = (Date.now() - startTime) / 1000

    // 3. Bright pass → fboA
    drawToFBO(fboA, brightPassProg, (prog) => {
      bindTex(prog, 'u_source', 0, sourceTex)
      gl.uniform1f(gl.getUniformLocation(prog, 'u_threshold'), 0.25)
    })

    // 4. Horizontal wide blur (fboA → fboB, scale=8)
    drawToFBO(fboB, blurProg, (prog) => {
      bindTex(prog, 'u_source', 0, fboA.tex)
      gl.uniform2f(gl.getUniformLocation(prog, 'u_direction'), 1.0, 0.0)
      gl.uniform2f(gl.getUniformLocation(prog, 'u_texelSize'), tw, th)
      gl.uniform1f(gl.getUniformLocation(prog, 'u_scale'), 8.0)
    })

    // 5. Vertical wide blur (fboB → fboA, scale=8) — fboA now = wide bloom
    drawToFBO(fboA, blurProg, (prog) => {
      bindTex(prog, 'u_source', 0, fboB.tex)
      gl.uniform2f(gl.getUniformLocation(prog, 'u_direction'), 0.0, 1.0)
      gl.uniform2f(gl.getUniformLocation(prog, 'u_texelSize'), tw, th)
      gl.uniform1f(gl.getUniformLocation(prog, 'u_scale'), 8.0)
    })

    // We need the bright pass again for the tight blur path.
    // Re-run bright pass → fboC
    drawToFBO(fboC, brightPassProg, (prog) => {
      bindTex(prog, 'u_source', 0, sourceTex)
      gl.uniform1f(gl.getUniformLocation(prog, 'u_threshold'), 0.25)
    })

    // 6. Horizontal tight blur (fboC → fboB, scale=3)
    drawToFBO(fboB, blurProg, (prog) => {
      bindTex(prog, 'u_source', 0, fboC.tex)
      gl.uniform2f(gl.getUniformLocation(prog, 'u_direction'), 1.0, 0.0)
      gl.uniform2f(gl.getUniformLocation(prog, 'u_texelSize'), tw, th)
      gl.uniform1f(gl.getUniformLocation(prog, 'u_scale'), 3.0)
    })

    // 7. Vertical tight blur (fboB → fboD, scale=3) — fboD = tight bloom
    drawToFBO(fboD, blurProg, (prog) => {
      bindTex(prog, 'u_source', 0, fboB.tex)
      gl.uniform2f(gl.getUniformLocation(prog, 'u_direction'), 0.0, 1.0)
      gl.uniform2f(gl.getUniformLocation(prog, 'u_texelSize'), tw, th)
      gl.uniform1f(gl.getUniformLocation(prog, 'u_scale'), 3.0)
    })

    // 8. Composite → screen (glow only; mix-blend-mode: screen handles compositing)
    drawToFBO(null, compositeProg, (prog) => {
      bindTex(prog, 'u_bloomWide', 0, fboA.tex)
      bindTex(prog, 'u_bloomTight', 1, fboD.tex)
    })
  }

  function resize(cssW, cssH) {
    if (!gl) return

    const dpr = window.devicePixelRatio || 1
    pixelW = Math.floor(cssW * dpr)
    pixelH = Math.floor(cssH * dpr)

    outputCanvas.width = pixelW
    outputCanvas.height = pixelH
    outputCanvas.style.width = cssW + 'px'
    outputCanvas.style.height = cssH + 'px'

    captureCanvas.width = pixelW
    captureCanvas.height = pixelH

    // Resize source texture
    gl.bindTexture(gl.TEXTURE_2D, sourceTex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, pixelW, pixelH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    gl.bindTexture(gl.TEXTURE_2D, null)

    // Recreate FBOs at new size
    deleteFBO(fboA); fboA = createFBO(pixelW, pixelH, true)
    deleteFBO(fboB); fboB = createFBO(pixelW, pixelH, true)
    deleteFBO(fboC); fboC = createFBO(pixelW, pixelH, true)
    deleteFBO(fboD); fboD = createFBO(pixelW, pixelH, true)
  }

  return { init, render, resize }
})()
