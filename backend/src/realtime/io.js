import { Server } from 'socket.io'
import { parseCookie as parseCookies } from 'cookie'

import { env, redisEnabled } from '../config/env.js'
import { logger } from '../config/logger.js'
import { verifyAccessToken, ACCESS_COOKIE } from '../utils/jwt.js'
import { ROLES } from '../modules/users/roles.js'

/**
 * Real-time transport (PRD Phase 6).
 *
 * This module owns the socket plumbing only — no services are imported, so it
 * can be imported from a request handler without creating a cycle. Anything
 * that wants to push a change calls `emitToExam`.
 *
 * Two audiences share the server:
 *   • staff (HOD / faculty) join `exam:<id>` to watch a paper live;
 *   • students stay in `user:<id>` and only ever receive their own events.
 * A student is never placed in an exam room, otherwise they could observe
 * other candidates' activity by joining the socket.
 *
 * Redis is optional. The adapter is what lets several API instances share one
 * exam room; without it a single node is still correct, just not clustered —
 * so it is wired only when REDIS_URL is set (PRD Phase 6).
 */

let io = null

/** examId -> Map(studentId -> lastSeenAt) for candidates with the paper open. */
const presence = new Map()

const STAFF_ROLES = [ROLES.HOD, ROLES.FACULTY]
const PRESENCE_TTL_MS = 45_000

export const examRoom = (examId) => `exam:${String(examId)}`
export const userRoom = (userId) => `user:${String(userId)}`

export function getIO() {
  return io
}

/** True when the socket belongs to someone who may watch this paper. */
function isStaff(auth) {
  return STAFF_ROLES.includes(auth?.role)
}

/** Student ids currently holding this paper open, ignoring stale heartbeats. */
export function onlineStudentIds(examId) {
  const room = presence.get(String(examId))
  if (!room) return []
  const now = Date.now()
  return [...room.entries()]
    .filter(([, seen]) => now - seen < PRESENCE_TTL_MS)
    .map(([studentId]) => studentId)
}

function broadcastPresence(examId) {
  if (!io) return
  const online = onlineStudentIds(examId)
  io.to(examRoom(examId)).emit('presence:update', { examId: String(examId), online, count: online.length })
}

function dropPresence(examId, userId) {
  const room = presence.get(String(examId))
  if (!room) return
  room.delete(String(userId))
  if (room.size === 0) presence.delete(String(examId))
}

/** Students holding an attempt open report liveness; staff read the result. */
function touchPresence(examId, userId) {
  const key = String(examId)
  if (!presence.has(key)) presence.set(key, new Map())
  presence.get(key).set(String(userId), Date.now())
}

/**
 * Attaches Socket.IO to the HTTP server. Returns the instance so the caller
 * can close it during shutdown.
 */
