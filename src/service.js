import { check, str, token, uuid, hash } from './core.js'
const ttl = 30 * 86400000
export function summary(r, now) {
  const incoming = r.messages.filter((m) => m.author === 'guest' && m.seq > r.adminRead)
  const last = r.messages.filter((m) => m.author !== 'note').at(-1)
  return {
    id: r.id,
    name: r.name,
    closed: r.closed,
    updated: last.at,
    preview: last.text.slice(0, 60),
    unread: incoming.length,
    remind: !!(!r.closed && incoming.length && now >= incoming[0].at + 180000),
  }
}
export function create({ db, demo }) {
  const streams = new Map()
  function signal(id, internal = false) {
    for (const [res, room] of streams) if (!room || (!internal && room === id)) res.write('data: refresh\n\n')
  }
  function start(name, text, at) {
    const key = token()
    const r = {
      id: uuid(),
      name: str(name, 40),
      closed: false,
      adminRead: 0,
      guestRead: 0,
      expires: at + ttl,
      messages: [{ id: uuid(), seq: 1, author: 'guest', text: str(text, 1500), at }],
    }
    db.tx(() => {
      db.put('room', r.id, r)
      db.put('key', hash(key), { id: r.id })
    })
    signal(r.id)
    return { key }
  }
  if (demo) {
    start('방문자 A', '안녕하세요. 체험 일정은 어디에서 볼 수 있나요?', Date.now() - 240000)
    start('방문자 B', '토요일에도 상담할 수 있을까요?', Date.now() - 20000)
  }
  function lookup(key, now) {
    const r = db.get('room', db.get('key', hash(key)).id)
    check(r.expires > now, '대화 링크가 만료되었습니다.', 410)
    return r
  }
  function view(r, admin) {
    return {
      name: r.name,
      closed: r.closed,
      expires: r.expires,
      messages: r.messages
        .filter((m) => admin || m.author !== 'note')
        .map((m) => ({
          id: m.id,
          text: m.text,
          author: m.author,
          at: m.at,
          read:
            m.author === 'guest'
              ? r.adminRead >= m.seq
              : m.author === 'operator'
                ? r.guestRead >= m.seq
                : false,
        })),
    }
  }
  return {
    handle({ path, post, body: b, key, now, isAdmin, params, res }) {
      if (post && path === 'start') return start(b.name, b.text, Date.now())
      if (!post && path === 'events') {
        const room = isAdmin ? null : lookup(key, now)
        check(streams.size < 250, '동시 연결 한도에 도달했습니다.', 429)
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'X-Accel-Buffering': 'no',
          'Cache-Control': 'no-cache, no-transform',
        })
        streams.set(res, room?.id || null)
        res.write('data: ready\n\n')
        const timer = setInterval(() => {
          if (room && Date.now() >= room.expires) return res.end()
          res.write(': ping\n\n')
        }, 15000)
        res.once('close', () => {
          streams.delete(res)
          clearInterval(timer)
        })
        return
      }
      if (!post && path === 'admin/list')
        return {
          rooms: db
            .all('room')
            .map((r) => summary(r, now))
            .sort((a, b) => b.updated - a.updated),
        }
      const admin = path.startsWith('admin/')
      const op = admin ? path.slice(6) : path
      check(
        (!post && op === 'room') ||
          (post && (['send', 'read'].includes(op) || (admin && ['close', 'note'].includes(op)))),
        '지원하지 않는 작업입니다.',
        404,
      )
      const r = admin ? db.get('room', str(post ? b.room : params.get('id'))) : lookup(key, Date.now())
      if (!admin) check(!b?.room, '방문자 링크로 대화방을 지정할 수 없습니다.', 403)
      if (!post) return view(r, admin)
      if (op === 'read') {
        const item = r.messages.find((m) => m.id === b.through && m.author === (admin ? 'guest' : 'operator'))
        check(item, '읽음 표시할 메시지를 확인하세요.')
        const field = admin ? 'adminRead' : 'guestRead'
        if (r[field] >= item.seq) return { ok: true }
        r[field] = item.seq
      } else if (op === 'close') {
        check(typeof b.closed === 'boolean')
        r.closed = b.closed
      } else {
        const author = op === 'note' ? 'note' : admin ? 'operator' : 'guest'
        const text = str(b.text, 1500)
        const clientId = str(b.clientId, 80, 8)
        const old = r.messages.find((m) => m.author === author && m.clientId === clientId)
        if (old) {
          check(old.text === text, '같은 ID에 다른 내용이 있습니다.', 409)
          return { id: old.id }
        }
        check(!r.closed || op === 'note', '종료된 상담입니다.', 409)
        check(r.messages.length < 500, '메시지 한도에 도달했습니다.', 409)
        r.messages.push({ id: uuid(), clientId, seq: r.messages.length + 1, text, author, at: Date.now() })
      }
      db.put('room', r.id, r)
      signal(r.id, op === 'note')
      return { ok: true, id: r.messages.at(-1).id }
    },
  }
}
