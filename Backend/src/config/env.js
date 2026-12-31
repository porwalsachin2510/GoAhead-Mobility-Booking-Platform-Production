import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '../../..')

// Single source of truth: <repo>/.env (shared with the Vite frontend, which only exposes VITE_* keys).
// Backend/.env is still read for older checkouts, and .env.development.local for local previews.
// dotenv never overrides a key that is already set, so real process env (Hostinger/PM2) always wins.
dotenv.config({ path: path.join(repoRoot, '.env'), quiet: true })
dotenv.config({ path: path.resolve(here, '../../.env'), quiet: true })
dotenv.config({ path: path.join(repoRoot, '.env.development.local'), quiet: true })

const isProduction = process.env.NODE_ENV === 'production'

function trim(value) {
  return typeof value === 'string' ? value.trim() : ''
}
const str = (key, fallback = '') => trim(process.env[key]) || fallback
const num = (key, fallback) => {
  const v = Number(trim(process.env[key]))
  return Number.isFinite(v) && trim(process.env[key]) !== '' ? v : fallback
}
const bool = (key, fallback = false) => {
  const v = trim(process.env[key]).toLowerCase()
  if (!v) return fallback
  return ['1', 'true', 'yes', 'on'].includes(v)
}
const list = (key, fallback = '') => str(key, fallback).split(',').map((s) => s.trim()).filter(Boolean)

if (!str('MONGODB_URI')) throw new Error('MONGODB_URI is not set. Add it to the root .env file')
if (str('JWT_SECRET').length < 16) throw new Error('JWT_SECRET is missing or too short (min 16 chars). Add it to the root .env file')

const frontendUrl = str('FRONTEND_URL', str('APP_URL', 'http://localhost:5173')).replace(/\/$/, '')
const backendUrl = str('BACKEND_URL', `http://localhost:${num('PORT', 5000)}`).replace(/\/$/, '')

// Supplier credentials are read here only. Admin APIs expose whether a key is configured and a
// masked reference, never the value itself.
function provider(prefix, defaults) {
  return {
    enabled: bool(`${prefix}_ENABLED`, defaults.enabled ?? false),
    environment: str(`${prefix}_ENV`, defaults.environment || 'test'),
    baseUrl: str(`${prefix}_BASE_URL`, defaults.baseUrl || ''),
    apiKey: str(`${prefix}_API_KEY`),
    apiSecret: str(`${prefix}_API_SECRET`),
    clientId: str(`${prefix}_CLIENT_ID`),
    clientSecret: str(`${prefix}_CLIENT_SECRET`),
    username: str(`${prefix}_USERNAME`),
    password: str(`${prefix}_PASSWORD`),
    agencyId: str(`${prefix}_AGENCY_ID`),
    webhookSecret: str(`${prefix}_WEBHOOK_SECRET`),
    timeoutMs: num(`${prefix}_TIMEOUT_MS`, defaults.timeoutMs || 30000),
    rateLimitPerSec: num(`${prefix}_RATE_LIMIT_PER_SEC`, defaults.rateLimitPerSec || 10),
  }
}

