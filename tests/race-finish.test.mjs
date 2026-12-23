import test from 'node:test'
import assert from 'node:assert/strict'
import {RaceRooms, raceEnd, FINISH_WAIT} from '../race-room.mjs'
import {beginSplit, stepSplit, raceResults} from '../assets/race-finish.js'

const setup = {sector:3,sky:0,weather:0,capacity:6}
const end = raceEnd(setup.sector)
const code = '234567'

function race(size=3,capacity=6) {
  const rooms=new RaceRooms()
  let clock=100000
  function request(seat,op='sync',extra={},round=1) {
    return rooms.handle({code,op,key:String(seat).repeat(43),round,car:seat,
      name:'Player '+seat,setup:{...setup,capacity},...extra},clock)
  }
  request(0,'create',{},0)
  let row
  for(let i=1;i<size;i++)row=request(i,'join',{},0)
  if(!row.start)row=request(0,'start',{},0)
  const start=row.start
  clock=start
  function drive(seat,d=end,finish=true) {
    const data=Array(27).fill(0)
    data[0]=2
    data[1]=clock
    data[2]=seat
    data[7]=d
    data[20]=finish?4:0
    return request(seat,'sync',{frame:JSON.stringify(data)})
  }
  function at(ms) { clock=start+ms }
  return {start,request,drive,at}
}

test('first finish opens one shared 30 second window and locks the finishing times', () => {
  const {request,drive,at,start}=race()
  at(1200)
  assert.equal(drive(2,end,false).finishDeadline,0)
  assert.equal(drive(1,end-1).finishDeadline,0)
  const row=drive(2)
  assert.equal(row.result,null)
  assert.equal(row.finishDeadline,start+1200+FINISH_WAIT)
  at(2000)
  assert.equal(drive(2).finishDeadline,row.finishDeadline)
  assert.deepEqual(drive(0).finishTimes,[2000,null,1200])
  at(3000)
  const result=drive(1)
  assert.deepEqual(result.order,[2,0,1])
  assert.deepEqual(result.finishTimes,[2000,3000,1200])
  assert.equal(result.result.winner,2)
  assert.equal(result.result.elapsed,1200)
  assert.equal(result.result.reason,'finish')
  assert.deepEqual(request(2).order,result.order)
})

test('deadline rejects a late finish, ranks remaining by distance and only awards finishers', () => {
  const {drive,at,request}=race(4)
  drive(3)
  for (const ms of [10000,20000,29999]) {
    at(ms)
    request(3)
    drive(1,end-35,false)
    drive(2,end-68,false)
    assert.equal(drive(0,end-500,false).result,null)
  }
  at(30000)
  const row=drive(0)
  assert.equal(row.result.reason,'timeout')
  assert.deepEqual(row.finishTimes,[null,null,null,0])
  assert.deepEqual(row.order,[3,1,2,0])
  const html=raceResults(row,()=>'',row.cars.map(()=>({name:'Car'})),Array(6).fill({name:'Track'}))
  assert.equal(html.match(/aria-label="Cúp/g).length,1)
  assert.equal(html.match(/Hết giờ/g).length,3)
  assert.deepEqual(drive(1).order,row.order)
})

test('a disconnect does not move a finisher or stall the last active racer', () => {
  const {drive,request,at}=race(4)
  drive(2)
  request(2,'leave')
  request(3,'leave')
  at(500)
  assert.equal(drive(1).result,null)
  request(0,'leave')
  const row=request(1)
  assert.deepEqual(row.order,[2,1,0,3])
  assert.equal(row.result.winner,2)
})

test('return preserves the room, waits for others, reuses seats and does not auto-start a full lobby', () => {
  const {drive,request,at}=race(2,2)
  drive(0)
  at(500)
  drive(1)
  const waiting=request(1,'lobby')
  assert.equal(waiting.start,0)
  assert.equal(waiting.reviewing,1)
  assert.equal(request(0).result.winner,0)
  assert.equal(request(1).result,null)
  const lobby=request(0,'lobby')
  assert.equal(lobby.reviewing,0)
  assert.equal(lobby.start,0)
  assert.equal(request(1).start,0)
  assert.equal(request(0,'start',{},0).start,0)
  const next=request(0,'start')
  assert.equal(next.round,2)
  assert.deepEqual(next.finishTimes,[null,null])
  assert.equal(next.finishDeadline,0)
  assert.equal(next.result,null)
  assert.equal(request(1,'lobby').start,next.start)
})

test('stale seats are removed and the same host can invite a new player', () => {
  const {drive,request}=race(3)
  request(1,'leave')
  drive(2)
  drive(0)
  request(0,'lobby')
  assert.equal(request(2,'lobby').seat,1)
  assert.deepEqual(request(3,'join').cars,[0,2,3])
  assert.equal(request(0,'start').round,2)
})

test('unanimous rematch still works and a mixed vote returns to the lobby', () => {
  for(const op of ['again','lobby']){
    const {drive,request}=race(2)
    drive(1)
    drive(0)
    request(0,'again')
    const row=request(1,op)
    assert.equal(row.round,op==='again'?2:1)
    assert.equal(!!row.start,op==='again')
    assert.equal(row.result,null)
  }
})

test('split-screen waits for P1 after P2 wins, then awards both places', () => {
  let results=0
  const player=()=>({state:{d:0},clearInput(){},hud:{root:{}}})
  const link={guest:{},first:player(),second:player(),start:3600,clock:6000,game:{finish(){results++}}}
  beginSplit(link)
  link.second.state.finished=true
  assert.equal(stepSplit(link),false)
  assert.equal(link.guest.finishDeadline,36000)
  link.clock=7500
  link.first.state.finished=true
  assert.equal(stepSplit(link),true)
  assert.equal(results,1)
  assert.deepEqual(link.order,[1,0])
  assert.deepEqual(link.finishTimes,[3900,2400])
})

test('eight-seat room starts on the eighth join, preserves all contacts and excludes a ninth driver', () => {
  const {request,drive}=race(8,8)
  const row=request(0)
  assert.ok(row.start)
  assert.equal(row.cars.length,8)
  assert.deepEqual(request(8,'join'),{error:'closed'})
  const contacts=Array.from({length:8},(_,seat)=>[seat,[]])
  const frame=Array(27).fill(0)
  frame[0]=2
  frame[1]=row.now
  frame[2]=7
  request(7,'sync',{frame:JSON.stringify(frame),contacts})
  for(let i=0;i<7;i++){
    const update=request(i)
    assert.equal(update.frames[7],JSON.stringify(frame))
    assert.deepEqual(update.contacts[7],[i,[]])
  }
  const order=[7,5,0,2,1,3,6,4]
  for(const seat of order)drive(seat)
  for(const seat of order)assert.deepEqual(request(seat).order,order)
  for(const seat of order)request(seat,'lobby')
  assert.equal(request(0).start,0)
  assert.equal(request(0,'start').round,2)
})

test('room creation allows 7 or 8 seats and rejects 9', () => {
  for(const capacity of [7,8,9]){
    const row=new RaceRooms().handle({op:'create',code,key:'x'.repeat(43),car:0,setup:{...setup,capacity}})
    if(capacity===9)assert.equal(row.error,'request')
    else assert.equal(row.setup.capacity,capacity)
  }
})
