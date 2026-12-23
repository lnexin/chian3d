import { asset } from './assets.js'
import { createDetail } from './detail.js'
// Orthographic height field. The mesh, overlays and labels share the same Lambert grid.
export const width = 4096,
  height = 3456
const rad = Math.PI / 180
const n = Math.sin(36 * rad),
  r0 = (6371 * Math.cos(36 * rad)) / n
export function project(lng, lat) {
  const r = r0 * (Math.tan(63 * rad) / Math.tan((45 + lat / 2) * rad)) ** n
  const angle = n * (lng - 105) * rad
  return [(r * Math.sin(angle) + 2760) / 1.25, (r * Math.cos(angle) - r0 + 2210) / 1.25]
}

const vertex = `#version 300 es
uniform highp sampler2D elevation, fineheight;
uniform highp usampler2D heightIndex;
uniform vec2 viewport, center, origin, orientation, grid;
uniform float scale, pitch, lift, stepSize, baseHeight, thickness;
uniform highp int surface;
layout(location=0) in vec4 side;
out vec2 uv;
out vec2 wall;
void main() {
  vec2 p = grid + vec2(gl_VertexID / 2, gl_InstanceID + gl_VertexID % 2) * stepSize;
  if(surface==2) p=side.xy;
  uv = p / vec2(4096.,3456.);
  float z = textureLod(elevation, uv + vec2(.5/4096.,.5/3456.),0.).r;
  ivec2 cell=ivec2(floor(p/32.));
  if(all(greaterThanEqual(cell,ivec2(0))) && all(lessThan(cell,ivec2(128,108)))) {
    int slot=int(texelFetch(heightIndex,cell,0).r)-1;
    if(slot>=0){
      vec2 samplePos=vec2(slot%16,slot/16)*129.+mod(p,32.)*4.+.5;
      z=textureLod(fineheight,samplePos/vec2(textureSize(fineheight,0)),0.).r;
    }
  }
  float h = (z - baseHeight) * lift;
  if(surface==2) h=mix(h,-thickness,side.z);
  if(surface==3) h=-thickness;
  wall=side.zw;
  vec2 delta = p - center;
  vec2 q = vec2(dot(delta,orientation),dot(delta,vec2(-orientation.y,orientation.x)));
  vec2 screen = origin + scale * vec2(q.x, q.y*cos(pitch) - h*sin(pitch));
  float depth = q.y*sin(pitch) + h*cos(pitch);
  gl_Position = vec4((screen/viewport*2.-1.)*vec2(1,-1), -depth/10000., 1.);
}`
const fragment = `#version 300 es
precision highp float;
precision highp sampler2DArray;
in vec2 uv;
in vec2 wall;
uniform sampler2D relief, geography, routes, page, cutout, material;
uniform sampler2DArray detail;
uniform vec4 layers;
uniform float scale;
uniform highp int surface;
uniform vec3 extent;
out vec4 color;
vec3 localRelief(vec3 base, vec2 tile, int row, float gain){
  float slot=round(texelFetch(page,ivec2(tile)+ivec2(0,row),0).r*255.)-1.;
  if(slot<0.) return base;
  vec3 closeup=texture(detail,vec3((fract(tile)*512.+1.)/514.,slot)).rgb;
  return mix(base,closeup,gain);
}
void main() {
  if(surface==2){
    color=vec4(mix(vec3(.66,.46,.30),vec3(.21,.23,.24),wall.x)*wall.y*1.5,1.);
    return;
  }
  vec2 p=uv*vec2(4096.,3456.);
  vec4 ink=texture(cutout,(p-extent.xy)/extent.z);
  if(surface>0 && ink.a<.5) discard;
  if(surface==3) {color=vec4(.19,.25,.28,1.);return;}
  vec3 masks = texture(geography,uv).rgb;
  vec3 lines = texture(routes,uv).rgb;
  if(surface==0 && (masks.r < .45 || any(lessThan(uv,vec2(0))) || any(greaterThan(uv,vec2(1))))) discard;
  vec3 land = texture(relief,uv,-.6).rgb;
  if(scale>=1.65 && all(greaterThanEqual(uv,vec2(0))) && all(lessThan(uv,vec2(1)))) {
    land=localRelief(land,p/128.,0,smoothstep(1.65,3.2,scale));
    if(scale>5.)land=localRelief(land,p/32.,27,smoothstep(5.,9.,scale));
  }
  if(scale>4.){
    float grain=texture(material,p/24.).r-.5;
    grain+=.6*(texture(material,mat2(.8,.6,-.6,.8)*p/9.).r-.5);
    land*=1.+grain*.36*smoothstep(4.,13.,scale);
  }
  if(surface==1){color=vec4(max(land*(1.-max(ink.r,max(ink.g,ink.b))),ink.rgb),1.);return;}
  float gain = 1. + 1.3 * (1. - smoothstep(.15, .86, scale));
  masks.gb = min(masks.gb*gain, vec2(1.));
  lines = min(lines*gain, vec3(1.));
  land = mix(land,vec3(1.,.98,.89),masks.g*.82*layers.x);
  land = mix(land,vec3(.18,.77,1.),masks.b*layers.y);
  land = mix(land,vec3(1.,.65,.16),lines.g*layers.w);
  land = mix(land,vec3(.94,.31,.36),lines.r*layers.z);
  land = mix(land,vec3(.86,.98,1.),lines.b*.94*min(1.,.6/scale));
  color = vec4(land,1.);
}`

