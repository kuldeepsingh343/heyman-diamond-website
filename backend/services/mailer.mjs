import tls from 'node:tls'
import net from 'node:net'
import fs from 'node:fs'
import path from 'node:path'
import { json, bodyJson } from './shared.mjs'

/**
 * Multi-transport email notification dispatcher for Hey Man Diamond LLC.
 * Supports HTTPS Email APIs (Resend, Brevo, SendGrid — works on all cloud/Render tiers over port 443)
 * as well as direct SMTP (Port 465 Implicit TLS and Port 587/2525 STARTTLS),
 * with safe console logging fallback when unconfigured in local/test environments.
 */

const EMAIL_CONFIG_FILE = path.resolve(process.cwd(), '.email_config.json')
const DEFAULT_SALES_EMAIL = 'sales@heymandiamond.com'

function loadSavedMailerConfig() {
  try {
    if (fs.existsSync(EMAIL_CONFIG_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(EMAIL_CONFIG_FILE, 'utf8'))
      if (parsed && typeof parsed === 'object') return parsed
    }
  } catch {
    // ignore invalid local config file
  }
  return {}
}

let dynamicMailerConfig = loadSavedMailerConfig()

export function resetMailerConfig() {
  dynamicMailerConfig = {}
}

export function getNotificationEmail() {
  const email = String(
    dynamicMailerConfig.notificationEmail ||
    process.env.NOTIFICATION_EMAIL ||
    DEFAULT_SALES_EMAIL
  ).trim()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : DEFAULT_SALES_EMAIL
}

export function getEffectiveMailerConfig() {
  const providerPref = String(dynamicMailerConfig.provider || process.env.EMAIL_PROVIDER || 'auto').toLowerCase().trim()

  const resendApiKey = String(dynamicMailerConfig.resendApiKey ?? process.env.RESEND_API_KEY ?? '').trim()
  const brevoApiKey = String(dynamicMailerConfig.brevoApiKey ?? process.env.BREVO_API_KEY ?? '').trim()
  const sendgridApiKey = String(dynamicMailerConfig.sendgridApiKey ?? process.env.SENDGRID_API_KEY ?? '').trim()

  const smtpHost = String(dynamicMailerConfig.smtpHost ?? process.env.SMTP_HOST ?? process.env.MAIL_HOST ?? '').trim()
  const smtpPort = Number(dynamicMailerConfig.smtpPort ?? process.env.SMTP_PORT ?? process.env.MAIL_PORT ?? 587) || 587
  const smtpUser = String(dynamicMailerConfig.smtpUser ?? process.env.SMTP_USER ?? process.env.MAIL_USER ?? '').trim()
  const smtpPass = String(dynamicMailerConfig.smtpPass ?? process.env.SMTP_PASS ?? process.env.MAIL_PASS ?? '').trim()
  const fromEmail = String(
    dynamicMailerConfig.fromEmail ||
    process.env.SMTP_FROM ||
    process.env.MAIL_FROM ||
    DEFAULT_SALES_EMAIL
  ).trim()
  const smtpSecureEnv = dynamicMailerConfig.smtpSecure ?? process.env.SMTP_SECURE
  const smtpSecure = smtpPort === 465 ? true : (smtpSecureEnv != null ? String(smtpSecureEnv) === 'true' : false)

  let activeProvider = 'none'
  if (providerPref === 'resend' && resendApiKey) activeProvider = 'resend'
  else if (providerPref === 'brevo' && brevoApiKey) activeProvider = 'brevo'
  else if (providerPref === 'sendgrid' && sendgridApiKey) activeProvider = 'sendgrid'
  else if (providerPref === 'smtp' && smtpHost && smtpUser && smtpPass) activeProvider = 'smtp'
  else if (providerPref === 'auto' || !providerPref) {
    if (resendApiKey) activeProvider = 'resend'
    else if (brevoApiKey) activeProvider = 'brevo'
    else if (sendgridApiKey) activeProvider = 'sendgrid'
    else if (smtpHost && smtpUser && smtpPass) activeProvider = 'smtp'
  }

  return {
    provider: activeProvider,
    providerPref,
    notificationEmail: getNotificationEmail(),
    fromEmail,
    resendApiKey,
    brevoApiKey,
    sendgridApiKey,
    smtp: {
      host: smtpHost,
      port: smtpPort,
      user: smtpUser,
      pass: smtpPass,
      secure: smtpSecure,
    },
  }
}

