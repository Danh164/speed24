import {MAX_INVITES, available, validId, validPlayer, validRoom, validCode} from './online-directory.js'
import {LanTransport, PeerTransport} from './online-transport.js'

const visibilityKey = 'speed24-show-online'
const states = {ready:'Sẵn sàng', drive:'Lái tự do', room:'Trong phòng', race:'Đang đua', busy:'Đang bận'}
const sentLabels = {pending:'Đã mời', declined:'Đã từ chối', accepted:'Đang vào'}
const empty = () => ({people:[], sent:[], inbox:[]})

export class OnlinePlayers {
  data = empty()
  phase = 'connecting'
  enabled = true
  signedIn = false
  constructor(app, driverName, cars, sections, icon) {
    Object.assign(this, {app, driverName, cars, sections, icon})
    this.friends = app.friends
    this.menu = app.menu
    try { this.enabled = localStorage.getItem(visibilityKey) !== 'no' } catch {}
    if (!this.enabled) this.phase = 'hidden'
    addEventListener('pagehide', () => this.stop())
    addEventListener('pageshow', e => {
      if (e.persisted && this.signedIn && this.enabled) this.start()
    })
    addEventListener('keydown', e => {
      if (e.target.closest?.('#raceOffer button,.onlineEntry,#showOnline') &&
          ['Enter','Space'].includes(e.code)) e.stopPropagation()
    }, true)
  }

  option() {
    return '<label class="onlineOption"><input type="checkbox" id="showOnline" ' +
      (this.enabled ? 'checked' : '') + '>Hiện tên và xe online để nhận lời mời</label>'
  }

  signIn() {
    this.signedIn = true
    const visible = document.getElementById('showOnline').checked
    // Let the game finish opening the home screen or a shared room link first.
    queueMicrotask(() => this.setEnabled(visible))
  }

  setEnabled(value) {
    this.enabled = value
    try { localStorage.setItem(visibilityKey, value ? 'yes' : 'no') } catch {}
    this.stop()
    if (value) this.start()
    this.render()
  }

  start() {
    this.phase = 'connecting'
    this.update()
  }

  stop() {
    clearTimeout(this.timer)
    this.transport?.close()
    this.transport = this.busy = this.queued = this.creating = this.shared = null
    this.phase = 'hidden'
    this.data = empty()
    this.showOffer()
  }

  profile(inviting = false) {
    const {prefs, state, duo} = this.app
    const {link, mode, lan} = this.friends
    const profile = {name:prefs.driver, car:state.carId, state:'ready'}
    if (state.competing || state.racing || link?.start) profile.state = 'race'
    else if (link || duo.link || state.pair) profile.state = 'room'
    else if (this.menu.busy || !['choose','online'].includes(mode) ||
             !['','pause','match'].includes(this.menu.page)) profile.state = 'busy'
    else if (!this.menu.page) profile.state = 'drive'
    if (link?.host && !link.local && !link.reviewing && !link.start && !link.closed && link.cars &&
        link.cars.length < link.setup.capacity) {
      // Only a deliberate invite sends a code. Pulses keep the invitation alive
      // without disclosing other private rooms to the directory.
      if (inviting) {
        const {code, setup:{capacity,sector}} = link
        profile.room = {code, capacity, sector, items:link.setup.items}
        if (lan) profile.room.proof = link.key
        this.shared = link
      } else if (this.shared === link) profile.keepRoom = true
    }
    return profile
  }