export async function initRealtime(server) {
  io = new Server(server, {
    path: '/socket.io',
    cors: {
      origin: env.FRONTEND_ORIGIN.split(',').map((value) => value.trim()),
      credentials: true,
    },
    // Socket writes are tiny; a short ping keeps idle tabs honest on mobile.
    pingInterval: 20_000,
    pingTimeout: 25_000,
  })

  if (redisEnabled) {
    try {
      const { createAdapter } = await import('@socket.io/redis-adapter')
      const { createClient } = await import('redis')
      const pub = createClient({ url: env.REDIS_URL })
      const sub = pub.duplicate()
      await Promise.all([pub.connect(), sub.connect()])
      io.adapter(createAdapter(pub, sub))
      logger.info('Socket.IO Redis adapter connected')
    } catch (error) {
      // Losing the adapter must not stop the examination — one node still
      // serves every client connected to it.
      logger.warn({ err: error }, 'Redis adapter unavailable — running single-node')
    }
  }

  // Same payload as the HTTP bearer token: `{ sub, role, tokenVersion }`.
  // Candidates: an explicit token (non-browser clients), the Authorization
  // header, then the HTTP-only auth cookie the browser app actually uses.
  //
  // Every candidate is tried rather than taking the first. A browser can hold
  // both a *stale* localStorage fallback token and a live cookie at once;
  // picking the first would reject a perfectly good session and leave the
  // client reconnecting forever.
  io.use((socket, next) => {
    const header = socket.handshake.headers.authorization
    const bearer =
      typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : null
    const rawCookie = socket.handshake.headers.cookie
    const cookies = rawCookie ? parseCookies(rawCookie) : {}

    const candidates = [socket.handshake.auth?.token, bearer, cookies[ACCESS_COOKIE]]
    const tried = new Set()

    for (const candidate of candidates) {
      if (!candidate || tried.has(candidate)) continue
      tried.add(candidate)
      try {
        const payload = verifyAccessToken(candidate)
        socket.data.auth = {
          userId: payload.sub,
          role: payload.role,
          tokenVersion: payload.tokenVersion,
        }
        return next()
      } catch {
        // Stale or malformed — fall through to the next candidate.
      }
    }

    return next(new Error('unauthorized'))
  })

  io.on('connection', (socket) => {
    const auth = socket.data.auth
    socket.join(userRoom(auth.userId))
    logger.debug(
      { socketId: socket.id, userId: auth.userId, role: auth.role },
      'Socket connected',
    )
    socket.on('disconnect', (reason) => {
      logger.debug({ socketId: socket.id, reason }, 'Socket disconnected')
    })

    /* ---- Staff watching a paper (PRD 8.11) ---- */
    socket.on('monitor:join', (payload, ack) => {
      const examId = payload?.examId
      if (!examId || !isStaff(auth)) {
        ack?.({ ok: false, code: 'FORBIDDEN' })
        return
      }
      socket.join(examRoom(examId))
      ack?.({ ok: true, online: onlineStudentIds(examId) })
    })

    socket.on('monitor:leave', (payload) => {
      const examId = payload?.examId
      if (examId) socket.leave(examRoom(examId))
    })

    /* ---- Student presence (PRD Phase 6) ---- */
    socket.on('presence:join', (payload) => {
      const examId = payload?.examId
      // A student may only announce presence for their own room; the exam
      // room itself is staff-only, so this cannot leak anything.
      if (!examId || auth.role !== ROLES.STUDENT) return
      touchPresence(examId, auth.userId)
      broadcastPresence(examId)
    })

    socket.on('presence:heartbeat', (payload) => {
      const examId = payload?.examId
      if (!examId || auth.role !== ROLES.STUDENT) return
      touchPresence(examId, auth.userId)
    })

    socket.on('presence:leave', (payload) => {
      const examId = payload?.examId
      if (!examId) return
      dropPresence(examId, auth.userId)
      broadcastPresence(examId)
    })

    socket.on('disconnect', () => {
      // The socket may have been watching several papers at once.
      for (const [examId, room] of presence) {
        if (room.has(String(auth.userId))) {
          dropPresence(examId, auth.userId)
          broadcastPresence(examId)
        }
      }
    })
  })

  // Presence has to expire even when the tab vanished without a disconnect
  // (crashed laptop, dropped Wi-Fi) — otherwise the dashboard lies.
  const sweeper = setInterval(() => {
    for (const examId of [...presence.keys()]) {
      const online = onlineStudentIds(examId)
      if (online.length === 0) presence.delete(examId)
      else broadcastPresence(examId)
    }
  }, 30_000)
  sweeper.unref()

  logger.info(`Socket.IO ready${redisEnabled ? ' (Redis adapter)' : ' (single-node)'}`)
  return io
}

/**
 * Emits into an exam's staff room. Safe to call before the server has booted
 * and from tests that never start a socket server.
 */
export function emitToExam(examId, event, payload) {
  if (!io || !examId) return
  io.to(examRoom(examId)).emit(event, { examId: String(examId), at: new Date().toISOString(), ...payload })
}

/** Emits to one signed-in user, wherever they are connected. */
export function emitToUser(userId, event, payload) {
  if (!io || !userId) return
  io.to(userRoom(userId)).emit(event, payload)
}

/** Closes the socket server during graceful shutdown. */
export async function closeRealtime() {
  if (!io) return
  await new Promise((resolve) => io.close(resolve))
  io = null
  presence.clear()
}
