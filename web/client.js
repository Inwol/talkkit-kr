import { $, esc, api, html, boot, on, submit, key, remember, logout, error, when } from './common.js'
const admin = location.pathname === '/'
const prefix = admin ? 'admin/' : ''
let id = '',
  revision = 0,
  streaming = false
const drafts = new Map()
const actions = () =>
  '<form id="send"><label><textarea name="text" rows="2" maxlength="1500" placeholder="메시지를 입력하세요" required></textarea></label><div class="row spread">' +
  (admin
    ? '<label class="muted"><input type="checkbox" name="note"> 내부 메모</label>'
    : '<small>민감한 정보는 입력하지 마세요.</small>') +
  '<button class="primary">보내기</button></div></form>'
const pane =
  '<div class="row spread"><h2 id="name"></h2>' +
  (admin ? '<button id="close"></button>' : '') +
  '</div><div id="log" role="log"></div><p id="closed" hidden>상담이 종료되었습니다.</p>' +
  actions()
function layout() {
  html(
    admin
      ? '<div class="banner row spread"><div><small>실시간 고객 지원</small><h1>상담 받은편지함</h1><small id="stats"></small></div><div class="row"><a class="btn" target="_blank" rel="noopener" href="/chat">방문자 화면 ↗</a><a class="btn" target="_blank" rel="noopener" href="/example.html">위젯 체험 ↗</a></div></div><div class="desk"><section><h2>대화 목록</h2><div id="rooms"></div></section><section><p id="empty">대화를 선택하면 여기에 메시지가 표시됩니다.</p><div id="pane" hidden>' +
          pane +
          '</div></section></div>'
      : '<section class="guest">' +
          pane +
          '<div class="row pad"><button id="copy">다시 접속할 링크 복사</button><button id="leave">나가기</button></div><small id="expiry"></small></section>',
  )
  if (admin)
    $('[name=note]').onchange = () => {
      const note = $('[name=note]').checked
      $('#send button').textContent = note ? '메모 저장' : '보내기'
      $('#send').classList.toggle('private', note)
    }
}
function switchTo(room) {
  if (id) drafts.set(id, { value: $('[name=text]').value, note: $('[name=note]').checked })
  id = room
  revision++
  const draft = drafts.get(id)
  $('[name=text]').value = draft?.value || ''
  $('[name=note]').checked = draft?.note || false
  $('[name=note]').onchange()
  $('#pane').hidden = true
  $('#log').innerHTML = ''
}
function renderList(rooms) {
  $('#stats').textContent =
    '상담 중 ' +
    rooms.filter((r) => !r.closed).length +
    '건 · 미확인 ' +
    rooms.filter((r) => r.unread).length +
    '건 · 3분 이상 대기 ' +
    rooms.filter((r) => r.remind).length +
    '건'
  $('#rooms').innerHTML =
    rooms
      .map(
        (r) =>
          '<button class="room ' +
          (r.id === id ? 'selected' : '') +
          '" data-room="' +
          r.id +
          '"><span class="row spread"><b>' +
          esc(r.name) +
          '</b>' +
          (r.closed
            ? '<small>종료</small>'
            : r.unread
              ? '<span class="' +
                (r.remind ? 'bad' : 'pill') +
                '">' +
                (r.remind ? '3분 이상 · ' : '') +
                r.unread +
                '</span>'
              : '') +
          '</span><small>' +
          esc(r.preview) +
          '</small><small>' +
          when(r.updated) +
          '</small></button>',
      )
      .join('') || '<p>새 문의를 기다리는 중입니다.</p>'
}
async function refresh() {
  const run = ++revision
  if (admin) {
    const { rooms } = await api('admin/list')
    if (run !== revision) return
    renderList(rooms)
    if (!id) return
  }
  const room = await api(admin ? 'admin/room?id=' + encodeURIComponent(id) : 'room')
  if (run !== revision) return
  if (admin) {
    $('#pane').hidden = false
    $('#empty').hidden = true
    $('#close').textContent = room.closed ? '다시 열기' : '상담 종료'
    $('#close').dataset.next = String(!room.closed)
  } else $('#expiry').textContent = '링크 만료 · ' + when(room.expires) + ' KST'
  $('#name').textContent = admin ? room.name : room.name + ' 님의 상담'
  $('#closed').hidden = !room.closed
  $('#send').hidden = room.closed
  const log = $('#log'),
    atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40
  const markup = room.messages
    .map((m) => {
      const note = m.author === 'note',
        self = m.author === (admin ? 'operator' : 'guest')
      const label = note ? '내부 메모' : m.author === 'guest' ? room.name : '상담 담당자'
      return (
        '<div class="bubble ' +
        (note ? 'memo' : self ? 'self' : '') +
        '"><small>' +
        esc(label) +
        '</small><div class="message">' +
        esc(m.text) +
        '</div><small>' +
        when(m.at) +
        (self && m.read ? ' · 읽음' : '') +
        '</small></div>'
      )
    })
    .join('')
  if (log.innerHTML !== markup) log.innerHTML = markup
  if (atEnd) log.scrollTop = log.scrollHeight
  const last = room.messages.filter((m) => m.author === (admin ? 'guest' : 'operator')).at(-1)
  if (last && !last.read && !document.hidden && atEnd && log.getBoundingClientRect().height > 0)
    await api(prefix + 'read', { through: last.id, ...(admin ? { room: id } : {}) })
}
function update() {
  refresh().catch(error)
}
async function listen() {
  if (streaming) return
  streaming = true
  setInterval(update, 25000)
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) update()
  })
  while (true) {
    try {
      const r = await fetch('/api/events', { headers: { Authorization: 'Bearer ' + key() } })
      if (!r.ok) {
        if ([404, 410].includes(r.status)) return
        throw Error()
      }
      const reader = r.body.getReader(),
        decoder = new TextDecoder()
      let pending = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        pending += decoder.decode(value, { stream: true })
        const chunks = pending.split('\n\n')
        pending = chunks.pop()
        if (chunks.some((chunk) => chunk.startsWith('data:'))) update()
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 3500))
  }
}
on('[data-room]', async (el) => {
  switchTo(el.dataset.room)
  await refresh()
})
on('#close', async (el) => {
  await api('admin/close', { room: id, closed: el.dataset.next === 'true' })
  await refresh()
})
on('#copy', async (el) => {
  await navigator.clipboard.writeText(location.origin + '/chat#' + key())
  el.textContent = '복사 완료'
})
on('#leave', logout)
submit('#send', async (v, f) => {
  const room = id
  const signature = JSON.stringify({ room, ...v })
  if (f.dataset.last !== signature) {
    f.dataset.last = signature
    f.dataset.client = crypto.randomUUID()
  }
  await api(prefix + (admin && v.note ? 'note' : 'send'), {
    clientId: f.dataset.client,
    text: v.text,
    ...(admin ? { room } : {}),
  })
  if (room === id && f.elements.text.value === v.text) f.elements.text.value = ''
  if (room !== id && drafts.get(room)?.value === v.text) drafts.delete(room)
  delete f.dataset.last
  await refresh()
  $('#log').scrollTop = $('#log').scrollHeight
})
async function connect() {
  layout()
  try {
    await refresh()
    listen()
  } catch (e) {
    if (!admin && [404, 410].includes(e.status))
      html(
        '<section><h2>이 링크로 접속할 수 없습니다.</h2><button id="leave">새 상담 시작</button></section>',
      )
    throw e
  }
}
submit('#start', async (v) => {
  const r = await api('start', v)
  remember(r.key)
  await connect()
})
boot(async () => {
  if (admin || key()) return connect()
  html(
    '<section class="guest"><h1>상담 시작</h1><p>별명과 궁금한 내용을 남겨주세요. 비밀번호나 민감한 정보는 적지 마세요.</p><form id="start"><label>별명<input required name="name" maxlength="40" placeholder="방문자"></label><label>문의 내용<textarea required name="text" maxlength="1500"></textarea></label><button class="wide primary">상담 시작하기</button></form></section>',
  )
})