export function isMailerConfigured() {
  return getEffectiveMailerConfig().provider !== 'none'
}

async function sendViaResend({ apiKey, from, to, replyTo, subject, text, html }) {
  const payload = {
    from: `Hey Man Diamond LLC <${from}>`,
    to: [to],
    subject,
    text: text || '',
  }
  if (html) payload.html = html
  if (replyTo) payload.reply_to = replyTo

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    return { sent: false, mode: 'resend_error', error: data?.message || data?.error || `Resend HTTP ${res.status}` }
  }
  return { sent: true, mode: 'resend', recipient: to, id: data?.id }
}

async function sendViaBrevo({ apiKey, from, to, replyTo, subject, text, html }) {
  const payload = {
    sender: { name: 'Hey Man Diamond LLC', email: from },
    to: [{ email: to }],
    subject,
    textContent: text || '',
  }
  if (html) payload.htmlContent = html
  if (replyTo) payload.replyTo = { email: replyTo }

  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': apiKey,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    return { sent: false, mode: 'brevo_error', error: data?.message || `Brevo HTTP ${res.status}` }
  }
  return { sent: true, mode: 'brevo', recipient: to, id: data?.messageId }
}

async function sendViaSendGrid({ apiKey, from, to, replyTo, subject, text, html }) {
  const content = []
  if (text) content.push({ type: 'text/plain', value: text })
  if (html) content.push({ type: 'text/html', value: html })
  if (content.length === 0) content.push({ type: 'text/plain', value: '' })

  const payload = {
    personalizations: [{ to: [{ email: to }] }],
    from: { email: from, name: 'Hey Man Diamond LLC' },
    subject,
    content,
  }
  if (replyTo) payload.reply_to = { email: replyTo }

  const res = await fetch('https://api.sendgrid.com/v3/mail/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    return { sent: false, mode: 'sendgrid_error', error: errText.slice(0, 240) || `SendGrid HTTP ${res.status}` }
  }
  return { sent: true, mode: 'sendgrid', recipient: to }
}

