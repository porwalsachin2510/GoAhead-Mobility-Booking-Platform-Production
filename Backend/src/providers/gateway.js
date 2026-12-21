import crypto from 'node:crypto'
import { env, maskSecret } from '../config/env.js'
import { Provider, ProviderApiLog } from '../models/Platform.js'
import { amadeus } from './amadeus.js'
import { hotelbeds } from './hotelbeds.js'
import { sandbox } from './sandbox.js'
import { notIntegrated } from './notIntegrated.js'

export class ProviderError extends Error {
  constructor(type, message, httpStatus) {
    super(message)
    this.type = type
    this.httpStatus = httpStatus
  }
}

const ADAPTERS = {
  amadeus,
  hotelbeds,
  sandbox_flight: sandbox('flight'),
  sandbox_hotel: sandbox('hotel'),
  sandbox_ground: sandbox('ground'),
}
export const adapterFor = (code) => ADAPTERS[code] || notIntegrated

export function credentialsFor(envKey) {
  return env.providers[envKey] || null
}

export function isConfigured(provider) {
  if (provider.adapter.startsWith('sandbox')) return env.sandboxProvidersEnabled
  const creds = credentialsFor(provider.envKey)
  return Boolean(creds && adapterFor(provider.adapter).configured?.(creds))
}

export function credentialReference(provider) {
  if (provider.adapter.startsWith('sandbox')) return 'sandbox (no credentials)'
  const creds = credentialsFor(provider.envKey)
  const key = creds?.clientId || creds?.apiKey || creds?.username
  return key ? `${provider.envKey.toUpperCase()}_* = ${maskSecret(key)}` : `${provider.envKey.toUpperCase()}_* not set`
}

const IDEMPOTENT = new Set(['search', 'price_recheck', 'retrieve', 'health'])
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function redact(value) {
  if (!value || typeof value !== 'object') return value
  const json = JSON.stringify(value, (k, v) => (/pass|secret|token|card|passport|document|email|phone/i.test(k) ? '[redacted]' : v))
  return JSON.parse(json.length > 2000 ? JSON.stringify({ truncated: true, preview: json.slice(0, 600) }) : json)
}

// Every supplier call goes through here: circuit breaker, timeout, safe retries (never for book /
// cancel / ticketing), redacted request logging and provider health bookkeeping.
export async function callProvider(provider, operation, payload, { organization, correlationId } = {}) {
  const corr = correlationId || crypto.randomUUID()
  const adapter = adapterFor(provider.adapter)
  const creds = credentialsFor(provider.envKey) || {}

  if (provider.circuit?.state === 'open') {
    const reopenAt = new Date(provider.circuit.openedAt).getTime() + provider.circuit.resetTimeoutSec * 1000
    if (Date.now() < reopenAt) throw new ProviderError('circuit_open', `${provider.name} is temporarily paused after repeated failures`)
    await Provider.updateOne({ _id: provider._id }, { 'circuit.state': 'half_open' })
  }
  if (!isConfigured(provider)) {
    await ProviderApiLog.create({ provider: provider._id, providerCode: provider.code, correlationId: corr, operation, ok: false, errorType: 'not_configured', errorMessage: 'Credentials not configured in .env', organization, durationMs: 0 })
    throw new ProviderError('not_configured', `${provider.name} credentials are not configured`)
  }
  const fn = adapter[operation]
  if (!fn) throw new ProviderError('unsupported', `${provider.name} does not support ${operation}`)

  const attempts = IDEMPOTENT.has(operation) ? Math.max(1, provider.retry?.attempts || 1) : 1
  let lastErr
  for (let attempt = 0; attempt < attempts; attempt++) {
    const started = Date.now()
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), provider.timeoutMs || 30000)
    try {
      const result = await fn({ creds, provider, payload, signal: controller.signal })
      clearTimeout(timer)
      const durationMs = Date.now() - started
      await ProviderApiLog.create({
        provider: provider._id, providerCode: provider.code, correlationId: corr, operation, endpoint: result?.meta?.endpoint, method: result?.meta?.method,
        httpStatus: result?.meta?.status || 200, ok: true, durationMs, retries: attempt, requestSummary: redact(payload), responseSummary: redact(result?.meta?.summary), organization,
      })
      await Provider.updateOne({ _id: provider._id }, { health: durationMs > 3000 ? 'degraded' : 'healthy', lastSyncAt: new Date(), 'circuit.state': 'closed', 'circuit.consecutiveFailures': 0 })
      return { ...result, correlationId: corr, durationMs }
    } catch (err) {
      clearTimeout(timer)
      const durationMs = Date.now() - started
      const type = controller.signal.aborted ? 'timeout' : err.type || (err.httpStatus === 429 ? 'rate_limit' : err.httpStatus === 401 || err.httpStatus === 403 ? 'auth' : err.httpStatus >= 500 ? 'server' : err.httpStatus >= 400 ? 'bad_request' : 'network')
      lastErr = new ProviderError(type, controller.signal.aborted ? `${provider.name} did not respond within ${provider.timeoutMs} ms` : err.message, err.httpStatus)
      await ProviderApiLog.create({
        provider: provider._id, providerCode: provider.code, correlationId: corr, operation, httpStatus: err.httpStatus, ok: false, durationMs, retries: attempt,
        errorType: ['timeout', 'rate_limit', 'auth', 'bad_request', 'server', 'network'].includes(type) ? type : 'other', errorMessage: String(lastErr.message).slice(0, 300), requestSummary: redact(payload), organization,
      })
      const updated = await Provider.findByIdAndUpdate(provider._id, { $inc: { 'circuit.consecutiveFailures': 1 }, health: 'degraded' }, { new: true })
      if (updated && updated.circuit.consecutiveFailures >= updated.circuit.failureThreshold) {
        await Provider.updateOne({ _id: provider._id }, { 'circuit.state': 'open', 'circuit.openedAt': new Date(), 'circuit.lastTrippedAt': new Date(), health: 'down' })
        break
      }
      // A timeout on book/cancel is an unknown outcome; the caller must reconcile, never re-send.
      if (type === 'bad_request' || type === 'auth' || !IDEMPOTENT.has(operation)) break
      await sleep(Math.min(4000, 500 * 2 ** attempt))
    }
  }
  throw lastErr
}

export async function activeProviders(vertical) {
  const list = await Provider.find({ status: 'active', vertical: { $in: [vertical, 'multi'] } }).sort({ priority: 1 })
  return list.filter((p) => isConfigured(p) && adapterFor(p.adapter)[`supports_${vertical}`] !== false)
}
