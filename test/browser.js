import { createServer } from 'node:http'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { launch } from './harness.js'
let widgetHost
const external = createServer((req, res) => {
  res.setHeader('content-type', 'text/html; charset=utf-8')
  res.end(
    '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><script defer src="' +
      widgetHost +
      '/widget.js"></script>',
  )
})
await new Promise((resolve) => external.listen(0, '127.0.0.1', resolve))
const embedOrigin = 'http://127.0.0.1:' + external.address().port
const app = await launch({ EMBED_ORIGINS: embedOrigin })
widgetHost = app.origin
let browser
try {
  browser = await chromium.launch()
  const problems = []
  async function open(url, width = 1280) {
    const p = await browser.newPage({ viewport: { width, height: 900 } })
    p.on('pageerror', (e) => problems.push(e.message))
    p.setDefaultTimeout(6500)
    await p.goto(url)
    return p
  }
  async function inspect(p, screenshot = false) {
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    assert.deepEqual(problems, [])
    if (screenshot && process.env.CAPTURE === '1') await p.screenshot({ path: 'docs/preview.png' })
  }
  const p = await open(app.url)
  await p.waitForSelector('.room')
  await p.locator('.room').filter({ hasText: '방문자 B' }).click()
  await p.waitForSelector('#send')
  await p.fill('#send textarea', '안녕하세요. 토요일에는 오전 10시부터 상담을 받습니다.')
  await p.click('#send button')
  await p.waitForSelector('.self')
  await p.check('[name=note]')
  await p.fill('#send textarea', '토요일 예약 가능 여부 확인')
  await p.click('#send button')
  await p.waitForSelector('.memo')
  await inspect(p, true)
  const host = await open(embedOrigin, 390)
  await host.getByRole('button', { name: '상담하기' }).click()
  const guest = host.frameLocator('iframe')
  await guest.locator('[name=name]').fill('연습방문자')
  await guest.locator('[name=text]').fill('예약 날짜를 바꾸고 싶어요.')
  await guest.locator('#start button').click()
  await p.locator('.room').filter({ hasText: '연습방문자' }).click()
  await p.locator('#name').getByText('연습방문자').waitFor()
  assert.equal(await p.isChecked('[name=note]'), false)
  await p.fill('#send textarea', '어느 날짜가 편하세요?')
  await p.click('#send button')
  await guest.getByText('어느 날짜가 편하세요?').waitFor()
  await p.check('[name=note]')
  await p.fill('#send textarea', '비공개 메모')
  await p.click('#send button')
  await p.locator('.memo').waitFor()
  await guest.locator('#send textarea').fill('다음 주가 좋아요.')
  await guest.locator('#send button').click()
  await p.locator('#log').getByText('다음 주가 좋아요.').waitFor()
  assert.equal(await guest.locator('.memo').count(), 0)
  assert.ok(await guest.locator('body').evaluate((el) => el.scrollWidth <= innerWidth))
  await p.click('#close')
  await guest.locator('#closed').waitFor()
  await p.click('#close')
  await guest.locator('#send').waitFor()
  await inspect(host)
  console.log('Browser workflow passed')
} finally {
  external.closeAllConnections()
  external.close()
  await browser?.close()
  await app.close()
}
