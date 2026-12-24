import mongoose from 'mongoose'

let cached = global.mongoose

if (!cached) {
  cached = global.mongoose = { conn: null, promise: null }
}

mongoose.connection.on('error', (err) => {
  console.error('MongoDB connection error:', err)
})

export async function connectDB() {
  if (cached.conn) {
    return cached.conn
  }

  if (!cached.promise) {
    const uri = process.env.MONGODB_URI
    if (!uri) {
      throw new Error('MONGODB_URI environment variable is not set')
    }
    cached.promise = mongoose
      // The database is far from the server, and a large reply needs several
      // round trips to cross. Compressed, most replies fit in one.
      .connect(uri, { serverSelectionTimeoutMS: 5000, compressors: ['zlib'] })
      .then((m) => m)
      .catch((err) => {
        // Let the next request try again instead of reusing the failure.
        cached.promise = null
        throw err
      })
  }

  cached.conn = await cached.promise
  return cached.conn
}
