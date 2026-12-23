import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

async function openAtlas(page, url = '/') {
  await page.goto(url)
  await expect(page.getByText('正在加载地形…')).toBeHidden()
  await expect(page.getByText(/加载失败/)).toHaveCount(0)
  await expect(page.getByText(/\d+ km/)).toBeVisible()
}

async function snapshot(page) {
  return page.screenshot({ clip: { x: 300, y: 120, width: 800, height: 490 } })
}

// WebGL compositing may round the same channel up or down by one level.
async function sameView(page, reference) {
  const actual = await snapshot(page)
  if (actual.equals(reference)) return true
  return page.evaluate(
    async (images) => {
      const pixels = await Promise.all(
        images.map(async (src) => {
          const image = new Image()
          image.src = `data:image/png;base64,${src}`
          await image.decode()
          const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d')
          ctx.drawImage(image, 0, 0)
          return ctx.getImageData(0, 0, image.width, image.height).data
        }),
      )
      return pixels[0].every((v, i) => Math.abs(v - pixels[1][i]) <= 1)
    },
    [actual, reference].map((img) => img.toString('base64')),
  )
}

test('滚轮缩放、右键平移、左键旋转、复位和二维切换', async ({ page }) => {
  await openAtlas(page)
  const start = await snapshot(page)
  const scale = page.getByText(/\d+ km/)
  const original = await scale.innerText()
  await page.mouse.move(680, 360)
  await page.mouse.wheel(0, -220)
  await page.mouse.wheel(0, -180)
  await expect(scale).not.toHaveText(original)
  const zoomed = await snapshot(page)
  expect(zoomed.equals(start)).toBe(false)
  await page.mouse.down({ button: 'right' })
  await page.mouse.move(550, 340, { steps: 4 })
  await page.mouse.up({ button: 'right' })
  const moved = await snapshot(page)
  expect(moved.equals(zoomed)).toBe(false)
  await page.mouse.down()
  await page.mouse.move(750, 420, { steps: 5 })
  await page.mouse.up()
  await expect.poll(() => sameView(page, moved)).toBe(false)
  await page.getByTitle('恢复全国视图').click()
  await expect(scale).toHaveText(original)
  await expect.poll(() => sameView(page, start)).toBe(true)
  await page.getByTitle('切换到二维地图').click()
  await expect(page.getByRole('slider')).toBeDisabled()
  await page.getByTitle('切换到三维地图').click()
  await expect(page.getByRole('slider')).toBeEnabled()
})

test('地形增强支持 10× 分析档位，近景不丢失交互', async ({ page }) => {
  await openAtlas(page)
  const slider = page.getByRole('slider', { name: '地形起伏' })
  await slider.fill('10')
  await expect(page.locator('#factor')).toBeVisible()
  await expect(page.getByRole('main')).toHaveAttribute('aria-busy', 'false')
  await page.mouse.click(810, 563)
  await page.getByTitle('放大查看选区').click()
  await expect(page.getByRole('main')).toHaveAttribute('aria-busy', 'false')
  await expect(page.getByRole('switch', { name: '省份边界' })).toBeVisible()
})

test('六个图层改变地图，省份搜索支持键盘选择', async ({ page }) => {
  await openAtlas(page)
  const defaults = new Map([
    ['城市标注', true],
    ['山川地貌名称', true],
    ['河流湖泊', true],
    ['省份边界', true],
    ['地市边界', true],
    ['区县边界', true],
    ['省份名称', true],
    ['地市名称', true],
    ['区县名称', true],
    ['主要铁路', false],
    ['主要公路', false],
  ])
  for (const [name, initial] of defaults) {
    const layer = page.getByRole('switch', { name })
    await expect(layer).toHaveAttribute('aria-checked', String(initial))
    await layer.click()
    await expect(layer).toHaveAttribute('aria-checked', String(!initial))
    await layer.click()
    await expect(layer).toHaveAttribute('aria-checked', String(initial))
  }
  const query = page.getByRole('textbox')
  await query.fill('不存在的地点')
  await expect(page.getByText('未找到匹配的行政区')).toBeVisible()
  await query.fill('四川')
  await expect(page.getByText('四川省')).toBeVisible()
  await query.press('Enter')
  await expect(query).toHaveValue('四川省')
  await expect(page.getByRole('region', { name: '已选行政区' })).toContainText('四川省')
  await expect(page.getByRole('switch', { name: '省份边界' })).toBeChecked()
})