  // A single outstanding request preserves the order of pulses and user actions.
  async update(action) {
    if (!this.signedIn || !this.enabled || this.phase === 'hidden') return
    clearTimeout(this.timer)
    if (this.busy) {
      if (action && !this.queued) this.queued = action
      return
    }
    const transport = this.transport ??= this.friends.lan ? new LanTransport() : new PeerTransport(this.driverName)
    const link = this.friends.link
    this.busy = action || {op:'pulse'}
    const op = this.busy.op
    const profile = this.profile(op === 'invite')
    try {
      const reply = await transport.request({...profile, ...this.busy})
      if (transport !== this.transport) return
      if (!Array.isArray(reply?.people) || !Array.isArray(reply.sent) || !Array.isArray(reply.inbox))
        throw Error('invalid directory')
      // On static sites these values originate in other browsers.
      const safeName = name => typeof name === 'string' && name.length <= 64 && this.driverName(name)
      const previous = new Set(this.data.sent.filter(i => i.status === 'pending').map(i => i.target))
      this.data = {
        people:reply.people.slice(0,128).filter(p => validPlayer(p) && validId(p.id) && safeName(p.name))
          .map(p => ({id:p.id, name:safeName(p.name), car:p.car, state:p.state})),
        sent:reply.sent.slice(0,MAX_INVITES).filter(i => validId(i?.target) && typeof i.status === 'string' && Object.hasOwn(sentLabels,i.status)),
        inbox:reply.inbox.slice(0,MAX_INVITES).filter(i => validRoom(i) && validId(i.id) && safeName(i.name) &&
          Number.isFinite(i.ttl) && i.ttl > 0).map(i => ({...i, name:safeName(i.name)}))
      }
      this.phase = 'online'
      if (op === 'invite' && link === this.friends.link && link) {
        const target = this.data.people.find(p => p.id === action.target)
        this.message(reply.error === 'wait' ? 'Hãy chờ trước khi mời lại.' :
          reply.error || !target ? 'Người chơi hoặc phòng không còn trống.' : 'Đã mời ' + target.name)
      }
      if (link && link === this.friends.link && this.shared === link && op === 'pulse') {
        const declined = this.data.sent.find(i => i.status === 'declined' && previous.has(i.target))
        const driver = declined && this.data.people.find(p => p.id === declined.target)
        if (driver) this.message(driver.name + ' đã từ chối lời mời.')
      }
      if (op === 'accept') {
        if (!reply.error && validCode(reply.code) && available(this.profile())) this.join(reply.code)
        else this.message('Lời mời đã hết hạn hoặc phòng không còn trống.')
      }
    } catch {
      if (transport !== this.transport) return
      this.phase = 'offline'
      this.data = empty()
      transport.close()
      this.transport = null
      if (op !== 'pulse') this.message('Mất kết nối. Hãy thử lại sau.')
    } finally {
      if (this.transport === transport || (!this.transport && this.phase === 'offline')) {
        this.busy = null
        this.render()
        const next = this.queued
        this.queued = null
        if (next) this.update(next)
        else this.timer = setTimeout(() => this.update(), this.phase === 'online' ? 2000 : 4500 + Math.random()*2000)
      }
    }
  }

  message(text) {
    this.alert?.remove()
    const notice = this.alert = document.createElement('div')
    notice.className = 'onlineMessage'
    notice.setAttribute('role','status')
    notice.textContent = text
    document.body.append(notice)
    setTimeout(() => notice.remove(), 3500)
  }

  // Called when the original room code has been registered and cars are known.
  roomChanged() {
    const link = this.friends.link
    if (this.creating && this.creating.link === link && link.cars && !link.start) {
      const {target} = this.creating
      this.creating = null
      this.update({op:'invite', target})
    } else if (!link || link.start) {
      this.alert?.remove()
      this.creating = this.shared = this.queued = null
      if (this.friends.mode === 'online') this.friends.mode = 'choose'
      this.update()
    }
    if (link) this.showOffer()
  }

  join(code) {
    const f = this.friends
    f.mode = 'choose'
    f.notice = ''
    f.code = code
    if (!this.menu.page) this.menu.show('match')
    else if (this.menu.page !== 'match') this.menu.go('match')
    f.act('join')
  }

  act(name) {
    const f = this.friends, menu = this.menu
    if (name === 'online') {
      this.direct = menu.page !== 'match'
      f.mode = 'online'
      menu.index = 0
      if (this.direct) menu.go('match')
      else menu.build()
      this.update()
    } else if (name === 'online-toggle') {
      this.setEnabled(!this.enabled)
    } else if (name === 'online-back') {
      this.direct = false
      this.back()
    } else if (name.startsWith('online-invite-')) {
      const id = name.slice('online-invite-'.length)
      const person = this.data.people.find(p => p.id === id)
      if (!available(person) || this.sentTo(id) || this.queued || this.busy?.op === 'invite') return
      if (!f.link) {
        f.mode = 'choose'
        f.act('create')
        this.creating = {link:f.link, target:id}
      } else if (f.link.host && !f.link.start) this.update({op:'invite', target:id})
    }
  }

  back() {
    this.friends.mode = 'choose'
    if (this.direct && !this.friends.link) return false
    this.menu.index = 0
    this.menu.build()
    return true
  }

  count() {
    if (this.phase === 'online') return (1 + this.data.people.length) + ' online'
    return {connecting:'Kết nối…', offline:'Mất mạng', hidden:'Đang ẩn'}[this.phase]
  }

  badge() {
    return '<span class="onlineCount" data-phase="'+this.phase+'">'+this.count()+'</span>'
  }

  homeEntry() {
    return '<button type="button" class="onlineEntry" data-action="match-online" aria-label="Người chơi online">'+
      this.icon('duo',19)+this.badge()+'</button>'
  }

  entry(row) {
    return row('match-online', this.friends.link ? 'Mời người chơi' : 'Người chơi online', 'duo', this.badge())
  }

