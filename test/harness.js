import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import assert from 'node:assert/strict'
import { once } from 'node:events'
export async function launch(extra = {}) {
  const child = spawn(process.execPath, ['src/server.js', ...(extra.DATA_DIR ? [] : ['--demo'])], {
    env: { ...process.env, PORT: '0', PUBLIC_ORIGIN: '', ADMIN_TOKEN: '', ...extra },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const timer = setTimeout(() => child.kill(), 15000)
  for await (const msg of createInterface({ input: child.stdout })) {
    if (extra.DATA_DIR ? !msg.includes('http://') : !/^(DEMO) http:/.test(msg)) continue
    clearTimeout(timer)
    const url = new URL(msg.split(' ').at(-1))
    const admin = extra.ADMIN_TOKEN || url.hash.slice(1)
    async function call(path, body, key = admin, status = 200, headers = {}) {
      const r = await fetch(url.origin + '/api/' + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key, ...headers },
        body: JSON.stringify(body),
      })
      if (r.status !== status)
        assert.fail(path + ' expected ' + status + ' got ' + r.status + ' ' + (await r.text()).slice(0, 100))
      return r.headers.get('content-type') === 'application/pdf'
        ? Buffer.from(await r.arrayBuffer())
        : r.json()
    }
    return {
      url: url.href,
      origin: url.origin,
      call,
      admin,
      close: async () => {
        if (child.exitCode === null && child.kill()) await once(child, 'exit')
      },
    }
  }
  clearTimeout(timer)
  throw Error('Startup failed')
}
