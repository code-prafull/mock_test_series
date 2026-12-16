// One-off: proves the cookie-authenticated Socket.IO handshake end to end.
// Logs in over HTTP, then opens a socket carrying the same Set-Cookie header.
import { io } from 'socket.io-client'

const API = 'http://localhost:5000'

const res = await fetch(`${API}/api/v1/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: 'hod@cse.edu', password: 'Hod@Exam2026' }),
})
const setCookie = res.headers.getSetCookie?.() ?? []
const cookie = setCookie.map((c) => c.split(';')[0]).join('; ')
console.log('login:', res.status, 'cookie:', cookie ? `${cookie.slice(0, 24)}…` : 'NONE')

if (!cookie) process.exit(1)

const socket = io(API, {
  path: '/socket.io',
  reconnection: false,
  timeout: 6000,
  extraHeaders: { cookie },
})

socket.on('connect', () => {
  console.log('SOCKET CONNECTED as', socket.id)
  socket.emit('monitor:join', { examId: '6b20d2d8a0547086c8e81fc3' }, (ack) => {
    console.log('join ack:', JSON.stringify(ack).slice(0, 220))
    socket.close()
    process.exit(0)
  })
})
socket.on('connect_error', (err) => {
  console.log('CONNECT_ERROR:', err.message)
  process.exit(1)
})
setTimeout(() => {
  console.log('timeout')
  process.exit(1)
}, 8000)
