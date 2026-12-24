import jwt from 'jsonwebtoken'
import User from '../models/User.js'
import { connectDB } from '../db.js'
import { normalizeRequest } from '../request.js'

const JWT_SECRET = process.env.JWT_SECRET

export function signToken(user) {
  return jwt.sign(
    { id: user._id, role: user.role },
    JWT_SECRET,
    { expiresIn: '7d' }
  )
}

export async function verifyToken(token) {
  const decoded = jwt.verify(token, JWT_SECRET)
  await connectDB()
  const user = await User.findById(decoded.id).lean()
  return user
}

export async function requireAuth(event) {
  event = await normalizeRequest(event)
  const authHeader = event.headers.authorization || event.headers.Authorization
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    const error = new Error('Not authenticated')
    error.status = 401
    throw error
  }
  const token = authHeader.split(' ')[1]
  try {
    const user = await verifyToken(token)
    if (!user || !user.active) {
      const e = new Error('User not found or inactive')
      e.status = 401
      throw e
    }
    return user
  } catch (err) {
    if (err.status) throw err
    const e = new Error('Invalid or expired token')
    e.status = 401
    throw e
  }
}

// Runs the user lookup and a page's read queries side by side, so signing in
// does not add a database trip in front of every request. The token's signature
// is checked before anything is queried, and nothing is returned unless the
// account check passes. Use for reads only: `load` starts before that check.
export async function authAndLoad(event, load) {
  event = await normalizeRequest(event)
  const header = event.headers.authorization || event.headers.Authorization || ''
  let claims = null
  try {
    claims = jwt.verify(header.split(' ')[1], JWT_SECRET)
  } catch {
    await requireAuth(event) // throws the usual 401
  }
  await connectDB()
  const pending = Promise.resolve(load(claims))
  pending.catch(() => {}) // reported below, once the account check has passed
  const user = await requireAuth(event)
  return [user, await pending]
}

export function requireRole(...roles) {
  return async (event) => {
    const user = await requireAuth(event)
    if (!roles.includes(user.role)) {
      const error = new Error('You do not have permission to perform this action')
      error.status = 403
      throw error
    }
    return user
  }
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
}

export function success(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...CORS_HEADERS,
    },
  })
}

export function errorResponse(err) {
  return new Response(
    JSON.stringify({ message: err.message || 'Internal server error' }),
    {
      status: err.status || 500,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
      },
    }
  )
}