  sentTo(id) {
    return this.data.sent.find(i => i.target === id)?.status
  }

  player(p, self = false) {
    const status = this.sentTo(p.id)
    const canInvite = !self && available(p) && !status
    const action = canInvite ? 'button class="row onlinePlayer" data-action="match-online-invite-'+p.id+'"' :
      'div class="onlinePlayer inactive"'
    const label = self ? 'Bạn' : status ? sentLabels[status] : canInvite ? '+ Mời' : states[p.state]
    return '<'+action+'><span class="driverInitial">'+Array.from(p.name)[0].toUpperCase()+'</span>'+
      '<span class="driverInfo"><b>'+p.name+'</b><small>'+this.cars[p.car].name+
      (canInvite ? ' · '+states[p.state] : '')+'</small></span><span class="inviteLabel">'+label+
      '</span></'+(canInvite ? 'button' : 'div')+'>'
  }

  markup(row) {
    const f = this.friends
    const online = this.phase === 'online'
    const room = f.link?.setup || f
    const intro = online ? (f.link ? 'Mời vào phòng' : 'Bấm Mời để tạo phòng')+' · '+
      ((f.link?room.items:f.itemsOn)?'Đạo cụ · ':'')+this.sections[room.sector].name+' · '+room.capacity+' chỗ' :
      {hidden:'Bạn đang ẩn và không nhận lời mời.',connecting:'Đang tìm người chơi…',
        offline:'Đang kết nối lại. Bạn vẫn có thể dùng mã phòng.'}[this.phase]
    let body = '<div class="onlineSummary">'+this.badge()+'<span>'+(f.lan ? 'LAN' : 'WEB')+'</span></div>'+
      '<p class="onlineIntro">'+intro+'</p>'
    if (online) {
      body += this.player(this.profile(), true)
      const others = this.data.people.slice().sort((a,b) => Number(available(b))-Number(available(a)))
      body += others.map(p => this.player(p)).join('')
      if (!others.length) body += '<p class="onlineEmpty">Chưa có tay đua khác. Hãy rủ bạn mở cùng địa chỉ game.</p>'
    }
    return '<div class="stack lobbyBody onlineList" lang="vi">'+body+
      row('match-online-back', f.link ? 'Về phòng đua' : 'Thiết lập phòng', 'chequers')+
      row('match-online-toggle', this.enabled ? 'Ẩn online' : 'Bật online', 'view')+'</div>'
  }

  updateCount() {
    for (const badge of this.menu.root.querySelectorAll('.onlineCount')) {
      badge.dataset.phase = this.phase
      badge.textContent = this.count()
    }
  }

  render() {
    this.updateCount()
    const menu = this.menu
    const list = menu.root.querySelector('.onlineList')
    if (list && menu.page === 'match' && this.friends.mode === 'online') {
      const signature = JSON.stringify([this.phase,this.data.people,this.data.sent])
      if (signature !== this.signature) {
        const action = menu.items[menu.index]?.dataset.action
        const scroll = list.scrollTop
        menu.build()
        const index = menu.items.findIndex(item => item.dataset.action === action)
        if (index >= 0) menu.highlight(index,false,false)
        menu.root.querySelector('.onlineList').scrollTop = scroll
        this.signature = signature
      }
    }
    this.showOffer(!this.queued && available(this.profile()) ? this.data.inbox[0] : null)
  }

  showOffer(invite) {
    if (invite && this.offer?.dataset.id === invite.id) return
    clearTimeout(this.expiry)
    this.offer?.remove()
    this.offer = null
    if (!invite) return
    const box = this.offer = document.createElement('aside')
    box.id = 'raceOffer'
    box.dataset.id = invite.id
    box.lang = 'vi'
    box.setAttribute('aria-live','polite')
    box.innerHTML = '<div class="offerTitle">'+this.icon('chequers',19)+' Lời mời đua</div>'+
      '<strong>'+invite.name+' mời bạn vào phòng</strong><p>'+(invite.items===true?'Đạo cụ · ':'')+this.sections[invite.sector].name+
      ' · '+invite.capacity+' chỗ</p><div class="offerButtons"><button data-reply="decline">Từ chối</button>'+
      '<button data-reply="accept">Vào phòng '+this.icon('arrow',16)+'</button></div>'
    box.onclick = e => {
      const op = e.target.closest('button')?.dataset.reply
      if (!op) return
      this.showOffer()
      if (available(this.profile())) this.update({op, id:invite.id})
    }
    document.body.append(box)
    this.expiry = setTimeout(() => this.showOffer(), Math.min(invite.ttl,35000))
  }
}
