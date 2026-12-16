import { useEffect, useRef, useState } from 'react'

import { getSocket, socketsAvailable } from '../services/socket'

/**
 * Joins one examination's monitoring room and reports what the room says
 * (PRD 8.11 / Phase 6).
 *
 * The socket is a *notification* channel, not the source of truth: it tells
 * the dashboard that something moved, and the dashboard re-reads the REST
 * snapshot. That keeps a dropped or reordered packet from ever leaving a row
 * showing numbers the server no longer believes.
 *
 * Returns:
 *   available — sockets are switched on for this build
 *   connected — this client is currently attached to the server
 *   online    — student ids holding the paper open right now
 *   pulse     — `{ seq, name, payload }`, a new object per room event, so a
 *               consumer can refetch without caring which event it was
 */
export function useExamSocket(examId, { enabled = true } = {}) {
  const [connected, setConnected] = useState(false)
  const [online, setOnline] = useState([])
  const [pulse, setPulse] = useState(null)
  const sequence = useRef(0)

  const available = socketsAvailable()
  const active = Boolean(examId) && enabled && available

  useEffect(() => {
    if (!active) return undefined

    const socket = getSocket()
    if (!socket) return undefined

    const join = () => {
      setConnected(true)
      socket.emit('monitor:join', { examId }, (ack) => {
        // The ack carries whoever is already in the room, so the first paint
        // does not have to wait for someone to change state.
        if (ack?.ok && Array.isArray(ack.online)) setOnline(ack.online)
      })
    }

    const onDisconnect = () => setConnected(false)

    const onPresence = (payload) => {
      if (payload?.examId !== examId) return
      setOnline(payload.online ?? [])
      // Presence changes are room events too: the dashboard re-reads the REST
      // snapshot so its `online` column cannot drift from the socket's view.
      sequence.current += 1
      setPulse({ seq: sequence.current, name: 'presence:update', payload })
    }

    // One handler factory so every room event lands in the same pulse slot.
    const pulseFrom = (name) => (payload) => {
      if (payload?.examId !== examId) return
      sequence.current += 1
      setPulse({ seq: sequence.current, name, payload })
    }

    const events = {
      'attempt:started': pulseFrom('attempt:started'),
      'attempt:submitted': pulseFrom('attempt:submitted'),
      'attempt:expired': pulseFrom('attempt:expired'),
      'answer:saved': pulseFrom('answer:saved'),
      // Fired by the Phase 8 sweep when a paper closes on its own clock, so
      // the room stops reporting a running examination without a refresh.
      'exam:completed': pulseFrom('exam:completed'),
      'presence:update': onPresence,
    }

    socket.on('connect', join)
    socket.on('disconnect', onDisconnect)
    for (const [event, handler] of Object.entries(events)) socket.on(event, handler)

    // The socket may already be attached from an earlier screen, in which case
    // no `connect` event is coming. Deferred so the effect body itself never
    // writes state synchronously.
    if (socket.connected) queueMicrotask(join)

    return () => {
      socket.emit('monitor:leave', { examId })
      socket.off('connect', join)
      socket.off('disconnect', onDisconnect)
      for (const [event, handler] of Object.entries(events)) socket.off(event, handler)
    }
  }, [examId, active])

  return { available, connected, online, pulse }
}

export default useExamSocket
