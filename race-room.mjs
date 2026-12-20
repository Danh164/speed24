// One clock and one result per round. Position packets stay opaque to the
// relay except for the car, distance, timestamp and finish bit.
export const validCode=s=>typeof s==='string'&&/^[0-9]{6}$/.test(s)
export function roomCode(){
  const n=crypto.getRandomValues(new Uint32Array(1))[0]
  return String(100000+n%900000)
}
const validKey=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{43}$/.test(s)
const index=(n,max)=>Number.isInteger(n)&&n>=0&&n<max
const validCar=n=>index(n,8)
export const grace=15000
export function podium(winner,elapsed,reason='finish'){
  return {winner,elapsed:Math.max(0,Math.round(elapsed)),reason}
}
export class RaceRooms{
  rooms=new Map()
  prune(now){
    for(const [code,r] of this.rooms){
      if(now>r.expires||now-Math.max(...r.seen)>grace)this.rooms.delete(code)
    }
  }
  handle(msg,now=Date.now()){
    this.prune(now)
    const {op,code,key,car,setup,round,frame}=msg||{}
    if(!validCode(code)||!validKey(key))return {error:'request'}
    const closed={error:'closed'}
    let r=this.rooms.get(code)
    if(op==='create'&&r&&r.keys[0]!==key)return {error:'taken'}
    if(op==='create'&&!r){
      if(this.rooms.size>=128)return {error:'full'}
      if(!validCar(car)||!index(setup?.sector,6)||!index(setup.sky,3)||!index(setup.weather,4))return {error:'request'}
      r={keys:[key],cars:[car],setup:{sector:setup.sector,sky:setup.sky,weather:setup.weather,motion:2},
         seen:[now,0],start:0,round:0,frames:[],expires:now+900000,votes:[false,false]}
      this.rooms.set(code,r)
    }
    if(!r)return closed
    if(op==='join'&&r.keys.length===1&&key!==r.keys[0]&&validCar(car)){
      r.keys.push(key)
      r.cars.push(car)
      r.seen[1]=now
    }
    const seat=r.keys.indexOf(key),other=1-seat
    if(seat<0||r.left===seat||op==='join'&&seat!==1||op==='create'&&seat!==0)return closed
    if(r.keys.length===2&&r.left==null){
      const absent=r.seen.findIndex(t=>now-t>grace)
      if(absent!==-1){
        r.left=absent
        if(absent===seat)return closed
      }
    }
    r.seen[seat]=now
    if(op==='leave'&&r.left===other){this.rooms.delete(code);return closed}
    if(op==='leave')r.left=seat
    if(r.left!=null){
      if(!r.start){this.rooms.delete(code);return closed}
      r.result??=podium(1-r.left,now-r.start,'left')
    }
    if(r.left==null&&r.keys.length===2&&(!r.start||round===r.round)){
      if(op==='again'&&r.result)r.votes[seat]=true
      if(!r.start||r.votes.every(Boolean)){
        r.round++
        r.start=now+4000
        r.result=null
        r.frames=[]
        r.votes=[false,false]
        r.expires=now+7200000
      }else if(r.start&&!r.result&&typeof frame==='string'&&frame.length<=1800){
        let data
        try{data=JSON.parse(frame)}catch{}
        if(Array.isArray(data)&&data.length===27&&data[0]===2&&data[2]===r.cars[seat]&&
           Number.isSafeInteger(data[1])&&Math.abs(data[1]-now)<8000&&
           Number.isFinite(data[7])&&data[7]>=0&&data[7]<=24000&&index(data[20],32)){
          r.frames[seat]=frame
          if(now>=r.start&&data[7]===24000&&(data[20]&4))r.result=podium(seat,now-r.start)
        }
      }
    }
    return {now,seat,setup:r.setup,cars:r.cars,start:r.start,round:r.round,expires:r.expires,
      frame:r.frames[other],result:r.result,votes:r.votes,closed:r.left!=null}
  }
}
