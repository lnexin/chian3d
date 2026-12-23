// Build the isolated relief directly from the selected polygon, including its
// interior rings. The top and underside use a local mask, not a national crop.
export function buildModel(region, drawLines, layers) {
  const span = Math.max(region.dx, region.dy) * 2.02
  const left = region.cx - span / 2,
    top = region.cy - span / 2
  const mask = document.createElement('canvas')
  mask.width = mask.height = 2048
  const ctx = mask.getContext('2d')
  // Use display units for stroke widths, supersample for a sharp boundary.
  const size = 800
  ctx.scale(mask.width / size, mask.height / size)
  const scale = size / span
  const screen = (x, y) => [(x - left) * scale, (y - top) * scale]
  const shape = new Path2D()
  const sides = []
  for (const ring of region.rings) {
    for (let i = 0; i < ring.length; i += 3) {
      const a = ring[i],
        b = ring[i + 1]
      if (i === 0) shape.moveTo(...screen(a, b))
      else shape.lineTo(...screen(a, b))
      const next = (i + 3) % ring.length,
        x = ring[next],
        y = ring[next + 1]
      // Each side segment has its own normal so the cliff follows the border.
      const shade = 0.49 + (0.17 * (x - a + 0.5 * (y - b))) / Math.max(0.01, Math.hypot(x - a, y - b))
      sides.push(
        a,
        b,
        0,
        shade,
        x,
        y,
        0,
        shade,
        a,
        b,
        1,
        shade,
        a,
        b,
        1,
        shade,
        x,
        y,
        0,
        shade,
        x,
        y,
        1,
        shade,
      )
    }
    shape.closePath()
  }
  ctx.fill(shape, 'evenodd')
  ctx.clip(shape, 'evenodd')
  drawLines(ctx, { w: size, h: size, scale, screen, lift: 0, z: 0 }, { ...layers, names: false })
  ctx.lineWidth = 2.5
  ctx.strokeStyle = '#ff756e'
  ctx.stroke(shape)
  return { mask, sides: new Float32Array(sides), left, top, span, dx: region.dx, dy: region.dy }
}
