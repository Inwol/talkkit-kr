# TalkKit KR

[한국어](README.md) · **English** · [MIT](LICENSE)

Add a chat button to your website and reply from a self-hosted inbox. Highlight conversations left unread for three minutes, write private notes and see read receipts.

![TalkKit KR demo](docs/preview.png)

## Quick start

Use Node.js 24.12+ and npm. The interface is in Korean. The sample uses fictional data.

```sh
git clone https://github.com/Inwol/talkkit-kr.git
cd talkkit-kr
npm ci
npm run demo
```

Open the full **DEMO** URL printed in the terminal, including the fragment. Keep this link private.

## Try a conversation

1. Choose **위젯 체험** in the inbox and **상담하기** in the new tab. Start a conversation using an alias. The standalone visitor page is `/chat`.
2. Select that conversation in the inbox. Reply with **보내기**. Select **내부 메모** for an operator-only note. The button changes to **메모 저장**. Check the mode before sending.
3. **상담 종료** closes the conversation. **다시 열기** reopens it. Visitors may copy a personal return link valid for 30 days. Expiration leaves the operator archive intact.

## Embed the widget

The default port is 3414. Set `PUBLIC_ORIGIN=https://chat.example.org` and `EMBED_ORIGINS=https://www.example.org` on the chat server. Add this tag to the allowed site.

```html
<script defer src="https://chat.example.org/widget.js"></script>
```

- Separate allowed origins with commas. The default permits embedding only on the same origin. Allow the chat host for scripts, styles and frames in the parent site’s content security policy. If third-party storage is blocked, copy the return link before refreshing.
- Disable proxy buffering on the `GET /api/events` stream. The client retries disconnected streams and also reloads every 25 seconds. Three-minute reminders appear in the inbox only. No external notifications are sent.
- Up to 250 event streams per server and 500 messages per conversation including notes. Each message holds up to 1,500 characters. Single operator, text only. No automatic deletion or multi-server synchronization. See [API examples](test/service.test.js).

## Self-hosting

Run `npm start` to initialize `data/app.sqlite` and `data/admin.key`. Open the printed address and paste the key from the file. Demo mode uses memory and discards changes on exit.

- Configure `PORT` and `DATA_DIR` as needed. A securely generated `ADMIN_TOKEN` of 40–128 letters, digits, underscores or hyphens overrides the file.
- The server binds to 127.0.0.1. For remote access, put an HTTPS reverse proxy on the same machine, preserve the Host header and set an origin without a path, e.g. `PUBLIC_ORIGIN=https://example.org`. Set this before generating links.
- Intended for one operator. Possession of the admin key or a guest link grants access. Keys are stored in the browser tab. Avoid shared devices. Files are plaintext. Restrict admin access, protect backups, define a retention and deletion policy and rate-limit requests at the proxy before using real records.

## Tests

```sh
npx playwright install chromium
npm test
npm run test:ui
```

On a minimal Linux host, use `npx playwright install --with-deps chromium` to install browser dependencies.