function sendViaSmtp({ smtp, from, to, replyTo, subject, text }) {
  const dateStr = new Date().toUTCString()
  // Escape leading dots per RFC 5321 section 4.5.2
  const safeBody = String(text || '').replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..')
  const messageLines = [
    `From: Hey Man Diamond LLC <${from}>`,
    `To: <${to}>`,
    replyTo ? `Reply-To: <${replyTo}>` : null,
    `Subject: ${subject}`,
    `Date: ${dateStr}`,
    `MIME-Version: 1.0`,
    `Content-Type: text/plain; charset=utf-8`,
    `Content-Transfer-Encoding: 8bit`,
    '',
    safeBody,
    '',
  ].filter(line => line !== null).join('\r\n')

  return new Promise(resolve => {
    let socket = null
    let step = 0
    let buffer = ''
    let finished = false
    let upgradedTls = Boolean(smtp.secure)
    let ehloCapabilities = ''

    const cleanup = () => {
      if (socket && !socket.destroyed) {
        socket.destroy()
      }
    }

    const finish = (result) => {
      if (finished) return
      finished = true
      cleanup()
      resolve(result)
    }

    const timeout = setTimeout(() => {
      finish({ sent: false, error: 'SMTP connection timed out (Note: Render free tier blocks ports 25/465/587; use Resend/Brevo HTTPS API or port 2525)', mode: 'timeout' })
    }, 12000)

    const attachReader = (sock) => {
      sock.on('data', onData)
      sock.on('error', (err) => {
        clearTimeout(timeout)
        console.warn('[Mailer:Socket Error]', err.message)
        finish({ sent: false, error: err.message, mode: 'socket_error' })
      })
    }

    const onData = (data) => {
      buffer += data.toString()
      const lines = buffer.split('\r\n')
      buffer = lines.pop()

      for (const line of lines) {
        const code = parseInt(line.slice(0, 3), 10)
        if (step === 1) ehloCapabilities += line.toUpperCase() + '\n'
        if (line.charAt(3) === '-') continue

        if (step === 0 && code === 220) {
          step = 1
          ehloCapabilities = ''
          socket.write(`EHLO heymandiamond.com\r\n`)
        } else if (step === 1 && code === 250) {
          if (!upgradedTls && (ehloCapabilities.includes('STARTTLS') || smtp.port === 587 || smtp.port === 2525)) {
            step = 15 // STARTTLS negotiation
            socket.write(`STARTTLS\r\n`)
          } else if (ehloCapabilities.includes('PLAIN') && !ehloCapabilities.includes('LOGIN')) {
            step = 4
            const plainToken = Buffer.from(`\0${smtp.user}\0${smtp.pass}`).toString('base64')
            socket.write(`AUTH PLAIN ${plainToken}\r\n`)
          } else {
            step = 2
            socket.write(`AUTH LOGIN\r\n`)
          }
        } else if (step === 15 && code === 220) {
          upgradedTls = true
          socket.removeAllListeners('data')
          socket.removeAllListeners('error')
          buffer = ''
          const tlsSocket = tls.connect(
            { socket, servername: smtp.host, timeout: 8000 },
            () => {
              socket = tlsSocket
              attachReader(socket)
              step = 1
              ehloCapabilities = ''
              socket.write(`EHLO heymandiamond.com\r\n`)
            }
          )
          tlsSocket.on('error', (err) => {
            clearTimeout(timeout)
            finish({ sent: false, error: `STARTTLS error: ${err.message}`, mode: 'tls_error' })
          })
          return
        } else if (step === 2 && code === 334) {
          step = 3
          socket.write(`${Buffer.from(smtp.user).toString('base64')}\r\n`)
        } else if (step === 3 && code === 334) {
          step = 4
          socket.write(`${Buffer.from(smtp.pass).toString('base64')}\r\n`)
        } else if (step === 4 && code === 235) {
          step = 5
          socket.write(`MAIL FROM:<${from}>\r\n`)
        } else if (step === 5 && code === 250) {
          step = 6
          socket.write(`RCPT TO:<${to}>\r\n`)
        } else if (step === 6 && code === 250) {
          step = 7
          socket.write(`DATA\r\n`)
        } else if (step === 7 && code === 354) {
          step = 8
          socket.write(`${messageLines}\r\n.\r\n`)
        } else if (step === 8 && code === 250) {
          step = 9
          socket.write(`QUIT\r\n`)
          clearTimeout(timeout)
          finish({ sent: true, mode: 'smtp', recipient: to })
        } else if (code >= 400) {
          clearTimeout(timeout)
          console.warn(`[Mailer:SMTP ERROR ${code}] ${line}`)
          finish({ sent: false, error: line, mode: 'smtp_error' })
          return
        }
      }
    }

    try {
      if (smtp.secure) {
        socket = tls.connect({ host: smtp.host, port: smtp.port, servername: smtp.host, timeout: 8000 }, () => {})
        attachReader(socket)
      } else {
        socket = net.connect({ host: smtp.host, port: smtp.port, timeout: 8000 }, () => {})
        attachReader(socket)
      }
    } catch (err) {
      clearTimeout(timeout)
      finish({ sent: false, error: err.message, mode: 'connection_exception' })
    }
  })
}

/**
 * Sends an email notification via configured HTTPS API or SMTP, or logs cleanly in dev/test mode.
 */
