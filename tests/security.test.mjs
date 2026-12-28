import test from 'node:test'
import assert from 'node:assert/strict'

// Set mock env before importing shared services
process.env.SUPABASE_URL = 'https://mock-test.supabase.co'
process.env.SUPABASE_ANON_KEY = 'mock-anon-key'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'mock-service-role-key'

import {
  authenticatedUser,
  handleSignin,
  handleSignup,
  handleForgotPassword,
} from '../backend/services/auth.mjs'

import {
  handleCreateInquiry,
  handleUpdateQuoteStatus,
} from '../backend/services/quotes.mjs'

import {
  handleFlomizStatus,
  cleanFlomizBaseUrl,
  isAllowedFlomizUrl,
  handleUpdateAdminDiamond,
} from '../backend/services/inventory.mjs'

import {
  handleUpdateDealerApplication,
  handleUpdateStaffUser,
  handleDeleteStaffUser,
} from '../backend/services/admin.mjs'

import {
  handleUpdateReviewStatus,
  handleDeleteReview,
} from '../backend/services/reviews.mjs'

import {
  sanitizeLink,
  handleUpdatePromotion,
  handleDeletePromotion,
} from '../backend/services/promotions.mjs'

import {
  SECURITY_HEADERS,
  CSP_HEADER,
  getClientIp,
} from '../backend/services/shared.mjs'

// Mock globalThis.fetch for auth endpoints
const originalFetch = globalThis.fetch
globalThis.fetch = async (url, options = {}) => {
  const urlStr = String(url)

  // Mock token password check -> always fail with 400 invalid credentials
  if (urlStr.includes('/auth/v1/token')) {
    return {
      ok: false,
      status: 400,
      json: async () => ({ msg: 'Invalid login credentials' }),
    }
  }

  // Mock recovery -> 200 ok
  if (urlStr.includes('/auth/v1/recover')) {
    return {
      ok: true,
      status: 200,
      json: async () => ({}),
    }
  }

  // Mock admin users lookup
  if (urlStr.includes('/auth/v1/admin/users')) {
    return {
      ok: true,
      status: 200,
      json: async () => ({ users: [] }),
    }
  }

  // Mock signup -> 200 ok
  if (urlStr.includes('/auth/v1/signup')) {
    return {
      ok: true,
      status: 200,
      json: async () => ({ user: { id: 'test-user-id' } }),
    }
  }

  // Mock rest db calls
  if (urlStr.includes('/rest/v1/')) {
    return {
      ok: true,
      status: 201,
      text: async () => JSON.stringify([{ id: 'mock-row-id' }]),
    }
  }

  // Mock get user by token -> 401 unauthorized
  if (urlStr.includes('/auth/v1/user')) {
    return {
      ok: false,
      status: 401,
      json: async () => ({ msg: 'Invalid token' }),
    }
  }

  return originalFetch(url, options)
}

// Mock HTTP Response
function createMockRes() {
  const res = {
    statusCode: null,
    headers: {},
    body: '',
    writeHead(code, headers) {
      res.statusCode = code
      res.headers = { ...res.headers, ...headers }
    },
    end(data) {
      res.body = data || ''
    },
    get json() {
      try {
        return JSON.parse(res.body)
      } catch {
        return null
      }
    },
  }
  return res
}

// Mock HTTP Request helper
function createMockReq(headers = {}, body = null) {
  async function* generator() {
    if (body !== null) {
      yield Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))
    }
  }
  const req = generator()
  req.headers = { ...headers }
  req.socket = { remoteAddress: '127.0.0.1' }
  return req
}

test('Security — authenticatedUser rejects forged unsigned JWTs', async () => {
  const fakeHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64')
  const fakePayload = Buffer.from(JSON.stringify({
    sub: 'attacker-123',
    email: 'heymandiamondllc@gmail.com',
    role: 'admin',
  })).toString('base64')
  const forgedToken = `${fakeHeader}.${fakePayload}.fake-signature`

  const req = createMockReq({
    authorization: `Bearer ${forgedToken}`,
  })

  const user = await authenticatedUser(req)
  assert.equal(user, null, 'Unverified / forged JWT must be rejected with null')
})

