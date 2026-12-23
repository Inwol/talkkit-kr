import test from 'node:test'
import assert from 'node:assert/strict'
import { launch } from './harness.js'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
const suite = (name, fn) =>
  test(name, async (t) => {
    const app = await launch()
    t.after(() => app.close())
    await fn(app)
  })
suite('Protect admin routes and check request origin', async ({ call }) => {
  await call('admin/list', undefined, '', 401)
  await call('admin/list', undefined, undefined, 403, { Origin: 'https://other.invalid' })
  await call('admin/list', {}, undefined, 415, { 'Content-Type': 'text/plain' })
})

async function restart(save, verify) {
  const DATA_DIR = mkdtempSync(join(tmpdir(), 'oss-db-'))
  const env = { DATA_DIR, ADMIN_TOKEN: randomBytes(32).toString('base64url') }
  let app
  try {
    app = await launch(env)
    const value = await save(app)
    await app.close()
    app = await launch(env)
    await verify(app, value)
  } finally {
    await app?.close()
    rmSync(DATA_DIR, { recursive: true, force: true })
  }
}
import { summary } from '../src/service.js'
import { randomUUID } from 'node:crypto'
const first = { name: 'A', text: '테스트 문의' }
const message = (text) => ({ text, clientId: randomUUID() })
test('Three-minute unread threshold resets after reading', () => {
  const r = { messages: [{ at: 100, text: 'test', author: 'guest', seq: 1 }], adminRead: 0 }
  assert.equal(summary(r, 180099).remind, false)
  assert.equal(summary(r, 180100).remind, true)
  assert.equal(summary({ ...r, adminRead: 1 }, 180101).remind, false)
  assert.equal(summary({ ...r, closed: true }, 180101).remind, false)
})
suite(
  'Guest isolation, staff notes, read receipts, duplicate retries, close and resume',
  async ({ call }) => {
    const { key: a } = await call('start', first, '')
    const { key: b } = await call('start', { name: 'B', text: '별도 문의' }, '')
    const room = (await call('admin/list')).rooms.find((r) => r.name === 'A').id
    await call('admin/list', undefined, a, 401)
    await call('room', undefined, '', 404)
    await call('send', { room, ...message('X') }, b, 403)
    await call('admin/note', { room, ...message('메모') }, a, 401)
    await call('admin/note', { room, ...message('비공개') })
    const visible = await call('room', undefined, a)
    assert.equal(visible.messages.length, 1)
    assert.equal((await call('room?id=' + room, undefined, b)).name, 'B')
    const through = visible.messages[0].id
    await call('admin/read', { room, through })
    assert.equal((await call('room', undefined, a)).messages[0].read, true)
    const reply = { room, ...message('답변') }
    const response = await call('admin/send', reply)
    assert.equal((await call('admin/send', reply)).id, response.id)
    await call('admin/send', { ...reply, text: '다름' }, undefined, 409)
    await call('read', { through: response.id }, b, 400)
    await call('read', { through: response.id }, a)
    assert.equal((await call('admin/room?id=' + room)).messages.at(-1).read, true)
    await call('admin/close', { room, closed: true })
    await call('send', message('차단'), a, 409)
    await call('admin/close', { room, closed: false })
    await call('send', message('추가'), a)
    assert.equal((await call('room', undefined, b)).messages.length, 1)
    assert.equal((await call('room', undefined, a)).messages.length, 3)
  },
)
suite('Authenticated event stream signals changes without message bodies', async ({ call, origin }) => {
  const { key } = await call('start', first, '')
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), 3000)
  try {
    const stream = await fetch(origin + '/api/events', {
      headers: { Authorization: 'Bearer ' + key },
      signal: abort.signal,
    })
    const reader = stream.body.getReader()
    const read = async () => new TextDecoder().decode((await reader.read()).value)
    assert.equal(await read(), 'data: ready\n\n')
    await call('send', message('private text'), key)
    assert.equal(await read(), 'data: refresh\n\n')
  } finally {
    abort.abort()
    clearTimeout(timer)
  }
})
test('Stored chat survives restart', () =>
  restart(
    ({ call }) => call('start', first, ''),
    async ({ call }, { key }) =>
      assert.equal((await call('room', undefined, key)).messages[0].text, first.text),
  ))
import { create } from '../src/service.js'
import { Store } from '../src/core.js'
import { mock } from 'node:test'
test('New visitors must obtain a fresh token after 30 days', async () => {
  const db = new Store(':memory:')
  const { handle } = create({ db, demo: false })
  const { key } = handle({ path: 'start', post: true, body: first })
  const realNow = Date.now()
  const clock = mock.method(Date, 'now', () => realNow + 31 * 86400000)
  try {
    assert.throws(() => handle({ path: 'room', post: false, key }), { status: 410 })
  } finally {
    clock.mock.restore()
    db.close()
  }
})
