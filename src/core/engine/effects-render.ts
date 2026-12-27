/**
 * Renders a clip's effect stack on an already composed layer image (frame-sized, transparent
 * outside the clip). Pixel effects run as WebGL2 shader passes; shadow, glow and stroke use
 * Canvas2D. Shared by the preview and the exporter. Without WebGL2 (or after its context is
 * lost) the pixel effects run on the CPU (effects-cpu.ts): slower, same look.
 */
import { applyCpuEffect } from './effects-cpu';
import {
  activeEffects,
  base64ToBytes,
  buildCurveTable,
  colorParam,
  effectDefinition,
  hexToRgb,
  numberParam,
  wheelUniforms,
} from '../../features/editor/model/look/effects';
import type { EffectInstance } from '../../features/editor/types';

export interface EffectContext {
  width: number;
  height: number;
  /** Output pixels per authored pixel (export at a larger size scales px params). */
  unit: number;
  /** Seconds since the clip started (animated effects). */
  time: number;
}

type AnyCanvas = OffscreenCanvas | HTMLCanvasElement;

function createCanvas(width: number, height: number): AnyCanvas {
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(width, height);
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

// ----- WebGL2 -----

const VERTEX = `#version 300 es
in vec2 a_position;
out vec2 v_uv;
void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}`;

const HEADER = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 v_uv;
uniform sampler2D u_tex;
uniform vec2 u_size;
uniform float u_time;
uniform float u_unit;
out vec4 outColor;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
`;

const FRAGMENTS: Record<string, string> = {
  // Chroma key in the YUV plane (similar to OBS): similarity, smoothness and spill.
  chromaKey: `
uniform vec3 u_key;
uniform float u_similarity;
uniform float u_smoothness;
uniform float u_spill;
vec2 chroma(vec3 c) { return vec2(c.r * -0.169 + c.g * -0.331 + c.b * 0.5 + 0.5, c.r * 0.5 + c.g * -0.419 + c.b * -0.081 + 0.5); }
void main() {
  vec4 c = texture(u_tex, v_uv);
  float base = distance(chroma(c.rgb), chroma(u_key)) - u_similarity * 0.5;
  float alpha = pow(clamp(base / max(u_smoothness * 0.5, 1e-4), 0.0, 1.0), 1.5);
  float spillValue = pow(clamp(base / max(u_spill * 0.5, 1e-4), 0.0, 1.0), 1.5);
  float luma = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  outColor = vec4(mix(vec3(luma), c.rgb, spillValue), c.a * alpha);
}`,
  lut: `
uniform sampler3D u_lut;
uniform float u_lutSize;
uniform float u_intensity;
void main() {
  vec4 c = texture(u_tex, v_uv);
  vec3 coord = clamp(c.rgb, 0.0, 1.0) * ((u_lutSize - 1.0) / u_lutSize) + 0.5 / u_lutSize;
  outColor = vec4(mix(c.rgb, texture(u_lut, coord).rgb, u_intensity), c.a);
}`,
  curves: `
uniform sampler2D u_curve;
float lookup(float value, int channel) {
  vec4 entry = texture(u_curve, vec2(clamp(value, 0.0, 1.0) * (255.0 / 256.0) + 0.5 / 256.0, 0.5));
  return channel == 0 ? entry.r : channel == 1 ? entry.g : entry.b;
}
void main() {
  vec4 c = texture(u_tex, v_uv);
  outColor = vec4(lookup(c.r, 0), lookup(c.g, 1), lookup(c.b, 2), c.a);
}`,
  colorWheels: `
uniform vec3 u_lift;
uniform vec3 u_gamma;
uniform vec3 u_gain;
void main() {
  vec4 c = texture(u_tex, v_uv);
  vec3 v = u_gain * (c.rgb + u_lift * (1.0 - c.rgb));
  outColor = vec4(clamp(pow(max(v, 0.0), 1.0 / u_gamma), 0.0, 1.0), c.a);
}`,
  sharpen: `
uniform float u_amount;
void main() {
  vec2 px = 1.0 / u_size;
  vec4 c = texture(u_tex, v_uv);
  vec4 n = texture(u_tex, v_uv + vec2(0.0, px.y)) + texture(u_tex, v_uv - vec2(0.0, px.y)) + texture(u_tex, v_uv + vec2(px.x, 0.0)) + texture(u_tex, v_uv - vec2(px.x, 0.0));
  outColor = vec4(clamp(c.rgb * (1.0 + 4.0 * u_amount) - n.rgb * u_amount, 0.0, 1.0), c.a);
}`,
  grain: `
uniform float u_amount;
uniform float u_grain;
void main() {
  vec4 c = texture(u_tex, v_uv);
  vec2 cell = floor(gl_FragCoord.xy / max(1.0, u_grain * u_unit));
  float noise = hash(cell + floor(u_time * 24.0) * 17.0) - 0.5;
  outColor = vec4(clamp(c.rgb + noise * u_amount * 0.5, 0.0, 1.0), c.a);
}`,
  glitch: `
uniform float u_amount;
uniform float u_split;
void main() {
  float seed = floor(u_time * 12.0);
  float band = floor(v_uv.y * 24.0);
  float jump = hash(vec2(band, seed));
  vec2 uv = v_uv;
  if (jump > 1.0 - u_amount * 0.35) {
    uv.x += (hash(vec2(seed, band)) - 0.5) * u_amount * 0.12;
  }
  float offset = u_split * u_amount * 0.012 * (1.0 + sin(u_time * 13.0));
  vec4 r = texture(u_tex, uv + vec2(offset, 0.0));
  vec4 g = texture(u_tex, uv);
  vec4 b = texture(u_tex, uv - vec2(offset, 0.0));
  outColor = vec4(r.r, g.g, b.b, max(g.a, max(r.a, b.a)));
}`,
  pixelate: `
uniform float u_block;
void main() {
  vec2 block = vec2(max(1.0, u_block * u_unit)) / u_size;
  outColor = texture(u_tex, (floor(v_uv / block) + 0.5) * block);
}`,
};

interface GlState {
  canvas: AnyCanvas;
  gl: WebGL2RenderingContext;
  programs: Map<string, WebGLProgram>;
  source: WebGLTexture;
  targets: Array<{ texture: WebGLTexture; framebuffer: WebGLFramebuffer }>;
  curve: WebGLTexture;
  luts: Map<string, WebGLTexture>;
  width: number;
  height: number;
}

let glState: GlState | null | undefined;
/** When the last WebGL setup was tried (ms); a lost context is retried at most this often. */
let glRetryAt = 0;
const GL_RETRY_MS = 3000;

function compile(gl: WebGL2RenderingContext, type: number, source: string) {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) ?? 'shader');
  }
  return shader;
}

function makeTexture(gl: WebGL2RenderingContext, filter: number) {
  const texture = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return texture;
}

function initGl(width: number, height: number): GlState | null {
  try {
    const canvas = createCanvas(width, height);
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: false, alpha: true, preserveDrawingBuffer: true, antialias: false }) as WebGL2RenderingContext | null;
    if (!gl) {
      return null;
    }
    const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
    const programs = new Map<string, WebGLProgram>();
    for (const [name, body] of Object.entries(FRAGMENTS)) {
      const program = gl.createProgram()!;
      gl.attachShader(program, vertex);
      gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, HEADER + body));
      gl.bindAttribLocation(program, 0, 'a_position');
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        throw new Error(gl.getProgramInfoLog(program) ?? 'program');
      }
      programs.set(name, program);
    }
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const state: GlState = { canvas, gl, programs, source: makeTexture(gl, gl.LINEAR), targets: [], curve: makeTexture(gl, gl.LINEAR), luts: new Map(), width: 0, height: 0 };
    resizeGl(state, width, height);
    return state;
  } catch {
    return null;
  }
}

function resizeGl(state: GlState, width: number, height: number) {
  if (state.width === width && state.height === height) {
    return;
  }
  const { gl } = state;
  state.canvas.width = width;
  state.canvas.height = height;
  state.targets.forEach((target) => {
    gl.deleteTexture(target.texture);
    gl.deleteFramebuffer(target.framebuffer);
  });
  state.targets = [0, 1].map(() => {
    const texture = makeTexture(gl, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const framebuffer = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    return { texture, framebuffer };
  });
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  state.width = width;
  state.height = height;
}

function getGl(width: number, height: number) {
  if (glState && glState.gl.isContextLost()) {
    // GPU reset or too many contexts: drop the dead state and retry later (CPU meanwhile).
    glState = null;
    glRetryAt = Date.now() + GL_RETRY_MS;
  }
  if (glState === null && glRetryAt > 0 && Date.now() >= glRetryAt) {
    glState = undefined;
    glRetryAt = 0;
  }
  if (glState === undefined) {
    glState = typeof document === 'undefined' && typeof OffscreenCanvas === 'undefined' ? null : initGl(width, height);
  }
  if (glState) {
    resizeGl(glState, width, height);
  }
  return glState;
}

/** True when the pixel effects run on the GPU here (WebGL2); otherwise they use the CPU. */
export function supportsGlEffects() {
  if (glState === undefined) {
    getGl(4, 4);
  }
  return glState !== null;
}

function lutTexture(state: GlState, effect: EffectInstance) {
  const data = String(effect.params.lutData ?? '');
  const size = numberParam(effect, 'lutSize');
  let texture = state.luts.get(data);
  if (texture) {
    return texture;
  }
  const { gl } = state;
  texture = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_3D, texture);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) {
    gl.texParameteri(gl.TEXTURE_3D, wrap, gl.CLAMP_TO_EDGE);
  }
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, size, size, size, 0, gl.RGB, gl.UNSIGNED_BYTE, base64ToBytes(data));
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  // Keep a few LUTs only: projects rarely use more.
  if (state.luts.size > 8) {
    const [oldKey, oldTexture] = state.luts.entries().next().value as [string, WebGLTexture];
    gl.deleteTexture(oldTexture);
    state.luts.delete(oldKey);
  }
  state.luts.set(data, texture);
  return texture;
}

function setUniforms(state: GlState, program: WebGLProgram, effect: EffectInstance, context: EffectContext) {
  const { gl } = state;
  const location = (name: string) => gl.getUniformLocation(program, name);
  gl.uniform1i(location('u_tex'), 0);
  gl.uniform2f(location('u_size'), context.width, context.height);
  gl.uniform1f(location('u_time'), context.time);
  gl.uniform1f(location('u_unit'), context.unit);
  switch (effect.type) {
    case 'chromaKey':
      gl.uniform3fv(location('u_key'), hexToRgb(colorParam(effect, 'color')));
      gl.uniform1f(location('u_similarity'), numberParam(effect, 'similarity'));
      gl.uniform1f(location('u_smoothness'), numberParam(effect, 'smoothness'));
      gl.uniform1f(location('u_spill'), numberParam(effect, 'spill'));
      break;
    case 'lut':
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_3D, lutTexture(state, effect));
      gl.uniform1i(location('u_lut'), 1);
      gl.uniform1f(location('u_lutSize'), numberParam(effect, 'lutSize'));
      gl.uniform1f(location('u_intensity'), numberParam(effect, 'intensity'));
      gl.activeTexture(gl.TEXTURE0);
      break;
    case 'curves':
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, state.curve);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, buildCurveTable(effect));
      gl.uniform1i(location('u_curve'), 1);
      gl.activeTexture(gl.TEXTURE0);
      break;
    case 'colorWheels': {
      const wheels = wheelUniforms(effect);
      gl.uniform3fv(location('u_lift'), wheels.lift);
      gl.uniform3fv(location('u_gamma'), wheels.gamma);
      gl.uniform3fv(location('u_gain'), wheels.gain);
      break;
    }
    case 'sharpen':
      gl.uniform1f(location('u_amount'), numberParam(effect, 'amount'));
      break;
    case 'grain':
      gl.uniform1f(location('u_amount'), numberParam(effect, 'amount'));
      gl.uniform1f(location('u_grain'), numberParam(effect, 'size'));
      break;
    case 'glitch':
      gl.uniform1f(location('u_amount'), numberParam(effect, 'amount'));
      gl.uniform1f(location('u_split'), numberParam(effect, 'split'));
      break;
    case 'pixelate':
      gl.uniform1f(location('u_block'), numberParam(effect, 'size'));
      break;
    default:
      break;
  }
}

/** Runs the gl effects in order; returns the GL canvas with the result, or null without WebGL2. */
function runGlEffects(source: CanvasImageSource, effects: EffectInstance[], context: EffectContext): AnyCanvas | null {
  const state = getGl(context.width, context.height);
  if (!state) {
    return null;
  }
  const { gl } = state;
  gl.viewport(0, 0, context.width, context.height);
  gl.disable(gl.BLEND);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, state.source);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source as TexImageSource);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);

  let input = state.source;
  effects.forEach((effect, index) => {
    const last = index === effects.length - 1;
    const target = state.targets[index % 2];
    const program = state.programs.get(effect.type)!;
    gl.useProgram(program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, input);
    setUniforms(state, program, effect, context);
    gl.bindFramebuffer(gl.FRAMEBUFFER, last ? null : target.framebuffer);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    input = target.texture;
  });
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return state.canvas;
}

// ----- CPU fallback -----

let cpuCanvas: { canvas: AnyCanvas; ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D } | null = null;

function runCpuEffects(source: CanvasImageSource, effects: EffectInstance[], context: EffectContext): AnyCanvas {
  const { width, height } = context;
  if (!cpuCanvas) {
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
    cpuCanvas = { canvas, ctx };
  }
  const { canvas, ctx } = cpuCanvas;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'copy';
  ctx.drawImage(source, 0, 0, width, height);
  ctx.globalCompositeOperation = 'source-over';
  const image = ctx.getImageData(0, 0, width, height);
  const pixels = { data: image.data, width, height };
  effects.forEach((effect) => applyCpuEffect(pixels, effect, context));
  ctx.putImageData(image, 0, 0);
  return canvas;
}

// ----- Canvas2D stylize -----

const pool2d: AnyCanvas[] = [];

function canvas2d(index: number, width: number, height: number) {
  if (!pool2d[index]) {
    pool2d[index] = createCanvas(width, height);
  }
  const canvas = pool2d[index];
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
  ctx.shadowColor = 'transparent';
  ctx.clearRect(0, 0, width, height);
  return { canvas, ctx };
}

function rgba(hex: string, alpha: number) {
  const [r, g, b] = hexToRgb(hex).map((value) => Math.round(value * 255));
  return `rgba(${r}, ${g}, ${b}, ${Math.min(1, Math.max(0, alpha))})`;
}

function runStyleEffect(source: CanvasImageSource, effect: EffectInstance, context: EffectContext, slot: number) {
  const { width, height, unit } = context;
  const out = canvas2d(slot, width, height);
  const ctx = out.ctx;
  if (effect.type === 'shadow') {
    const angle = (numberParam(effect, 'angle') * Math.PI) / 180;
    const distance = numberParam(effect, 'distance') * unit;
    ctx.shadowColor = rgba(colorParam(effect, 'color'), numberParam(effect, 'opacity'));
    ctx.shadowBlur = numberParam(effect, 'blur') * unit;
    ctx.shadowOffsetX = Math.cos(angle) * distance;
    ctx.shadowOffsetY = Math.sin(angle) * distance;
    ctx.drawImage(source, 0, 0);
  } else if (effect.type === 'glow') {
    ctx.shadowColor = rgba(colorParam(effect, 'color'), numberParam(effect, 'strength'));
    ctx.shadowBlur = numberParam(effect, 'radius') * unit;
    ctx.drawImage(source, 0, 0);
    ctx.drawImage(source, 0, 0);
    ctx.shadowColor = 'transparent';
  } else if (effect.type === 'stroke') {
    // Tinted silhouette drawn around the content, then the content on top.
    const silhouette = canvas2d(3, width, height);
    silhouette.ctx.drawImage(source, 0, 0);
    silhouette.ctx.globalCompositeOperation = 'source-in';
    silhouette.ctx.fillStyle = colorParam(effect, 'color');
    silhouette.ctx.fillRect(0, 0, width, height);
    const radius = numberParam(effect, 'width') * unit;
    const steps = 16;
    for (let index = 0; index < steps; index += 1) {
      const angle = (index / steps) * Math.PI * 2;
      ctx.drawImage(silhouette.canvas, Math.cos(angle) * radius, Math.sin(angle) * radius);
    }
    ctx.drawImage(source, 0, 0);
  }
  return out.canvas;
}

/**
 * Applies the enabled effects of a stack to `source` (frame-sized). Returns the image to draw,
 * which is `source` itself when nothing applies.
 */
export function renderEffects(source: CanvasImageSource, effects: EffectInstance[] | undefined, context: EffectContext): CanvasImageSource {
  const active = activeEffects(effects);
  if (active.length === 0) {
    return source;
  }
  const glEffects = active.filter((effect) => effectDefinition(effect.type).engine === 'gl');
  const styleEffects = active.filter((effect) => effectDefinition(effect.type).engine === '2d');
  let image: CanvasImageSource = source;
  if (glEffects.length > 0) {
    image = runGlEffects(image, glEffects, context) ?? runCpuEffects(image, glEffects, context);
  }
  styleEffects.forEach((effect, index) => {
    image = runStyleEffect(image, effect, context, index % 2);
  });
  return image;
}

export function hasActiveEffects(effects: EffectInstance[] | undefined) {
  return activeEffects(effects).length > 0;
}
