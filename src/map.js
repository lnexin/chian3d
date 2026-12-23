import { drawOrbit } from './orbit.js'
import { asset } from './assets.js'
import { buildModel } from './model.js'
import { drawNames } from './names.js'
import { createLines } from './lines.js'
import { createRegions, pointInRegion } from './regions.js'
import { createTerrain, project } from './terrain.js'

const $ = (id) => document.getElementById(id)
const clamp = (x, a, b) => Math.min(b, Math.max(a, x))
const rad = Math.PI / 180
const initial = { x: 2040, y: 1720, angle: 0, pitch: 32 * rad, zoom: 1, z: 0 }
const priority =
  '北京 上海 广州 成都 乌鲁木齐 拉萨 哈尔滨 西安 武汉 昆明 兰州 沈阳 重庆 台北 海口 呼和浩特 郑州 长沙 南京 南宁 福州 济南 杭州 西宁 贵阳 南昌 银川 太原 长春 香港 天津 合肥 石家庄 澳门'.split(
    ' ',
  )

function grid(ctx, v) {
  ctx.beginPath()
  for (let x = 5; x <= 205; x += 10) {
    for (let y = -15; y <= 80; y += 2) ctx[y === -15 ? 'moveTo' : 'lineTo'](...v.screen(...project(x, y)))
  }
  for (let y = -10; y <= 80; y += 10) {
    for (let x = 5; x <= 205; x += 2) ctx[x === 5 ? 'moveTo' : 'lineTo'](...v.screen(...project(x, y)))
  }
  ctx.strokeStyle = '#9ac5ee14'
  ctx.lineWidth = 0.8
  ctx.stroke()
  ctx.fillStyle = '#b3d9ff39'
  for (let x = 5; x <= 205; x += 10)
    for (let y = -10; y <= 80; y += 10) {
      const [px, py] = v.screen(...project(x, y))
      ctx.fillRect(px - 2.5, py - 0.5, 5, 1)
      ctx.fillRect(px - 0.5, py - 2.5, 1, 5)
    }
}

function backdrop(ctx, v, coasts) {
  grid(ctx, v)
  const path = new Path2D()
  for (const coast of coasts) {
    for (let i = 0; i < coast.length; i += 3) {
      const [x, y] = v.screen(coast[i], coast[i + 1], coast[i + 2])
      if (i === 0) path.moveTo(x, y)
      else path.lineTo(x, y)
    }
    path.closePath()
  }
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.shadowColor = '#030c16'
  ctx.shadowBlur = 20 * v.dpr
  ctx.shadowOffsetY = 12 * v.dpr
  ctx.fillStyle = '#274659'
  const depth = Math.round(15 * Math.sin(v.pitch) * Math.min(2, v.zoom))
  const side = Math.sign(depth)
  ctx.translate(0, depth)
  ctx.fill(path)
  ctx.shadowColor = 'transparent'
  ctx.lineWidth = 1.5
  for (let i = Math.abs(depth); i > 0; i--) {
    ctx.strokeStyle = `hsl(201 36% ${23 + 13 * (1 - i / Math.abs(depth))}%)`
    ctx.stroke(path)
    ctx.translate(0, -side)
  }
  ctx.fillStyle = '#456171'
  ctx.fill(path)
  ctx.strokeStyle = '#bde7f5'
  ctx.lineWidth = 1.4
  ctx.stroke(path)
  ctx.restore()
}

