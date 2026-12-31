// 로고 원본(assets/MadB_logo_green.png)에서 사이트 로고·파비콘·PWA 아이콘·링크 미리보기 이미지를 만든다.
// 실행: npm run icons  (Playwright의 Chromium으로 그린다. 별도 이미지 라이브러리 없음)
import { chromium } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const SRC = 'assets/MadB_logo_green.png'
const WHITE = '#ffffff'
const CREAM = '#f7f6ef'

// name, 폭, 높이, 배경(null=투명), 로고가 차지하는 폭 비율, 모서리 둥글기 비율
const TARGETS = [
  ['public/logo.png', 600, null, null, 1, 0],
  ['public/favicon-32.png', 32, 32, WHITE, 0.94, 0.2],
  ['public/favicon-48.png', 48, 48, WHITE, 0.94, 0.2],
  ['public/icons/apple-touch-icon.png', 180, 180, WHITE, 0.86, 0],
  ['public/icons/icon-192.png', 192, 192, WHITE, 0.86, 0.18],
  ['public/icons/icon-512.png', 512, 512, WHITE, 0.86, 0.18],
  // maskable: 기기가 가장자리를 잘라도 로고가 남도록 가운데 60% 안에 둔다
  ['public/icons/icon-maskable-512.png', 512, 512, WHITE, 0.6, 0],
  ['public/og-image.png', 1200, 630, CREAM, 0.62, 0],
]

const data = readFileSync(SRC).toString('base64')
const browser = await chromium.launch()
const page = await browser.newPage()
const out = await page.evaluate(
  async ({ data, targets }) => {
    const img = new Image()
    img.src = 'data:image/png;base64,' + data
    await img.decode()
    // 투명 여백을 잘라 낸 실제 로고 영역
    const c0 = document.createElement('canvas')
    c0.width = img.width
    c0.height = img.height
    const x0 = c0.getContext('2d')
    x0.drawImage(img, 0, 0)
    const px = x0.getImageData(0, 0, c0.width, c0.height).data
    let l = c0.width,
      t = c0.height,
      r = 0,
      b = 0
    for (let y = 0; y < c0.height; y++)
      for (let x = 0; x < c0.width; x++)
        if (px[(y * c0.width + x) * 4 + 3] > 16) {
          if (x < l) l = x
          if (x > r) r = x
          if (y < t) t = y
          if (y > b) b = y
        }
    const sw = r - l + 1,
      sh = b - t + 1
    return targets.map(([name, w, h, bg, ratio, radius]) => {
      const lw = Math.round(w * ratio)
      const lh = Math.round((lw * sh) / sw)
      const H = h ?? lh
      const c = document.createElement('canvas')
      c.width = w
      c.height = H
      const x = c.getContext('2d')
      x.imageSmoothingQuality = 'high'
      if (bg) {
        x.fillStyle = bg
        x.beginPath()
        x.roundRect(0, 0, w, H, radius * w)
        x.fill()
      }
      x.drawImage(img, l, t, sw, sh, Math.round((w - lw) / 2), Math.round((H - lh) / 2), lw, lh)
      return [name, c.toDataURL('image/png').split(',')[1], w, H]
    })
  },
  { data, targets: TARGETS },
)
await browser.close()
mkdirSync('public/icons', { recursive: true })
for (const [name, b64, w, h] of out) {
  writeFileSync(name, Buffer.from(b64, 'base64'))
  console.log(`${name} ${w}x${h}`)
}
