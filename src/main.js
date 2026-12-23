import box from '@tabler/icons/outline/box.svg?raw'
import pin from '@tabler/icons/outline/map-pin.svg?raw'
import './style.css'
import { createMap } from './map.js'
import stack from '@tabler/icons/outline/stack-2.svg?raw'
import city from '@tabler/icons/outline/building-skyscraper.svg?raw'
import water from '@tabler/icons/outline/ripple.svg?raw'
import train from '@tabler/icons/outline/train.svg?raw'
import road from '@tabler/icons/outline/road.svg?raw'
import borders from '@tabler/icons/outline/map-2.svg?raw'
import mountain from '@tabler/icons/outline/mountain.svg?raw'
import chevron from '@tabler/icons/outline/chevron-up.svg?raw'
import mouse from '@tabler/icons/outline/mouse.svg?raw'
import hand from '@tabler/icons/outline/hand-move.svg?raw'
import rotate from '@tabler/icons/outline/rotate-3d.svg?raw'
import plus from '@tabler/icons/outline/plus.svg?raw'
import minus from '@tabler/icons/outline/minus.svg?raw'
import help from '@tabler/icons/outline/help-circle.svg?raw'
import home from '@tabler/icons/outline/home.svg?raw'
import maximize from '@tabler/icons/outline/maximize.svg?raw'
import minimize from '@tabler/icons/outline/minimize.svg?raw'
import zoomIn from '@tabler/icons/outline/zoom-in.svg?raw'
import search from '@tabler/icons/outline/search.svg?raw'
import x from '@tabler/icons/outline/x.svg?raw'

const $ = (id) => document.getElementById(id)
const icons = {
  box,
  pin,
  'zoom-in': zoomIn,
  'stack-2': stack,
  'chevron-up': chevron,
  'help-circle': help,
  'rotate-3d': rotate,
  'hand-move': hand,
  mouse,
  plus,
  minus,
  maximize,
  search,
  x,
  home,
  mountain,
  city,
  water,
  borders,
  train,
  road,
}
const layers = {
  city: true,
  names: true,
  water: true,
  provinceBorders: true,
  cityBorders: true,
  countyBorders: true,
  provinceNames: true,
  cityNames: true,
  countyNames: true,
  rail: false,
  road: false,
}
const layerButtons = new Map()
let map
for (const [key, name, icon, color] of [
  ['city', '城市标注', 'city', '#ffcc79'],
  ['names', '山川地貌名称', 'pin', '#97dcb9'],
  ['water', '河流湖泊', 'water', '#56baff'],
  ['provinceBorders', '省份边界', 'borders', '#bab0ff'],
  ['cityBorders', '地市边界', 'borders', '#b9c8ff'],
  ['countyBorders', '区县边界', 'borders', '#c5b8ff'],
  ['provinceNames', '省份名称', 'pin', '#d8f2ff'],
  ['cityNames', '地市名称', 'pin', '#effaff'],
  ['countyNames', '区县名称', 'pin', '#e9f8ff'],
  ['rail', '主要铁路', 'train', '#fc8889'],
  ['road', '主要公路', 'road', '#ffb454'],
]) {
  const btn = document.createElement('button')
  btn.setAttribute('role', 'switch')
  btn.setAttribute('aria-checked', layers[key])
  btn.innerHTML = `<i data-icon="${icon}" style="--color:${color}"></i>${name}<span></span>`
  if (key === 'provinceBorders') {
    const level = document.createElement('small')
    level.id = 'boundary-level'
    level.setAttribute('aria-hidden', 'true')
    btn.lastElementChild.before(level)
  }
  btn.onclick = () => {
    layers[key] = !layers[key]
    btn.setAttribute('aria-checked', layers[key])
    map?.refreshLayers?.()
    map?.update()
  }
  layerButtons.set(key, btn)
  $('switches').append(btn)
}
layers.sync = (key) => {
  const btn = layerButtons.get(key)
  if (!btn) return
  btn.setAttribute('aria-checked', layers[key])
}