export const env = {
  isProduction,
  nodeEnv: str('NODE_ENV', 'development'),
  appName: str('APP_NAME', 'GoAhead Mobility'),
  appVersion: str('APP_VERSION', '2.4.1'),
  port: num('PORT', 5000),
  frontendUrl,
  backendUrl,
  apiBaseUrl: `${backendUrl}/api`,
  mongoUri: str('MONGODB_URI'),
  mongoDbName: str('MONGODB_DB_NAME', 'goahead_mobility'),
  jwtSecret: str('JWT_SECRET'),
  jwtExpire: str('JWT_EXPIRE', '7d'),
  clientOrigin: str('CLIENT_ORIGIN', frontendUrl),
  appUrl: frontendUrl,
  timezone: str('APP_TIMEZONE', 'Asia/Singapore'),
  baseCurrency: str('BASE_CURRENCY', 'INR'),
  supportedCurrencies: list('SUPPORTED_CURRENCIES', 'INR,USD,SGD,AED,EUR,GBP'),
  exposeDevSecrets: !isProduction && process.env.EXPOSE_DEV_SECRETS !== 'false',
  // Explicitly labelled test inventory so search/booking flows can be exercised before supplier
  // certification. Off by default in production; set SANDBOX_PROVIDERS_ENABLED=true for a client demo.
  sandboxProvidersEnabled: bool('SANDBOX_PROVIDERS_ENABLED', !isProduction),
  // When email cannot be delivered, admin-initiated invite/reset links are returned to the
  // authorised admin who requested them so onboarding still works. Public endpoints never do this.
  shareLinksWhenEmailFails: bool('SHARE_LINKS_WHEN_EMAIL_FAILS', true),
  jobsEnabled: bool('BACKGROUND_JOBS_ENABLED', true),
  platformAdmin: {
    email: str('PLATFORM_ADMIN_EMAIL', 'superadmin@goaheadmobility.com').toLowerCase(),
    password: str('PLATFORM_ADMIN_PASSWORD'),
    firstName: str('PLATFORM_ADMIN_FIRST_NAME', 'Alex'),
    lastName: str('PLATFORM_ADMIN_LAST_NAME', 'Morgan'),
  },
  security: {
    sessionIdleMinutes: num('SESSION_IDLE_MINUTES', 30),
    sessionAbsoluteHours: num('SESSION_ABSOLUTE_HOURS', 12),
    maxLoginAttempts: num('MAX_LOGIN_ATTEMPTS', 5),
    lockMinutes: num('LOCK_MINUTES', 15),
    auditRetentionDays: num('AUDIT_RETENTION_DAYS', 180),
    adminIpAllowlist: list('ADMIN_IP_ALLOWLIST'),
  },
  cloudinary: {
    cloudName: str('CLOUDINARY_CLOUD_NAME'),
    apiKey: str('CLOUDINARY_API_KEY'),
    apiSecret: str('CLOUDINARY_API_SECRET'),
    folder: str('CLOUDINARY_FOLDER', 'goahead-mobility'),
  },
  stripe: {
    secretKey: str('STRIPE_SECRET_KEY'),
    publishableKey: str('STRIPE_PUBLISHABLE_KEY'),
    webhookSecret: str('STRIPE_WEBHOOK_SECRET'),
  },
  mail: {
    provider: str('EMAIL_PROVIDER', 'smtp'),
    host: str('EMAIL_HOST'),
    port: num('EMAIL_PORT', 587),
    secure: str('EMAIL_SECURE') === 'true',
    user: str('EMAIL_USER'),
    pass: str('EMAIL_PASS'),
    from: str('EMAIL_FROM', str('EMAIL_USER')),
    replyTo: str('EMAIL_REPLY_TO', 'support@goaheadmobility.com'),
  },
  sms: {
    provider: str('SMS_PROVIDER', 'twilio'),
    accountSid: str('TWILIO_ACCOUNT_SID'),
    authToken: str('TWILIO_AUTH_TOKEN'),
    from: str('TWILIO_FROM_NUMBER'),
  },
  whatsapp: {
    provider: 'meta_cloud_api',
    token: str('WHATSAPP_ACCESS_TOKEN'),
    phoneNumberId: str('WHATSAPP_PHONE_NUMBER_ID'),
  },
  fx: {
    provider: str('FX_PROVIDER', 'exchangerate.host'),
    apiKey: str('FX_API_KEY'),
  },
  maps: {
    tileUrl: str('MAP_TILE_URL', 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'),
  },
  providers: {
    amadeus: provider('AMADEUS', { baseUrl: 'https://test.api.amadeus.com', timeoutMs: 30000, rateLimitPerSec: 10 }),
    sabre: provider('SABRE', { baseUrl: 'https://api.cert.platform.sabre.com', timeoutMs: 30000, rateLimitPerSec: 25 }),
    travelport: provider('TRAVELPORT', { baseUrl: 'https://api.pp.travelport.net', timeoutMs: 30000, rateLimitPerSec: 10 }),
    tbo: provider('TBO', { baseUrl: 'https://api.tbotechnology.in', timeoutMs: 30000, rateLimitPerSec: 10 }),
    riya: provider('RIYA', { baseUrl: '', timeoutMs: 30000, rateLimitPerSec: 10 }),
    travelBoutique: provider('TRAVEL_BOUTIQUE', { baseUrl: '', timeoutMs: 30000, rateLimitPerSec: 10 }),
    hotelbeds: provider('HOTELBEDS', { baseUrl: 'https://api.test.hotelbeds.com', timeoutMs: 25000, rateLimitPerSec: 8 }),
    expedia: provider('EXPEDIA', { baseUrl: 'https://test.ean.com', timeoutMs: 25000, rateLimitPerSec: 10 }),
    careem: provider('CAREEM', { baseUrl: '', timeoutMs: 20000, rateLimitPerSec: 5 }),
  },
}

export function maskSecret(value) {
  if (!value) return ''
  if (value.length <= 6) return '****'
  return `${value.slice(0, 4)}****${value.slice(-2)}`
}
