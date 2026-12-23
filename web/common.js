export const $ = (s) => document.querySelector(s)
export const esc = (x) =>
  String(x ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
export function save(data, name) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([data]))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
const storage = 'talkkit-kr:' + location.pathname
let memoryKey = ''
const session = {
  setItem(id, k) {
    memoryKey = k
    try {
      sessionStorage.setItem(id, k)
    } catch {}
  },
  getItem(id) {
    try {
      return sessionStorage.getItem(id) || memoryKey
    } catch {
      return memoryKey
    }
  },
  removeItem(id) {
    memoryKey = ''
    try {
      sessionStorage.removeItem(id)
    } catch {}
  },
}
export const remember = (k) => session.setItem(storage, k)
const incoming = location.hash.slice(1)
if (incoming) {
  session.setItem(storage, incoming)
  history.replaceState(null, '', location.pathname)
}
export const key = () => session.getItem(storage) || ''
export const login = (k) => {
  session.setItem(storage, k.trim())
  location.reload()
}
export const logout = () => {
  session.removeItem(storage)
  location.reload()
}
export const when = (n) =>
  new Date(n).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Seoul' })
export async function api(path, body) {
  const r = await fetch('/api/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key() },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
    redirect: 'error',
  })
  if (!r.ok) throw Object.assign(Error((await r.json()).error), { status: r.status })
  if (r.headers.get('content-type') === 'application/pdf') return r.blob()
  return r.json()
}
export function error(e) {
  const el = $('#error')
  el.textContent = e?.message || String(e)
  el.scrollIntoView({ block: 'nearest' })
}
export const html = (s) => {
  $('#root').innerHTML = s
}
export const values = (form) => Object.fromEntries(new FormData(form))
export function signIn(msg = '') {
  html(
    '<section class="center"><h1>관리자 로그인</h1><p>데모에서는 터미널의 DEMO 링크를 열어주세요. 직접 설치했다면 발급된 관리자 키를 사용하세요.</p><form id="login"><label>관리자 키<input type="password" required name="token" autocomplete="off"></label><button class="wide primary">로그인</button></form></section>',
  )
  $('#login').onsubmit = (e) => {
    e.preventDefault()
    login(values(e.target).token)
  }
  if (msg) error(msg)
}
export function link(url, name = '열기') {
  return (
    '<div class="row"><a class="btn" target="_blank" rel="noreferrer noopener" href="' +
    esc(url) +
    '">' +
    esc(name) +
    '</a><button type="button" data-copy="' +
    esc(url) +
    '">링크 복사</button></div>'
  )
}
export function on(selector, fn) {
  document.addEventListener('click', async (e) => {
    const el = e.target.closest(selector)
    if (!el || el.disabled) return
    e.preventDefault()
    el.disabled = true
    $('#error').textContent = ''
    try {
      await fn(el)
    } catch (err) {
      error(err)
    } finally {
      el.disabled = false
    }
  })
}
export function submit(selector, fn) {
  document.addEventListener('submit', async (e) => {
    const f = e.target
    if (!f.matches(selector)) return
    e.preventDefault()
    if (f.dataset.busy) return
    f.dataset.busy = '1'
    $('#error').textContent = ''
    try {
      await fn(values(f), f)
    } catch (err) {
      error(err)
    } finally {
      delete f.dataset.busy
    }
  })
}
on('[data-copy]', async (el) => {
  await navigator.clipboard.writeText(el.dataset.copy)
  el.textContent = '복사 완료'
})
on('#logout', logout)
export async function boot(fn) {
  try {
    const { demo } = await api('info')
    if (demo) $('#tag').textContent = '체험 모드'
    if (location.pathname === '/' && !key()) return signIn()
    if (location.pathname === '/') $('#logout').hidden = false
    await fn()
  } catch (e) {
    if (e.status === 401 && location.pathname === '/') signIn(e)
    else error(e)
  }
}
