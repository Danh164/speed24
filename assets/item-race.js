// All distances are metres along the track. Each driver has one slot and one
// chance per row, even if they reverse or resend an old input packet.
export const itemKinds = ['boost','shield','bolt','mine','pulse']
export const firstRow = 115
export const rowSpacing = 210
export const rowDistance = (start,index) => start + firstRow + index * rowSpacing
const lanes = [[-12,-8,-4,0,4,8,12],[-10,-6,-2,2,6,10]]
export const rowLanes = index => lanes[index % 2]
const live = p => p.active && !p.finished

export function createItems(count,start,end,random=Math.random) {
  return {
    start,end,random,traps:[],
    players:Array.from({length:count},()=>({
      d:start,l:0,seen:false,active:false,finished:false,next:0,held:'',token:0,
      shield:0,boost:0,slow:0,safe:0,incoming:0,wave:0,source:-1,
      event:'',serial:0
    }))
  }
}

function signal(p,event) {
  p.event=event
  p.serial++
}

function reward(field,p) {
  const racers=field.players.filter(live)
  const ahead=racers.filter(r=>r.d>p.d).length
  let choices=ahead===0 ? ['shield','mine','mine','pulse','boost'] :
    ahead>=racers.length/2 ? ['boost','boost','bolt','bolt','shield','pulse'] :
    itemKinds
  if(!racers.some(q=>q!==p && Math.abs(q.d-p.d)<=65))choices=choices.filter(k=>k!=='pulse')
  p.held=choices[Math.floor(field.random()*choices.length)]
  p.token++
  signal(p,'pickup')
}

function hit(p,now,kind) {
  if(p.shield>now) {
    signal(p,'blocked')
    return
  }
  if(p.safe>now)return
  p.boost=0
  p.slow=now+(kind==='pulse'?1100:1650)
  p.safe=p.slow+1700
  signal(p,kind+'Hit')
}

function use(field,p,seat,now) {
  const kind=p.held
  const others=field.players.filter(q=>q!==p&&live(q))
  switch(kind){
    case 'boost':
      p.boost=now+2300
      p.slow=0
      break
    case 'shield':
      p.shield=now+4300
      p.slow=0
      break
    case 'bolt': {
      const target=others.filter(q=>q.d>p.d&&!q.incoming).sort((a,b)=>a.d-b.d)[0]
      if(!target){signal(p,'noTarget');return}
      target.incoming=now+1500
      target.source=seat
      signal(target,'warning')
      break
    }
    case 'mine':
      field.traps=field.traps.filter(t=>t.owner!==seat)
      field.traps.push({d:Math.max(field.start,p.d-4),l:p.l,owner:seat,expires:now+14000})
      break
    case 'pulse': {
      const nearby=others.filter(q=>Math.hypot(q.d-p.d,q.l-p.l)<=65)
      if(!nearby.length){signal(p,'tooFar');return}
      p.wave=now+750
      for(const q of nearby)hit(q,now,'pulse')
      break
    }
    default:return
  }
  p.held=''
  signal(p,kind)
}

export function advanceItems(field,seat,car,now,request) {
  const p=field.players[seat]
  if(!p||!Number.isFinite(car.d)||!Number.isFinite(car.l)||Math.abs(car.l)>17)return
  const d=p.d, l=p.seen?p.l:car.l
  p.active=true
  p.seen=true
  p.d=car.d
  p.l=car.l
  p.finished=!!car.finished
  if(p.finished)return
  if(p.incoming && now>=p.incoming) {
    p.incoming=0
    hit(p,now,'bolt')
  }
  if(p.held&&request===p.token&&!car.wrecked)use(field,p,seat,now)
  const ground=!(car.lift>2.6||car.wrecked)
  const laneAt=x=>l+(p.l-l)*(x-d)/(p.d-d)
  for(let i=field.traps.length-1;i>=0;i--){
    const trap=field.traps[i]
    if(trap.expires<=now)field.traps.splice(i,1)
    else if(ground&&trap.owner!==seat&&d<trap.d&&trap.d<=p.d&&Math.abs(laneAt(trap.d)-trap.l)<=2.4){
      field.traps.splice(i,1)
      hit(p,now,'mine')
    }
  }
  while(rowDistance(field.start,p.next)<=p.d && rowDistance(field.start,p.next)<field.end-70) {
    const row=p.next++, x=rowDistance(field.start,row)
    if(!ground||x<=d)continue
    // A held attack without a target can be exchanged at the next gate.
    if(p.held){
      const rivals=field.players.filter(q=>q!==p&&live(q))
      const exchange=p.held==='bolt'&&!rivals.some(q=>q.d>p.d) ||
        p.held==='pulse'&&!rivals.some(q=>Math.hypot(q.d-p.d,q.l-p.l)<=65)
      if(!exchange)continue
    }
    const center=laneAt(x)
    if(rowLanes(row).some(lane=>Math.abs(lane-center)<=2.05))reward(field,p)
  }
}

// Send each driver only their own inventory. Other racers' visible effects
// and deployed traps use the host clock, shared with the start countdown.
export function itemSnapshot(field,seat) {
  const p=field.players[seat]
  return {
    held:p.held,token:p.token,next:p.next,event:p.event,serial:p.serial,
    slow:p.slow,boost:p.boost,shield:p.shield,incoming:p.incoming,
    traps:field.traps.slice(),
    effects:field.players.map(q=>[q.d,q.l,q.shield,q.wave,q.incoming,q.source])
  }
}

export function validItems(view,count) {
  if(!view || !(view.held===''||itemKinds.includes(view.held)) ||
    ![view.token,view.next,view.serial].every(n=>Number.isInteger(n)&&n>=0&&n<100000) ||
    ![view.slow,view.boost,view.shield,view.incoming].every(Number.isFinite))return false
  const validPoint=(d,l)=>Number.isFinite(d)&&d>=0&&d<=24000&&Number.isFinite(l)&&Math.abs(l)<=17
  return Array.isArray(view.effects)&&view.effects.length===count&&
    view.effects.every(e=>Array.isArray(e)&&e.length===6&&e.every(Number.isFinite)&&validPoint(e[0],e[1]))&&
    Array.isArray(view.traps)&&view.traps.length<=count&&
    view.traps.every(t=>t&&validPoint(t.d,t.l)&&Number.isFinite(t.expires))
}

export function itemForce(car,dt) {
  if(car.wrecked||car.finished||car.vel<0)return
  if(car.itemFx===-1)car.vel*=Math.exp(-.92*dt)
  else if(car.itemFx===1){
    const limit=car.car.speed/3.6*1.12
    if(car.vel<limit)car.vel=Math.min(limit,car.vel+19*dt)
  }
}
