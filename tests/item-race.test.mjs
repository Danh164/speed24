import test from 'node:test'
import assert from 'node:assert/strict'
import {itemKinds,createItems,advanceItems,itemSnapshot,itemForce,validItems} from '../assets/item-race.js'
import {applyRocketHit} from '../assets/item-mode.js'
import {RaceRooms} from '../race-room.mjs'

function game(count=2){
  const field=createItems(count,0,3000,()=>.2)
  const move=(seat,d,now,item,l=0)=>advanceItems(field,seat,{d,l},now,item)
  const give=(seat,held)=>Object.assign(field.players[seat],{held,token:1})
  return {field,move,give,players:field.players}
}

test('all positions draw from the same six equal intervals, including Top 1',()=>{
  assert.deepEqual(itemKinds,['boost','shield','bolt','mine','pulse','rocket'])
  for(let i=0;i<60;i++){
    const {field,move,players}=game(8)
    field.random=()=>(i+.5)/60
    for(let seat=0;seat<8;seat++)move(seat,190-seat*10,1)
    assert.deepEqual(players.map(p=>p.held),Array(8).fill(itemKinds[Math.floor(i/10)]))
  }
})

test('rocket follows the original leader, hits once and remains recorded after later events',()=>{
  const {field,move,give,players}=game(3)
  move(1,700,1)
  move(2,550,1)
  give(0,'rocket')
  move(0,70,100,1,-3)
  const shot=itemSnapshot(field,1)
  assert.ok(validItems(shot,3))
  assert.deepEqual(shot.effects[1][6],{d:70,l:-3})
  assert.equal(shot.incoming,1600)
  assert.equal(players[0].held,'')
  move(2,800,900)
  move(1,730,1599)
  assert.equal(players[1].rocketHits,0)
  move(1,740,1600)
  assert.deepEqual(players.map(p=>p.rocketHits),[0,1,0])
  assert.equal(players[1].event,'rocketHit')
  assert.equal(players[1].rocket,null)
  assert.ok(players[1].blast>1600)
  move(1,750,1700,1)
  const after=itemSnapshot(field,1)
  assert.equal(after.event,'pickup')
  assert.ok(after.shield>1700)
  assert.equal(after.rocketHits,1)
  assert.equal(validItems({...after,rocketHits:-1},3),false)
  assert.equal(validItems({...after,rocketHits:1.5},3),false)
  shot.effects[1][6].d=Infinity
  assert.equal(validItems(shot,3),false)
  const car={car:{weight:1100},bodyWear:0,vel:60,time:2}
  applyRocketHit(car,after.rocketHits)
  assert.equal(car.wrecked,true)
  assert.ok(car.bodyWear>0 && car.vel<60)
  Object.assign(car,{wrecked:false,bodyWear:0})
  applyRocketHit(car,after.rocketHits)
  assert.equal(car.wrecked,false)
  assert.equal(car.bodyWear,0)
})

test('shield, finishing and an existing wreck prevent rocket damage',()=>{
  for(const reason of ['shield','finished','wrecked']){
    const {field,move,give,players}=game()
    move(1,80,1)
    give(0,'rocket')
    move(0,30,100,1)
    if(reason==='shield'){
      give(1,'shield')
      move(1,85,1599,1)
    }
    advanceItems(field,1,{d:95,l:0,[reason]:true},1601)
    if(reason==='shield')assert.equal(players[1].event,'blocked')
    assert.equal(players[1].rocketHits,0)
    assert.equal(players[1].incoming,0)
    assert.equal(players[1].blast,0)
  }
})

test('crossing a pickup row at speed gives one item and reversing cannot farm that row',()=>{
  const {players,move}=game()
  move(0,90,1)
  move(0,150,501)
  assert.equal(players[0].held,'shield')
  move(0,151,520,1)
  assert.equal(players[0].shield,4820)
  move(0,80,530)
  move(0,152,600)
  assert.equal(players[0].held,'')
  move(0,330,900)
  assert.equal(players[0].token,2)
  move(0,335,950,1)
  assert.equal(players[0].held,'shield')
  move(0,550,1200)
  assert.equal(players[0].token,2)
})

test('driver misses an off-line or airborne box and collects on landing at the next row',()=>{
  const {field,move,players}=game()
  move(0,120,200,null,15)
  advanceItems(field,0,{d:330,l:0,lift:3},300)
  assert.equal(players[0].held,'')
  move(0,540,500)
  assert.ok(players[0].held)
})

test('a bolt locks on the leader at launch and can be blocked even after an overtake',()=>{
  const {move,give,players}=game(3)
  move(0,50,50)
  move(1,95,50)
  move(2,80,50)
  give(0,'bolt')
  move(0,51,100,1)
  assert.deepEqual(players.map(p=>p.incoming),[0,1600,0])
  give(2,'bolt')
  move(2,81,120,1)
  assert.equal(players[2].held,'bolt')
  assert.equal(players[2].event,'busy')
  move(2,100,1300)
  give(1,'shield')
  move(1,96,1400,1)
  move(1,97,1601)
  assert.equal(players[1].slow,0)
  assert.equal(players[1].event,'blocked')
  give(0,'bolt')
  move(0,52,6100,1)
  assert.deepEqual(players.map(p=>p.incoming),[0,0,7600])
  move(2,102,7701)
  assert.equal(players[2].event,'boltHit')
  assert.ok(players[2].slow>7701)
})

