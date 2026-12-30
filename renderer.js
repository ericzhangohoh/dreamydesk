// WebGL2 version of Shaders.swift and Renderer.swift.
const spriteVertex = `#version 300 es
precision highp float;
layout(location=0) in vec4 rect; layout(location=1) in vec4 color; layout(location=2) in vec4 p; layout(location=3) in vec4 q;
uniform vec2 view;
out vec2 uv; flat out vec2 size; flat out vec4 vc; flat out vec4 vp; flat out vec4 vq;
void main() {
  vec2 c = vec2((gl_VertexID & 1) != 0 ? 1.0 : -1.0, (gl_VertexID & 2) != 0 ? 1.0 : -1.0);
  vec2 l = c * rect.zw * 0.5; l.x *= p.y;
  float cs = cos(p.x), sn = sin(p.x);
  vec2 w = rect.xy + vec2(l.x * cs - l.y * sn, l.x * sn + l.y * cs);
  gl_Position = vec4(w / view * 2.0 - 1.0, 0, 1);
  uv = c; size = rect.zw; vc = color; vp = p; vq = q;
}`;
const spriteFragment = `#version 300 es
precision highp float;
in vec2 uv; flat in vec2 size; flat in vec4 vc; flat in vec4 vp; flat in vec4 vq;
uniform sampler2D atlas;
out vec4 result;
void main() {
  float r = length(uv), a = 0.0; vec3 rgb = vc.rgb;
  int shape = int(vp.z + 0.5);
  if (shape == 0) a = 1.0 - smoothstep(vq.x, 1.0, r);
  else if (shape == 1) a = exp(-r * 3.2) * (1.0 - smoothstep(0.5, 1.0, r));
  else if (shape == 2) a = 1.0;
  else if (shape == 3) {                       // snowy ground; keep in step with ground() and hill() in world.js
    float x = floor((uv.x * 0.5 + 0.5) * size.x / 3.0) * 3.0 + 1.5, y = floor((uv.y * 0.5 + 0.5) * size.y / 3.0) * 3.0 + 1.5;
    bool back = vq.y > 0.5;
    float h = back ? vq.x + 34.0 + 16.0 * sin(x * 0.0042 + 2.2) + 7.0 * sin(x * 0.011 + 0.6)
                   : vq.x + 9.0 * sin(x * 0.0061 + 1.0) + 5.0 * sin(x * 0.0137 + 4.0);
    h = floor(h / 3.0 + 0.5) * 3.0;
    if (y > h) discard;
    float d = h - y, checker = mod(floor(x / 3.0) + floor(y / 3.0), 2.0) * 7.0;
    float band = smoothstep(0.0, 1.0, floor((d + checker) / 14.0) / 6.0);
    rgb = mix(back ? vec3(0.80, 0.88, 0.97) : vec3(0.97, 0.985, 1.0), back ? vec3(0.60, 0.73, 0.91) : vec3(0.72, 0.82, 0.95), band);
    if (d < 3.0) rgb = back ? vec3(0.88, 0.94, 1.0) : vec3(1.0);
    float n = fract(sin(dot(vec2(floor(x / 3.0), floor(y / 3.0)), vec2(12.9898, 78.233))) * 43758.5453);
    if (!back && n > 0.992) rgb = mix(rgb, vec3(1), 0.5 + 0.5 * sin(vq.z * 2.0 + n * 9000.0));
    a = 1.0;
  } else {
    vec2 cell = clamp(vec2(uv.x * 0.5 + 0.5, 0.5 - uv.y * 0.5), 0.0005, 0.9995);
    vec4 t = texture(atlas, (vq.xy + cell) / vq.zw);
    rgb *= t.rgb; a = t.a;
  }
  a *= vc.a;
  result = vec4(rgb * a, a * (1.0 - vp.w));    // premultiplied; additive sprites hide less behind them
}`;
const imageVertex = `#version 300 es
out vec2 uv;
void main() { vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1); uv = vec2(c.x, 1.0 - c.y); gl_Position = vec4(c * 2.0 - 1.0, 0, 1); }`;
const imageFragment = `#version 300 es
precision mediump float;
in vec2 uv; uniform sampler2D picture; out vec4 result;
void main() { result = texture(picture, uv); }`;

export class Renderer {
  constructor(canvas, atlasImage) {
    this.canvas = canvas; this.atlasImage = atlasImage; this.pictures = {};
    const gl = this.gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'low-power' });
    if (!gl) throw new Error('这台设备的浏览器不支持 WebGL2');
    this.setup();
    // iPadOS may drop the graphics context while the app is in the background.
    canvas.addEventListener('webglcontextlost', e => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => { this.setup(); for (const [k, c] of Object.entries(this.pictures)) this.setPicture(k, c.source); });
  }
  program(vs, fs) {
    const { gl } = this, p = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, source); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    return p;
  }
  texture(source, filter, premultiply) {
    const { gl } = this, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, filter);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    return t;
  }
  setup() {
    const { gl } = this;
    this.sprites = this.program(spriteVertex, spriteFragment);
    this.images = this.program(imageVertex, imageFragment);
    this.view = gl.getUniformLocation(this.sprites, 'view');
    this.atlas = this.texture(this.atlasImage, gl.NEAREST, false);
    this.empty = gl.createVertexArray();
    // A few buffers in rotation, so the GPU is never reading the one being filled.
    this.buffers = Array.from({ length: 6 }, () => {
      const vao = gl.createVertexArray(), buffer = gl.createBuffer();
      gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      for (let i = 0; i < 4; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 64, i * 16); gl.vertexAttribDivisor(i, 1); }
      return { vao, buffer, size: 0 };
    });
    this.turn = 0;
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }
  setPicture(name, source) {
    if (this.pictures[name]) this.gl.deleteTexture(this.pictures[name].texture);
    this.pictures[name] = { source, texture: this.texture(source, this.gl.LINEAR, true) };
  }
  drawPicture(name) {
    const { gl } = this;
    if (!this.pictures[name]) return;
    gl.useProgram(this.images); gl.bindVertexArray(this.empty); gl.bindTexture(gl.TEXTURE_2D, this.pictures[name].texture);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  drawSprites(list, W, H) {
    const { gl } = this;
    if (!list.n) return;
    const b = this.buffers[this.turn = (this.turn + 1) % this.buffers.length], used = list.data.subarray(0, list.n * 16);
    gl.useProgram(this.sprites); gl.uniform2f(this.view, W, H);
    gl.bindVertexArray(b.vao); gl.bindBuffer(gl.ARRAY_BUFFER, b.buffer);
    if (b.size < used.byteLength) { b.size = Math.ceil(used.byteLength * 1.5); gl.bufferData(gl.ARRAY_BUFFER, b.size, gl.DYNAMIC_DRAW); }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, used);
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, list.n);
  }
}
