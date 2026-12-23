import { asset } from './assets.js'
import { pointInRegion } from './regions.js'
// Keep stroke widths in display pixels rather than stretching the overview mask.
export async function createLines(heightAt, routeImage) {
  const [index, buffer] = await Promise.all([
    fetch(asset('/data/lines.json')).then((r) => r.json()),
    fetch(asset('/data/lines.bin')).then((r) => r.arrayBuffer()),
  ])
  if (!routeImage)
    routeImage = await new Promise((resolve, reject) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = reject
      image.src = asset('/data/routes.png')
    })
  const coords = new Uint16Array(buffer)
  const items = index.map(([kind, rank, name, start, end]) => {
    const points = []
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity
    for (let i = start; i < end; i += 2) {
      const x = coords[i] / 12,
        y = coords[i + 1] / 12
      points.push([x, y, heightAt(x, y)])
      x0 = Math.min(x0, x)
      y0 = Math.min(y0, y)
      x1 = Math.max(x1, x)
      y1 = Math.max(y1, y)
    }
    return {
      kind,
      rank,
      name,
      points,
      x: (x0 + x1) / 2,
      y: (y0 + y1) / 2,
      dx: (x1 - x0) / 2,
      dy: (y1 - y0) / 2,
      left: x0,
      top: y0,
      right: x1,
      bottom: y1,
    }
  })
  let rasterKey = null
  let raster = null
  function rasterLayer(focus, layers) {
    const key = [
      focus,
      +layers.water,
      +layers.rail,
      +layers.road,
    ]
    if (raster && rasterKey.every((value, index) => value === key[index])) return raster
    rasterKey = key
    const left = Math.max(0, Math.floor(focus.cx - focus.dx - 6))
    const top = Math.max(0, Math.floor(focus.cy - focus.dy - 6))
    const right = Math.min(4096, Math.ceil(focus.cx + focus.dx + 6))
    const bottom = Math.min(3456, Math.ceil(focus.cy + focus.dy + 6))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, right - left)
    canvas.height = Math.max(1, bottom - top)
    const mask = canvas.getContext('2d')
    mask.drawImage(routeImage, left, top, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height)
    const image = mask.getImageData(0, 0, canvas.width, canvas.height)
    for (let i = 0; i < image.data.length; i += 4) {
      const r = image.data[i],
        g = image.data[i + 1],
        b = image.data[i + 2]
      let color = [0, 0, 0, 0]
      if (layers.rail && r) color = [255, 107, 119, r]
      else if (layers.road && g) color = [255, 192, 84, g]
      else if (layers.water && b) color = [64, 196, 250, b]
      image.data[i] = color[0]
      image.data[i + 1] = color[1]
      image.data[i + 2] = color[2]
      image.data[i + 3] = color[3]
    }
    mask.putImageData(image, 0, 0)
    raster = { canvas, left, top }
    return raster
  }
  function clipRegion(ctx, v, focus) {
    const clip = new Path2D()
    for (const ring of focus.rings) {
      for (let i = 0; i < ring.length; i += 3) {
        const [x, y] = v.screen(ring[i], ring[i + 1], ring[i + 2])
        if (i === 0) clip.moveTo(x, y)
        else clip.lineTo(x, y)
      }
      clip.closePath()
    }
    ctx.clip(clip, 'evenodd')
  }
  return function draw(ctx, v, layers) {
    const names = []
    const paths = {
      lake: new Path2D(),
      river: new Path2D(),
      major: new Path2D(),
      road: new Path2D(),
      rail: new Path2D(),
    }
    const focus = v.region
    if (focus) {
      ctx.save()
      clipRegion(ctx, v, focus)
      const local = rasterLayer(focus, layers)
      if (layers.water || layers.rail || layers.road) {
        ctx.save()
        ctx.translate(v.ox, v.oy)
        ctx.scale(v.scale, v.scale)
        ctx.rotate(v.angle)
        ctx.translate(-v.x, -v.y)
        ctx.globalAlpha = 0.82
        ctx.drawImage(local.canvas, local.left, local.top)
        ctx.restore()
      }
    }
    for (const line of items) {
      const { kind, points, name, rank } = line
      if (
        focus &&
        (line.right < focus.cx - focus.dx ||
          line.left > focus.cx + focus.dx ||
          line.bottom < focus.cy - focus.dy ||
          line.top > focus.cy + focus.dy)
      )
        continue
      const enabled = layers[kind === 'lake' || kind === 'river' ? 'water' : kind]
      if (!enabled && !(kind === 'river' && layers.names)) continue
      const [cx, cy] = v.screen(line.x, line.y, v.z)
      const margin = (line.dx + line.dy + v.lift) * v.scale
      if (cx + margin < 0 || cy + margin < 0 || cx - margin > v.w || cy - margin > v.h) continue
      const path = paths[kind === 'river' && rank <= 3 ? 'major' : kind]
      let px,
        py,
        distance = 0
      for (const point of points) {
        const [x, y] = v.screen(...point)
        if (px === undefined) path.moveTo(x, y)
        else {
          path.lineTo(x, y)
          if (
            kind === 'river' &&
            name &&
            (!focus || pointInRegion(focus, point[0], point[1])) &&
            name !== '水库' &&
            layers.names &&
            x > 32 &&
            x < v.w - 32 &&
            y > 80 &&
            y < v.h - 72
          ) {
            distance += Math.hypot(x - px, y - py)
            if (distance > 64) {
              names.push({ name, x, y: y - 10, angle: Math.atan2(y - py, x - px), rank })
              distance = -115
            }
          }
        }
        px = x
        py = y
      }
      if (kind === 'lake') path.closePath()
    }
    ctx.lineJoin = ctx.lineCap = 'round'
    function stroke(kind, color, width) {
      ctx.lineWidth = width + 1.4
      ctx.strokeStyle = '#09223370'
      ctx.stroke(paths[kind])
      ctx.lineWidth = width
      ctx.strokeStyle = color
      ctx.stroke(paths[kind])
    }
    if (layers.water) {
      ctx.fillStyle = '#2faedf'
      ctx.fill(paths.lake, 'evenodd')
      stroke('river', '#51cbff', 1.55)
      stroke('major', '#40c4fa', 2.7)
    }
    if (layers.road) stroke('road', '#ffc054', 1.9)
    if (layers.rail) stroke('rail', '#ff6b77', 1.7)
    if (focus) ctx.restore()
    return names.sort((a, b) => a.rank - b.rank)
  }
}
