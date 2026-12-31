import nodemailer from 'nodemailer'
import { env } from '../config/env.js'

let transporter

function getTransporter() {
  if (!env.mail.host || !env.mail.user || !env.mail.pass) return null
  transporter ||= nodemailer.createTransport({
    host: env.mail.host,
    port: env.mail.port,
    secure: env.mail.secure,
    auth: { user: env.mail.user, pass: env.mail.pass },
  })
  return transporter
}

const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

function layout({ title, intro, body = '', cta, footnote }) {
  const button = cta
    ? `<p style="margin:28px 0"><a href="${escapeHtml(cta.url)}" style="background:#0b5cff;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:600;display:inline-block">${escapeHtml(cta.label)}</a></p>`
    : ''
  return `<!doctype html><html><body style="margin:0;background:#f1f4f9;font-family:Arial,Helvetica,sans-serif;color:#0f1b33">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
    <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden">
      <tr><td style="background:#0a1f44;padding:20px 28px;color:#ffffff;font-size:20px;font-weight:700">Go<span style="color:#38bdf8">Ahead</span> Mobility</td></tr>
      <tr><td style="padding:28px">
        <h1 style="font-size:20px;margin:0 0 12px">${escapeHtml(title)}</h1>
        <p style="font-size:14px;line-height:1.6;margin:0 0 12px;color:#334155">${escapeHtml(intro)}</p>
        ${body}
        ${button}
        ${footnote ? `<p style="font-size:12px;line-height:1.6;color:#64748b;margin:0">${escapeHtml(footnote)}</p>` : ''}
      </td></tr>
      <tr><td style="background:#f8fafc;padding:16px 28px;font-size:12px;color:#64748b">Access is restricted to authorised corporate users. GoAhead Mobility will never ask for your password by email.</td></tr>
    </table>
  </td></tr></table></body></html>`
}

export async function sendMail({ to, subject, html, text }) {
  const tx = getTransporter()
  if (!tx) {
    console.warn(`[mail] Email transport not configured; skipped "${subject}" to ${to}`)
    return { sent: false }
  }
  try {
    await tx.sendMail({ from: `"GoAhead Mobility" <${env.mail.from}>`, to, subject, html, text })
    return { sent: true }
  } catch (err) {
    console.error(`[mail] Failed to send "${subject}" to ${to}:`, err.message)
    return { sent: false, error: err.message }
  }
}

const codeBlock = (code) =>
  `<p style="font-size:30px;letter-spacing:8px;font-weight:700;margin:20px 0;color:#0b5cff">${escapeHtml(code)}</p>`

export const mail = {
  invitation: ({ to, inviteeName, organizationName, invitedBy, role, url, expiresAt }) =>
    sendMail({
      to,
      subject: `You're invited to join ${organizationName} on GoAhead Mobility`,
      text: `${invitedBy} invited you to join ${organizationName} as ${role}. Activate your account: ${url}`,
      html: layout({
        title: `Join ${organizationName} on GoAhead Mobility`,
        intro: `Hi ${inviteeName || 'there'}, ${invitedBy} has invited you to the ${organizationName} corporate travel portal as ${role}.`,
        cta: { label: 'Activate your account', url },
        footnote: `This invitation expires on ${new Date(expiresAt).toUTCString()}. If you did not expect it, you can ignore this email.`,
      }),
    }),

  verificationCode: ({ to, code, organizationName }) =>
    sendMail({
      to,
      subject: `${code} is your GoAhead Mobility verification code`,
      text: `Your verification code for ${organizationName} is ${code}. It expires in 10 minutes.`,
      html: layout({
        title: 'Verify your corporate email',
        intro: `Use this code to verify your invitation to ${organizationName}. It expires in 10 minutes.`,
        body: codeBlock(code),
        footnote: 'Never share this code with anyone.',
      }),
    }),

  passwordReset: ({ to, url }) =>
    sendMail({
      to,
      subject: 'Reset your GoAhead Mobility password',
      text: `Reset your password using this secure link (valid for 30 minutes, single use): ${url}`,
      html: layout({
        title: 'Reset your password',
        intro: 'We received a request to reset your password. This secure link is valid for 30 minutes and can only be used once.',
        cta: { label: 'Create a new password', url },
        footnote: 'If you did not request a reset, no action is needed. Your password stays unchanged.',
      }),
    }),

  passwordChanged: ({ to }) =>
    sendMail({
      to,
      subject: 'Your GoAhead Mobility password was changed',
      text: 'Your password was changed. If this was not you, contact your administrator immediately.',
      html: layout({ title: 'Password updated', intro: 'Your password was changed successfully. If this was not you, contact your organisation administrator or GoAhead support immediately.' }),
    }),

  domainVerification: ({ to, domain, url }) =>
    sendMail({
      to,
      subject: `Verify ${domain} for GoAhead Mobility`,
      text: `Confirm ownership of ${domain}: ${url}`,
      html: layout({ title: `Verify ${domain}`, intro: `Confirm that ${domain} belongs to your organisation so employees with this email domain can be invited securely.`, cta: { label: 'Verify domain', url }, footnote: 'This link expires in 24 hours.' }),
    }),

  paymentReceipt: ({ to, invoiceNumber, amount, currency }) =>
    sendMail({
      to,
      subject: `Payment received for invoice ${invoiceNumber}`,
      text: `We received ${currency} ${amount} for invoice ${invoiceNumber}. Thank you.`,
      html: layout({ title: 'Payment received', intro: `We received your payment of ${currency} ${Number(amount).toLocaleString('en-IN')} for invoice ${invoiceNumber}. Thank you.` }),
    }),

  onboardingSubmitted: ({ to, organizationName }) =>
    sendMail({
      to,
      subject: `${organizationName} onboarding submitted for review`,
      text: `Your onboarding for ${organizationName} has been submitted. Our team will review it shortly.`,
      html: layout({ title: 'Onboarding submitted', intro: `Thanks! ${organizationName}'s company profile has been submitted for GoAhead review. We'll email you once verification is complete.` }),
    }),
}