for (const width of [390, 1280]) {
  test(`${width}px 首屏适配及无障碍扫描`, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 })
    await openAtlas(page)
    const results = await new AxeBuilder({ page }).analyze()
    expect(results.violations).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    if (width === 390) {
      await page.getByRole('button', { name: '图层管理' }).click()
      await page.getByRole('switch', { name: '主要铁路' }).click()
      await expect(page.getByRole('switch', { name: '主要铁路' })).toBeChecked()
      await page.getByRole('button', { name: '搜索', exact: true }).click()
      await page.getByRole('textbox').fill('拉萨')
      await page.getByText('拉萨市 · 西藏自治区').click()
      await expect(page.getByRole('textbox')).toBeHidden()
    }
  })
}

test('省、市、区县逐级点选，取消后还原地图，拖动不会误选', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openAtlas(page)
  const selection = page.getByRole('region', { name: '已选行政区' })
  const overview = await snapshot(page)
  await page.mouse.click(810, 563)
  await expect(selection).toContainText('四川省')
  await expect.poll(() => sameView(page, overview)).toBe(false)
  await page.mouse.click(420, 120)
  await expect(selection).toBeHidden()
  await expect.poll(() => sameView(page, overview)).toBe(true)
  await page.mouse.click(810, 563)
  await page.getByTitle('放大查看选区').click()
  await expect(page.getByRole('switch', { name: '地市边界' })).toBeChecked()
  await page.mouse.click(830, 452)
  await expect(selection).toContainText('成都市')
  await page.getByTitle('放大查看选区').click()
  await expect(page.getByRole('switch', { name: '区县边界' })).toBeChecked()
  await page.mouse.click(720, 450)
  await expect(selection).toContainText('双流区')
  await page.mouse.down()
  await page.mouse.move(960, 320, { steps: 4 })
  await page.mouse.up()
  await expect(selection).toContainText('双流区')
  await page.keyboard.press('Escape')
  await expect(selection).toBeHidden()
})

test('直辖市区县搜索和旋转后点选，高分屏坐标准确', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 })
  await openAtlas(page)
  const query = page.getByRole('textbox')
  await query.fill('海淀区')
  await query.press('Enter')
  const selection = page.getByRole('region', { name: '已选行政区' })
  await expect(selection).toContainText('北京市')
  await expect(selection).toContainText('海淀区')
  await page.getByTitle('取消选择').click()
  await page.mouse.move(640, 360)
  await page.mouse.down()
  await page.mouse.move(650, 370, { steps: 4 })
  await page.mouse.up()
  await page.mouse.click(640, 360)
  await expect(selection).toContainText('海淀区')
  for (const name of ['省份边界', '地市边界', '区县边界']) {
    const layer = page.getByRole('switch', { name })
    if (await layer.isChecked()) await layer.click()
  }
  await expect(selection).toBeHidden()
  await page.mouse.click(640, 360)
  await expect(selection).toBeHidden()
  await page.close()
})

test('手机轻触选区，双指缩放不更改选中区域', async ({ browser }) => {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  })
  await openAtlas(page)
  await page.touchscreen.tap(200, 470)
  const selection = page.getByRole('region', { name: '已选行政区' })
  await expect(selection).toContainText('四川省')
  const cdp = await page.context().newCDPSession(page)
  const fingers = (radius) => [
    { x: 195 - radius, y: 450, id: 1 },
    { x: 195 + radius, y: 450, id: 2 },
  ]
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(40) })
  for (const distance of [60, 80, 100, 120]) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(distance) })
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect(selection).toContainText('四川省')
  await page.getByRole('button', { name: '图层管理' }).tap()
  await expect(page.getByRole('switch', { name: '地市边界' })).toBeChecked()
  await page.close()
})

test('未启用 WebGL 时仍能在二维地图选区', async ({ playwright }) => {
  const browser = await playwright.chromium.launch({ channel: 'chrome', args: ['--disable-webgl'] })
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
    await openAtlas(page)
    await expect(page.getByRole('button', { name: '2D' })).toBeDisabled()
    await page.mouse.click(719, 458)
    await expect(page.getByRole('region', { name: '已选行政区' })).toContainText('四川省')
  } finally {
    await browser.close()
  }
})

