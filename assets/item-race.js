// All distances are metres along the track. Each driver has one slot and one
// chance per row, even if they reverse or resend an old input packet.
export const itemKinds = ['boost','shield','bolt','mine','pulse','rocket']
export const flightMs = 1500
export const blastMs = 650
export const firstRow = 115
export const rowSpacing = 210
export const rowDistance = (start,index) => start + firstRow + index * rowSpacing
const lanes = [[-12,-8,-4,0,4,8,12],[-10,-6,-2,2,6,10]]
export const rowLanes = index => lanes[index % 2]
const live = p => p.active !== false && !p.finished
export const isAttack = kind => kind==='bolt'||kind==='mine'||kind==='pulse'||kind==='rocket'

// Use the same standings for all actions in a local tick. Online, the host
// uses the latest accepted position of every driver and never trusts a target ID.
function leaderSeat(drivers) {
  let first=-1
  for(const [i,driver] of drivers.entries()){
    if(!live(driver))continue
    const best=drivers[first]
    if(!best || driver.d>best.d || driver.d===best.d && (driver.grid??Infinity)<(best.grid??Infinity))first=i
  }
  return first
}

export function createItems(count,start,end,random=Math.random) {
  return {
    start,end,random,traps:[],
    players:Array.from({length:count},()=>({
      d:start,l:0,seen:false,active:false,finished:false,next:0,held:'',token:0,
      shield:0,boost:0,slow:0,safe:0,incoming:0,wave:0,source:-1,
      rocket:null,rocketHits:0,blast:0,event:'',serial:0
    }))
  }
}

function signal(p,event) {
  p.event=event
  p.serial++
}

function reward(field,p) {
  p.held=itemKinds[Math.floor(field.random()*itemKinds.length)]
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
  if(kind==='rocket'){
    p.rocketHits++
    p.blast=now+blastMs
    p.safe=now+3350
  }else{
    p.slow=now+(kind==='pulse'?1100:1650)
    p.safe=p.slow+1700
  }
  signal(p,kind+'Hit')
}

function use(field,p,seat,now,drivers) {
  const kind=p.held
  const first=isAttack(kind)?leaderSeat(drivers):-1
  if(isAttack(kind) && (first<0||first===seat)){
    signal(p,'noTarget')
    return
  }
  const target=field.players[first]
  switch(kind){
    case 'boost':
      p.boost=now+2300
      p.slow=0
      break
    case 'shield':
      p.shield=now+4300
      p.slow=0
      break
    case 'rocket':
    case 'bolt':
      if(target.incoming || target.safe>now+flightMs){signal(p,'busy');return}
      target.incoming=now+flightMs
      target.source=seat
      target.rocket=kind==='rocket'?{d:p.d,l:p.l}:null
      signal(target,'warning')
      break
    case 'mine': {
      const leader=drivers[first]
      const d=Math.min(field.end-1,leader.d+75)
      if(d<=leader.d){signal(p,'tooLate');return}
      field.traps=field.traps.filter(t=>t.owner!==seat)
      field.traps.push({d,l:leader.l,owner:seat,target:first,expires:now+14000})
      break
    }
    case 'pulse':
      target.wave=now+750
      hit(target,now,'pulse')
      break
    default:return
  }
  p.held=''
  signal(p,kind)
}

export function advanceItems(field,seat,car,now,request,drivers=field.players) {
  const p=field.players[seat]
  if(!p||!Number.isFinite(car.d)||!Number.isFinite(car.l)||Math.abs(car.l)>17)return
  const d=p.d, l=p.seen?p.l:car.l
  p.active=true
  p.seen=true
  p.d=car.d
  p.l=car.l
  p.finished=!!car.finished
  if(p.finished){
    p.rocket=null
    p.incoming=0
    return
  }
  const hits=p.rocketHits
  if(p.incoming && now>=p.incoming) {
    p.incoming=0
    if(!car.wrecked)hit(p,now,p.rocket?'rocket':'bolt')
    p.rocket=null
  }
  const wrecked=car.wrecked||hits!==p.rocketHits
  if(p.held&&request===p.token&&!wrecked)use(field,p,seat,now,drivers)
  const ground=!(car.lift>2.6||wrecked)
  const laneAt=x=>l+(p.l-l)*(x-d)/(p.d-d)
  for(let i=field.traps.length-1;i>=0;i--){
    const trap=field.traps[i]
    if(trap.expires<=now||!live(drivers[trap.target]))field.traps.splice(i,1)
    else if(trap.target===seat&&d<trap.d&&trap.d<=p.d){
      field.traps.splice(i,1)
      if(ground&&Math.abs(laneAt(trap.d)-trap.l)<=2.4)hit(p,now,'mine')
    }
  }
  while(rowDistance(field.start,p.next)<=p.d && rowDistance(field.start,p.next)<field.end-70) {
    const row=p.next++, x=rowDistance(field.start,row)
    if(!ground||x<=d)continue
    if(p.held&&!(isAttack(p.held)&&leaderSeat(drivers)===seat))continue
    const center=laneAt(x)
    if(rowLanes(row).some(lane=>Math.abs(lane-center)<=2.05))reward(field,p)
  }
}

// Send each driver only their own inventory. Other racers' visible effects
// and deployed traps use the host clock, shared with the start countdown.
export function itemSnapshot(field,seat,drivers=field.players) {
  const p=field.players[seat]
  return {
    held:p.held,token:p.token,next:p.next,event:p.event,serial:p.serial,
    slow:p.slow,boost:p.boost,shield:p.shield,incoming:p.incoming,
    leader:leaderSeat(drivers),rocketHits:p.rocketHits,
    traps:field.traps.filter(t=>t.target===seat||t.owner===seat),
    effects:field.players.map(q=>[q.d,q.l,q.shield,q.wave,q.incoming,q.source,q.rocket,q.blast])
  }
}

export function validItems(view,count) {
  if(!view || !Number.isInteger(view.leader) || view.leader < -1 || view.leader >= count ||
    !(view.held===''||itemKinds.includes(view.held)) ||
    ![view.token,view.next,view.serial,view.rocketHits].every(n=>Number.isInteger(n)&&n>=0&&n<100000) ||
    ![view.slow,view.boost,view.shield,view.incoming].every(Number.isFinite))return false
  const validPoint=(d,l)=>Number.isFinite(d)&&d>=0&&d<=24000&&Number.isFinite(l)&&Math.abs(l)<=17
  return Array.isArray(view.effects)&&view.effects.length===count&&
    view.effects.every(e=>Array.isArray(e)&&e.length===8&&validPoint(e[0],e[1])&&
      [e[2],e[3],e[4],e[7]].every(Number.isFinite)&&Number.isInteger(e[5])&&e[5]>=-1&&e[5]<count&&
      (e[6]===null||e[6]&&validPoint(e[6].d,e[6].l)))&&
    Array.isArray(view.traps)&&view.traps.length<=count&&
    view.traps.every(t=>t&&validPoint(t.d,t.l)&&Number.isFinite(t.expires)&&
      Number.isInteger(t.target)&&t.target>=0&&t.target<count)
}

export function itemForce(car,dt) {
  if(car.wrecked||car.finished||car.vel<0)return
  if(car.itemFx===-1)car.vel*=Math.exp(-.92*dt)
  else if(car.itemFx===1){
    const limit=car.car.speed/3.6*1.12
    if(car.vel<limit)car.vel=Math.min(limit,car.vel+19*dt)
  }
}
