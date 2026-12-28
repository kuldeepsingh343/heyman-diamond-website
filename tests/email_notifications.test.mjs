import test from 'node:test'
import assert from 'node:assert/strict'

process.env.TEST_ALLOW_MEMORY_INQUIRIES = 'true'
process.env.TEST_ALLOW_MEMORY_REVIEWS = 'true'

import {
  getNotificationEmail,
  isMailerConfigured,
  resetMailerConfig,
  sendEmailNotification,
  handleGetEmailConfigStatus,
  handleSaveEmailConfig,
  handleTestEmailConfig,
} from '../backend/services/mailer.mjs'

import {
  handleCreateQuote,
  handleGetAdminQuotes,
  handleCreateInquiry,
  handleGetAdminInquiries,
  resetMemoryQuotes,
  resetMemoryInquiries,
} from '../backend/services/quotes.mjs'

import {
  handleCreateReview,
  handleGetAdminReviews,
} from '../backend/services/reviews.mjs'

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

function createMockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: '',
    json: null,
    writeHead(code, headers = {}) {
      this.statusCode = code
      this.headers = { ...this.headers, ...headers }
      return this
    },
    end(data = '') {
      this.body = data
      try {
        this.json = JSON.parse(data)
      } catch {
        this.json = null
      }
      return this
    },
  }
}

const superAdmin = {
  user: { id: 'admin-1', email: 'sales@heymandiamond.com' },
  role: 'super_admin',
  isSuperAdmin: true,
  permissions: {
    can_manage_orders: true,
    can_manage_inventory: true,
    can_manage_reviews: true,
  },
}

const juniorStaff = {
  user: { id: 'staff-2', email: 'staff@heymandiamond.com' },
  role: 'operations_manager',
  permissions: {
    can_manage_orders: true,
    can_manage_reviews: true,
  },
}

