import {MAX_PLAYERS,sprints} from './race-room.js'

export const MAX_INVITES = MAX_PLAYERS - 1

// One directory per LAN server or per site (hosted by an elected WebRTC peer).
// Only the caller's private session or data channel can act on its invitations.
export function randomId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}

export const validId = id => typeof id === 'string' && /^[0-9a-f]{32}$/.test(id)
export const validPlayer = p => Number.isInteger(p?.car) && p.car >= 0 && p.car < 15 &&
  ['ready', 'drive', 'room', 'race', 'busy'].includes(p.state)
export const available = p => p?.state === 'ready' || p?.state === 'drive'
export const validRoom = r => Number.isInteger(r?.sector) && r.sector >= 0 && r.sector < sprints.length &&
  Number.isInteger(r.capacity) && r.capacity >= 2 && r.capacity <= MAX_PLAYERS
export const validCode = code => typeof code === 'string' && /^[0-9]{6}$/.test(code)

const lifetime = 16000
const inviteLifetime = 35000
const publicPlayer = ({id, name, car, state}) => ({id, name, car, state})

export class RaceDirectory {
  sessions = new Map()
  invites = new Map()

  constructor(driverName, checkRoom = () => true) {
    this.driverName = driverName
    this.checkRoom = checkRoom
  }

  drop(key) {
    const player = this.sessions.get(key)
    if (!player) return
    this.sessions.delete(key)
    for (const [id, invite] of this.invites) {
      if (invite.from === player || invite.to === player) this.invites.delete(id)
    }
  }

  prune(now) {
    for (const [key, player] of this.sessions) {
      if (now - player.seen > lifetime) this.drop(key)
    }
    for (const [id, invite] of this.invites) {
      const {from, to, code, status, ends} = invite
      if (ends <= now || code !== from.room?.code || !this.checkRoom(from.room, now) ||
          (status === 'pending' && !available(to))) this.invites.delete(id)
    }
  }

  handle(key, msg, now = Date.now()) {
    this.prune(now)
    if (msg?.op === 'offline') {
      this.drop(key)
      return {}
    }
    const name = this.driverName(msg?.name)
    if (!name || !validPlayer(msg) || !['pulse','invite','accept','decline'].includes(msg.op))
      return {error: 'request'}

    if (!this.sessions.has(key)) {
      if (this.sessions.size >= 128) return {error: 'full'}
      this.sessions.set(key, {id: randomId()})
    }
    const me = this.sessions.get(key)
    const r = msg.keepRoom === true ? me.room : msg.room
    const room = msg.state === 'room' && validRoom(r) && validCode(r.code) &&
      this.checkRoom(r, now) ? {code:r.code, sector:r.sector, capacity:r.capacity, items:r.items===true, proof:r.proof} : null
    Object.assign(me, {name, car:msg.car, state:msg.state, seen:now, room})
    this.prune(now)

    const others = [...this.sessions.values()].filter(p => p !== me)
    const reply = {people: others.map(publicPlayer), sent: [], inbox: []}
    if (msg.op === 'invite') {
      const target = others.find(p => p.id === msg.target)
      const pending = [...this.invites.values()]
      if (!room || !available(target)) reply.error = 'unavailable'
      else if (pending.some(i => i.from === me && i.to === target) ||
               pending.filter(i => i.from === me).length >= MAX_INVITES ||
               pending.filter(i => i.to === target).length >= MAX_INVITES) reply.error = 'wait'
      else {
        const id = randomId()
        this.invites.set(id, {id, from:me, to:target, code:room.code, status:'pending', ends:now+inviteLifetime})
      }
    }
    if (msg.op === 'accept' || msg.op === 'decline') {
      const invite = this.invites.get(msg.id)
      if (!invite || invite.to !== me || invite.status !== 'pending') reply.error = 'expired'
      else {
        invite.ends = now + 5000
        invite.status = msg.op === 'accept' ? 'accepted' : 'declined'
        if (msg.op === 'accept') {
          reply.code = invite.code
          me.state = 'room'
          this.prune(now)
        }
      }
    }
    for (const {id, from, to, status, ends} of this.invites.values()) {
      if (from === me) reply.sent.push({target:to.id, status})
      if (to === me && status === 'pending') {
        const {sector, capacity, items} = from.room
        reply.inbox.push({id, name:from.name, sector, capacity, items, ttl:ends-now})
      }
    }
    return reply
  }
}