// Subdivide only the potentially visible footprint. At close range the grid
// samples the interpolated DEM more densely than its native spacing.
function footprint(v) {
  if (v.model) return [v.model.left, v.model.top, v.model.span, v.model.span]
  const x = Math.max(v.ox, v.w - v.ox) / v.scale
  const y = Math.min(5500, (Math.max(v.oy, v.h - v.oy) / v.scale + v.lift) / Math.cos(v.pitch))
  const dx = Math.abs(v.c) * x + Math.abs(v.s) * y,
    dy = Math.abs(v.s) * x + Math.abs(v.c) * y
  const left = Math.max(0, Math.floor(v.x - dx)),
    top = Math.max(0, Math.floor(v.y - dy))
  return [
    left,
    top,
    Math.max(0, Math.min(width, v.x + dx) - left),
    Math.max(0, Math.min(height, v.y + dy) - top),
  ]
}

function gpuRenderer(gl, images, ids, redraw) {
  const program = gl.createProgram()
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ]) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader))
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program))
  gl.useProgram(program)
  const uniform = (name) => gl.getUniformLocation(program, name)
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)
  for (const [index, name] of ['elevation', 'relief', 'geography', 'routes', 'material'].entries()) {
    const image = images[name]
    const unit = name === 'material' ? 7 : index
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    if (name === 'material') {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT)
    }
    if (name === 'elevation')
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, width, height, 0, gl.RED, gl.UNSIGNED_BYTE, image)
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.uniform1i(uniform(name), unit)
  }
  gl.activeTexture(gl.TEXTURE8)
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.R8,
    images.fineWidth,
    images.fineheight.length / images.fineWidth,
    0,
    gl.RED,
    gl.UNSIGNED_BYTE,
    images.fineheight,
  )
  gl.uniform1i(uniform('fineheight'), 8)
  gl.activeTexture(gl.TEXTURE9)
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.R16UI,
    128,
    108,
    0,
    gl.RED_INTEGER,
    gl.UNSIGNED_SHORT,
    images.heightIndex,
  )
  gl.uniform1i(uniform('heightIndex'), 9)
  const details = createDetail(ids, gl, program, redraw)
  gl.activeTexture(gl.TEXTURE6)
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
  gl.uniform1i(uniform('cutout'), 6)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0)
  gl.enable(gl.DEPTH_TEST)
  let lastModel
  return (v, layers) => {
    gl.viewport(0, 0, gl.canvas.width, gl.canvas.height)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.uniform2f(uniform('viewport'), v.w, v.h)
    gl.uniform2f(uniform('center'), v.x, v.y)
    gl.uniform2f(uniform('origin'), v.ox, v.oy)
    gl.uniform2f(uniform('orientation'), v.c, -v.s)
    gl.uniform1f(uniform('scale'), v.scale)
    gl.uniform1f(uniform('pitch'), v.pitch)
    gl.uniform1f(uniform('lift'), v.lift)
    const loading = details(v)
    gl.uniform4f(
      uniform('layers'),
      +(layers.provinceBorders && !v.level),
      +(!v.level && layers.water),
      +(!v.level && layers.rail),
      +(!v.level && layers.road),
    )
    const [left, top, w, h] = footprint(v)
    const model = v.model
    const step = model
      ? model.span / 512
      : Math.max(0.25, 2 ** Math.ceil(Math.log2(Math.max(Math.sqrt((w * h) / 730000), 1 / v.scale))))
    gl.uniform2f(
      uniform('grid'),
      model ? left : Math.floor(left / step) * step,
      model ? top : Math.floor(top / step) * step,
    )
    gl.uniform1f(uniform('baseHeight'), v.z)
    gl.uniform1f(uniform('stepSize'), step)
    gl.uniform3f(uniform('extent'), left, top, model ? model.span : 1)
    gl.uniform1f(uniform('thickness'), model ? model.span * 0.065 + v.z * v.lift : 0)
    if (model && model !== lastModel) {
      gl.activeTexture(gl.TEXTURE6)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, model.mask)
      gl.bufferData(gl.ARRAY_BUFFER, model.sides, gl.STATIC_DRAW)
    }
    lastModel = model
    gl.uniform1i(uniform('surface'), model ? 1 : 0)
    gl.drawArraysInstanced(
      gl.TRIANGLE_STRIP,
      0,
      (Math.ceil(w / step) + (model ? 1 : 2)) * 2,
      Math.ceil(h / step) + (model ? 0 : 1),
    )
    if (model) {
      gl.uniform1i(uniform('surface'), 2)
      gl.enableVertexAttribArray(0)
      gl.drawArrays(gl.TRIANGLES, 0, model.sides.length / 4)
      gl.disableVertexAttribArray(0)
      gl.uniform1i(uniform('surface'), 3)
      gl.uniform1f(uniform('stepSize'), model.span)
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 1)
    }
    return loading
  }
}