function annotate(ctx, v, places, regions, layers, districts, waterNames) {
  const boxes = []
  const small = v.w < 760 && v.zoom < 2
  const size = small ? 10 : v.w < 1200 ? 12 : 13
  const available = (x, y, w, h) => !boxes.some((b) => x < b[2] && y < b[3] && x + w > b[0] && y + h > b[1])
  function text(str, x, y, fill, font) {
    ctx.font = font
    ctx.shadowColor = '#0a1924'
    ctx.shadowBlur = 4
    ctx.strokeStyle = 'rgba(14,27,33,.55)'
    ctx.lineWidth = 2.5
    ctx.strokeText(str, x, y)
    ctx.fillStyle = fill
    ctx.fillText(str, x, y)
    ctx.shadowBlur = 0
  }
  function withinFocus(item) {
    return !v.region || item === v.region || pointInRegion(v.region, item.x, item.y)
  }
  function labelRegion(region, fill, font, marker = false, offsetY = 0, force = false) {
    if (!region || !withinFocus(region)) return false
    const [x, y] = v.screen(region.x, region.y, region.h)
    if (x < 0 || y < 70 || x > v.w || y > v.h - 60) return false
    const fs = Number(font.match(/(\d+(?:\.\d+)?)px/)?.[1] || size)
    const width = fs * region.name.length + 8
    const height = fs + 7
    const tx = x - width / 2
    const ty = y + offsetY
    if (!available(tx - 4, ty - height / 2, width + 8, height + (marker ? 10 : 0)) && !force) return false
    boxes.push([tx - 4, ty - height / 2, tx + width + 4, ty + height / 2 + (marker ? 10 : 0)])
    if (marker) {
      ctx.beginPath()
      ctx.arc(x, y, fs >= 13 ? 4 : 3, 0, 2 * Math.PI)
      ctx.fillStyle = fill
      ctx.strokeStyle = '#e8fbff'
      ctx.lineWidth = 1.3
      ctx.fill()
      ctx.stroke()
    }
    ctx.textAlign = 'left'
    text(region.name, tx, ty + 1, fill, font)
    return true
  }
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  if (layers.names) drawNames(ctx, v, waterNames, boxes, text, available, size)

  const labelProvince = (region, marker = false, force = false) =>
    layers.provinceNames && labelRegion(region, '#d8f2ff', `600 ${small ? 10 : 11}px sans-serif`, marker, 14, force)
  const labelCity = (region, marker = false) =>
    layers.cityNames && labelRegion(region, '#effaff', '600 12px sans-serif', marker)
  const labelCounty = (region) => layers.countyNames && labelRegion(region, '#e9f8ff', '500 11px sans-serif')

  if (v.model && v.region) {
    if (v.region.level === 0) {
      if (layers.provinceNames) labelRegion(v.region, '#fff4c2', `700 ${size + 1}px sans-serif`, true, -14)
      for (const region of regions.groups[1]) if (withinFocus(region)) labelCity(region, true)
      for (const region of regions.groups[2]) if (withinFocus(region)) labelCounty(region)
    } else if (v.region.level === 1) {
      if (layers.cityNames) labelRegion(v.region, '#fff4c2', `700 ${size + 1}px sans-serif`, true, -14)
      for (const region of regions.groups[2]) if (withinFocus(region)) labelCounty(region)
    } else if (layers.countyNames) labelRegion(v.region, '#fff4c2', `700 ${size + 1}px sans-serif`, true, -14)
  } else if (!v.focusProvince && !v.focusCity) {
    // Capitals remain separate POI labels. Administrative province names use
    // their own switch and are never coupled to the city marker layer.
    for (const p of places) {
      if (!layers.city || !p.capital || (v.region && !pointInRegion(v.region, p.x, p.y))) continue
      const [x, y] = v.screen(p.x, p.y, p.h)
      if (x < 0 || y < 76 || x > v.w || y > v.h - 65) continue
      const fs = size + (p.rank === 0 ? 2 : 0)
      const w = fs * p.name.length + 8
      if (!available(x + 3, y - fs / 2 - 4, w + 16, fs + 8)) continue
      boxes.push([x - 5, y - fs / 2 - 4, x + w + 16, y + fs / 2 + 4])
      ctx.beginPath()
      ctx.arc(x, y, p.rank === 0 ? 5 : 3.4, 0, 2 * Math.PI)
      ctx.fillStyle = p.rank === 0 ? '#f45649' : '#fafdff'
      ctx.strokeStyle = p.rank === 0 ? 'white' : '#284050'
      ctx.lineWidth = 1.5
      ctx.fill()
      ctx.stroke()
      text(p.name, x + 10, y + 1, 'white', `600 ${fs}px sans-serif`)
    }
    for (const region of regions.groups[0]) labelProvince(region, false, true)
  } else if (v.focusCity) {
    if (layers.cityNames) labelRegion(v.focusCity, '#fff4c2', `700 ${size + 1}px sans-serif`, true, -14)
    for (const region of regions.groups[2]) if (region.parent === v.focusCity) labelCounty(region)
  } else {
    if (layers.provinceNames) labelRegion(v.focusProvince, '#fff4c2', `700 ${size + 1}px sans-serif`, true, -14)
    for (const region of regions.groups[1]) if (region.parent === v.focusProvince) labelCity(region, true)
    for (const region of regions.groups[2]) if (region.parent === v.focusProvince) labelCounty(region)
  }

  if (v.region && !v.focusCity && v.region.level > 0) {
    if (v.region.level === 1 && layers.cityNames) labelRegion(v.region, '#fff4c2', `700 ${size}px sans-serif`, true, -14)
    if (v.region.level === 2 && layers.countyNames) labelRegion(v.region, '#fff4c2', `700 ${size}px sans-serif`, true, -14)
  }
}

