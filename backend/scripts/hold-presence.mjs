// One-off: simulates a student holding presence so the invigilator's
// dashboard can be watched updating live, with no manual refresh.
import { io } from 'socket.io-client'

const API = 'http://localhost:5000'
const EXAM = process.argv[2] || '6b20d2d8a0547086c8e81fc3'
const HOLD_MS = Number(process.argv[3] || 25000)

const res = await fetch(`${API}/api/v1/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: 'rahul@cse.edu', password: 'Student@2026' }),
})
const cookie = (res.headers.getSetCookie?.() ?? [])
  .map((c) => c.split(';')[0])
  .join('; ')
console.log('student login:', res.status)
if (!cookie) process.exit(1)

const socket = io(API, {
  path: '/socket.io',
  reconnection: false,
  timeout: 6000,
  extraHeaders: { cookie },
})

socket.on('connect', () => {
  console.log('student socket:', socket.id, '— holding presence for', HOLD_MS, 'ms')
  socket.emit('presence:join', { examId: EXAM })
})

socket.on('connect_error', (e) => {
  console.log('CONNECT_ERROR:', e.message)
  process.exit(1)
})

setTimeout(() => {
  socket.close()
  console.log('presence released')
  process.exit(0)
}, HOLD_MS)