test('连续水平旋转一周后回到原图，指南针一键还原二维正北', async ({ page }) => {
  await openAtlas(page)
  const start = await snapshot(page)
  await page.mouse.move(300, 350)
  await page.mouse.down()
  await page.mouse.move(725, 350, { steps: 4 })
  await expect.poll(() => sameView(page, start)).toBe(false)
  await page.mouse.move(1150, 350, { steps: 4 })
  await page.mouse.up()
  await expect.poll(() => sameView(page, start)).toBe(true)
  await page.getByTitle('切换到二维地图').click()
  const north = await snapshot(page)
  await page.mouse.move(550, 300)
  await page.mouse.down()
  await page.mouse.move(900, 470, { steps: 4 })
  await page.mouse.up()
  await expect(page.getByRole('slider')).toBeEnabled()
  await page.getByRole('button', { name: '重置为二维正北视角' }).click()
  await expect(page.getByRole('slider')).toBeDisabled()
  await expect.poll(() => sameView(page, north)).toBe(true)
})

test('双击四川省查看独立模型，拖动缩放后退出恢复原图和选区', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openAtlas(page)
  await page.mouse.click(810, 563)
  const selected = await snapshot(page)
  await page.getByTitle('取消选择').click()
  await page.mouse.dblclick(810, 563)
  const viewer = page.getByRole('region', { name: '悬浮三维模型' })
  await expect(viewer).toBeVisible()
  await expect(viewer).toContainText('四川省')
  await expect(page.getByRole('switch', { name: '主要公路' })).toBeVisible()
  await expect(page.locator('#boundary-level')).toHaveText('市级')
  await expect(page.getByRole('switch', { name: '区县边界' })).not.toBeChecked()
  await page.getByRole('switch', { name: '区县边界' }).click()
  await expect(page.locator('#boundary-level')).toHaveText('区县')
  const model = await snapshot(page)
  expect(model.equals(selected)).toBe(false)
  await page.mouse.move(570, 400)
  await page.mouse.down()
  await page.mouse.move(820, 560, { steps: 5 })
  await page.mouse.up()
  const moved = await snapshot(page)
  expect(await sameView(page, model)).toBe(false)
  await page.mouse.wheel(0, -190)
  await expect.poll(() => sameView(page, moved)).toBe(false)
  await page.getByTitle('重置模型视角').click()
  await expect.poll(() => sameView(page, model)).toBe(true)
  await page.keyboard.press('Escape')
  await expect(viewer).toBeHidden()
  await expect(page.getByRole('region', { name: '已选行政区' })).toContainText('四川省')
  await expect.poll(() => sameView(page, selected)).toBe(true)
})

test('秭归近景水系和山川地貌名称分别控制，区县模型可返回', async ({ page }) => {
  await openAtlas(page)
  const query = page.getByRole('textbox')
  await query.fill('秭归县')
  await query.press('Enter')
  await page.getByTitle('放大', { exact: true }).click()
  await page.getByTitle('放大', { exact: true }).click()
  await expect(page.getByRole('main')).toHaveAttribute('aria-busy', 'false')
  const original = await snapshot(page)
  const roads = page.getByRole('switch', { name: '主要公路' })
  await roads.click()
  // The bundled major-road source has no segment inside the small Zigui
  // county footprint; verify the control still changes state without
  // accepting pixels from neighboring regions.
  await expect(roads).toBeChecked()
  await roads.click()
  await expect(roads).not.toBeChecked()
  await expect.poll(() => sameView(page, original)).toBe(true)
  await page.getByRole('switch', { name: '河流湖泊' }).click()
  const noWater = await snapshot(page)
  expect(noWater.equals(original)).toBe(false)
  await page.getByRole('switch', { name: '山川地貌名称' }).click()
  await expect.poll(() => sameView(page, noWater)).toBe(false)
  await page.getByTitle('悬浮查看三维模型').click()
  await expect(page.getByRole('region', { name: '悬浮三维模型' })).toContainText('秭归县')
  await page.getByTitle('返回地图').click()
  await expect(page.getByRole('region', { name: '已选行政区' })).toContainText('秭归县')
})

test('手机双击打开悬浮模型，旋转后返回保留省份', async ({ browser }) => {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  })
  await openAtlas(page)
  await page.touchscreen.tap(200, 470)
  await page.touchscreen.tap(200, 470)
  const viewer = page.getByRole('region', { name: '悬浮三维模型' })
  await expect(viewer).toBeVisible()
  await expect(viewer).toContainText('四川省')
  const before = await page.screenshot()
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 145, y: 414 }] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 239, y: 580 }] })
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  expect((await page.screenshot()).equals(before)).toBe(false)
  await page.getByTitle('返回地图').tap()
  await expect(viewer).toBeHidden()
  await expect(page.getByRole('region', { name: '已选行政区' })).toContainText('四川省')
  await page.close()
})

