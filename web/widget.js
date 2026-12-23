;(function () {
  const origin = new URL(document.currentScript.src).origin
  function mount() {
    const host = document.createElement('div')
    const root = host.attachShadow({ mode: 'open' })
    const style = document.createElement('link')
    style.rel = 'stylesheet'
    style.href = origin + '/widget.css'
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = '상담하기'
    button.setAttribute('aria-expanded', 'false')
    let frame
    button.onclick = () => {
      if (!frame) {
        frame = document.createElement('iframe')
        frame.src = origin + '/chat'
        frame.referrerPolicy = 'no-referrer'
        frame.title = '상담 대화'
        frame.hidden = true
        root.append(frame)
      }
      frame.hidden = !frame.hidden
      button.textContent = frame.hidden ? '상담하기' : '닫기'
      button.setAttribute('aria-expanded', String(!frame.hidden))
    }
    root.append(style, button)
    document.body.append(host)
  }
  if (document.body) mount()
  else document.addEventListener('DOMContentLoaded', mount, { once: true })
})()
