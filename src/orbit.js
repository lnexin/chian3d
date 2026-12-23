// Project a unit sphere with the map's yaw and pitch. Only pointer samples
// advance the trail: there is no separate animation loop or inertia.
export function drawOrbit(ctx, v, trail, center = null) {
  const r = Math.min(v.w * 0.37, v.h * 0.34)
  const front = new Path2D(),
    back = new Path2D()
  const sin = Math.sin(v.pitch),
    cos = Math.cos(v.pitch)
  const tau = Math.PI * 2
  function ring(longitude, latitude) {
    let prev
    for (let i = 0; i <= 128; i++) {
      const t = (tau * i) / 128
      const lon = (longitude ?? t) + v.angle,
        lat = latitude ?? t
      const x = Math.cos(lon) * Math.cos(lat),
        y = Math.sin(lon) * Math.cos(lat),
        z = Math.sin(lat)
      const point = [r * x, r * (y * cos - z * sin)]
      if (prev) {
        const path = y * sin + z * cos >= 0 ? front : back
        path.moveTo(...prev)
        path.lineTo(...point)
      }
      prev = point
    }
  }
  for (let i = 0; i < 4; i++) ring((i * Math.PI) / 4, null)
  for (const lat of [-Math.PI / 4, 0, Math.PI / 4]) ring(null, lat)

  ctx.save()
  const cx = center?.x ?? v.w / 2
  const cy = center?.y ?? v.h / 2
  ctx.translate(cx, cy)

  // A two-tone translucent shell keeps the trackball readable at steep
  // pitch angles. The lower hemisphere leans violet so it does not disappear
  // against the dark relief when the camera looks down from above.
  const shell = ctx.createRadialGradient(-r * 0.25, -r * 0.3, r * 0.08, 0, 0, r * 1.08)
  shell.addColorStop(0, '#76efff2b')
  shell.addColorStop(0.52, '#167ba51b')
  shell.addColorStop(1, '#522c9f24')
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, tau)
  ctx.fillStyle = shell
  ctx.fill()

  // Colored upper/lower rims remain visible even when latitude lines overlap.
  ctx.beginPath()
  ctx.arc(0, 0, r - 1, Math.PI, tau)
  ctx.strokeStyle = '#6ceaffbc'
  ctx.lineWidth = 2.4
  ctx.shadowBlur = 10
  ctx.shadowColor = '#23d9ff99'
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(0, 0, r - 1, 0, Math.PI)
  ctx.strokeStyle = '#9e70ffad'
  ctx.shadowColor = '#7956ff8c'
  ctx.stroke()
  ctx.shadowBlur = 0

  ctx.lineWidth = 1
  ctx.setLineDash([2, 5])
  ctx.strokeStyle = '#bf8aff45'
  ctx.stroke(back)
  ctx.setLineDash([])
  ctx.strokeStyle = '#9bebff96'
  ctx.stroke(front)

  // The outer teeth make the orbit read like a physical gear instead of a
  // flat circle. Long teeth are phase-locked to yaw and alternate colors by
  // hemisphere so the direction remains legible during fast drags.
  ctx.lineCap = 'round'
  for (let i = 0; i < 72; i++) {
    const a = (i * tau) / 72
    const c = Math.cos(a),
      s = Math.sin(a)
    const len = i % 6 ? 3 : 8
    ctx.beginPath()
    ctx.moveTo(c * (r + 3), s * (r + 3))
    ctx.lineTo(c * (r + 3 + len), s * (r + 3 + len))
    ctx.lineWidth = i % 6 ? 1 : 1.8
    ctx.strokeStyle = s < 0 ? '#6deaffb8' : '#a47bffc0'
    ctx.stroke()
  }

  // Deterministic particles orbit with the current heading. They are drawn
  // only while a trail exists, so this effect has no idle animation cost.
  ctx.shadowBlur = 7
  ctx.shadowColor = '#45e8ffb8'
  for (let i = 0; i < 44; i++) {
    const phase = (i * 2.3999632297) % tau
    const lon = phase + v.angle * 1.25
    const lat = Math.sin(phase * 1.7 + v.pitch * 0.8) * 0.82
    const x = Math.cos(lon) * Math.cos(lat)
    const y = Math.sin(lon) * Math.cos(lat)
    const z = Math.sin(lat)
    const visible = y * sin + z * cos
    const px = r * x
    const py = r * (y * cos - z * sin)
    ctx.beginPath()
    ctx.arc(px, py, i % 7 === 0 ? 2.2 : 1.25, 0, tau)
    ctx.globalAlpha = visible >= 0 ? 0.78 : 0.22
    ctx.fillStyle = py < 0 ? '#72f1ff' : '#b18bff'
    ctx.fill()
  }
  ctx.globalAlpha = 1
  ctx.shadowBlur = 0

  // The sphere's geographic north pole stays marked in red while the user
  // rotates. It is projected with the same pitch as the orbit, so it moves
  // to the near/far rim naturally instead of remaining a screen-space dot.
  const northY = -r * sin
  const northDepth = cos
  ctx.save()
  ctx.globalAlpha = northDepth >= 0 ? 1 : 0.72
  ctx.shadowBlur = 12
  ctx.shadowColor = '#ff334d'
  ctx.beginPath()
  ctx.arc(0, northY, 7, 0, tau)
  ctx.fillStyle = '#ff334d'
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = '#fff4f5'
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(0, northY, 11, 0, tau)
  ctx.lineWidth = 1.2
  ctx.strokeStyle = '#ff6678aa'
  ctx.stroke()
  ctx.font = '700 11px sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = northY < 0 ? 'bottom' : 'top'
  ctx.fillStyle = '#ff9aa5'
  ctx.fillText('N', 0, northY + (northY < 0 ? -10 : 10))
  ctx.restore()

  ctx.beginPath()
  ctx.arc(0, 0, 4, 0, tau)
  ctx.fillStyle = '#072839'
  ctx.fill()
  ctx.strokeStyle = '#eaffff'
  ctx.stroke()

  // Map the entire viewport to the near half of the trackball. A drag
  // outside the rim must still produce a visible, correctly directed trace.
  function project([px, py]) {
    const x = px - cx,
      y = py - cy
    const k = r / Math.hypot(r, x, y)
    return [x * k, y * k]
  }
  let p = project(trail[0])
  for (let i = 1; i < trail.length; i++) {
    const q = project(trail[i])
    ctx.beginPath()
    ctx.moveTo(...p)
    ctx.lineTo(...q)
    ctx.lineWidth = 1 + (3 * i) / trail.length
    ctx.strokeStyle = `rgb(69 236 255 / ${0.2 + (0.8 * i) / trail.length})`
    ctx.shadowBlur = 5
    ctx.shadowColor = '#052639'
    ctx.stroke()
    p = q
  }
  ctx.beginPath()
  ctx.arc(...p, 5, 0, tau)
  ctx.fillStyle = '#33e6ff'
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = '#fff'
  ctx.stroke()
  ctx.restore()
}
