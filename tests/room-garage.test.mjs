import test from 'node:test'
import assert from 'node:assert/strict'
import {RaceRooms, raceEnd} from '../race-room.mjs'
import {chooseRoomCar,confirmRoomCar,expectedCar} from '../assets/room-garage.js'

const setup={capacity:8,sector:2,weather:0,sky:0}
function lobby() {
  const server=new RaceRooms()
  let now=5000
  const send=(seat,op='sync',car=seat,round=0,frame)=>server.handle({
    op,round,car,frame,setup,key:String(seat).repeat(43),code:'654321'
  },now++)
  send(0,'create')
  send(1,'join')
  return {send,advance:ms=>{now=ms}}
}

test('the host and guest can change their own seat until the countdown', () => {
  const {send}=lobby()
  assert.deepEqual(send(0,'car',14).cars,[14,1])
  assert.deepEqual(send(1,'car',7).cars,[14,7])
  assert.deepEqual(send(0).cars,[14,7])
  for(const car of [-1,15,1.5,'4',null])assert.equal(send(1,'car',car).error,'request')
  assert.equal(send(2,'car',9).error,'closed')
  assert.deepEqual(send(0,'start').cars,[14,7])
  assert.deepEqual(send(1,'car',0).cars,[14,7])
  assert.deepEqual(send(0,'car',13,1).cars,[14,7])
})

test('the next vehicle appears in the lobby while the previous result keeps its original car', () => {
  const {send,advance}=lobby()
  const {start}=send(0,'start')
  advance(start)
  for (const seat of [0,1]) {
    const data=Array(27).fill(0)
    data[0]=2
    data[1]=start+seat
    data[2]=seat
    data[7]=raceEnd(setup.sector)
    data[20]=4
    send(seat,'sync',seat,1,JSON.stringify(data))
  }
  assert.equal(send(1,'lobby',1,1).reviewing,1)
  assert.deepEqual(send(1,'car',0,1).cars,[0,0])
  assert.deepEqual(send(0,'car',14,1).cars,[0,1])
  assert.deepEqual(send(0,'lobby',0,1).cars,[0,0])
  assert.deepEqual(send(1,'car',13,0).cars,[0,0])
  assert.deepEqual(send(0,'start',0,1).cars,[0,0])
})

test('a race starting during model load cancels the pending selection', async () => {
  let loaded
  const app={state:{carId:1},menu:{root:{querySelector:()=>null}},game:{
    model:()=>new Promise(resolve=>{loaded=resolve})
  }}
  const link={game:{app},round:0,wake:()=>assert.fail('late change sent')}
  const choice=chooseRoomCar(link,14)
  assert.equal(expectedCar(link,'sync',{seat:1,cars:[0,14]}),1)
  await confirmRoomCar(link,'sync',{start:5000})
  loaded()
  await choice
  assert.equal(app.state.carId,1)
  assert.equal(app.menu.busy,false)
})
