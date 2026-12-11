import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'

const here = path.dirname(fileURLToPath(import.meta.url))

// Backend/.env wins; the workspace-level .env.development.local is a fallback for local previews.
dotenv.config({ path: path.resolve(here, '../../.env'), quiet: true })
dotenv.config({ path: path.resolve(here, '../../../.env.development.local'), quiet: true })

const isProduction = process.env.NODE_ENV === 'production'

if (!process.env.MONGODB_URI) {
  throw new Error('MONGODB_URI is not set. Add it to Backend/.env')
}
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 16) {
  throw new Error('JWT_SECRET is missing or too short (min 16 chars). Add it to Backend/.env')
}

export const env = {
  isProduction,
  port: Number(process.env.PORT || 5000),
  mongoUri: process.env.MONGODB_URI,
  mongoDbName: process.env.MONGODB_DB_NAME || 'goahead_mobility',
  jwtSecret: process.env.JWT_SECRET,
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  appUrl: process.env.APP_URL || 'http://localhost:5173',
  // Without an email provider, dev builds return codes/links in API responses so flows can be tested.
  exposeDevSecrets: !isProduction && process.env.EXPOSE_DEV_SECRETS !== 'false',
}
