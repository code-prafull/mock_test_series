import { io } from 'socket.io-client'

import { SOCKET_URL, SOCKETS_ENABLED } from '../config/env'
import { STORAGE_KEYS } from '../constants'

/**
 * Single shared Socket.IO client (PRD Phase 6).
 *
 * One connection for the whole app: the monitoring dashboard joins an exam
 * room, the attempt page reports presence, and both use the same socket.
 * Sharing it keeps the browser to one heartbeat and one reconnection loop.
 *
 * `auth` is a callback rather than a value so every (re)connect re-reads the
 * current access token — a refresh cannot leave the socket holding a token
 * that has already been replaced.
 *
 * Disabled by default (`VITE_ENABLE_SOCKETS`): an unwired client must not
 * retry against a server that has no socket endpoint.
 */

/** @type {import('socket.io-client').Socket | null} */
let socket = null

export function socketsAvailable() {
  return SOCKETS_ENABLED
}

/** Returns the shared socket, connecting it on first use. */
export function getSocket() {
  if (!SOCKETS_ENABLED) return null
  if (!socket) {
    socket = io(SOCKET_URL || window.location.origin, {
      path: '/socket.io',
      autoConnect: false,
      // The session lives in an HTTP-only cookie; without this the socket would
      // carry no credentials at all once the frontend and API are on different
      // origins (Vercel → Render). Harmless same-origin, required cross-origin.
      withCredentials: true,
      reconnection: true,
      reconnectionAttempts: Number.POSITIVE_INFINITY,
      reconnectionDelay: 1_000,
      reconnectionDelayMax: 10_000,
      timeout: 10_000,
      // The server derives identity from the verified token — a client
      // declaring its own userId/role would be self-reported and worthless.
      auth: (callback) => callback({ token: localStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN) }),
    })
  }

  // A socket that was torn down (sign-out, a StrictMode remount) leaves a live
  // object in a dead state: `disconnect()` while unconnected emits nothing, so
  // nothing would ever revive it and realtime would silently stay offline for
  // the rest of the session. `active` is false only after an explicit
  // destroy(), never during the manager's own auto-reconnect.
  if (!socket.active) socket.connect()

  return socket
}

/**
 * Opens the connection once a session actually exists (AppBootstrap).
 *
 * Deliberately a no-op when sockets are switched off, so an anonymous visitor
 * or a build without Phase 6 never starts a retry loop against the server.
 */
export function connectSocket() {
  return getSocket()
}

/** Drops the connection — called on sign-out so no room is left joined. */
export function closeSocket() {
  if (!socket) return
  socket.removeAllListeners()
  socket.disconnect()
  socket = null
}

export default getSocket
