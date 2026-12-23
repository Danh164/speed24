import {isAttack,createItems,advanceItems,itemSnapshot,rowDistance} from './item-race.js'
import {ItemScene} from './item-scene.js'

const paths = {
  box:'<path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5"/>',
  boost:'<path d="m5 14 7-6 7 6M5 20l7-6 7 6M5 8l7-6 7 6"/>',
  shield:'<path d="m12 2 8 3v6q-1 8-8 11-7-3-8-11V5zM8 11l3 3 5-6"/>',
  bolt:'<path d="M14 2 4 14h7l-1 8 10-13h-7z"/>',
  mine:'<path d="m12 3 10 17H2zM12 9v5m0 3v.1"/>',
  rocket:'<path d="M9 15 6 12l6-7c2-2 6-3 10-3 0 4-1 8-3 10l-7 6zM8 10H4l-2 5 5-1m7 2v4l-5 2 1-5M6 18l-3 3"/><circle cx="15.5" cy="8.5" r="2"/>',
  pulse:'<circle cx="12" cy="12" r="2"/><path d="M8 7a6 6 0 0 0 0 10m8-10a6 6 0 0 1 0 10M5 4a10 10 0 0 0 0 16M19 4a10 10 0 0 1 0 16"/>'
}
const icon = id => '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">'+paths[id]+'</svg>'
const names={boost:'Phản lực',shield:'Khiên',bolt:'Xung điện',mine:'Bẫy từ',pulse:'Sóng âm',rocket:'Tên lửa'}
const hints={boost:'Tăng tốc tức thì',shield:'Chặn đòn đánh',bolt:'Khóa xe Top 1',mine:'Đặt bẫy trước xe Top 1',pulse:'Làm chậm xe Top 1',rocket:'Bắn hỏng xe Top 1'}
const messages={boost:'Phản lực!',shield:'Đã bật khiên',bolt:'Đã phóng xung điện',mine:'Đã thả bẫy',pulse:'Đã phát sóng âm',
  rocket:'Đã phóng tên lửa',rocketHit:'Trúng tên lửa · Xe hỏng',
  boltHit:'Trúng xung điện',mineHit:'Trúng bẫy từ',pulseHit:'Trúng sóng âm',blocked:'Khiên đã chặn đòn',
  noTarget:'Bạn đang dẫn đầu',busy:'Top 1 đang bị khóa',tooLate:'Top 1 đã sát đích'}
export function itemEntry(){
  return '<button class="row itemEntry" data-action="items">'+icon('box')+'<span>Đua đạo cụ</span><span class="end">AI · 2–8</span></button>'
}
export function itemSetup(row,adjust,difficulty) {
  return '<div class="stack itemSetup" lang="vi"><div class="itemIntro">'+icon('box')+
    '<span>Hộp dấu hỏi cho đạo cụ ngẫu nhiên ở mọi thứ hạng. Nhấn <b>G</b> hoặc chạm vào món để dùng.</span></div>'+
    row('raceNow','Đua với máy','flag','4,4 km')+adjust('set-difficulty','Độ khó',difficulty)+
    row('item-room','Đua cùng bạn','duo','2–8')+
    '<div class="itemGuide">'+Object.keys(names).map(id=>'<div data-kind="'+id+'">'+icon(id)+'<strong>'+names[id]+'</strong><span>'+hints[id]+'</span></div>').join('')+
    '</div>'+row('back','Quay lại','left')+'</div>'
}

export function splitItems(link){
  const first=link.first.state
  link.field=link.setup.items?createItems(2,first.entry,first.finishAt):null
  link.items=link.field?itemSnapshot(link.field,0):null
  link.guest.names=link.names
  link.guest.items=link.field?itemSnapshot(link.field,1):null
  link.useItem=0
}
export function runSplitItems(link) {
  if(!link.field || link.clock<link.start || link.first.menu.page)return
  const slots=[link,link.guest]
  const drivers=[link.first.state,link.second.state]
  for(const [i,car] of drivers.entries()){
    advanceItems(link.field,i,car,link.clock,slots[i].useItem,drivers)
    slots[i].useItem=0
  }
  for(const [i,slot] of slots.entries())slot.items=itemSnapshot(link.field,i,drivers)
}

function effect(p,now) {
  return p.slow>now?-1:p.boost>now?1:0
}

// A count survives dropped frames and later item events. Repairing a vehicle
// must not replay a hit when the same host snapshot arrives again.
export function applyRocketHit(car,hits) {
  if(hits<=(car.rocketHits||0))return
  car.rocketHits=hits
  if(car.finished||car.wrecked)return
  const deltaV=16, mass=car.car.weight
  const impact={
    time:car.time,speed:car.vel,point:[0,.55,car.car.bike?.85:1.95],normal:[0,0,1],side:1,
    force:1,deltaV,closing:deltaV,critical:true,traffic:false,scrape:false,
    energyJ:.5*mass*deltaV**2,normalImpulse:mass*deltaV,tangentImpulse:0,slipSpeed:0,
    other:null,otherPoint:null,otherNormal:null,otherDeltaV:0
  }
  if(car.notifyContact)car.notifyContact(impact)
  else{
    // AI cars use lastImpact for deformation and their own recovery timer.
    car.lastImpact=impact
    car.bodyWear+=(1-car.bodyWear)*.65
    car.wrecked=true
    car.wreckTime=0
  }
  car.vel*=.25
}

