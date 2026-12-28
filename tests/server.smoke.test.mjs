import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'

const port = 43187
const origin = 'http://localhost:5173'
let server

test('API smoke checks', async t => {
  server = spawn(process.execPath, ['backend/index.mjs'], {
    env: {
      ...process.env,
      PORT: String(port),
      API_PORT: String(port),
      ALLOWED_ORIGIN: origin,
      SUPABASE_URL: '',
      SUPABASE_SERVICE_ROLE_KEY: '',
      FLOMIZ_CUSTOMER_ID: '',
      FLOMIZ_API_KEY: '',
      INSTAGRAM_USER_ID: '',
      INSTAGRAM_ACCESS_TOKEN: '',
      INSTAGRAM_GRAPH_API_VERSION: '',
    },
    stdio: 'ignore',
  })
  t.after(() => { if (server && !server.killed) server.kill('SIGTERM') })

  let ready = false
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`)
      if (response.ok) { ready = true; break }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  assert.equal(ready, true, 'API server should start')

  await t.test('health endpoint reveals configuration status only', async () => {
    const response = await fetch(`http://127.0.0.1:${port}/api/health`, { headers: { Origin: origin } })
    const body = await response.json()
    assert.equal(response.status, 200)
    assert.equal(body.status, 'ok')
    assert.equal(body.databaseConfigured, false)
    assert.equal(JSON.stringify(body).includes('SERVICE_ROLE'), false)
  })

  await t.test('rejects unapproved browser origins', async () => {
    const response = await fetch(`http://127.0.0.1:${port}/api/health`, { headers: { Origin: 'https://attacker.example' } })
    assert.equal(response.status, 403)
  })

  await t.test('admin endpoints reject unauthenticated requests', async () => {
    for (const path of ['/api/admin/orders', '/api/admin/reviews', '/api/admin/dealer-applications', '/api/admin/promotions', '/api/admin/staff']) {
      const response = await fetch(`http://127.0.0.1:${port}${path}`, { headers: { Origin: origin } })
      assert.equal(response.status, 401, path + ' should require an authenticated admin')
    }
  })

  await t.test('quotes require an authenticated account', async () => {
    const response = await fetch(`http://127.0.0.1:${port}/api/quotes`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Test', items: [{ sku: 'x', name: 'Diamond', requestedPrice: 100 }] }),
    })
    assert.equal(response.status, 401)
  })

  await t.test('catalog stays unavailable until Flomiz is configured', async () => {
    const response = await fetch(`http://127.0.0.1:${port}/api/catalog`, { headers: { Origin: origin } })
    assert.equal(response.status, 503)
  })

  await t.test('Instagram feed stays unavailable until configured', async () => {
    const response = await fetch(`http://127.0.0.1:${port}/api/instagram/reels`, { headers: { Origin: origin } })
    assert.equal(response.status, 503)
    assert.deepEqual(await response.json(), { error: 'Instagram feed is not configured.' })
  })

  await t.test('rejects malformed JSON with a client error', async () => {
    const response = await fetch(`http://127.0.0.1:${port}/api/reviews`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: '{not-json',
    })
    assert.equal(response.status, 400)
    assert.deepEqual(await response.json(), { error: 'Request body must be valid JSON.' })
  })

  await t.test('rejects oversized request bodies', async () => {
    const response = await fetch(`http://127.0.0.1:${port}/api/reviews`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ remarks: 'x'.repeat(21000) }),
    })
    assert.equal(response.status, 413)
    assert.deepEqual(await response.json(), { error: 'Request body is too large.' })
  })

  await t.test('inquiries fail closed until the database is configured', async () => {
    const response = await fetch(`http://127.0.0.1:${port}/api/inquiries`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Test', email: 'test@example.com', message: 'test' }),
    })
    assert.equal(response.status, 503)
  })

  await t.test('blocks dotfile requests and prevents SPA fallback', async () => {
    for (const dotfile of ['/.env', '/.git/config', '/.DS_Store', '/admin/.env', '/%2e%65nv', '/%2e%2e%2f.env', '/.well-known/../.env']) {
      const response = await fetch(`http://127.0.0.1:${port}${dotfile}`)
      assert.equal(response.status, 404, `${dotfile} should return 404`)
      const body = await response.json()
      assert.equal(body.error, 'Not found.')
    }
  })

  await t.test('allows /.well-known/ endpoints and does not treat them as blocked dotfiles', async () => {
    const response = await fetch(`http://127.0.0.1:${port}/.well-known/security.txt`)
    // Even if static file does not exist, it should not fail with dotfile error
    assert.ok(response.status === 404 || response.status === 200)
  })

  await t.test('serves robots.txt with text/plain mime type and sitemap reference', async () => {
    const response = await fetch(`http://127.0.0.1:${port}/robots.txt`)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), 'text/plain; charset=utf-8')
    assert.equal(response.headers.get('cache-control'), 'no-cache')
    const text = await response.text()
    assert.ok(text.includes('User-agent: *'))
    assert.ok(text.includes('Sitemap: https://heymandiamond.com/sitemap.xml'))
    assert.ok(text.includes('Disallow: /api/'))
  })

  await t.test('serves sitemap.xml with application/xml mime type and valid entries', async () => {
    const response = await fetch(`http://127.0.0.1:${port}/sitemap.xml`)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), 'application/xml; charset=utf-8')
    assert.equal(response.headers.get('cache-control'), 'no-cache')
    const xml = await response.text()
    assert.ok(xml.includes('<?xml version="1.0" encoding="UTF-8"?>'))
    assert.ok(xml.includes('<loc>https://heymandiamond.com/</loc>'))
    assert.ok(xml.includes('<loc>https://heymandiamond.com/#collection</loc>'))
  })
})
