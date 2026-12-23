import {createItems,advanceItems,itemSnapshot} from './item-race.js'
// One clock and one result per round, shared by WebRTC and the LAN relay.
export const MAX_PLAYERS=8

// The 32 m road fits eight cars abreast at the original two-car spacing.
// Ignore vacant seats when centring a rematch after a player leaves.
export function gridOffset(seat,active){
  const grid=active.flatMap((present,index)=>present?[index]:[])
  return (grid.indexOf(seat)-(grid.length-1)/2)*3.36
}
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
const validCar=n=>index(n,15)
export const grace=15000
export function podium(winner,elapsed,reason='finish'){
  return {winner,elapsed:Math.max(0,Math.round(elapsed)),reason}
}
const driver=(key,car,seen,name)=>({key,car,seen,name:driverName(name),active:true,vote:false,d:0})
export const FINISH_WAIT = 30000

export function resetTiming(room) {
  room.result=room.order=null
  room.finishDeadline=0
  room.finishTimes=room.players.map(()=>null)
  room.arrivals=[]
}

function begin(room,now){
  room.round++
  room.start=now+4000
  room.items=room.setup.items?createItems(room.players.length,room.setup.sector*STAGE,raceEnd(room.setup.sector)):null
  resetTiming(room)
  room.expires=now+7200000
  for(const p of room.players)Object.assign(p,{onGrid:p.active,vote:false,back:false,frame:null,contacts:null,d:0})
}

// The host timestamps the first valid finish packet per seat. A repeated finish
// never extends the deadline or changes the order of a close pair of arrivals.
export function recordFinish(r,seat,now){
  if(r.result||now<r.start||r.finishTimes[seat]!=null||r.finishDeadline&&now>=r.finishDeadline)return
  if(!r.finishDeadline)r.finishDeadline=now+FINISH_WAIT
  r.finishTimes[seat]=Math.round(now-r.start)
  r.arrivals.push(seat)
}

export function settle(r,now){
  if(!r.start||r.result)return
  const active=r.players.filter(p=>p.active)
  const timeout=r.finishDeadline>0&&now>=r.finishDeadline
  const outstanding=r.players.map((_,i)=>i).filter(i=>r.players[i].onGrid&&r.finishTimes[i]==null)
  if(!timeout&&(r.arrivals.length?outstanding.some(i=>r.players[i].active):active.length>1))return
  outstanding.sort((a,b)=>r.players[b].active-r.players[a].active||r.players[b].d-r.players[a].d)
  r.order=[...r.arrivals,...outstanding]
  const winner=r.order[0]
  r.result=podium(winner,r.finishTimes[winner]??(now-r.start),!r.arrivals.length?'left':timeout?'timeout':'finish')
  r.result.left=r.players.map(p=>!p.active)
}

function reopen(room,now){
  room.players=room.players.filter(p=>p.active)
  for(const p of room.players){
    p.car=p.nextCar??p.car
    delete p.nextCar
    Object.assign(p,{vote:false,back:false,frame:null,contacts:null,d:0})
  }
  room.start=0
  room.items=null
  room.expires=now+900000
  resetTiming(room)
}

