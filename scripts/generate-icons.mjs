// PWA 아이콘 생성 (외부 의존성 없음): 초록 배경 + 연한 노랑 농구공
// 실행: node scripts/generate-icons.mjs
import { writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'

const GREEN = [21, 128, 61]
const YELLOW = [254, 240, 138]
const LINE = [20, 83, 45]

function crc32(buf) {
  let c,
    crc = 0xffffffff
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    crc = (crc >>> 8) ^ c
  }
  return (crc ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
function png(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size)
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x, y)
      const o = y * (size * 4 + 1) + 1 + x * 4
      raw[o] = r
      raw[o + 1] = g
      raw[o + 2] = b
      raw[o + 3] = a
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/** ballScale: 공 반지름 비율 (maskable은 안전 영역 안쪽으로 작게), rounded: 모서리 둥글게 */
function icon(size, { ballScale = 0.36, rounded = 0.22, transparentCorners = true } = {}) {
  const c = size / 2,
    R = size * ballScale,
    w = Math.max(2, size * 0.022)
  return png(size, (x, y) => {
    const px = x + 0.5,
      py = y + 0.5
    // 둥근 사각형 배경
    const rr = size * rounded
    const dx = Math.max(rr - px, 0, px - (size - rr)),
      dy = Math.max(rr - py, 0, py - (size - rr))
    if (transparentCorners && rounded > 0 && dx * dx + dy * dy > rr * rr) return [0, 0, 0, 0]
    const X = px - c,
      Y = py - c,
      d = Math.hypot(X, Y)
    if (d > R) return [...GREEN, 255]
    if (d > R - w) return [...LINE, 255]
    // 농구공 선: 세로·가로 중심선, 양쪽 곡선
    const onV = Math.abs(X) < w / 2
    const onH = Math.abs(Y) < w / 2
    const curve = (side) => Math.abs(Math.hypot(X - side * R * 1.25, Y) - R * 0.95) < w / 2
    if (onV || onH || curve(1) || curve(-1)) return [...LINE, 255]
    return [...YELLOW, 255]
  })
}

writeFileSync('public/icons/icon-192.png', icon(192))
writeFileSync('public/icons/icon-512.png', icon(512))
writeFileSync(
  'public/icons/icon-maskable-512.png',
  icon(512, { ballScale: 0.28, rounded: 0, transparentCorners: false }),
)
writeFileSync('public/icons/apple-touch-icon.png', icon(180, { rounded: 0, transparentCorners: false }))
console.log('icons generated')
