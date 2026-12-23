import { createServer } from 'node:http'
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
export const token = () => randomBytes(32).toString('base64url')
export const hash = (v) => createHash('sha256').update(v).digest('hex')
export const uuid = randomUUID
export function check(ok, msg = '입력값을 확인하세요.', status = 400) {
  if (!ok) throw Object.assign(new Error(msg), { status })
}
export function str(v, n = 120, min = 1) {
  check(
    typeof v === 'string' &&
      v.trim().length >= min &&
      v.length <= n &&
      !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v),
  )
  return v.trim()
}
export class Store {
  constructor(file) {
    this.db = new DatabaseSync(file)
    this.db.exec(
      'PRAGMA journal_mode=WAL; PRAGMA busy_timeout=2000; CREATE TABLE IF NOT EXISTS items (kind TEXT,id TEXT,body TEXT NOT NULL,PRIMARY KEY(kind,id));',
    )
  }
  put(k, id, v) {
    this.db
      .prepare('INSERT INTO items VALUES(?,?,?) ON CONFLICT(kind,id) DO UPDATE SET body=excluded.body')
      .run(k, id, JSON.stringify(v))
    return v
  }
  find(k, id) {
    const r = this.db.prepare('SELECT body FROM items WHERE kind=? AND id=?').get(k, id)
    return r && JSON.parse(r.body)
  }
  get(k, id) {
    const v = this.find(k, id)
    check(v, '항목이 없거나 링크가 올바르지 않습니다.', 404)
    return v
  }
  all(k) {
    return this.db
      .prepare('SELECT body FROM items WHERE kind=? ORDER BY rowid DESC')
      .all(k)
      .map((r) => JSON.parse(r.body))
  }
  tx(fn) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const v = fn()
      if (v instanceof Promise) throw Error()
      this.db.exec('COMMIT')
      return v
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
  }
  close() {
    this.db.close()
  }
}
export async function start({ name, port, create, paths = [], scripts = [], frameOrigins = [] }) {
  process.umask(0o077)
  const demo = process.argv.includes('--demo')
  const dir = process.env.DATA_DIR || 'data'
  let admin = demo ? token() : process.env.ADMIN_TOKEN
  if (!demo) {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    if (!admin) {
      const file = join(dir, 'admin.key')
      if (!existsSync(file)) writeFileSync(file, token(), { flag: 'wx', mode: 0o600 })
      admin = readFileSync(file, 'utf8').trim()
      console.log('관리자 키 파일 · ' + file)
    }
  }
  check(/^[\w-]{40,128}$/.test(admin), '관리자 키 형식을 확인하세요.')
  const db = new Store(demo ? ':memory:' : join(dir, 'app.sqlite'))
  const files = new Map(
    ['index.html', 'style.css', 'client.js', 'common.js', ...scripts].map((f) => [
      '/' + f,
      readFileSync('web/' + f),
    ]),
  )
  let origin, app
  const limits = new Map()
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Robots-Tag', 'noindex, nofollow')
    function send(status, content, type = 'application/json; charset=utf-8') {
      if (res.writableEnded) return
      res.writeHead(status, { 'Content-Type': type })
      res.end(type.startsWith('application/json') ? JSON.stringify(content) : content)
    }
    try {
      check(app && req.headers.host === new URL(origin).host, '서버 주소를 확인하세요.', 403)
      const url = new URL(req.url, origin),
        path = url.pathname
      const framed = path === '/chat'
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-src 'self'; form-action 'self'; frame-ancestors " +
          (framed ? ["'self'", ...frameOrigins].join(' ') : "'none'"),
      )
      if (!framed) res.setHeader('X-Frame-Options', 'DENY')
      if (!path.startsWith('/api/')) {
        const f = path === '/' || paths.includes(path) ? '/index.html' : path
        check(files.has(f) && req.method === 'GET', '페이지가 없습니다.', 404)
        return send(
          200,
          files.get(f),
          f.endsWith('.js')
            ? 'text/javascript; charset=utf-8'
            : f.endsWith('.css')
              ? 'text/css; charset=utf-8'
              : 'text/html; charset=utf-8',
        )
      }
      const post = req.method === 'POST'
      check(post || req.method === 'GET', '지원하지 않는 메서드입니다.', 405)
      check(!req.headers.origin || req.headers.origin === origin, '요청 출처가 다릅니다.', 403)
      const key = req.headers.authorization?.match(/^Bearer ([\w-]{20,150})$/)?.[1] || ''
      const isAdmin = timingSafeEqual(Buffer.from(hash(key)), Buffer.from(hash(admin)))
      const now = Date.now()
      if (!isAdmin) {
        const ip = req.socket.remoteAddress,
          scope = ip + (path.startsWith('/api/admin/') ? 'admin' : path === '/api/start' ? 'new' : 'guest')
        let rate = limits.get(scope)
        if (limits.size > 2048) for (const [k, v] of limits) if (v.until <= now) limits.delete(k)
        if (!rate || rate.until <= now) {
          rate = { n: 0, until: now + 60000 }
          limits.set(scope, rate)
        }
        check(
          ++rate.n <= (scope.endsWith('admin') ? 30 : scope.endsWith('new') ? 20 : 1200),
          '잠시 후 다시 시도하세요.',
          429,
        )
      }
      if (path.startsWith('/api/admin/')) check(isAdmin, '관리자 키를 확인하세요.', 401)
      let body
      if (post) {
        check(
          req.headers['content-type']?.split(';')[0] === 'application/json',
          'JSON만 사용할 수 있습니다.',
          415,
        )
        let size = 0
        const chunks = []
        for await (const chunk of req) {
          size += chunk.length
          check(size <= 6 * 1024 * 1024, '요청 용량을 초과했습니다.', 413)
          chunks.push(chunk)
        }
        try {
          body = JSON.parse(Buffer.concat(chunks).toString())
        } catch {
          check(false, '잘못된 JSON입니다.')
        }
        check(body && typeof body === 'object' && !Array.isArray(body))
      }
      if (path === '/api/info' && !post) return send(200, { demo })
      const result = await app.handle({
        path: path.slice(5),
        params: url.searchParams,
        body,
        key,
        isAdmin,
        post,
        now,
        req,
        res,
      })
      if (result === undefined) return
      if (Buffer.isBuffer(result)) {
        res.setHeader('Content-Disposition', 'attachment; filename="document.pdf"')
        return send(200, result, 'application/pdf')
      }
      send(200, result)
    } catch (e) {
      if (res.headersSent) return res.end()
      const status = Number.isInteger(e.status) && e.status >= 400 && e.status <= 599 ? e.status : 500
      send(status, { error: status === 500 ? '요청을 처리하지 못했습니다.' : e.message })
    }
  })
  await new Promise((resolve, reject) =>
    server.once('error', reject).listen(Number(process.env.PORT ?? port), '127.0.0.1', resolve),
  )
  const local = 'http://127.0.0.1:' + server.address().port
  origin = demo ? local : process.env.PUBLIC_ORIGIN || local
  check(
    origin === local || (new URL(origin).origin === origin && origin.startsWith('https:')),
    'PUBLIC_ORIGIN은 경로 없는 HTTPS 주소를 사용하세요.',
  )
  app = await create({ db, dir, demo, origin })
  console.log(name + ' ' + origin + '/')
  if (demo) console.log('DEMO ' + origin + '/#' + admin)
  for (const sig of ['SIGTERM', 'SIGINT'])
    process.once(sig, () => {
      server.closeAllConnections()
      server.close()
      db.close()
      process.exit(0)
    })
}