test('Mailer — defaults notification recipient to sales@heymandiamond.com and falls back safely when unconfigured', async () => {
  resetMailerConfig()
  const savedKeys = {
    NOTIFICATION_EMAIL: process.env.NOTIFICATION_EMAIL,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    BREVO_API_KEY: process.env.BREVO_API_KEY,
    SENDGRID_API_KEY: process.env.SENDGRID_API_KEY,
    SMTP_HOST: process.env.SMTP_HOST,
  }
  delete process.env.NOTIFICATION_EMAIL
  delete process.env.RESEND_API_KEY
  delete process.env.BREVO_API_KEY
  delete process.env.SENDGRID_API_KEY
  delete process.env.SMTP_HOST

  try {
    assert.equal(getNotificationEmail(), 'sales@heymandiamond.com')
    assert.equal(isMailerConfigured(), false)

    const fallbackRes = await sendEmailNotification({
      subject: 'Fallback Check',
      text: 'Safe local log mode',
    })
    assert.equal(fallbackRes.sent, true)
    assert.equal(fallbackRes.mode, 'logged')
    assert.equal(fallbackRes.recipient, 'sales@heymandiamond.com')
  } finally {
    for (const [k, v] of Object.entries(savedKeys)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  }
})

test('Mailer — Admin config endpoints enforce privilege, mask secrets, and send test email via HTTPS API', async () => {
  resetMailerConfig()
  const originalFetch = globalThis.fetch
  const capturedEmails = []

  globalThis.fetch = async (url, init = {}) => {
    const urlStr = String(url)
    if (urlStr === 'https://api.brevo.com/v3/smtp/email') {
      capturedEmails.push({
        provider: 'brevo',
        headers: init.headers,
        payload: JSON.parse(init.body),
      })
      return new Response(JSON.stringify({ messageId: '<msg-brevo-1>' }), { status: 201 })
    }
    return originalFetch(url, init)
  }

  try {
    // 1. Non-admin staff cannot read or modify email credentials
    const resForbidden = createMockRes()
    handleGetEmailConfigStatus(createMockReq(), resForbidden, juniorStaff)
    assert.equal(resForbidden.statusCode, 403)

    const resSaveForbidden = createMockRes()
    await handleSaveEmailConfig(
      createMockReq({ 'x-test-memory': 'true' }, { provider: 'brevo', brevoApiKey: 'xkeysib-secret-123' }),
      resSaveForbidden,
      juniorStaff
    )
    assert.equal(resSaveForbidden.statusCode, 403)

    // 2. Super admin saves Brevo configuration
    const resSave = createMockRes()
    await handleSaveEmailConfig(
      createMockReq(
        { 'x-test-memory': 'true' },
        {
          provider: 'brevo',
          notificationEmail: 'sales@heymandiamond.com',
          fromEmail: 'sales@heymandiamond.com',
          brevoApiKey: 'xkeysib-live-test-key',
        }
      ),
      resSave,
      superAdmin
    )
    assert.equal(resSave.statusCode, 200)
    assert.equal(resSave.json?.configured, true)
    assert.equal(resSave.json?.activeProvider, 'brevo')

    // 3. Status endpoint reports hasBrevoKey=true without leaking the raw secret key
    const resStatus = createMockRes()
    handleGetEmailConfigStatus(createMockReq(), resStatus, superAdmin)
    assert.equal(resStatus.statusCode, 200)
    assert.equal(resStatus.json?.configured, true)
    assert.equal(resStatus.json?.hasBrevoKey, true)
    assert.equal(resStatus.json?.brevoApiKey, undefined, 'Raw API key must never be returned by status endpoint')
    assert.ok(!resStatus.body.includes('xkeysib-live-test-key'))

    // 4. Test email endpoint dispatches to sales@heymandiamond.com
    const resTest = createMockRes()
    await handleTestEmailConfig(createMockReq(), resTest, superAdmin)
    assert.equal(resTest.statusCode, 200)
    assert.equal(resTest.json?.sent, true)
    assert.equal(capturedEmails.length, 1)
    assert.equal(capturedEmails[0].payload.to[0].email, 'sales@heymandiamond.com')
    assert.match(capturedEmails[0].payload.subject, /Test Notification/i)
  } finally {
    globalThis.fetch = originalFetch
    resetMailerConfig()
  }
})

test('All 4 Website Events — Orders, Diamond Inquiries, Wholesale Inquiries, and Customer Reviews notify BOTH Admin Panel and sales@heymandiamond.com', async () => {
  resetMailerConfig()
  resetMemoryQuotes()
  resetMemoryInquiries()

  const originalFetch = globalThis.fetch
  const prevResendKey = process.env.RESEND_API_KEY
  const prevSupabaseUrl = process.env.SUPABASE_URL
  const prevSupabaseAnon = process.env.SUPABASE_ANON_KEY
  const prevServiceRole = process.env.SUPABASE_SERVICE_ROLE_KEY

  process.env.RESEND_API_KEY = 're_test_live_key'
  process.env.SUPABASE_URL = 'https://mock-auth.supabase.co'
  process.env.SUPABASE_ANON_KEY = 'mock-anon-key'
  delete process.env.SUPABASE_SERVICE_ROLE_KEY // keep supabaseReady() === false so in-memory stores are used deterministically

  const dispatchedEmails = []

  globalThis.fetch = async (url, init = {}) => {
    const urlStr = String(url)
    if (urlStr === 'https://api.resend.com/emails') {
      dispatchedEmails.push(JSON.parse(init.body))
      return new Response(JSON.stringify({ id: `re-msg-${dispatchedEmails.length}` }), { status: 200 })
    }
    if (urlStr === 'https://mock-auth.supabase.co/auth/v1/user') {
      return new Response(
        JSON.stringify({
          id: 'cust-uuid-99',
          email: 'buyer@example.com',
          user_metadata: { full_name: 'Claire Buyer', account_type: 'customer' },
        }),
        { status: 200 }
      )
    }
    throw new Error(`Unexpected external fetch in unit test: ${urlStr}`)
  }

  try {
    // ── 1. Website Order / Price Quote ──────────────────────────────────────
    const quoteReq = createMockReq(
      { authorization: 'Bearer valid-customer-jwt' },
      {
        phone: '+1 312 555 0199',
        shippingAddress: '5 S Wabash Ave, Chicago, IL 60603',
        deliveryPreference: 'Armored Courier (Insured)',
        message: 'Please include IGI certificate in parcel.',
        items: [
          {
            sku: 'HM-8801',
            shape: 'Oval',
            carat: 2.15,
            color: 'E',
            clarity: 'VVS1',
            cut: 'Ideal',
            price: 1450,
            requestedPrice: 1450,
            quantity: 1,
          },
        ],
      }
    )
    const quoteRes = createMockRes()
    await handleCreateQuote(quoteReq, quoteRes)
    assert.equal(quoteRes.statusCode, 201, 'Order/quote creation must succeed')

    // Wait a tick for fire-and-forget email promise
    await new Promise(r => setTimeout(r, 20))

    assert.equal(dispatchedEmails.length, 1, 'Order must trigger email notification')
    assert.deepEqual(dispatchedEmails[0].to, ['sales@heymandiamond.com'])
    assert.equal(dispatchedEmails[0].reply_to, 'buyer@example.com')
    assert.match(dispatchedEmails[0].subject, /New Website Order/i)
    assert.match(dispatchedEmails[0].text, /HM-8801/)

    const adminQuotesRes = createMockRes()
    await handleGetAdminQuotes(createMockReq(), adminQuotesRes, superAdmin)
    assert.equal(adminQuotesRes.statusCode, 200)
    assert.ok(adminQuotesRes.json?.unreadCount >= 1, 'Admin Panel unread order count must increment')

    // ── 2. Diamond Customer Inquiry ─────────────────────────────────────────
    const inqReq = createMockReq(
      { 'x-test-memory': 'true', 'x-forwarded-for': '10.10.1.1' },
      {
        sku: 'HM-4102',
        shape: 'Emerald',
        carat: 3.01,
        color: 'F',
        clarity: 'VS1',
        price: 2180,
        name: 'Daniel Stone',
        email: 'daniel@example.com',
        phone: '+1 212 555 0144',
        remarks: 'Is video inspection available for HM-4102?',
      }
    )
    const inqRes = createMockRes()
    await handleCreateInquiry(inqReq, inqRes)
    assert.equal(inqRes.statusCode, 201, 'Diamond inquiry must succeed')
    await new Promise(r => setTimeout(r, 20))

    assert.equal(dispatchedEmails.length, 2, 'Diamond inquiry must trigger email notification')
    assert.deepEqual(dispatchedEmails[1].to, ['sales@heymandiamond.com'])
    assert.equal(dispatchedEmails[1].reply_to, 'daniel@example.com')
    assert.match(dispatchedEmails[1].subject, /New Diamond Inquiry: Emerald 3\.01ct \(HM-4102\)/i)

    // ── 3. Wholesale & Trade Inquiry ────────────────────────────────────────
    const wholesaleReq = createMockReq(
      { 'x-test-memory': 'true', 'x-forwarded-for': '10.10.1.2' },
      {
        sku: 'WHOLESALE-INQUIRY',
        shape: 'Wholesale & Trade',
        name: 'Rachel Goldstein',
        email: 'rachel@goldsteinjewelers.com',
        phone: '+1 312 555 0177',
        remarks: 'Looking for 50ct calibrated DEF VS+ round melee parcel monthly.',
        diamond_details: {
          inquiryType: 'wholesale',
          companyName: 'Goldstein Fine Jewelers',
        },
      }
    )
    const wholesaleRes = createMockRes()
    await handleCreateInquiry(wholesaleReq, wholesaleRes)
    assert.equal(wholesaleRes.statusCode, 201, 'Wholesale inquiry must succeed')
    await new Promise(r => setTimeout(r, 20))

    assert.equal(dispatchedEmails.length, 3, 'Wholesale inquiry must trigger email notification')
    assert.deepEqual(dispatchedEmails[2].to, ['sales@heymandiamond.com'])
    assert.equal(dispatchedEmails[2].reply_to, 'rachel@goldsteinjewelers.com')
    assert.match(dispatchedEmails[2].subject, /New Wholesale & Trade Inquiry \(Goldstein Fine Jewelers\) from Rachel Goldstein/)
    assert.match(dispatchedEmails[2].text, /NEW WHOLESALE & TRADE INQUIRY/)
    assert.match(dispatchedEmails[2].text, /Goldstein Fine Jewelers/)

    const adminInqRes = createMockRes()
    await handleGetAdminInquiries(createMockReq(), adminInqRes, superAdmin)
    assert.equal(adminInqRes.statusCode, 200)
    assert.equal(adminInqRes.json?.unreadCount, 2, 'Admin Panel unread inquiries must reflect both diamond and wholesale inquiries')
    assert.equal(adminInqRes.json?.items[0].diamond_sku, 'WHOLESALE-INQUIRY')

    // ── 4. Customer Review Submission ───────────────────────────────────────
    const reviewReq = createMockReq(
      { 'x-test-memory': 'true', 'x-forwarded-for': '10.10.1.3' },
      {
        name: 'Sophia Patel',
        email: 'sophia.patel@example.com',
        rating: 5,
        remarks: 'Brilliant pear cut diamond and fast insured delivery from Chicago!',
      }
    )
    const reviewRes = createMockRes()
    await handleCreateReview(reviewReq, reviewRes)
    assert.equal(reviewRes.statusCode, 201, 'Customer review submission must succeed')
    await new Promise(r => setTimeout(r, 20))

    assert.equal(dispatchedEmails.length, 4, 'Customer review must trigger email notification')
    assert.deepEqual(dispatchedEmails[3].to, ['sales@heymandiamond.com'])
    assert.equal(dispatchedEmails[3].reply_to, 'sophia.patel@example.com')
    assert.match(dispatchedEmails[3].subject, /New Customer Review \(5★\) from Sophia Patel/)
    assert.match(dispatchedEmails[3].text, /NEW CUSTOMER REVIEW SUBMITTED/)
    assert.match(dispatchedEmails[3].text, /Brilliant pear cut diamond/)

    const adminReviewsRes = createMockRes()
    await handleGetAdminReviews(createMockReq(), adminReviewsRes, superAdmin)
    assert.equal(adminReviewsRes.statusCode, 200)
    assert.equal(adminReviewsRes.json?.items[0].customer_name, 'Sophia Patel')
    assert.equal(adminReviewsRes.json?.items[0].reply, null)
  } finally {
    globalThis.fetch = originalFetch
    if (prevResendKey === undefined) delete process.env.RESEND_API_KEY
    else process.env.RESEND_API_KEY = prevResendKey
    if (prevSupabaseUrl === undefined) delete process.env.SUPABASE_URL
    else process.env.SUPABASE_URL = prevSupabaseUrl
    if (prevSupabaseAnon === undefined) delete process.env.SUPABASE_ANON_KEY
    else process.env.SUPABASE_ANON_KEY = prevSupabaseAnon
    if (prevServiceRole === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevServiceRole
    resetMailerConfig()
    resetMemoryQuotes()
    resetMemoryInquiries()
  }
})