export async function createMap(layers) {
  const [terrain, atlas] = await Promise.all([
    createTerrain($('terrain'), update),
    fetch(asset('/data/atlas.json')).then((r) => r.json()),
  ])
  const { heightAt } = terrain
  const [regions, lines] = await Promise.all([createRegions(heightAt), createLines(heightAt, terrain.routeImage)])
  const start = { ...initial, pitch: terrain.supported ? initial.pitch : 0 }
  const places = atlas.places
    .map(([name, lng, lat], i) => {
      const [x, y] = project(lng, lat)
      return {
        name,
        x,
        y,
        h: heightAt(x, y),
        capital: i < 34,
        rank: i < 34 ? priority.indexOf(name) : i,
      }
    })
    .sort((a, b) => a.rank - b.rank)
  const coasts = atlas.coasts.map((path) => {
    const points = []
    for (let i = 0; i < path.length; i += 2)
      points.push(path[i], path[i + 1], heightAt(path[i], path[i + 1]))
    return points
  })
  const v = { ...start, heightAt, exaggeration: 3, overview: true }
  const ocean = $('ocean').getContext('2d'),
    labels = $('labels').getContext('2d')
  const map = $('map')
  const maxZoom = 60
  let frame = 0
  let saved = null
  let background = null
  let tap = null,
    lastTap = null
  // Keep the full country in view when flattening the overview. At city and
  // county zooms, changing pitch must not change the horizontal scale.
  function scale() {
    if (v.model) return v.fit * v.zoom
    const flatFit = Math.min(v.fit, v.heightFit / Math.cos(v.pitch))
    return (v.fit + (flatFit - v.fit) * clamp(2 - v.zoom, 0, 1)) * v.zoom
  }
  let coverageKey = ''
  const coverageCache = new Map()
  function screenFraction(region) {
    const key = [v.x, v.y, v.z, v.scale, v.angle, v.pitch, v.w, v.h].join('|')
    if (coverageKey !== key) {
      // The cache key is intentionally local to the current region. The
      // geometry is cheap, but this keeps 3,200 county checks out of every
      // pointer-move frame when the user is orbiting the map.
      coverageCache.clear()
      coverageKey = key
    }
    if (coverageCache.has(region)) return coverageCache.get(region)
    const [cx, cy] = v.screen(region.cx, region.cy, region.h)
    const w = v.scale * (region.dx * Math.abs(v.c) + region.dy * Math.abs(v.s))
    const h = v.scale * (region.dy * Math.abs(v.c) + region.dx * Math.abs(v.s)) * Math.abs(Math.cos(v.pitch))
    const left = Math.max(0, cx - w)
    const right = Math.min(v.w, cx + w)
    const top = Math.max(0, cy - h)
    const bottom = Math.min(v.h, cy + h)
    const fraction = (Math.max(0, right - left) * Math.max(0, bottom - top)) / (v.w * v.h)
    coverageCache.set(region, fraction)
    return fraction
  }
  function ancestor(region, level) {
    for (let item = region; item; item = item.parent) if (item.level === level) return item
    return null
  }
  function largest(regions) {
    let winner = null
    let fraction = 0
    for (const region of regions) {
      const value = screenFraction(region)
      if (value > fraction) {
        winner = region
        fraction = value
      }
    }
    return { region: winner, fraction }
  }
  function centeredOrLargest(regions) {
    const centered = regions.find((region) => pointInRegion(region, v.x, v.y))
    return centered ? { region: centered, fraction: screenFraction(centered) } : largest(regions)
  }
  function updateFocus() {
    v.focusProvince = null
    v.focusCity = null
    v.focusCounty = null
    if (v.overview && !v.model) return { province: 0, city: 0, county: 0 }

    const selectedProvince = ancestor(v.region, 0)
    const selectedCity = ancestor(v.region, 1)
    const provincePick = selectedProvince ? { region: selectedProvince, fraction: screenFraction(selectedProvince) } : centeredOrLargest(regions.groups[0])
    const provinceQualified =
      v.model ||
      provincePick.fraction >= 0.5 ||
      v.zoom >= 7 ||
      (selectedProvince && v.zoom >= 2.2)
    if (!provincePick.region || !provinceQualified) return { province: provincePick.fraction, city: 0, county: 0 }
    v.focusProvince = provincePick.region

    const cityCandidates = regions.groups[1].filter((region) => region.parent === v.focusProvince)
    const cityPick = selectedCity && selectedCity.parent === v.focusProvince ? { region: selectedCity, fraction: screenFraction(selectedCity) } : centeredOrLargest(cityCandidates)
    const cityQualified = v.model || cityPick.fraction >= 0.5 || v.zoom >= 10 || (selectedCity && v.zoom >= 5)
    if (cityPick.region && cityQualified) v.focusCity = cityPick.region

    // Beijing, Shanghai, Chongqing and Tianjin have no prefecture-level
    // children in this dataset. Their direct county children are the final
    // visible level and should be treated as the city-level focus branch.
    if (!v.focusCity && !cityCandidates.length && (v.model || v.zoom >= 7 || selectedProvince)) v.focusCounty = v.focusProvince
    return {
      province: provincePick.fraction,
      city: cityPick.fraction,
      county: v.focusCity ? Math.max(...regions.groups[2].filter((region) => region.parent === v.focusCity).map(screenFraction), 0) : 0,
    }
  }
  function reliefHeight() {
    // Keep the slider's 10× value visually honest. The previous soft curve
    // capped the effective relief at about 6.85×, which made the highest
    // setting look almost unchanged on a national view.
    const visual = clamp(v.exaggeration, 0, 10)
    // 8160 m in the 1.25 km Lambert grid is 6.528 units. Exaggerate the
    // overview only, tapering to physical scale as the user approaches.
    return v.model
      ? Math.min(v.model.span * 0.15, 7 + v.model.span * 0.028) * visual
      : visual *
          (6.528 + 53 / Math.pow(Math.max(1, v.zoom), 1.45)) *
          clamp(Math.cos(v.pitch) / 0.67, 0.55, 1)
  }
  // Invert the tilted view at ground height. A few height samples compensate
  // for relief so a peak remains under the pointer during a zoom or orbit.
  function offset(x, y, h) {
    const pixels = scale(),
      c = Math.cos(v.angle),
      s = Math.sin(v.angle)
    const dx = (x - v.ox) / pixels
    const dy =
      ((y - v.oy) / pixels + (h - v.z) * reliefHeight() * Math.sin(v.pitch)) /
      Math.max(0.15, Math.cos(v.pitch))
    return [dx * c + dy * s, dy * c - dx * s]
  }
  function anchor(x, y) {
    if (v.model || Math.cos(v.pitch) < 0.15) return null
    let h = v.z
    for (let i = 0; i < 4; i++) {
      const [dx, dy] = offset(x, y, h)
      h = heightAt(v.x + dx, v.y + dy)
    }
    const [dx, dy] = offset(x, y, h)
    return { x, y, h, worldX: v.x + dx, worldY: v.y + dy }
  }
  function keepPoint(point, x = point?.x, y = point?.y) {
    if (!point) return
    const [dx, dy] = offset(x, y, point.h)
    v.x = clamp(point.worldX - dx, 0, 4096)
    v.y = clamp(point.worldY - dy, 0, 3456)
  }
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  const trail = []
  let spin = 1,
    tiltSign = -1
  const orbitInfo = $('orbit-info')
  let wheel = null,
    pivot = null,
    orbitCenter = null
  function stopZoom() {
    wheel = null
  }
  document.addEventListener('pointerdown', stopZoom, true)
  function render() {
    frame = 0
    if (wheel) {
      const t = clamp((performance.now() - wheel.start) / 180, 0, 1)
      v.zoom = wheel.target + (wheel.from - wheel.target) * (1 - t) ** 3
      keepPoint(wheel.point)
      if (t < 1) update()
      else stopZoom()
    }
    v.c = Math.cos(v.angle)
    v.s = Math.sin(v.angle)
    v.scale = scale()
    v.lift = reliefHeight()
    v.screen = (x, y, h = 0) => [
      v.ox + v.scale * ((x - v.x) * v.c - (y - v.y) * v.s),
      v.oy +
        v.scale *
          (((x - v.x) * v.s + (y - v.y) * v.c) * Math.cos(v.pitch) -
            (h - v.z) * v.lift * Math.sin(v.pitch)),
    ]
    v.region = v.model ? v.model.region : !v.overview && v.zoom > 1.8 ? regions.current : null
    const coverage = updateFocus()
    v.provinceCoverage = coverage.province
    v.cityCoverage = coverage.city
    v.countyCoverage = coverage.county
    v.level = v.focusCity || v.focusCounty ? 2 : v.focusProvince ? 1 : 0
    for (const ctx of [ocean, labels]) {
      ctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0)
      ctx.clearRect(0, 0, v.w, v.h)
    }
    if (v.model) {
      // An isolated model gets a clean stage: the national background and its
      // overlays must not leak into the region-only view.
      const stage = ocean.createRadialGradient(v.ox, v.oy, 0, v.ox, v.oy, v.h * 0.7)
      stage.addColorStop(0, '#102c3fee')
      stage.addColorStop(0.62, '#071c2eee')
      stage.addColorStop(1, '#031021ff')
      ocean.fillStyle = stage
      ocean.fillRect(0, 0, v.w, v.h)
    } else backdrop(ocean, v, coasts)
    const loading = terrain.draw(v, layers)
    map.setAttribute('aria-busy', loading || !!wheel)
    // Near edge-on the outlines collapse into one stripe, so omit the
    // 2D overlays and hit testing until the surface is visible again. The
    // isolated regional model keeps the same overlays, reaching county
    // boundaries and crisp river/road strokes instead of becoming a bare DEM.
    if (Math.cos(v.pitch) > 0.095) {
      const waterNames = v.level ? lines(labels, v, layers) : []
      const districts = regions.draw(labels, v, layers)
      annotate(labels, v, places, regions, layers, districts, waterNames)
    }
    if (trail.length) {
      drawOrbit(labels, v, trail, orbitCenter)
      const yaw = ((Math.round(v.angle / rad) % 360) + 360) % 360
      orbitInfo.textContent = `方位 ${yaw}°  ·  俯仰 ${Math.round(v.pitch / rad)}°`
    }
    orbitInfo.hidden = !trail.length
    $('compass').firstElementChild.style.rotate = `${v.angle}rad`
    $('dimension').textContent = v.pitch ? '3D' : '2D'
    map.style.setProperty('--shade', v.model ? 0 : clamp((v.zoom - 1) * 1.5, 0, 1))
    $('dimension').title = !terrain.supported
      ? '未启用 WebGL 2，已使用二维模式'
      : v.pitch
        ? '切换到二维地图'
        : '切换到三维地图'
    $('exaggeration').disabled = !v.pitch
    $('area-zoom').disabled = $('zoomIn').disabled = v.zoom >= (v.model ? 5 : maxZoom)
    $('zoomOut').disabled = v.zoom <= (v.model ? 0.35 : 0.65)
    const distance =
      [2000, 1000, 500, 200, 100, 50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1, 0.05, 0.02, 0.01].find(
        (km) => (km * v.scale) / 1.25 < Math.min(135, v.w * 0.28),
      ) || 0.01
    $('scale').textContent = distance >= 1 ? `${distance} km` : `${distance * 1000} m`
    $('scale').style.width = `${(distance * v.scale) / 1.25}px`
  }
  function update() {
    if (!frame) {
      map.setAttribute('aria-busy', 'true')
      frame = requestAnimationFrame(render)
    }
  }
  function layout() {
    const compact = v.w <= 760 || v.h <= 540
    const left = compact ? 10 : v.w <= 950 ? 225 : 256
    const right = compact ? (v.w > v.h ? 74 : 10) : 98
    v.ox = v.w / 2
    v.oy = v.h / 2
    if (v.model) {
      v.fit = Math.min(v.w * 0.76, v.h * 0.72) / v.model.span
    } else {
      v.heightFit = (v.h - (compact ? 112 : 158)) / 3340
      v.fit = Math.min((v.w - left - right) / 3990, v.heightFit / Math.cos(start.pitch))
      // Compose the overview with room for the panel, but never move the
      // camera's projection origin away from the actual screen midpoint.
      if (v.overview) {
        v.z = start.z
        v.x = start.x - (left - right) / 2 / v.fit
        v.y = start.y - 10 / (v.fit * Math.cos(start.pitch))
        const point = anchor(v.ox, v.oy)
        if (point) {
          v.y = point.worldY
          v.z = point.h
        }
      }
    }
    update()
  }
  function resize() {
    stopZoom()
    v.w = innerWidth
    v.h = innerHeight
    v.dpr = Math.min(devicePixelRatio, 2)
    for (const canvas of map.querySelectorAll('canvas')) {
      canvas.width = Math.round(v.w * v.dpr)
      canvas.height = Math.round(v.h * v.dpr)
    }
    layout()
  }
  window.addEventListener('resize', resize)
  resize()

  function pan(dx, dy) {
    if (v.model) return
    v.overview = false
    lastTap = null
    const c = Math.cos(v.angle),
      s = Math.sin(v.angle),
      pixels = scale()
    dy /= Math.max(0.15, Math.cos(v.pitch))
    v.x = clamp(v.x - (dx * c + dy * s) / pixels, 0, 4096)
    v.y = clamp(v.y - (-dx * s + dy * c) / pixels, 0, 3456)
    update()
  }
  function zoom(factor, x, y, smooth = false) {
    lastTap = null
    if (!v.model) v.overview = false
    const point = x === undefined ? null : anchor(x, y)
    const next = (wheel?.target ?? v.zoom) * factor
    const target = v.model ? clamp(next, 0.35, 5) : clamp(next, 0.65, maxZoom)
    if (smooth && !reducedMotion.matches) {
      wheel = { point, target, from: v.zoom, start: performance.now() }
    } else {
      stopZoom()
      v.zoom = target
      keepPoint(point)
    }
    update()
  }
  function rotate(yaw, tilt) {
    lastTap = null
    if (!v.model) v.overview = false
    v.angle = (v.angle + yaw) % (2 * Math.PI)
    if (terrain.supported)
      v.pitch = v.model
        ? (v.pitch + tilt) % (2 * Math.PI)
        : clamp(v.pitch + tilt, -Math.PI / 2, Math.PI / 2)
    update()
  }
  function home() {
    stopZoom()
    lastTap = null
    if (v.model) Object.assign(v, { angle: 0, pitch: 36 * rad, zoom: 1 })
    else {
      regions.select(null)
      Object.assign(v, start, { overview: true })
      layout()
    }
    update()
  }
  function openModel() {
    const region = regions.current
    if (v.model || !region || !terrain.supported) return
    // Capture in the same frame as the GL draw, without a persistent backbuffer.
    cancelAnimationFrame(frame)
    render()
    background = document.createElement('canvas')
    background.width = v.w
    background.height = v.h
    const ctx = background.getContext('2d')
    for (const canvas of map.querySelectorAll('canvas')) ctx.drawImage(canvas, 0, 0, v.w, v.h)
    ctx.filter = 'blur(4px) brightness(.45)'
    ctx.globalCompositeOperation = 'copy'
    ctx.drawImage(background, 0, 0)
    saved = {
      x: v.x,
      y: v.y,
      z: v.z,
      angle: v.angle,
      pitch: v.pitch,
      zoom: v.zoom,
      exaggeration: v.exaggeration,
      countyBorders: layers.countyBorders,
      countyNames: layers.countyNames,
    }
    // A province model starts at city detail. A city/county model starts at
    // county detail. The six administrative switches remain live and are
    // restored exactly when the model closes.
    if (region.level === 0) {
      layers.countyBorders = false
      layers.countyNames = false
      layers.sync?.('countyBorders')
      layers.sync?.('countyNames')
    } else {
      layers.countyBorders = true
      layers.countyNames = true
      layers.sync?.('countyBorders')
      layers.sync?.('countyNames')
    }
    v.model = buildModel(region, lines, layers)
    Object.assign(v, { x: region.cx, y: region.cy, z: region.h, exaggeration: v.exaggeration || 3 })
    $('model-name').textContent = region.name
    $('model-controls').hidden = false
    $('home').title = '重置模型视角'
    document.body.classList.add('model-view')
    home()
    layout()
    map.focus()
  }
  function exitModel() {
    if (!v.model) return
    stopZoom()
    layers.countyBorders = saved.countyBorders
    layers.countyNames = saved.countyNames
    layers.sync?.('countyBorders')
    layers.sync?.('countyNames')
    Object.assign(v, saved, { model: null })
    saved = background = null
    $('model-controls').hidden = true
    $('home').title = '恢复全国视图'
    document.body.classList.remove('model-view')
    layout()
    map.focus()
  }
  $('model-exit').onclick = exitModel
  $('area-model').hidden = !terrain.supported
  $('area-model').onclick = openModel
  $('home').onclick = home
  function resetOrientation(key) {
    stopZoom()
    lastTap = null
    if (!v.model) v.overview = false
    if (key !== 'u') v.angle = 0
    if (key !== 'n') v.pitch = 0
    update()
  }
  $('compass').onclick = () => resetOrientation('r')
  $('zoomIn').onclick = () => zoom(1.4)
  $('zoomOut').onclick = () => zoom(1 / 1.4)
  $('dimension').disabled = !terrain.supported
  $('dimension').onclick = () => {
    lastTap = null
    v.overview = false
    v.pitch = v.pitch ? 0 : initial.pitch
    update()
  }
  map.oncontextmenu = (e) => e.preventDefault()
  map.onwheel = (e) => {
    e.preventDefault()
    const delta = clamp((e.deltaY || e.deltaX) * (e.deltaMode ? 16 : 1), -220, 220)
    if (e.shiftKey) {
      stopZoom()
      rotate(0, -delta * 0.002)
    } else zoom(Math.exp(-delta * 0.002), e.clientX, e.clientY, true)
  }
  map.onkeydown = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    stopZoom()
    const key = e.key.toLowerCase()
    const direction = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] }[
      e.key
    ]
    if (direction) {
      if (e.shiftKey || v.model) rotate(direction[0] * 0.007, direction[1] * 0.005)
      else pan(...direction)
    } else if (['+', '=', '-'].includes(e.key)) zoom(e.key === '-' ? 0.8 : 1.25)
    else if (['n', 'u', 'r'].includes(key)) resetOrientation(key)
    else if (e.key === ' ') stopZoom()
    else if (e.key === 'Home') home()
    else return
    e.preventDefault()
  }
  const pointers = new Map()
  function endGesture() {
    tap = pivot = orbitCenter = null
    if (trail.length) {
      trail.length = 0
      update()
    }
  }
  function trace(prev, e) {
    if (!trail.length) trail.push([prev.clientX, prev.clientY])
    trail.push([e.clientX, e.clientY])
    if (trail.length > 48) trail.shift()
  }
  window.addEventListener('blur', () => {
    pointers.clear()
    endGesture()
    lastTap = null
    stopZoom()
  })
  map.onpointerdown = (e) => {
    if (e.button === 1) e.preventDefault()
    if (pointers.size) endGesture()
    map.focus({ preventScroll: true })
    // The near and far edges of a disc travel in opposite directions. Lock
    // the drag directions at press time, including across the centre line.
    const fromCenter = e.clientY - v.h / 2
    spin = fromCenter > v.h * 0.05 ? -1 : 1
    tiltSign = fromCenter * Math.sign(v.pitch) < -v.h * 0.05 ? 1 : -1
    map.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, e)
    // The trackball is anchored at the mouse-down point, matching the
    // interaction model of a physical globe instead of always using the
    // viewport center. Keep that anchor for the entire gesture so the
    // rotation math and the visible orbit share one center.
    orbitCenter = pointers.size === 1 && e.button === 0 && !e.shiftKey
      ? { x: e.clientX, y: e.clientY }
      : orbitCenter
    pivot = pointers.size === 1 && (e.shiftKey || e.button === 1) ? anchor(e.clientX, e.clientY) : null
    tap = pointers.size === 1 && e.button === 0 && !e.shiftKey && !v.model ? e : null
    if (!tap) lastTap = null
  }
  map.onpointerup = (e) => {
    if (
      tap &&
      (layers.provinceBorders || layers.cityBorders || layers.countyBorders) &&
      Math.cos(v.pitch) > 0.095 &&
      Math.hypot(e.clientX - tap.clientX, e.clientY - tap.clientY) < 6
    ) {
      // A click immediately after zooming must use the new projection.
      if (frame) {
        cancelAnimationFrame(frame)
        render()
      }
      regions.pick(labels, e.clientX, e.clientY)
      if (
        lastTap &&
        lastTap.region === regions.current &&
        e.timeStamp - lastTap.time < 360 &&
        Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 12
      ) {
        if (regions.current && terrain.supported) openModel()
        else zoom(1.7, e.clientX, e.clientY)
        lastTap = null
      } else lastTap = { region: regions.current, x: e.clientX, y: e.clientY, time: e.timeStamp }
      update()
    }
    pointers.delete(e.pointerId)
    endGesture()
  }
  map.onpointercancel = map.onlostpointercapture = (e) => {
    pointers.delete(e.pointerId)
    endGesture()
  }
  map.onpointermove = (e) => {
    const prev = pointers.get(e.pointerId)
    if (!prev) return
    if (tap && Math.hypot(e.clientX - tap.clientX, e.clientY - tap.clientY) < 6) return
    lastTap = null
    tap = null
    pointers.set(e.pointerId, e)
    const dx = e.clientX - prev.clientX,
      dy = e.clientY - prev.clientY
    if (!dx && !dy) return
    if (pointers.size === 2) {
      const other = [...pointers.values()].find((p) => p !== e)
      const x = e.clientX - other.clientX,
        y = e.clientY - other.clientY
      const midX = other.clientX + x / 2,
        midY = other.clientY + y / 2
      orbitCenter = orbitCenter || { x: midX, y: midY }
      const point = anchor(midX - dx / 2, midY - dy / 2)
      zoom(Math.hypot(x, y) / Math.max(1, Math.hypot(x - dx, y - dy)))
      const yaw = Math.atan2(y, x) - Math.atan2(y - dy, x - dx)
      rotate(yaw, 0)
      // Use the same finger on every event, not a zig-zag between fingers.
      if (Math.abs(yaw) > 0.001 && e.pointerId === pointers.keys().next().value) trace(prev, e)
      keepPoint(point, midX, midY)
    } else if (!v.model && (e.buttons === 2 || !terrain.supported)) {
      pan(dx, dy)
    } else {
      const yaw = (spin * dx * 2 * Math.PI) / Math.min(850, v.w)
      const tilt = (tiltSign * dy * Math.PI) / Math.min(640, v.h * 0.8)
      rotate(yaw, tilt)
      keepPoint(pivot)
      trace(prev, e)
    }
  }
  function clearSelection() {
    lastTap = null
    regions.select(null)
    update()
  }
  function locate(region, zoomLevel) {
    stopZoom()
    lastTap = null
    v.overview = false
    regions.select(region)
    if (Math.cos(v.pitch) < 0.15) v.pitch = initial.pitch
    v.zoom = Math.min(maxZoom, zoomLevel)
    v.x = region.x
    v.y = region.y
    v.z = region.h
    update()
  }
  $('area-close').onclick = clearSelection
  $('area-zoom').onclick = () => {
    const region = regions.current
    locate(region, Math.max([4, 10, 25][region.level], v.zoom * 1.8))
  }
  return {
    places: regions.groups.flat(),
    update,
    clearSelection,
    exitModel,
    refreshLayers() {
      if (v.model && regions.current) v.model = buildModel(regions.current, lines, layers)
    },
    exaggerate(value) {
      v.exaggeration = value
      update()
    },
    locate(region) {
      locate(region, [4, 5, 24][region.level])
    },
  }
}
