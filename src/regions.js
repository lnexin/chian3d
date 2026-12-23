import { asset } from './assets.js'
// Boundary paths are projected onto the same height field as the city labels.
// Picking uses the exact paths from the last painted frame, including holes.
const $ = (id) => document.getElementById(id)
const levels = ['省级', '市级', '区县']

export function pointInRegion(region, x, y) {
  let inside = false
  for (const ring of region?.rings || []) {
    let hit = false
    for (let i = 0, j = ring.length - 3; i < ring.length; i += 3) {
      const xi = ring[i],
        yi = ring[i + 1],
        xj = ring[j],
        yj = ring[j + 1]
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit
      j = i
    }
    if (hit) inside = !inside
  }
  return inside
}

function isWithin(region, focus) {
  if (!focus) return true
  for (let item = region; item; item = item.parent) if (item === focus) return true
  return false
}

function unpack(data, start, end, heightAt) {
  const rings = []
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity
  while (start < end) {
    const count = data[start++]
    const ring = new Float32Array(count * 3)
    for (let i = 0; i < ring.length; i += 3) {
      const x = data[start++] / 12,
        y = data[start++] / 12
      ring[i] = x
      ring[i + 1] = y
      ring[i + 2] = heightAt(x, y)
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
    }
    rings.push(ring)
  }
  return {
    rings,
    cx: (left + right) / 2,
    cy: (top + bottom) / 2,
    dx: (right - left) / 2,
    dy: (bottom - top) / 2,
  }
}

function screenPath(region, v) {
  const { cx, cy, dx, dy } = region
  const [x, y] = v.screen(cx, cy, 0)
  const w = v.scale * (dx * Math.abs(v.c) + dy * Math.abs(v.s))
  const h = v.scale * (dy * Math.abs(v.c) + dx * Math.abs(v.s)) * Math.cos(v.pitch)
  const lift = v.scale * v.lift * Math.sin(v.pitch)
  if (x + w < 0 || x - w > v.w || y + h - Math.min(lift, 0) < 0 || y - h - Math.max(lift, 0) > v.h)
    return null
  const path = new Path2D()
  for (const ring of region.rings) {
    for (let i = 0; i < ring.length; i += 3) {
      const [sx, sy] = v.screen(ring[i], ring[i + 1], ring[i + 2])
      if (i === 0) path.moveTo(sx, sy)
      else path.lineTo(sx, sy)
    }
    path.closePath()
  }
  return path
}

export async function createRegions(heightAt) {
  const [index, buffer] = await Promise.all([
    fetch(asset('/data/regions.json')).then((r) => r.json()),
    fetch(asset('/data/regions.bin')).then((r) => r.arrayBuffer()),
  ])
  const data = new Uint16Array(buffer)
  const byCode = new Map()
  const groups = [[], [], []]
  for (const [code, name, parentCode, level, x, y, start, end] of index) {
    const parent = byCode.get(parentCode)
    const region = {
      name,
      parent,
      level,
      x,
      y,
      h: heightAt(x, y),
      childLevel: Infinity,
      ...unpack(data, start, end, heightAt),
    }
    region.ancestors = parent ? [...parent.ancestors, parent.name] : []
    if (parent) parent.childLevel = level
    groups[level].push(region)
    byCode.set(code, region)
  }
  let current = null
  const paths = new Map()
  const overlay = $('selection')
  function select(region) {
    current = region
    overlay.hidden = !region
    if (!region) return
    $('area-name').textContent = region.name
    $('area-parent').textContent = region.ancestors.join(' / ')
    $('area-level').textContent = levels[region.level]
  }

  function draw(ctx, v, layers) {
    const provinceFocus = v.focusProvince
    const cityFocus = v.focusCity
    const countyFocus = v.focusCounty
    const level = v.model
      ? v.region?.level > 0 || layers.countyBorders || layers.countyNames
        ? 2
        : 1
      : countyFocus || cityFocus
        ? 2
        : provinceFocus
          ? 1
          : 0
    $('boundary-level').textContent = levels[level]
    paths.clear()
    const districts = []
    if (!layers.provinceBorders && !layers.cityBorders && !layers.countyBorders) {
      select(null)
      return districts
    }

    // Draw the detail level only inside the focused parent. Parents remain
    // visible everywhere so the map never loses national context.
    const visible = { province: [], city: [], county: [] }
    const add = (group, region) => {
      if (!region || !isWithin(region, v.region)) return
      if (!visible[group].includes(region)) visible[group].push(region)
    }
    if (layers.provinceBorders) for (const region of groups[0]) add('province', region)
    if (provinceFocus) {
      const cities = groups[1].filter((region) => region.parent === provinceFocus)
      if (layers.cityBorders) for (const region of cities) add('city', region)
      // Municipalities have counties directly below the province.
      if (!cities.length) {
        if (layers.countyBorders) for (const region of groups[2]) if (region.parent === provinceFocus) add('county', region)
      }
    }
    if (cityFocus && layers.countyBorders) for (const region of groups[2]) if (region.parent === cityFocus) add('county', region)
    if (v.model && layers.countyBorders && v.region) for (const region of groups[2]) if (isWithin(region, v.region)) add('county', region)
    if (countyFocus) add('county', countyFocus)
    if (v.region && !visible.province.includes(v.region) && !visible.city.includes(v.region) && !visible.county.includes(v.region)) {
      const group = v.region.level === 0 ? 'province' : v.region.level === 1 ? 'city' : 'county'
      if ((group === 'province' && layers.provinceBorders) || (group === 'city' && layers.cityBorders) || (group === 'county' && layers.countyBorders)) add(group, v.region)
    }

    ctx.save()
    ctx.lineJoin = 'round'
    const paint = (group, color, width) => {
      const border = new Path2D()
      for (const region of visible[group]) {
        const path = screenPath(region, v)
        if (!path) continue
        // Put detailed paths first in the hit map. A click inside a city or
        // county must not be swallowed by its province parent.
        paths.set(region, path)
        border.addPath(path)
        if (group === 'county') districts.push(region)
      }
      if (border) {
        ctx.strokeStyle = color
        ctx.lineWidth = width
        ctx.stroke(border)
      }
    }
    paint('county', '#dff8ffb8', 1.0)
    paint('city', '#fffdf3cc', 1.35)
    paint('province', '#b9d5e6aa', 1.25)

    if (current && !v.model) {
      const path = paths.get(current) || screenPath(current, v)
      if (path) {
        ctx.fillStyle = 'rgba(255,44,47,.28)'
        ctx.fill(path, 'evenodd')
        ctx.strokeStyle = '#8a141d'
        ctx.lineWidth = 4
        ctx.stroke(path)
        ctx.strokeStyle = '#ff5253'
        ctx.lineWidth = 2.5
        ctx.shadowBlur = 8
        ctx.shadowColor = '#ff3030'
        ctx.stroke(path)
      }
    }
    ctx.restore()
    return districts
  }
  function pick(ctx, x, y) {
    ctx.save()
    ctx.resetTransform()
    let hit = null
    for (const [region, path] of paths) {
      if (ctx.isPointInPath(path, x, y, 'evenodd')) {
        hit = region
        break
      }
    }
    ctx.restore()
    select(hit)
  }
  return {
    draw,
    pick,
    select,
    groups,
    get current() {
      return current
    },
  }
}