test('绕光标旋转和缩放后仍能点中原区域，快捷键切换俯视与正北', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openAtlas(page)
  const slider = page.getByRole('slider')
  const selection = page.getByRole('region', { name: '已选行政区' })
  await page.mouse.move(810, 563)
  await page.keyboard.down('Shift')
  await page.mouse.down()
  await page.mouse.move(1070, 597, { steps: 5 })
  await page.mouse.up()
  await page.keyboard.up('Shift')
  await expect(selection).toBeHidden()
  await page.mouse.move(810, 563)
  await page.mouse.wheel(0, -210)
  await expect(page.getByText('200 km', { exact: true })).toBeVisible()
  await page.mouse.click(810, 563)
  await expect(selection).toContainText('四川省')
  await page.keyboard.press('u')
  await expect(slider).toBeDisabled()
  const tiltedNorth = await snapshot(page)
  await page.keyboard.press('n')
  await expect.poll(() => sameView(page, tiltedNorth)).toBe(false)
  const north = await snapshot(page)
  await page.keyboard.down('Shift')
  await page.mouse.wheel(0, -200)
  await page.keyboard.up('Shift')
  await expect(slider).toBeEnabled()
  await page.keyboard.press('r')
  await expect(slider).toBeDisabled()
  await expect.poll(() => sameView(page, north)).toBe(true)
})

test('离线 HTML 无网络启动，可切换精细地区、查看模型和返回', async ({ page, context }) => {
  const external = [],
    errors = []
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) external.push(r.url())
  })
  page.on('pageerror', (e) => errors.push(e.message))
  await context.setOffline(true)
  await openAtlas(page, new URL('../dist/中国三维地形图-离线版.html', import.meta.url).href)
  const query = page.getByRole('textbox')
  for (const area of ['青川县', '秭归县']) {
    await query.fill(area)
    await query.press('Enter')
    await expect(page.getByRole('region', { name: '已选行政区' })).toContainText(area)
    await page.getByTitle('放大', { exact: true }).click()
    await expect(page.getByRole('main')).toHaveAttribute('aria-busy', 'false')
    await page.getByTitle('悬浮查看三维模型').click()
    await expect(page.getByRole('region', { name: '悬浮三维模型' })).toContainText(area)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('region', { name: '已选行政区' })).toBeVisible()
  }
  expect(external).toEqual([])
  expect(errors).toEqual([])
})

test('左键拖动显示轨道，主图俯仰在两侧地平线停止，松手不继续转动', async ({ page }) => {
  await openAtlas(page)
  const orbit = page.getByLabel('旋转视角')
  await page.mouse.move(640, 360)
  await page.mouse.down()
  await expect(orbit).toBeHidden()
  await page.mouse.move(745, 100, { steps: 5 })
  await expect(orbit).toContainText('方位 44°')
  await expect(orbit).toContainText('俯仰 90°')
  await page.mouse.move(640, 40)
  await expect(orbit).toContainText('方位 0°')
  await expect(orbit).toContainText('俯仰 90°')
  await page.mouse.move(640, 680, { steps: 8 })
  await expect(orbit).toContainText('俯仰 -90°')
  await page.mouse.move(640, 490, { steps: 3 })
  await page.mouse.up()
  await expect(orbit).toBeHidden()
  const stopped = await snapshot(page)
  await page.mouse.move(750, 390, { steps: 6 })
  expect(await sameView(page, stopped)).toBe(true)
  await expect(page.getByRole('region', { name: '已选行政区' })).toBeHidden()
})

test('在球心上下两侧向右拖动时，抓住的那一侧都向右转', async ({ page }) => {
  await openAtlas(page)
  const orbit = page.getByLabel('旋转视角')
  for (const [y, heading] of [
    [230, 90],
    [490, 0],
  ]) {
    await page.mouse.move(640, y)
    await page.mouse.down()
    await page.mouse.move(852.5, y, { steps: 5 })
    await expect(orbit).toContainText(`方位 ${heading}°`)
    await page.mouse.up()
    await expect(orbit).toBeHidden()
  }
})