export async function sendEmailNotification({ to, from, replyTo, subject, text, html }) {
  const cfg = getEffectiveMailerConfig()
  const recipient = String(to || cfg.notificationEmail || DEFAULT_SALES_EMAIL).trim()
  const sender = String(from || cfg.fromEmail || DEFAULT_SALES_EMAIL).trim()
  const cleanSubject = String(subject || 'Hey Man Diamond LLC Notification').replace(/[\r\n]+/g, ' ').trim()

  if (!recipient) {
    console.warn('[Mailer] Missing recipient email address.')
    return { sent: false, error: 'Recipient address required.' }
  }

  if (cfg.provider === 'none') {
    console.info(`[Mailer:DEV/LOG] To: ${recipient} | From: ${sender} | Subject: "${cleanSubject}"`)
    console.info(`[Mailer:DEV/LOG] Message Body:\n${text || html || '(empty)'}\n---`)
    return { sent: true, mode: 'logged', recipient, configured: false }
  }

  try {
    if (cfg.provider === 'resend') {
      return await sendViaResend({ apiKey: cfg.resendApiKey, from: sender, to: recipient, replyTo, subject: cleanSubject, text, html })
    }
    if (cfg.provider === 'brevo') {
      return await sendViaBrevo({ apiKey: cfg.brevoApiKey, from: sender, to: recipient, replyTo, subject: cleanSubject, text, html })
    }
    if (cfg.provider === 'sendgrid') {
      return await sendViaSendGrid({ apiKey: cfg.sendgridApiKey, from: sender, to: recipient, replyTo, subject: cleanSubject, text, html })
    }
    if (cfg.provider === 'smtp') {
      return await sendViaSmtp({ smtp: cfg.smtp, from: sender, to: recipient, replyTo, subject: cleanSubject, text })
    }
  } catch (err) {
    console.warn('[Mailer:Delivery Exception]', err.message)
    return { sent: false, mode: 'exception', error: err.message }
  }

  return { sent: false, mode: 'unconfigured', error: 'No active email provider.' }
}

export function handleGetEmailConfigStatus(_req, res, admin) {
  if (admin?.role !== 'super_admin' && admin?.role !== 'admin' && !admin?.isSuperAdmin) {
    return json(res, 403, { error: 'Administrator permission required.' })
  }
  const cfg = getEffectiveMailerConfig()
  return json(res, 200, {
    configured: cfg.provider !== 'none',
    activeProvider: cfg.provider,
    providerPref: cfg.providerPref,
    notificationEmail: cfg.notificationEmail,
    fromEmail: cfg.fromEmail,
    hasResendKey: Boolean(cfg.resendApiKey),
    hasBrevoKey: Boolean(cfg.brevoApiKey),
    hasSendgridKey: Boolean(cfg.sendgridApiKey),
    smtpHost: cfg.smtp.host || '',
    smtpPort: cfg.smtp.port || 587,
    smtpUser: cfg.smtp.user || '',
    hasSmtpPass: Boolean(cfg.smtp.pass),
    smtpSecure: Boolean(cfg.smtp.secure),
  })
}