test('pulse hits only the leading active racer at any distance and boost clears slow without adding nitro',()=>{
  const {move,give,players,field}=game(5)
  move(0,10,1)
  move(1,30,1)
  move(2,240,1)
  move(3,280,1)
  move(4,260,1)
  players[3].finished=true
  players[4].active=false
  assert.equal(itemSnapshot(field,0).leader,2)
  give(0,'pulse')
  move(0,10,2,1)
  assert.deepEqual(players.map(p=>p.slow),[0,0,1102,0,0])
  assert.deepEqual(players.map(p=>p.wave),[0,0,752,0,0])
  give(2,'boost')
  move(2,241,200,1)
  assert.equal(players[2].slow,0)
  assert.equal(players[2].boost,2500)
  const car={vel:20,car:{speed:260},nitro:0,itemFx:1}
  itemForce(car,.1)
  assert.ok(car.vel>20)
  assert.equal(car.nitro,0)
  car.itemFx=-1
  itemForce(car,.4)
  assert.ok(car.vel<20)
})

test('a mine appears ahead of the leader and ignores other cars crossing it first',()=>{
  const {field,move,give,players}=game(3)
  move(1,30,1,null,2)
  move(2,20,1,null,2)
  give(0,'mine')
  move(0,5,100,1)
  assert.deepEqual(field.traps,[{d:105,l:2,owner:0,target:1,expires:14100}])
  assert.equal(itemSnapshot(field,2).traps.length,0)
  const snapshot=itemSnapshot(field,1)
  assert.ok(validItems(snapshot,3))
  assert.equal(validItems({...snapshot,traps:[{...snapshot.traps[0],target:3}]},3),false)
  move(2,110,150,null,2)
  assert.equal(players[2].slow,0)
  assert.equal(field.traps.length,1)
  move(1,110,180,null,2)
  assert.equal(players[1].event,'mineHit')
  assert.equal(field.traps.length,0)
})

test('the targeted driver can dodge a mine or wait for it to expire',()=>{
  const {field,move,give,players}=game()
  move(1,30,1)
  give(0,'mine')
  move(0,5,100,1)
  move(1,110,180,null,7)
  assert.equal(players[1].slow,0)
  assert.equal(field.traps.length,0)
  give(0,'mine')
  move(0,6,200,1)
  move(1,190,14201,null,7)
  assert.equal(field.traps.length,0)
  assert.equal(players[1].slow,0)
})

test('the leader keeps an attack without hitting anyone and can exchange it at the next box',()=>{
  for(const kind of ['bolt','pulse','mine','rocket']){
    const {move,give,field,players}=game()
    move(1,5,1)
    give(0,kind)
    move(0,10,2,1)
    assert.equal(players[0].event,'noTarget')
    assert.equal(players[0].held,kind)
    assert.equal(field.traps.length,0)
    assert.ok(players.every(p=>!p.incoming&&!p.slow))
    move(0,120,3)
    assert.equal(players[0].held,'shield')
  }
})

test('local item use sees all current positions before the other drivers take their turns',()=>{
  const {move,give,field,players}=game(3)
  move(1,80,1)
  move(2,60,1)
  give(0,'pulse')
  const drivers=[{d:15,l:0},{d:85,l:0},{d:100,l:0}]
  advanceItems(field,0,drivers[0],100,1,drivers)
  assert.equal(itemSnapshot(field,0,drivers).leader,2)
  assert.deepEqual(players.map(p=>p.slow),[0,0,1200])
})

test('snapshots validate the leader and hide rival inventories',()=>{
  const {field,move}=game()
  assert.equal(itemSnapshot(field,0).leader,-1)
  move(0,120,2)
  const snapshot=itemSnapshot(field,1)
  assert.equal(snapshot.leader,0)
  assert.ok(validItems(snapshot,2))
  assert.equal(validItems({...snapshot,leader:2},2),false)
  assert.equal(JSON.stringify(snapshot.effects).includes('shield'),false)
  assert.equal(validItems({...snapshot,held:'bad'},2),false)
})

test('the room host resolves pickups and attacks for eight drivers, normal races omit all item state',()=>{
  for(const items of [true,false]){
    const server=new RaceRooms()
    const setup={capacity:8,sector:5,weather:0,sky:0,items}
    const code='147123'
    const call=(i,op,now,extra={})=>server.handle({key:String(i).repeat(43),code,car:i,op,round:1,...extra},now)
    call(0,'create',1000,{setup})
    for(let i=1;i<8;i++)call(i,'join',1000)
    const room=server.rooms.get(code)
    if(items)room.items.random=()=>.45
    function drive(i,d,now,item){
      const frame=Array(27).fill(0)
      frame[0]=2;frame[1]=now;frame[2]=i;frame[7]=20000+d
      return call(i,'sync',now,{frame:JSON.stringify(frame),item})
    }
    assert.equal(drive(7,120,4000).items?.held,items?'':undefined)
    drive(0,150,6000)
    drive(1,140,6000)
    const last=drive(7,125,6000)
    if(!items){assert.equal(last.items,undefined);continue}
    assert.equal(last.items.leader,0)
    assert.equal(last.items.held,'bolt')
    assert.equal(drive(7,129,6100,1).items.held,'')
    assert.equal(drive(1,141,6200).items.incoming,0)
    assert.equal(drive(0,151,6200).items.incoming,7600)
    assert.ok(drive(0,152,7700).items.slow>7700)
    assert.equal(drive(7,130,7800,1).items.serial,2)
  }
})
