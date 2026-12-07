import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

test('Global email forms protect session credentials and send only approved requests upstream', async t => {
  t.mock.property(process, 'env', { ...process.env, SITE_URL: 'https://global.example.test' })
  const vite = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    configFile: false,
    server: { middlewareMode: true, ws: false, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  })
  t.after(() => vite.close())
  const { globalAccount } = await vite.ssrLoadModule('/src/features/global/account.server.ts')
  const token = 'a'.repeat(64)
  const id = 'd42fd41a-90b6-46f0-9a2a-e0e0b24f5def'
  const upstream = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.match(url.pathname, /^\/api\/v1\/global-reader\//)
    switch (url.pathname.split('/').at(-1)) {
      case 'code':
        assert.deepEqual(JSON.parse(options.body), { email: 'reader@example.test' })
        return new Response(null, { status: 204 })
      case 'verify':
        assert.deepEqual(JSON.parse(options.body), { email: 'reader@example.test', code: '123456' })
        return Response.json({ token })
      case 'session':
        assert.equal(options.headers.Authorization, 'Bearer ' + token)
        return Response.json({ id })
      case 'logout':
        assert.equal(options.headers.Authorization, 'Bearer ' + token)
        assert.equal(options.headers['X-Reader-ID'], id)
        return new Response(null, { status: 204 })
      default:
        assert.fail('Unexpected upstream action')
    }
  })
  const url = 'https://global.example.test/en/account'
  const post = (values, headers = {}) => globalAccount(new Request(url, {
    method: 'POST',
    headers: { Origin: new URL(url).origin, ...headers },
    body: new URLSearchParams(values),
  }))
  const legacy = await globalAccount(new Request(url, { headers: { Cookie: 'folio_reader=' + token } }))
  assert.match(await legacy.text(), /Sign in with email/)
  assert.equal((await post({ action: 'code' }, { Origin: 'https://foreign.example.test' })).status, 403)
  assert.equal(upstream.mock.callCount(), 0)

  const email = 'reader@example.test'
  const issued = await post({ action: 'code', email })
  assert.match(await issued.text(), /six-digit code/)
  assert.match(issued.headers.get('Cache-Control'), /no-store/)
  const verified = await post({ action: 'verify', email, code: '123456' })
  assert.equal(verified.status, 303)
  assert.equal(verified.headers.get('Location'), '/en/account')
  assert.match(verified.headers.get('Set-Cookie'), /^__Host-folio_global_reader=[a-f0-9]+;.*Path=\/; HttpOnly; Secure; SameSite=Lax$/)
  assert.equal(await verified.text(), '')

  const cookie = '__Host-folio_global_reader=' + token
  const session = await globalAccount(new Request(url, { headers: { Cookie: cookie } }))
  assert.match(await session.text(), /You’re signed in/)
  const logout = await post({ action: 'logout', reader: id }, { Cookie: cookie })
  assert.equal(logout.status, 303)
  assert.match(logout.headers.get('Set-Cookie'), /Max-Age=0/)
})