export async function handleSaveEmailConfig(req, res, admin) {
  if (admin?.role !== 'super_admin' && admin?.role !== 'admin' && !admin?.isSuperAdmin) {
    return json(res, 403, { error: 'Administrator permission required.' })
  }
  const input = await bodyJson(req)
  const next = { ...dynamicMailerConfig }

  if (input.provider !== undefined) {
    const p = String(input.provider || 'auto').toLowerCase().trim()
    if (['auto', 'resend', 'brevo', 'sendgrid', 'smtp'].includes(p)) {
      next.provider = p
    }
  }
  if (input.notificationEmail !== undefined) {
    const em = String(input.notificationEmail || '').trim().toLowerCase()
    if (em && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) {
      return json(res, 400, { error: 'Please enter a valid notification email address.' })
    }
    next.notificationEmail = em || DEFAULT_SALES_EMAIL
  }
  if (input.fromEmail !== undefined) {
    const fem = String(input.fromEmail || '').trim().toLowerCase()
    if (fem && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fem)) {
      return json(res, 400, { error: 'Please enter a valid sender (From) email address.' })
    }
    next.fromEmail = fem || DEFAULT_SALES_EMAIL
  }
  if (input.resendApiKey !== undefined && input.resendApiKey !== '********') {
    next.resendApiKey = String(input.resendApiKey || '').trim()
  }
  if (input.brevoApiKey !== undefined && input.brevoApiKey !== '********') {
    next.brevoApiKey = String(input.brevoApiKey || '').trim()
  }
  if (input.sendgridApiKey !== undefined && input.sendgridApiKey !== '********') {
    next.sendgridApiKey = String(input.sendgridApiKey || '').trim()
  }
  if (input.smtpHost !== undefined) next.smtpHost = String(input.smtpHost || '').trim()
  if (input.smtpPort !== undefined) next.smtpPort = Number(input.smtpPort) || 587
  if (input.smtpUser !== undefined) next.smtpUser = String(input.smtpUser || '').trim()
  if (input.smtpPass !== undefined && input.smtpPass !== '********') {
    next.smtpPass = String(input.smtpPass || '').trim()
  }
  if (input.smtpSecure !== undefined) next.smtpSecure = Boolean(input.smtpSecure)
  next.updatedAt = new Date().toISOString()

  dynamicMailerConfig = next
  if (req?.headers?.['x-test-memory'] !== 'true') {
    try {
      fs.writeFileSync(EMAIL_CONFIG_FILE, JSON.stringify(next, null, 2), 'utf8')
    } catch (err) {
      console.warn('Unable to write local .email_config.json:', err.message)
    }
  }

  const cfg = getEffectiveMailerConfig()
  return json(res, 200, {
    success: true,
    configured: cfg.provider !== 'none',
    activeProvider: cfg.provider,
    notificationEmail: cfg.notificationEmail,
    message: cfg.provider !== 'none'
      ? `Email notifications active via ${cfg.provider.toUpperCase()} -> ${cfg.notificationEmail}`
      : 'Settings saved, but no active email credentials are configured yet.',
  })
}

export async function handleTestEmailConfig(_req, res, admin) {
  if (admin?.role !== 'super_admin' && admin?.role !== 'admin' && !admin?.isSuperAdmin) {
    return json(res, 403, { error: 'Administrator permission required.' })
  }
  const cfg = getEffectiveMailerConfig()
  if (cfg.provider === 'none') {
    return json(res, 400, {
      sent: false,
      error: 'Email delivery credentials are not configured yet. Enter a Brevo/Resend/SendGrid API key or SMTP credentials and click Save Settings first.',
    })
  }

  const target = cfg.notificationEmail
  const result = await sendEmailNotification({
    to: target,
    subject: `Test Notification — Hey Man Diamond LLC (${cfg.provider.toUpperCase()})`,
    text: [
      '======================================================',
      'HEY MAN DIAMOND LLC — EMAIL NOTIFICATION TEST',
      '======================================================',
      '',
      `Status    : Connected & Working`,
      `Transport : ${cfg.provider.toUpperCase()}`,
      `Recipient : ${target}`,
      `Timestamp : ${new Date().toUTCString()}`,
      '',
      'You will now receive instant email alerts at this address whenever:',
      '  1. A customer places a Website Order or Custom Price Quote',
      '  2. A customer submits a Diamond Inquiry',
      '  3. A business submits a Wholesale & Trade Inquiry',
      '  4. A customer posts a Review on your website',
      '',
      'Hey Man Diamond LLC Admin Portal: https://heymandiamond.com/#admin',
    ].join('\n'),
  })

  if (!result.sent) {
    return json(res, 502, {
      sent: false,
      provider: cfg.provider,
      error: result.error || 'Failed to send test email.',
    })
  }

  return json(res, 200, {
    sent: true,
    provider: cfg.provider,
    recipient: target,
    message: `Test email successfully sent to ${target} via ${cfg.provider.toUpperCase()}! Check your inbox (and spam folder on first send).`,
  })
}
