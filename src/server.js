import { start, check } from './core.js'
import { create } from './service.js'
const frameOrigins = (process.env.EMBED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)
for (const value of frameOrigins) {
  const u = new URL(value)
  check(
    u.origin === value && (u.protocol === 'https:' || (u.protocol === 'http:' && u.hostname === '127.0.0.1')),
    'EMBED_ORIGINS 주소를 확인하세요.',
  )
}
await start({
  name: 'TalkKit KR',
  port: 3414,
  create,
  frameOrigins,
  paths: ['/chat'],
  scripts: ['widget.js', 'widget.css', 'example.html'],
})
