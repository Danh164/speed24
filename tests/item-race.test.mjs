import test from 'node:test'
import assert from 'node:assert/strict'
import {createItems,advanceItems,itemSnapshot,itemForce,validItems} from '../assets/item-race.js'
import {RaceRooms} from '../race-room.mjs'

function game(count=2){
  const field=createItems(count,0,3000,()=>0)
  const move=(seat,d,now,item,l=0)=>advanceItems(field,seat,{d,l},now,item)
  const give=(seat,held)=>Object.assign(field.players[seat],{held,token:1})
  return {field,move,give,players:field.players}
}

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

test('a bolt warns the nearest driver ahead, who can use a shield before impact',()=>{
  const {move,give,players}=game(3)
  move(0,50,50)
  move(1,95,50)
  move(2,80,50)
  give(0,'bolt')
  move(0,51,100,1)
  assert.equal(players[1].incoming,0)
  assert.equal(players[2].incoming,1600)
  give(2,'shield')
  move(2,85,1400,1)
  move(2,86,1601)
  assert.equal(players[2].slow,0)
  assert.equal(players[2].event,'blocked')
  give(0,'bolt')
  move(0,52,6100,1)
  move(2,87,7701)
  assert.equal(players[2].event,'boltHit')
  assert.ok(players[2].slow>7701)
})

test('pulse affects only live opponents within 65 m and boost clears slow without adding nitro',()=>{
  const {move,give,players}=game(4)
  move(0,10,1)
  move(1,30,1)
  move(2,76,1)
  move(3,40,1)
  players[3].finished=true
  give(0,'pulse')
  move(0,10,2,1)
  assert.deepEqual(players.map(p=>p.slow),[0,1102,0,0])
  give(1,'boost')
  move(1,31,200,1)
  assert.equal(players[1].slow,0)
  assert.equal(players[1].boost,2500)
  const car={vel:20,car:{speed:260},nitro:0,itemFx:1}
  itemForce(car,.1)
  assert.ok(car.vel>20)
  assert.equal(car.nitro,0)
  car.itemFx=-1
  itemForce(car,.4)
  assert.ok(car.vel<20)
})

test('a single mine cannot hit its owner, misses an adjacent lane and expires',()=>{
  const {field,move,give,players}=game(3)
  move(0,80,1)
  give(0,'mine')
  move(0,80,100,1)
  move(0,70,105)
  move(0,83,120)
  move(1,90,150,null,7)
  assert.equal(field.traps.length,1)
  move(2,90,180)
  assert.equal(players[2].event,'mineHit')
  assert.equal(field.traps.length,0)
  give(0,'mine')
  move(0,98,200,1)
  move(1,99,14201)
  assert.equal(field.traps.length,0)
  assert.equal(players[1].slow,0)
})

test('a stranded attack can be replaced, snapshots hide rival inventories',()=>{
  const {move,give,field,players}=game()
  give(0,'bolt')
  move(0,10,1,1)
  assert.equal(players[0].event,'noTarget')
  move(0,120,2)
  assert.equal(players[0].held,'shield')
  const snapshot=itemSnapshot(field,1)
  assert.ok(validItems(snapshot,2))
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
    const last=drive(7,125,6000)
    if(!items){assert.equal(last.items,undefined);continue}
    assert.equal(last.items.held,'bolt')
    assert.equal(drive(7,129,6100,1).items.held,'')
    assert.equal(drive(0,151,6200).items.incoming,7600)
    assert.ok(drive(0,152,7700).items.slow>7700)
    assert.equal(drive(7,130,7800,1).items.serial,2)
  }
})
