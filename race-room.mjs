// One clock and one result per round, shared by WebRTC and the LAN relay.
export const MAX_PLAYERS=6
// Metres on the same road for the simulation and both room transports.
export const STAGE=4000
// Race lengths in metres from the six scenic starts. A race can span
// multiple road sections but has a single timing gate at its finish.
export const sprints=[4400,3600,5200,5000,4800,3000]
export const SPRINT=sprints[0]
export const raceEnd=sector=>sector*STAGE+sprints[sector]
export function driverName(value){
  if(typeof value!=='string')return ''
  const name=value.normalize('NFC').trim().replace(/\s+/gu,' ')
  return /^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._-]{0,15}$/u.test(name)?name:''
}
export const validCode=s=>typeof s==='string'&&/^[0-9]{6}$/.test(s)
export function roomCode(){
  const n=crypto.getRandomValues(new Uint32Array(1))[0]
  return String(100000+n%900000)
}
const validKey=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s)
const index=(n,max)=>Number.isInteger(n)&&n>=0&&n<max
const validCar=n=>index(n,12)
export const grace=15000
export function podium(winner,elapsed,reason='finish'){
  return {winner,elapsed:Math.max(0,Math.round(elapsed)),reason}
}
const driver=(key,car,seen,name)=>({key,car,seen,name:driverName(name),active:true,vote:false,d:0})
function begin(room,now){
  room.round++
  room.start=now+4000
  room.result=room.order=null
  room.expires=now+7200000
  for(const p of room.players)Object.assign(p,{onGrid:p.active,vote:false,frame:null,contacts:null,d:0})
}
function finish(r,seat,now,reason){
  r.result=podium(seat,now-r.start,reason)
  const others=r.players.map((_,i)=>i).filter(i=>i!==seat&&r.players[i].onGrid)
  r.order=[seat,...others.sort((a,b)=>r.players[b].active-r.players[a].active||r.players[b].d-r.players[a].d)]
}
function saveFrame(r,seat,{frame,contacts},now){
  if(typeof frame!=='string'||frame.length>1800)return
  const p=r.players[seat]
  let data
  try{data=JSON.parse(frame)}catch{return}
  if(!Array.isArray(data)||data.length!==27||data[0]!==2||data[2]!==p.car||
     !Number.isSafeInteger(data[1])||Math.abs(data[1]-now)>=8000||
     !Number.isFinite(data[7])||data[7]<0||data[7]>raceEnd(r.setup.sector)||!index(data[20],32))return
  p.frame=frame
  p.d=data[7]
  // Each seat acknowledges its own collisions. Never broadcast another
  // driver's impulse or let an unbounded side packet reach the relay.
  p.contacts=Array.isArray(contacts)&&contacts.length===r.players.length?contacts.map(entry=>{
    if(!Array.isArray(entry)||entry.length!==2||!index(entry[0],1e9+1))return null
    const hits=entry[1]
    return Array.isArray(hits)&&hits.length<=5&&hits.every(h=>Array.isArray(h)&&h.length===17&&h.every(Number.isFinite))?entry:null
  }):null
  if(now>=r.start&&p.d===raceEnd(r.setup.sector)&&(data[20]&4))finish(r,seat,now)
}
export class RaceRooms{
  rooms=new Map()
  prune(now){
    for(const [code,r] of this.rooms){
      if(now>r.expires||r.players.every(p=>!p.active||now-p.seen>grace))this.rooms.delete(code)
    }
  }
  handle(msg,now=Date.now()){
    this.prune(now)
    const {op,code,key,car,setup,round}=msg||{}
    if(!validCode(code)||!validKey(key)||!['create','join','sync','start','again','leave'].includes(op))return {error:'request'}
    const closed={error:'closed'}
    let r=this.rooms.get(code)
    if(op==='create'&&r&&r.players[0].key!==key)return {error:'taken'}
    if(op==='create'&&!r){
      if(this.rooms.size>=128)return {error:'full'}
      // Older lobby clients only support head-to-head races.
      const capacity=setup?.capacity??2
      if(!validCar(car)||!index(setup?.sector,sprints.length)||!index(setup.sky,3)||!index(setup.weather,4)||
         !index(capacity,MAX_PLAYERS+1)||capacity<2)return {error:'request'}
      r={players:[driver(key,car,now,msg.name)],setup:{sector:setup.sector,sky:setup.sky,weather:setup.weather,motion:2,capacity},
         start:0,round:0,expires:now+900000}
      this.rooms.set(code,r)
    }
    if(!r)return closed
    for(const p of r.players)if(now-p.seen>grace||op==='leave'&&p.key===key)p.active=false
    // In a lobby a seat can be reused. Once on the grid, freeze indices
    // so delayed updates and collision acknowledgements keep their owner.
    if(!r.start){
      if(!r.players[0].active){this.rooms.delete(code);return closed}
      r.players=r.players.filter(p=>p.active)
    }
    const players=r.players
    let seat=players.findIndex(p=>p.key===key)
    if(op==='join'&&seat<0&&!r.start&&players.length<r.setup.capacity&&validCar(car)){
      seat=players.push(driver(key,car,now,msg.name))-1
    }
    const remaining=players.filter(p=>p.active)
    if(!remaining.length){this.rooms.delete(code);return closed}
    if(r.start&&!r.result&&remaining.length===1)finish(r,players.indexOf(remaining[0]),now,'left')
    if(!players[seat]?.active||op==='join'&&!seat||op==='create'&&seat)return closed
    const me=players[seat]
    me.seen=now
    if(!r.start){
      if(players.length===r.setup.capacity||op==='start'&&seat===0&&players.length>=2)begin(r,now)
    }else if(round===r.round){
      if(op==='again'&&r.result)me.vote=true
      if(remaining.length>1&&remaining.every(p=>p.vote))begin(r,now)
      else if(!r.result&&op==='sync')saveFrame(r,seat,msg,now)
    }
    const row={now,seat,setup:{...r.setup},cars:players.map(p=>p.car),names:players.map(p=>p.name),start:r.start,round:r.round,expires:r.expires,
      active:players.map(p=>p.active),result:r.result,order:r.order,votes:players.map(p=>p.vote),
      closed:!!r.start&&remaining.length===1}
    if(r.start){
      if(players.length===2)row.frame=players[1-seat].frame
      else{
        row.frames=players.map(p=>p===me||!p.active?null:p.frame)
        row.contacts=players.map(p=>p===me||!p.active?null:p.contacts?.[seat]??null)
      }
    }
    return row
  }
}