for (const el of document.querySelectorAll('[data-icon]')) el.innerHTML = icons[el.dataset.icon]
const compact = matchMedia('(max-width:760px), (max-height:540px)')
function expand(open) {
  $('fold').setAttribute('aria-expanded', open)
  $('options').hidden = !open
}
expand(!compact.matches)
compact.onchange = () => expand(!compact.matches)
$('fold').onclick = () => expand($('options').hidden)
const slider = $('exaggeration')
slider.oninput = () => {
  $('factor').value = `${Number(slider.value).toFixed(1)}×`
  slider.style.setProperty('--fill', `${(slider.value / 10) * 100}%`)
  map?.exaggerate(+slider.value)
}
slider.oninput()
const dialog = document.querySelector('dialog')
$('help').onclick = () => dialog.showModal()
$('close').onclick = () => dialog.close()
$('fullscreen').hidden = !document.fullscreenEnabled
$('fullscreen').onclick = () =>
  document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()
document.onfullscreenchange = () => {
  const full = document.fullscreenElement
  $('fullscreen').innerHTML = full ? minimize : maximize
  $('fullscreen').title = full ? '退出全屏' : '全屏显示'
}

const query = $('query'),
  results = $('results'),
  field = $('search')
let index = 0
function closeSearch() {
  results.hidden = true
  field.classList.remove('open')
  query.blur()
}
function suggest() {
  const value = query.value.trim()
  $('clear').hidden = !query.value
  field.querySelector('kbd').hidden = !!query.value
  results.replaceChildren()
  results.hidden = !value
  if (!value || !map) return
  index = 0
  const matches = map.places.filter(
    (p) =>
      p.name.includes(value) || (value.endsWith(p.name) && (p.ancestors.join('') + p.name).endsWith(value)),
  )
  matches.sort((a, b) => Number(b.name === value) - Number(a.name === value))
  if (!matches.length) results.innerHTML = '<p>未找到匹配的行政区</p>'
  for (const p of matches.slice(0, 7)) {
    const button = document.createElement('button')
    button.textContent = p.parent ? `${p.name} · ${p.parent.name}` : p.name
    button.classList.toggle('active', !results.children.length)
    button.onclick = () => {
      query.value = p.name
      closeSearch()
      if (!layers.provinceBorders && !layers.cityBorders && !layers.countyBorders) {
        layers.provinceBorders = true
        layerButtons.get('provinceBorders')?.setAttribute('aria-checked', true)
      }
      map.locate(p)
      $('map').focus()
    }
    results.append(button)
  }
}
function openSearch() {
  field.classList.add('open')
  query.focus()
  query.select()
}
$('find').onclick = openSearch
$('clear').onclick = () => {
  query.value = ''
  suggest()
  query.focus()
}
query.oninput = query.onfocus = suggest
query.onkeydown = (e) => {
  if (e.isComposing) return
  const items = results.querySelectorAll('button')
  if (e.key === 'Enter') items[index]?.click()
  if (!items.length || !['ArrowUp', 'ArrowDown'].includes(e.key)) return
  e.preventDefault()
  items[index].classList.remove('active')
  index = (index + items.length + (e.key === 'ArrowDown' ? 1 : -1)) % items.length
  items[index].classList.add('active')
  items[index].scrollIntoView({ block: 'nearest' })
}
document.addEventListener('keydown', (e) => {
  if (dialog.open) return
  if (document.body.classList.contains('model-view')) {
    if (e.key === 'Escape') map.exitModel()
    return
  }
  if (e.key === 'Escape') {
    if (results.hidden && !field.contains(e.target)) map?.clearSelection()
    closeSearch()
  }
  if (e.key === '/' && e.target !== query) {
    e.preventDefault()
    openSearch()
  }
})
document.addEventListener('pointerdown', (e) => {
  if (!field.contains(e.target)) closeSearch()
  if (compact.matches && !$('layers').contains(e.target)) expand(false)
})

try {
  map = await createMap(layers)
  slider.oninput()
  $('status').hidden = true
  if (query.value) suggest()
} catch (err) {
  $('status').textContent = '地图加载失败，请刷新页面重试'
  console.error(err)
}
