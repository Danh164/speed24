import {RaceDirectory, randomId} from './online-directory.js'

const label = 'speed24-online-v1'

// The site path separates games on different static sites or subdirectories.
export function directoryId(url) {
  const site = url.host + url.pathname.replace(/index\.html$/, '')
  let hash = 2166136261
  for (const c of site) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619)
  return label + '-' + (hash >>> 0).toString(36)
}

export class LanTransport {
  session = randomId()
  async request(msg) {
    const response = await fetch('/api/online', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({...msg, session:this.session}),
      keepalive:msg.op === 'offline', signal:AbortSignal.timeout(4500)
    })
    if (!response.ok) throw Error('offline')
    return response.json()
  }
  close() {
    this.request({op:'offline'}).catch(() => {})
  }
}

// First peer to claim the site ID keeps the transient directory. Other players
// use a dedicated connection. Race traffic still goes directly to the room host.
export class PeerTransport {
  seq = 0
  constructor(driverName, loadPeer = () => import('./bundler-DFDDU4u8.js')) {
    this.driverName = driverName
    this.loadPeer = loadPeer
  }

  async connect() {
    const {Peer} = await this.loadPeer()
    if (this.closed) throw Error('offline')
    this.site = directoryId(location)
    try {
      await this.open(Peer, true)
    } catch (error) {
      if (this.closed || error.type !== 'unavailable-id') throw error
      this.release()
      await this.open(Peer, false)
    }
  }

  open(Peer, host) {
    return new Promise((resolve, reject) => {
      const peer = this.peer = new Peer(host ? this.site : label+'-'+randomId(), {debug:0})
      this.pending = {reject}
      const ready = () => {
        if (this.peer !== peer) return
        this.pending = null
        resolve()
      }
      const lost = error => {
        if (this.peer !== peer) return
        this.pending?.reject(error || Error('offline'))
        this.release()
      }
      peer.on('error', error => {
        if (host && this.directory && ['webrtc','peer-unavailable'].includes(error.type)) return
        lost(error)
      })
      peer.on('disconnected', lost)
      peer.on('close', lost)
      peer.on('connection', channel => {
        if (!this.directory || channel.label !== label || channel.serialization !== 'json') {
          channel.close()
          return
        }
        const directory = this.directory
        channel.on('close', () => directory.drop(channel))
        channel.on('error', () => directory.drop(channel))
        channel.on('data', packet => {
          if (!channel.open || !Number.isSafeInteger(packet?.seq)) return
          const data = directory.handle(channel, packet.msg)
          channel.send({seq:packet.seq, data})
        })
      })
      peer.on('open', () => {
        if (this.peer !== peer) return
        if (host) {
          this.directory = new RaceDirectory(this.driverName)
          ready()
          return
        }
        const channel = this.channel = peer.connect(this.site, {label, serialization:'json', reliable:true})
        channel.on('open', ready)
        channel.on('close', lost)
        channel.on('error', lost)
        channel.on('data', packet => {
          if (this.channel === channel && packet?.seq === this.seq) {
            this.pending?.resolve(packet.data)
            this.pending = null
          }
        })
      })
    })
  }

  async request(msg) {
    const timeout = setTimeout(() => this.close(), this.peer ? 5000 : 15000)
    try {
      if (!this.peer) await this.connect()
      if (this.directory) return this.directory.handle(this, msg)
      if (!this.channel?.open) throw Error('offline')
      return await new Promise((resolve, reject) => {
        this.pending = {resolve, reject}
        this.channel.send({seq:++this.seq, msg})
      })
    } finally {
      clearTimeout(timeout)
    }
  }

  release() {
    const peer = this.peer
    this.peer = this.directory = this.channel = this.pending = null
    peer?.destroy()
  }

  close() {
    this.closed = true
    this.pending?.reject(Error('offline'))
    this.release()
  }
}
