import mongoose from 'mongoose'
import { env } from './env.js'

function uriHasDatabase(uri) {
  try {
    const withoutQuery = uri.split('?')[0]
    const afterHost = withoutQuery.replace(/^mongodb(\+srv)?:\/\/[^/]+/, '')
    return afterHost.length > 1
  } catch {
    return false
  }
}

export async function connectDB() {
  mongoose.set('strictQuery', true)
  const options = { serverSelectionTimeoutMS: 15000 }
  if (!uriHasDatabase(env.mongoUri)) options.dbName = env.mongoDbName
  await mongoose.connect(env.mongoUri, options)
  console.log(`MongoDB connected (db: ${mongoose.connection.name})`)
}
