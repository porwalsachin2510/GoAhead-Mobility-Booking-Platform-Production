import crypto from 'node:crypto'
import nodemailer from 'nodemailer'
import { env } from '../config/env.js'
import { NotificationDelivery, NotificationRule, NotificationTemplate } from '../models/Platform.js'

let transporter
function mailer() {
  if (!env.mail.host) return null
  transporter ||= nodemailer.createTransport({ host: env.mail.host, port: env.mail.port, secure: env.mail.secure, auth: env.mail.user ? { user: env.mail.user, pass: env.mail.pass } : undefined })
  return transporter
}

export function render(text, vars) {
  return String(text || '').replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => String(vars?.[k] ?? '').replace(/[<>]/g, ''))
}

export async function sendDelivery(d, rendered) {
  d.attempts += 1
  try {
    if (d.channel === 'email') {
      const t = mailer()
      if (!t) throw new Error('EMAIL_HOST is not configured')
      const tpl = rendered || (await NotificationTemplate.findOne({ key: d.templateKey }).lean())
      const info = await t.sendMail({ from: env.mail.from, replyTo: env.mail.replyTo, to: d.recipient, subject: tpl?.subject || d.event, text: tpl?.body || d.event })
      d.providerMessageId = info.messageId
    } else if (d.channel === 'sms') {
      if (!env.sms.accountSid) throw new Error('TWILIO_ACCOUNT_SID is not configured')
      const body = new URLSearchParams({ To: d.recipient, From: env.sms.from, Body: rendered?.body?.slice(0, 300) || d.event })
      const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env.sms.accountSid}/Messages.json`, { method: 'POST', headers: { Authorization: `Basic ${Buffer.from(`${env.sms.accountSid}:${env.sms.authToken}`).toString('base64')}` }, body })
      const j = await r.json()
      if (!r.ok) throw new Error(j.message || `Twilio HTTP ${r.status}`)
      d.providerMessageId = j.sid
    } else if (d.channel === 'whatsapp') {
      if (!env.whatsapp.token) throw new Error('WHATSAPP_ACCESS_TOKEN is not configured')
      const r = await fetch(`https://graph.facebook.com/v20.0/${env.whatsapp.phoneNumberId}/messages`, { method: 'POST', headers: { Authorization: `Bearer ${env.whatsapp.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', to: d.recipient.replace(/\D/g, ''), type: 'text', text: { body: rendered?.body?.slice(0, 1000) || d.event } }) })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error?.message || `WhatsApp HTTP ${r.status}`)
      d.providerMessageId = j.messages?.[0]?.id
    }
    d.status = 'delivered'
    d.lastError = undefined
    d.history.push({ status: 'delivered', message: 'Accepted by provider' })
  } catch (err) {
    const permanent = /not configured|550|bounce|invalid/i.test(err.message)
    d.status = permanent ? (d.channel === 'email' && /550/.test(err.message) ? 'bounced' : 'failed') : 'retrying'
    d.lastError = String(err.message).slice(0, 300)
    d.history.push({ status: d.status, message: d.lastError })
  }
  await d.save()
  return d.status === 'delivered'
}

export async function notifyEvent(event, { recipient, channel, vars = {}, organization }) {
  const rule = await NotificationRule.findOne({ event, active: true }).lean()
  const templateKey = rule?.templateKey
  const tpl = templateKey ? await NotificationTemplate.findOne({ key: templateKey, status: 'published' }).lean() : null
  const channels = channel ? [channel] : rule?.channels?.filter((c) => c !== 'in_app') || ['email']
  const out = []
  for (const ch of channels) {
    const d = await NotificationDelivery.create({ notificationId: `NTF-${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(2).toString('hex').toUpperCase()}`, event, templateKey, recipient, channel: ch, provider: ch === 'email' ? env.mail.provider : ch === 'sms' ? 'twilio' : 'meta', organization, history: [{ status: 'queued', message: 'Queued' }] })
    await sendDelivery(d, tpl ? { subject: render(tpl.subject, vars), body: render(tpl.body, vars) } : null)
    out.push(d)
  }
  if (rule) await NotificationRule.updateOne({ _id: rule._id }, { lastRunAt: new Date() })
  return out
}