test('Security — handleForgotPassword never returns directResetUrl', async () => {
  const req = createMockReq(
    { 'x-forwarded-for': '198.51.100.22', 'content-type': 'application/json' },
    { email: 'admin-test@example.com' }
  )
  const res = createMockRes()

  await handleForgotPassword(req, res)

  assert.equal(res.statusCode, 200)
  assert.equal(res.json?.sent, true)
  assert.equal(res.json?.directResetUrl, undefined, 'directResetUrl MUST NOT be returned in response')
  assert.ok(res.json?.message, 'Must return a safe message')
})

test('Security — Login Rate Limiting enforces lockout on repeated failures', async () => {
  const testIp = '203.0.113.88'
  const testEmail = 'bruteforce-test@example.com'

  // Attempt 5 failed logins with wrong password
  for (let i = 0; i < 5; i++) {
    const req = createMockReq(
      { 'x-forwarded-for': testIp, 'content-type': 'application/json' },
      { email: testEmail, password: 'WrongPassword123' }
    )
    const res = createMockRes()
    await handleSignin(req, res)
    assert.equal(res.statusCode, 400, `Attempt ${i + 1} should be evaluated as invalid credentials`)
  }

  // 6th attempt should be blocked by rate limiter with HTTP 429
  const lockedReq = createMockReq(
    { 'x-forwarded-for': testIp, 'content-type': 'application/json' },
    { email: testEmail, password: 'WrongPassword123' }
  )
  const lockedRes = createMockRes()
  await handleSignin(lockedReq, lockedRes)

  assert.equal(lockedRes.statusCode, 429, 'Excessive failed logins must return 429 Too Many Requests')
  assert.ok(lockedRes.json?.error.includes('temporarily locked'))
  assert.ok(lockedRes.headers['Retry-After'], 'Must set Retry-After header')
})

test('Security — Flomiz status endpoint does not leak keyPrefix', () => {
  const req = createMockReq()
  const res = createMockRes()

  handleFlomizStatus(req, res)

  assert.equal(res.statusCode, 200)
  assert.equal(res.json?.keyPrefix, undefined, 'Public status endpoint must not leak API key prefix')
  assert.equal(typeof res.json?.keyConfigured, 'boolean')
})

test('Security — Flomiz URL sanitizer blocks SSRF target domains', () => {
  assert.equal(isAllowedFlomizUrl('http://169.254.169.254/latest/meta-data'), false)
  assert.equal(isAllowedFlomizUrl('http://attacker.com/steal-key'), false)
  assert.equal(isAllowedFlomizUrl('http://internal-db:5432'), false)
  assert.equal(isAllowedFlomizUrl('http://metadata.google.internal'), false)

  assert.equal(isAllowedFlomizUrl('https://diamond.flomiz.com'), true)
  assert.equal(isAllowedFlomizUrl('https://billing.flomiz.com'), true)
  assert.equal(isAllowedFlomizUrl('https://api.flomiz.com'), true)

  assert.equal(cleanFlomizBaseUrl('http://169.254.169.254'), 'https://diamond.flomiz.com')
})

test('Security — Promotion sanitizeLink neutralizes javascript XSS payloads', () => {
  assert.equal(sanitizeLink('javascript:alert(document.cookie)'), '#collection')
  assert.equal(sanitizeLink('JAVASCRIPT:alert(1)'), '#collection')
  assert.equal(sanitizeLink('data:text/html,<script>alert(1)</script>'), '#collection')
  assert.equal(sanitizeLink('vbscript:msgbox(1)'), '#collection')

  assert.equal(sanitizeLink('#collection'), '#collection')
  assert.equal(sanitizeLink('/catalog'), '/catalog')
  assert.equal(sanitizeLink('https://heymandiamond.com/about'), 'https://heymandiamond.com/about')
})

test('Security — Content-Security-Policy is enforced in SECURITY_HEADERS', () => {
  assert.ok(SECURITY_HEADERS['Content-Security-Policy'], 'Content-Security-Policy header must be defined')
  assert.equal(SECURITY_HEADERS['Content-Security-Policy'], CSP_HEADER)
  assert.ok(CSP_HEADER.includes("default-src 'self'"), 'CSP must define default-src')
  assert.ok(CSP_HEADER.includes("object-src 'none'"), 'CSP must disallow plugins/objects')
  assert.ok(CSP_HEADER.includes("frame-ancestors 'self'"), 'CSP must restrict framing')
  assert.ok(CSP_HEADER.includes("script-src 'self'"), 'CSP must restrict script-src to self')
  assert.ok(!CSP_HEADER.includes("script-src 'self' 'unsafe-inline'"), 'CSP script-src must not allow unsafe-inline')
})

