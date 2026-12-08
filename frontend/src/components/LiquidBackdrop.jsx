import React, { useEffect, useRef } from 'react'

/*
 * The landing page's backdrop: folds of liquid chrome moving slowly in the
 * dark, lit by soft-box strips and by a light that follows the cursor.
 * Scrolling stirs the flow.
 *
 * One fragment shader on a full-screen triangle (raw WebGL, no library),
 * rendered at reduced resolution and capped at 30fps; it drops resolution
 * further if the machine struggles. Reduced motion paints one still frame.
 */

const VERT = `attribute vec2 a; void main(){ gl_Position = vec4(a, 0.0, 1.0); }`

const FRAG = `
precision highp float;
uniform vec2 uRes; uniform float uTime; uniform vec2 uMouse; uniform float uStir; uniform float uScroll;

float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1,0)), u.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), u.x), u.y);
}
float fbm(vec2 p){
  float v = 0.0, a = 0.5;
  mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 4; i++){ v += a * noise(p); p = r * p * 2.03 + 11.7; a *= 0.5; }
  return v;
}
// domain-warped height field: long silky folds
float field(vec2 p, float t){
  vec2 q = vec2(fbm(p * 0.9 + vec2(0.0, t * 0.05)), fbm(p * 0.9 + vec2(5.2, 1.3) - t * 0.04));
  return fbm(p * 0.7 + 2.6 * q + vec2(t * 0.03, -t * 0.02));
}
// a photo studio reflected in the metal: bright strips on black
vec3 studio(vec3 r, vec2 m){
  float top = smoothstep(0.55, 0.95, r.y) * 1.2;
  float side = exp(-pow((r.x + 0.55) * 7.0, 2.0)) * 0.9 + exp(-pow((r.x - 0.7) * 9.0, 2.0)) * 0.5;
  float band = exp(-pow((r.y + 0.15 - r.x * 0.3) * 10.0, 2.0)) * 0.55;
  vec3 c = vec3(0.9, 0.93, 1.0) * (top + side + band);
  // the cursor light
  vec3 l = normalize(vec3(m * 1.2, 0.9));
  c += vec3(1.0) * pow(max(dot(r, l), 0.0), 60.0) * 1.6;
  return c;
}
void main(){
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  float t = uTime + uStir;
  vec2 fp = p * 1.5 + vec2(0.0, uScroll);
  float e = 1.5 / uRes.y;
  float h = field(fp, t);
  float hx = field(fp + vec2(e, 0.0), t);
  float hy = field(fp + vec2(0.0, e), t);
  vec3 n = normalize(vec3(-(hx - h) / e * 0.12, -(hy - h) / e * 0.12, 1.0));
  vec3 r = reflect(vec3(0.0, 0.0, -1.0), n);
  vec3 col = studio(r, uMouse);
  // the metal is dark where the folds are low, so the page stays readable
  float body = smoothstep(0.28, 0.75, h);
  col *= 0.22 + 1.0 * body;
  // cavity darkening + large slow masks of shadow
  float mask = smoothstep(0.25, 0.7, fbm(p * 0.5 + vec2(t * 0.01, 3.0)));
  col *= 0.5 + 0.6 * mask;
  // a cool sheen at grazing angles
  col += vec3(0.55, 0.6, 0.7) * pow(1.0 - n.z, 3.0) * 0.6 * body;
  // vignette and grain
  col *= 1.0 - 0.55 * pow(length((uv - 0.5) * vec2(1.1, 1.3)), 2.2);
  col += (hash(gl_FragCoord.xy + fract(uTime)) - 0.5) * 0.018;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}`

export default function LiquidBackdrop({ reduced = false, paused = false }) {
  const ref = useRef(null)
  const pausedRef = useRef(paused)
  pausedRef.current = paused

  useEffect(() => {
    const canvas = ref.current
    const gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power', preserveDrawingBuffer: false })
    if (!gl) { canvas.classList.add('is-off'); return }

    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s }
    const prog = gl.createProgram()
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT))
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG))
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      canvas.classList.add('is-off'); return
    }
    gl.useProgram(prog)
    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const loc = gl.getAttribLocation(prog, 'a')
    gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
    const U = (n) => gl.getUniformLocation(prog, n)
    const uRes = U('uRes'), uTime = U('uTime'), uMouse = U('uMouse'), uStir = U('uStir'), uScroll = U('uScroll')

    let scale = window.innerWidth < 700 ? 0.4 : 0.5
    const resize = () => {
      const w = Math.max(1, Math.round(window.innerWidth * scale)), h = Math.max(1, Math.round(window.innerHeight * scale))
      canvas.width = w; canvas.height = h
      gl.viewport(0, 0, w, h)
      gl.uniform2f(uRes, w, h)
    }
    resize()

    const m = { x: 0.2, y: 0.4, tx: 0.2, ty: 0.4 }
    let stir = 0, lastY = window.scrollY, vel = 0
    const onMove = (e) => { m.tx = (e.clientX / window.innerWidth) * 2 - 1; m.ty = -((e.clientY / window.innerHeight) * 2 - 1) }

    const draw = (t) => {
      m.x += (m.tx - m.x) * 0.05; m.y += (m.ty - m.y) * 0.05
      const y = window.scrollY
      vel = vel * 0.9 + Math.abs(y - lastY) * 0.1; lastY = y
      stir += vel * 0.0009
      gl.uniform1f(uTime, t / 1000)
      gl.uniform1f(uStir, stir)
      gl.uniform1f(uScroll, y * 0.00025)
      gl.uniform2f(uMouse, m.x, m.y)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }

    const onResize = () => { resize(); if (reduced) draw(4000) }
    window.addEventListener('resize', onResize)
    if (reduced) {
      draw(4000)
      const onScroll = () => draw(4000)
      window.addEventListener('scroll', onScroll, { passive: true })
      return () => { window.removeEventListener('resize', onResize); window.removeEventListener('scroll', onScroll) }
    }

    window.addEventListener('pointermove', onMove, { passive: true })
    let raf = 0, last = 0, slow = 0
    const loop = (t) => {
      raf = requestAnimationFrame(loop)
      if (document.hidden || pausedRef.current || t - last < 1000 / 30) return
      // if frames keep arriving late, render at a lower resolution
      if (last && t - last > 60) { if (++slow > 20 && scale > 0.3) { scale -= 0.08; resize(); slow = 0 } } else slow = Math.max(0, slow - 1)
      last = t
      draw(t)
    }
    raf = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('pointermove', onMove)
      // free GL objects but keep the context: React may mount this canvas again
      gl.deleteBuffer(buf); gl.deleteProgram(prog)
    }
  }, [reduced])

  return <canvas ref={ref} className="liquid-bg" aria-hidden="true" />
}
