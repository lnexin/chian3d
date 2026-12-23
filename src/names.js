import { project } from './terrain.js'
import { pointInRegion } from './regions.js'

// Broad geographic labels are repeated only where a range spans many views.
// The final number controls the first zoom level at which the label fits.
const mountain = [
  ['天山山脉', 83.4, 42.65, -5],
  ['昆仑山脉', 86.7, 35.8, 8],
  ['喜马拉雅山脉', 85.5, 29.1, 14],
  ['祁连山脉', 98.2, 38.6, 25],
  ['大兴安岭', 121.8, 48.2, -57],
  ['秦岭', 107.4, 33.65, 6, 1.4],
  ['横断山脉', 98.9, 28, 71, 1.6],
  ['长白山脉', 128, 42.5, -38, 1.6],
  ['南岭', 112.4, 25.3, -4, 1.6],
  ['太行山脉', 113.7, 37.5, -65, 1.6],
  ['阿尔泰山脉', 88, 48.1, 25, 1.6],
  ['武夷山脉', 117.3, 27, -53, 1.6],
  ['阴山山脉', 109.7, 41.2, -3, 2],
  ['贺兰山', 105.9, 38.8, -55, 2.5],
  ['大巴山', 108.6, 32, 32, 2],
  ['巫山', 109.9, 31.2, 65, 3],
  ['武陵山', 109.5, 29.3, -38, 3],
  ['岷山', 104, 32.6, -46, 3],
  ['龙门山', 104.4, 31.7, -43, 3],
  ['摩天岭', 104.83, 32.7, -6, 7],
  ['米仓山', 106.65, 32.65, -8, 5],
  ['神农架', 110.41, 31.46, 12, 5],
  ['大别山', 116, 31.15, 24, 3],
  ['六盘山', 106.25, 35.5, 70, 3],
  ['燕山', 117.7, 40.8, 4, 2.5],
  ['小兴安岭', 128.7, 47.3, 40, 2],
  ['南迦巴瓦峰', 95.06, 29.63, 0, 6],
  ['珠穆朗玛峰', 86.93, 27.99, 0, 4],
  ['冈底斯山脉', 85.9, 30.6, 5, 2],
  ['巴颜喀拉山', 97, 34.4, 18, 2],
]
const land = [
  ['青藏高原', 90.6, 32.8, 0],
  ['塔里木盆地', 82.7, 39.7, 0],
  ['内蒙古高原', 112.3, 43.6, 0],
  ['东北平原', 124.4, 45, 0, 1.3],
  ['四川盆地', 105.5, 30.7, 0, 1.5],
  ['华北平原', 115.2, 36.4, 0, 1.6],
  ['黄土高原', 109.2, 36.7, 0, 1.4],
  ['云贵高原', 104.3, 25.7, 0, 1.6],
  ['准噶尔盆地', 86.2, 45.2, 0, 1.5],
  ['柴达木盆地', 94.5, 37.4, 0, 1.8],
  ['长江中下游平原', 116, 30.1, 0, 2.4],
  ['江汉平原', 112.8, 30.5, 0, 4],
  ['河西走廊', 100.2, 39.3, 24, 3],
  ['成都平原', 103.9, 30.95, 0, 5],
  ['长江三峡', 110.46, 30.97, 5, 6],
  ['关中平原', 108.7, 34.55, 0, 4],
  ['河套平原', 108.2, 40.95, 0, 4],
  ['汉中盆地', 107.1, 33.12, 0, 6],
]
const rivers = [
  ['长江', 112.2, 30.15, 12],
  ['黄河', 108, 40.65, -9],
  ['珠江', 111.6, 23.3, 6],
  ['黑龙江', 126.2, 50.3, 26],
  ['雅鲁藏布江', 91, 29.3, 1],
  ['金沙江', 100.4, 27.4, -58],
]

export function drawNames(ctx, v, waterNames, boxes, text, available, size) {
  function label(name, x, y, angle, kind) {
    if (x < 18 || x > v.w - 18 || y < 75 || y > v.h - 65) return false
    const str = name.split('').join(' ')
    const font = size + (kind === 'land' ? 1 : -1)
    const w = font * name.length * 1.26
    // Keep lettering upright after crossing either east/west heading.
    const a = Math.atan2(Math.sin(angle), Math.cos(angle))
    const width = Math.abs(w * Math.cos(a)) + 14,
      height = Math.abs(w * Math.sin(a)) + 16
    if (!available(x - width / 2, y - height / 2, width, height)) return false
    boxes.push([x - width / 2, y - height / 2, x + width / 2, y + height / 2])
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(Math.abs(a) > Math.PI / 2 ? a + Math.PI : a)
    ctx.textAlign = 'center'
    ctx.globalAlpha = kind === 'land' ? 0.88 : 0.97
    text(
      str,
      0,
      0,
      kind === 'river' ? '#a2ecff' : kind === 'land' ? '#fff4c2' : '#ffecd0',
      `600 ${font}px serif`,
    )
    ctx.restore()
    return true
  }
  for (const [kind, items] of [
    ['mountain', mountain],
    ['land', land],
    ['river', v.level ? [] : rivers],
  ]) {
    for (const [name, lon, lat, angle, min = 0] of items) {
      if (v.zoom < min) continue
      const [a, b] = project(lon, lat)
      if (v.region && !pointInRegion(v.region, a, b)) continue
      const [x, y] = v.screen(a, b, v.heightAt(a, b))
      label(name, x, y, kind === 'land' ? 0 : v.angle + (angle * Math.PI) / 180, kind)
    }
  }
  const used = new Map()
  for (const { name, x, y, angle, rank } of waterNames) {
    if (rank > 5 && v.zoom < 4) continue
    const prev = used.get(name)
    if (prev && Math.hypot(prev.x - x, prev.y - y) < 480) continue
    if (label(name, x, y, angle, 'river')) used.set(name, { x, y })
  }
}