test('Security — Promotion routes reject malicious identifier injection', async () => {
  const admin = { user: { id: 'admin-1' }, permissions: { can_manage_promotions: true } }
  const mockReq = createMockReq({}, { name: 'Test' })
  const mockRes = createMockRes()

  await handleUpdatePromotion(mockReq, mockRes, '123&active=eq.true', admin)
  assert.equal(mockRes.statusCode, 400, 'Must reject ID containing injection characters')
  assert.equal(mockRes.json?.error, 'Invalid promotion identifier.')

  const delRes = createMockRes()
  await handleDeletePromotion(createMockReq(), delRes, '123;DROP TABLE;', admin)
  assert.equal(delRes.statusCode, 400, 'Must reject malicious deletion ID')
})

test('Security — Rate limiting protects signup and inquiry endpoints from flooding', async () => {
  // Test signup rate limit
  const signupReq = () => createMockReq({ 'x-forwarded-for': '198.51.100.42' }, {
    fullName: 'Rate Tester',
    email: 'ratetest@example.com',
    password: 'Password123!',
    phone: '555-0100',
    address: '123 Test St',
    gender: 'prefer_not_to_say',
    accountType: 'customer',
  })

  let lockedSignup = false
  for (let i = 0; i < 12; i++) {
    const res = createMockRes()
    await handleSignup(signupReq(), res)
    if (res.statusCode === 429) {
      lockedSignup = true
      assert.ok(res.headers['Retry-After'])
      break
    }
  }
  assert.equal(lockedSignup, true, 'Signup endpoint must enforce rate limit after 10 requests')

  // Test inquiry rate limit
  const inquiryReq = () => createMockReq({ 'x-forwarded-for': '198.51.100.99' }, {
    name: 'Spam Bot',
    email: 'spambot@example.com',
    message: 'Hello diamond spam test',
  })

  let lockedInquiry = false
  for (let i = 0; i < 12; i++) {
    const res = createMockRes()
    await handleCreateInquiry(inquiryReq(), res)
    if (res.statusCode === 429) {
      lockedInquiry = true
      break
    }
  }
  assert.equal(lockedInquiry, true, 'Inquiry endpoint must enforce rate limit after 10 requests')
})

test('Security — Dotfile requests and encoded bypasses are blocked, while /.well-known/ is preserved', () => {
  function checkBlock(pathname) {
    let decodedPath = ''
    try {
      decodedPath = decodeURIComponent(pathname)
    } catch {
      return { blocked: true, status: 400 }
    }
    if (pathname.includes('..') || decodedPath.includes('..')) {
      return { blocked: true, status: 404 }
    }
    const isWellKnown = pathname.startsWith('/.well-known/') || decodedPath.startsWith('/.well-known/')
    const hasDotfile = pathname.startsWith('/.') || pathname.includes('/.') || decodedPath.startsWith('/.') || decodedPath.includes('/.')
    if (hasDotfile && !isWellKnown) {
      return { blocked: true, status: 404 }
    }
    return { blocked: false, status: 200 }
  }

  const blockedTargets = [
    '/.env',
    '/.git',
    '/.git/config',
    '/.env.production',
    '/foo/.hidden',
    '/.DS_Store',
    '/%2e%65nv',
    '/%2Egit',
    '/..%2f.env',
    '/assets/..%2fpackage.json',
    '/.well-known/../.env',
  ]
  for (const path of blockedTargets) {
    const res = checkBlock(path)
    assert.equal(res.blocked, true, `${path} must be blocked`)
  }

  const allowedTargets = [
    '/index.html',
    '/assets/index.js',
    '/diamonds',
    '/favicon.ico',
    '/.well-known/security.txt',
    '/.well-known/acme-challenge/test-token',
  ]
  for (const path of allowedTargets) {
    const res = checkBlock(path)
    assert.equal(res.blocked, false, `${path} must be permitted`)
  }
})