function pixels(image) {
  const canvas = document.createElement('canvas')
  canvas.width = image.width
  canvas.height = image.height
  const ctx = canvas.getContext('2d')
  ctx.drawImage(image, 0, 0)
  return ctx.getImageData(0, 0, image.width, image.height).data
}

// Without WebGL, composite the same masks once per layer change for a flat map.
function flatRenderer(canvas, images, ids, redraw) {
  const details = createDetail(ids, null, null, redraw)
  const ctx = canvas.getContext('2d')
  const base = document.createElement('canvas')
  base.width = width
  base.height = height
  const b = base.getContext('2d')
  const g = pixels(images.geography),
    r = pixels(images.routes)
  let previous
  return (v, layers) => {
    if (v.level) layers = {}
    const key = JSON.stringify([layers.provinceBorders && v.level === 0, layers.water, layers.rail, layers.road])
    if (previous !== key) {
      b.drawImage(images.relief, 0, 0)
      const img = b.getImageData(0, 0, width, height)
      const data = img.data
      for (let i = 0; i < data.length; i += 4) {
        data[i + 3] = g[i]
        if (!g[i]) continue
        let color
        if (r[i + 2]) color = 0xdffaff
        else if (layers.rail && r[i]) color = 0xf25159
        else if (layers.road && r[i + 1]) color = 0xffa52c
        else if (layers.water && g[i + 2]) color = 0x36caff
        else if (v.level === 0 && layers.provinceBorders && g[i + 1]) color = 0xedebd8
        else continue
        data[i] = color >> 16
        data[i + 1] = (color >> 8) & 255
        data[i + 2] = color & 255
      }
      b.putImageData(img, 0, 0)
      previous = key
    }
    ctx.resetTransform()
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.scale(v.dpr, v.dpr)
    ctx.translate(v.ox, v.oy)
    ctx.scale(v.scale, v.scale)
    ctx.rotate(v.angle)
    ctx.translate(-v.x, -v.y)
    ctx.drawImage(base, 0, 0)
    ctx.globalCompositeOperation = 'source-atop'
    const loading = details(v, ctx)
    ctx.globalCompositeOperation = 'source-over'
    return loading
  }
}

export async function createTerrain(canvas, redraw) {
  const index = Promise.all(
    ['index', 'fine'].map((name) => fetch(asset(`/data/detail/${name}.json`)).then((r) => r.json())),
  )
  const images = {}
  await Promise.all(
    ['relief.webp', 'geography.png', 'routes.png', 'height.png', 'fineheight.png', 'surface.png'].map(
      async (file) => {
        const image = new Image()
        image.src = asset(`/data/${file}`)
        await image.decode()
        images[file === 'surface.png' ? 'material' : file.split('.')[0]] = image
      },
    ),
  )
  const ids = await index
  function redChannel(image) {
    const rgba = pixels(image)
    const values = new Uint8Array(image.width * image.height)
    for (let i = 0; i < values.length; i++) values[i] = rgba[i * 4]
    return values
  }
  images.elevation = redChannel(images.height)
  delete images.height
  images.fineWidth = images.fineheight.width
  images.fineheight = redChannel(images.fineheight)
  images.heightIndex = new Uint16Array(128 * 108)
  ids[1].forEach((key, i) => {
    images.heightIndex[key] = i + 1
  })
  // The same bilinear interpolation as the vertex shader keeps the selection,
  // labels and linework attached to the finer surface.
  function heightAt(x, y) {
    if (x < 0 || y < 0 || x >= width - 1 || y >= height - 1) return 0
    const slot = images.heightIndex[Math.floor(y / 32) * 128 + Math.floor(x / 32)] - 1
    let data = images.elevation,
      stride = width
    if (slot >= 0) {
      data = images.fineheight
      stride = images.fineWidth
      x = (slot % 16) * 129 + (x % 32) * 4
      y = Math.floor(slot / 16) * 129 + (y % 32) * 4
    }
    const i = Math.floor(x),
      j = Math.floor(y),
      k = j * stride + i
    const u = x - i,
      v = y - j
    return (
      ((data[k] * (1 - u) + data[k + 1] * u) * (1 - v) +
        (data[k + stride] * (1 - u) + data[k + stride + 1] * u) * v) /
      255
    )
  }
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: true })
  const draw = gl ? gpuRenderer(gl, images, ids, redraw) : flatRenderer(canvas, images, ids, redraw)
  return { draw, heightAt, routeImage: images.routes, supported: !!gl }
}
