import { asset } from './assets.js'
// Local high-resolution hillshade. Keep only the nearest visible tiles in memory;
// an in-flight tile must never overwrite a slot assigned to a newer view.
export function createDetail(ids, gl, program, redraw) {
  const slots = new Map()
  const pending = new Set()
  const failed = new Set()
  const capacity = 48
  // Both levels share the same bounded GPU cache. Rows 0–26 index the
  // national layer, rows 27–134 the optional high-detail patches.
  const lookup = new Uint8Array(128 * 135)
  const available = ids.flatMap((level, fine) =>
    level.map((key) => {
      const columns = fine ? 128 : 32
      const x = key % columns,
        y = Math.floor(key / columns)
      return { id: (y + fine * 27) * 128 + x, x, y, fine, span: fine ? 32 : 128 }
    }),
  )
  let tiles, table
  function texture(unit, type, name) {
    const tex = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(type, tex)
    gl.texParameteri(type, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(type, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(type, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.uniform1i(gl.getUniformLocation(program, name), unit)
    return tex
  }
  if (gl) {
    tiles = texture(4, gl.TEXTURE_2D_ARRAY, 'detail')
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, 514, 514, capacity)
    table = texture(5, gl.TEXTURE_2D, 'page')
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 128, 135, 0, gl.RED, gl.UNSIGNED_BYTE, lookup)
  }
  let wanted = new Set()
  async function load({ id, x, y, fine }) {
    pending.add(id)
    const img = new Image()
    img.src = asset(`/data/detail/${fine ? 'fine-' : ''}${x}-${y}.webp`)
    try {
      await img.decode()
      if (!wanted.has(id)) return
      let slot = slots.size
      if (slot === capacity) {
        const old = [...slots.keys()].find((key) => !wanted.has(key))
        slot = slots.get(old).slot
        lookup[old] = 0
        slots.delete(old)
      }
      slots.set(id, { slot, x, y, img: gl ? null : img })
      if (gl) {
        lookup[id] = slot + 1
        gl.activeTexture(gl.TEXTURE4)
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, tiles)
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, slot, 514, 514, 1, gl.RGBA, gl.UNSIGNED_BYTE, img)
        gl.activeTexture(gl.TEXTURE5)
        gl.bindTexture(gl.TEXTURE_2D, table)
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 128, 135, gl.RED, gl.UNSIGNED_BYTE, lookup)
      }
    } catch {
      failed.add(id) // retain the bundled overview in this cell
    } finally {
      pending.delete(id)
      redraw()
    }
  }
  return (v, ctx) => {
    if (v.scale < 1.65) {
      wanted.clear()
      return false
    }
    const visible = []
    for (const tile of available) {
      if (tile.fine && v.scale < 5) continue
      const half = tile.span / 2
      const x = tile.x * tile.span + half,
        y = tile.y * tile.span + half
      if (v.model && (Math.abs(x - v.x) > v.model.dx + half || Math.abs(y - v.y) > v.model.dy + half))
        continue
      const [a, b] = v.screen(x, y, v.z)
      const margin = v.scale * (half * Math.SQRT2 + v.lift * Math.abs(Math.sin(v.pitch)))
      if (a < -margin || a > v.w + margin || b < -margin || b > v.h + margin) continue
      visible.push({ ...tile, d: Math.hypot(x - v.x, y - v.y) - half })
    }
    const list = visible
      .sort((a, b) => a.d - b.d)
      .slice(0, capacity)
      .sort((a, b) => a.fine - b.fine)
    wanted = new Set(list.map((t) => t.id))
    for (const tile of list) {
      const cached = slots.get(tile.id)
      if (cached && ctx) {
        const { x, y, span } = tile
        ctx.drawImage(cached.img, 1, 1, 512, 512, x * span, y * span, span, span)
      }
      if (!cached && !failed.has(tile.id) && !pending.has(tile.id) && pending.size < 6) load(tile)
    }
    return pending.size > 0
  }
}