export class ItemMode {
  constructor(app,engine) {
    this.app=app
    this.engine=engine
    addEventListener('keydown',e=>{
      if(e.altKey||e.metaKey||e.ctrlKey||e.repeat||app.menu.page||e.target.closest?.('input,textarea'))return
      const mode=e.code==='KeyG'?this:e.code==='KeyL'?app.friends.link?.second?.itemMode:null
      if(mode?.use())e.preventDefault()
    })
  }

  reset() {
    const {state,game}=this.app
    state.itemFx=0
    state.rocketHits=0
    this.button?.remove()
    this.button=null
    this.view=null
    this.key=''
    this.notice=''
    this.serial=0
    this.request=0
    this.field=null
    this.scene?.hide()
    if(state.competing && this.solo) {
      state.race.items=true
      this.field=createItems(state.traffic.length+1,state.entry,state.finishAt)
      this.drivers=[state,...state.traffic]
      this.lastTick=-100
    }
    if(this.field || state.pair?.match && this.app.duo.link?.setup.items) {
      this.scene??=new ItemScene(game.scene,this.engine)
      this.button=document.createElement('button')
      this.button.className='itemSlot'
      this.button.lang='vi'
      this.button.addEventListener('click',()=>{this.button.blur();this.use()})
      this.app.hud.root.append(this.button)
    }
  }

  use() {
    const {state,duo,menu}=this.app
    if(!this.button||!this.view?.held||menu.page||state.finished||state.wrecked||duo.locked)return false
    if(this.field)this.request=this.view.token
    else if(duo.link?.setup.items) {
      duo.link.useItem=this.view.token
      if(!duo.link.local)duo.link.wake()
    }
    return true
  }

  bots(now) {
    if(now-this.lastTick<32)return
    this.lastTick=now
    for(const [seat,car] of this.drivers.entries()){
      const p=this.field.players[seat]
      let request=this.request
      if(seat) {
        const defend=p.held==='shield'&&p.incoming>now
        request=p.held&&(now>=p.think||defend)?p.token:0
        if(request)p.think=now+1100
      }
      const token=p.token
      advanceItems(this.field,seat,car,now,request,this.drivers)
      if(seat)applyRocketHit(car,p.rocketHits)
      if(p.token!==token)p.think=now+850+Math.random()*1600
      car.itemFx=effect(p,now)
    }
    this.request=0
    this.view=itemSnapshot(this.field,0,this.drivers)
  }

  update() {
    if(!this.button)return
    const {state,duo,menu,input}=this.app
    const link=duo.link
    const now=this.field?Math.round(state.race.elapsed*1000):link?.clock
    if(this.field)this.bots(now)
    else this.view=link?.items
    const view=this.view
    const hidden=!!menu.page||state.finished||!!link?.result
    this.button.hidden=hidden||!view
    if(hidden){this.scene.hide();return}
    if(!view)return
    applyRocketHit(state,view.rocketHits)
    state.itemFx=effect(view,now)
    this.scene.update(state,view,now,this.field?0:link.seat)
    if(view.serial!==this.serial){
      this.serial=view.serial
      this.notice=Object.hasOwn(messages,view.event)?messages[view.event]:''
      this.until=now+1150
      this.app.audio.cue(view.event==='pickup'?'split':view.slow>now?'back':'confirm')
    }
    const held=view.held, type=held||'box'
    const meters=rowDistance(state.entry,view.next)-state.d
    const next=meters+state.d>=state.finishAt-70?'Cuối chặng':Math.max(0,Math.ceil(meters/5)*5)+' m'
    const label=held?names[held]:'Đạo cụ'
    const seat=this.field?0:link.seat
    const name=this.field?this.drivers[view.leader]?.name:link.names?.[view.leader]
    const target=seat===view.leader?'Bạn đang dẫn đầu':view.leader<0?'Chưa có mục tiêu':'Top 1 · '+(name||'P'+(view.leader+1))
    const hint=isAttack(held)?target:held?hints[held]:'Hộp tiếp · '+next
    const key=input.controller?'L3':link?.local&&link.seat===1?'L':'G'
    const trap=view.traps.find(t=>t.target===seat&&t.expires>now&&t.d>=state.d)
    const warning=view.incoming>now?(view.effects[seat][6]?'⚠ Tên lửa đang tới':'⚠ Xung điện đang tới'):
      trap?'⚠ Bẫy từ phía trước':''
    const ends=Math.max(view.shield,view.slow,view.boost)
    const active=view.slow>now?'Giảm tốc':view.shield>now?'Khiên':'Phản lực'
    const status=warning||(this.notice&&now<this.until?this.notice:
      ends>now?active+' · '+((ends-now)/1000).toFixed(1)+' s':'')
    const signature=[type,hint,key,status,warning,view.slow>now].join('/')
    if(this.key===signature)return
    this.key=signature
    this.button.dataset.kind=type
    this.button.classList.toggle('danger',!!warning||view.slow>now)
    this.button.setAttribute('aria-label',held?'Dùng '+label+' · '+hint:hint)
    this.button.innerHTML='<span class="itemIcon">'+icon(type)+'</span><span class="itemText"><b>'+label+'</b><small></small></span>'+
      (held?'<kbd>'+key+'</kbd>':'')+(status?'<span class="itemStatus" role="status">'+status+'</span>':'')
    this.button.querySelector('small').textContent=hint
  }
}