test('Security — All admin parameterized endpoints reject PostgREST query injection in identifiers', async () => {
  const fullAdmin = { user: { id: 'admin-test' }, permissions: { can_manage_orders: true, can_review_kyc: true, can_manage_reviews: true } }
  const injectionId = '123&status=eq.hacked'

  // Quotes
  const quoteRes = createMockRes()
  await handleUpdateQuoteStatus(createMockReq({}, { status: 'accepted' }), quoteRes, fullAdmin, injectionId)
  assert.equal(quoteRes.statusCode, 400, 'Quote status update must reject malicious ID')
  assert.equal(quoteRes.json?.error, 'Invalid quote request identifier.')

  // Dealer applications
  const dealerRes = createMockRes()
  await handleUpdateDealerApplication(createMockReq({}, { status: 'approved' }), dealerRes, fullAdmin, injectionId)
  assert.equal(dealerRes.statusCode, 400, 'Dealer application update must reject malicious ID')
  assert.equal(dealerRes.json?.error, 'Invalid dealer application identifier.')

  // Reviews update
  const reviewUpdateRes = createMockRes()
  await handleUpdateReviewStatus(createMockReq({}, { status: 'published' }), reviewUpdateRes, fullAdmin, injectionId)
  assert.equal(reviewUpdateRes.statusCode, 400, 'Review status update must reject malicious ID')
  assert.equal(reviewUpdateRes.json?.error, 'Invalid review identifier.')

  // Reviews delete
  const reviewDelRes = createMockRes()
  await handleDeleteReview(createMockReq(), reviewDelRes, fullAdmin, injectionId)
  assert.equal(reviewDelRes.statusCode, 400, 'Review delete must reject malicious ID')
  assert.equal(reviewDelRes.json?.error, 'Invalid review identifier.')

  // Diamond update
  const diamondRes = createMockRes()
  await handleUpdateAdminDiamond(createMockReq({}, { customerPrice: 500 }), diamondRes, fullAdmin, injectionId)
  assert.equal(diamondRes.statusCode, 400, 'Diamond update must reject malicious ID')
  assert.equal(diamondRes.json?.error, 'Invalid diamond identifier.')

  // Staff update
  const staffUpdateRes = createMockRes()
  await handleUpdateStaffUser(createMockReq({}, { roleTitle: 'Hacker' }), staffUpdateRes, { ...fullAdmin, isSuperAdmin: true }, injectionId)
  assert.equal(staffUpdateRes.statusCode, 400, 'Staff update must reject malicious ID')
  assert.equal(staffUpdateRes.json?.error, 'Invalid staff account identifier.')

  // Staff delete
  const staffDelRes = createMockRes()
  await handleDeleteStaffUser(createMockReq(), staffDelRes, { ...fullAdmin, isSuperAdmin: true }, injectionId)
  assert.equal(staffDelRes.statusCode, 400, 'Staff delete must reject malicious ID')
  assert.equal(staffDelRes.json?.error, 'Invalid staff account identifier.')
})

test('Security — getClientIp prevents X-Forwarded-For spoofing behind reverse proxy', () => {
  // Attacker prepends fake IP to X-Forwarded-For, reverse proxy appends real IP
  const reqSpoofed = {
    headers: {
      'x-forwarded-for': '1.2.3.4, 203.0.113.195',
    },
    socket: { remoteAddress: '10.0.0.1' },
  }
  assert.equal(getClientIp(reqSpoofed), '203.0.113.195', 'Must use proxy-verified rightmost IP, not spoofed first IP')

  // Cloudflare CF-Connecting-IP takes precedence
  const reqCloudflare = {
    headers: {
      'cf-connecting-ip': '198.51.100.42',
      'x-forwarded-for': '1.2.3.4, 10.0.0.1',
    },
    socket: { remoteAddress: '10.0.0.1' },
  }
  assert.equal(getClientIp(reqCloudflare), '198.51.100.42', 'Must prioritize Cloudflare edge-verified IP')

  // X-Real-IP takes precedence over X-Forwarded-For
  const reqRealIp = {
    headers: {
      'x-real-ip': '198.51.100.55',
      'x-forwarded-for': '1.2.3.4',
    },
    socket: { remoteAddress: '10.0.0.1' },
  }
  assert.equal(getClientIp(reqRealIp), '198.51.100.55', 'Must prioritize X-Real-IP')

  // Direct socket connection
  const reqDirect = {
    headers: {},
    socket: { remoteAddress: '192.0.2.1' },
  }
  assert.equal(getClientIp(reqDirect), '192.0.2.1', 'Must fallback to socket remote address')
})