function saveFrame(r,seat,{frame,contacts,item},now){
  if(typeof frame!=='string'||frame.length>1800)return
  const p=r.players[seat]
  if(r.finishTimes[seat]!=null)return
  let data
  try{data=JSON.parse(frame)}catch{return}
  if(!Array.isArray(data)||data.length!==27||data[0]!==2||data[2]!==p.car||
     !Number.isSafeInteger(data[1])||Math.abs(data[1]-now)>=8000||
     !Number.isFinite(data[7])||data[7]<0||data[7]>raceEnd(r.setup.sector)||!index(data[20],32))return
  p.frame=frame
  p.d=data[7]
  if(r.items&&now>=r.start){
    for(const [i,driver] of r.players.entries())if(!driver.active)r.items.players[i].active=false
    advanceItems(r.items,seat,{d:p.d,l:data[8],lift:data[26]?.[37],wrecked:data[20]&2,
      finished:p.d===r.items.end&&(data[20]&4)},now,item)
  }
  // Each seat acknowledges its own collisions. Never broadcast another
  // driver's impulse or let an unbounded side packet reach the relay.
  p.contacts=Array.isArray(contacts)&&contacts.length===r.players.length?contacts.map(entry=>{
    if(!Array.isArray(entry)||entry.length!==2||!index(entry[0],1e9+1))return null
    const hits=entry[1]
    return Array.isArray(hits)&&hits.length<=5&&hits.every(h=>Array.isArray(h)&&h.length===17&&h.every(Number.isFinite))?entry:null
  }):null
  if(now>=r.start&&p.d===raceEnd(r.setup.sector)&&(data[20]&4))recordFinish(r,seat,now)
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
    if(!validCode(code)||!validKey(key)||!['create','join','sync','car','start','again','lobby','leave'].includes(op))return {error:'request'}
    if(op==='car'&&!validCar(car))return {error:'request'}
    const closed={error:'closed'}
    let r=this.rooms.get(code)
    if(op==='create'&&r&&r.players[0].key!==key)return {error:'taken'}
    if(op==='create'&&!r){
      if(this.rooms.size>=128)return {error:'full'}
      // Older lobby clients only support head-to-head races.
      const capacity=setup?.capacity??2
      if(!validCar(car)||!index(setup?.sector,sprints.length)||!index(setup.sky,3)||!index(setup.weather,4)||
         !index(capacity,MAX_PLAYERS+1)||capacity<2)return {error:'request'}
      r={players:[driver(key,car,now,msg.name)],setup:{sector:setup.sector,sky:setup.sky,weather:setup.weather,motion:2,capacity,items:setup.items===true},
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
    let joined=false
    if(op==='join'&&seat<0&&!r.start&&players.length<r.setup.capacity&&validCar(car)){
      joined=true
      seat=players.push(driver(key,car,now,msg.name))-1
    }
    const remaining=players.filter(p=>p.active)
    if(!remaining.length){this.rooms.delete(code);return closed}
    // Check the deadline before accepting another frame and before returning
    // from a leave request, even when the packet belongs to a previous round.
    settle(r,now)
    if(!players[seat]?.active||op==='join'&&!seat||op==='create'&&seat)return closed
    const me=players[seat]
    if(me.back&&!players[0].active)return closed
    me.seen=now
    // Only change the caller's seat in this round's lobby. Keep the last
    // race's car list intact for drivers who are still viewing the results.
    if(op==='car'&&round===r.round){
      if(!r.start)me.car=car
      else if(me.back)me.nextCar=car
    }
    if(!r.start){
      if(joined&&players.length===r.setup.capacity||op==='start'&&seat===0&&players.length>=2&&
        (round===r.round||round==null&&r.round===0))begin(r,now)
    }else if(round===r.round){
      if(r.result){
        if(op==='lobby'&&players[0].active)me.back=true
        if(op==='again')me.vote=true
        if(remaining.some(p=>p.back)){
          // Keep the scoreboard visible for anyone still reading it. A vote
          // for another run also counts as being ready to return to the room.
          for(const p of remaining)if(p.vote)p.back=true
          if(remaining.every(p=>p.back)&&players[0].active)reopen(r,now)
        }else if(remaining.length>1&&remaining.every(p=>p.vote))begin(r,now)
      }else if(op==='sync'){
        saveFrame(r,seat,msg,now)
        settle(r,now)
      }
    }
    const roster=r.players
    seat=roster.indexOf(me)
    const reviewing=remaining.some(p=>p.back)?remaining.filter(p=>!p.back).length:0
    const start=me.back?0:r.start
    const row={now,seat,setup:{...r.setup},cars:roster.map(p=>start?p.car:p.nextCar??p.car),names:roster.map(p=>p.name),
      start,round:r.round,expires:r.expires,active:roster.map(p=>p.active),reviewing,
      result:start?r.result:null,order:start?r.order:null,votes:roster.map(p=>p.vote),
      closed:!!r.start&&!players[0].active&&remaining.length===1}
    if(start){
      if(r.items)row.items=itemSnapshot(r.items,seat)
      row.finishDeadline=r.finishDeadline
      row.finishTimes=r.finishTimes.slice()
      if(roster.length===2)row.frame=roster[1-seat].frame
      else{
        row.frames=roster.map(p=>p===me||!p.active?null:p.frame)
        row.contacts=roster.map(p=>p===me||!p.active?null:p.contacts?.[seat]??null)
      }
    }
    return row
  }
}
