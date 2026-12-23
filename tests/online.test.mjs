import test from 'node:test'
import assert from 'node:assert/strict'
import {RaceRooms} from '../race-room.mjs'
import {lanDirectory} from '../race-server.mjs'
import {directoryId} from '../assets/online-transport.js'

const code = '456321'
const key = 'a'.repeat(43)
const setup = {sector:4,capacity:4,weather:0,sky:1}
const host = {op:'pulse', name:'Thắng', car:14, state:'room', room:{code,...setup,proof:key}}
const guest = {op:'pulse', name:'An', car:1, state:'drive'}
const now = 100000
function lobby() {
  const rooms = new RaceRooms()
  const online = lanDirectory(rooms)
  rooms.handle({op:'create',code,key,setup,name:host.name,car:host.car}, now)
  online.handle('guest',guest,now)
  const [player] = online.handle('host',host,now).people
  const invite = {...host, op:'invite',target:player.id}
  return {rooms,online,invite}
}

test('only the addressed session can accept once and join with the real room code', () => {
  const {online,rooms,invite} = lobby()
  const {sent} = online.handle('host',invite,now)
  assert.deepEqual(sent,[{target:invite.target,status:'pending'}])
  const reply = online.handle('guest',guest,now)
  assert.deepEqual(Object.keys(reply.people[0]).sort(),['car','id','name','state'])
  assert.equal(reply.people[0].name,host.name)
  assert.equal(reply.inbox[0].sector,setup.sector)
  assert.equal(reply.inbox[0].capacity,setup.capacity)
  assert.ok(!JSON.stringify(reply).includes(key))
  assert.ok(!Object.hasOwn(reply.inbox[0],'code'))
  const accept = {...guest, op:'accept', id:reply.inbox[0].id}
  const stranger = online.handle('stranger',accept,now)
  assert.equal(stranger.error,'expired')
  assert.equal(stranger.code,undefined)
  const result = online.handle('guest',accept,now)
  assert.equal(result.code,code)
  assert.equal(online.handle('guest',accept,now).error,'expired')
  const room = rooms.handle({op:'join',code:result.code,key:'b'.repeat(43),car:guest.car,name:guest.name},now)
  assert.deepEqual(room.names,[host.name,guest.name])
  assert.equal(online.handle('host',host,now).sent[0].status,'accepted')
})

test('decline, retry cooldown and repeated clicks', () => {
  const {online,invite} = lobby()
  online.handle('host',invite,now)
  assert.equal(online.handle('host',invite,now).error,'wait')
  const {inbox} = online.handle('guest',guest,now)
  assert.equal(inbox.length,1)
  assert.deepEqual(online.handle('guest',{...guest,op:'decline',id:inbox[0].id},now).inbox,[])
  assert.equal(online.handle('host',invite,now).sent[0].status,'declined')
  assert.equal(online.handle('host',invite,now+5001).sent[0].status,'pending')
})

test('no invites from other seats or to busy players, reject invalid profiles', () => {
  const {online,invite} = lobby()
  for (const room of [{...host.room, proof:'b'.repeat(43)}, {...host.room,sector:3}, {...host.room,capacity:2}]) {
    assert.equal(online.handle('fake',{...invite, room},now).error,'unavailable')
  }
  for (const state of ['race','room','busy']) {
    online.handle('guest',{...guest,state},now)
    assert.equal(online.handle('host',invite,now).error,'unavailable')
  }
  for (const data of [{name:'<b>Bob</b>'},{car:15},{state:'anything'}])
    assert.equal(online.handle('bad',{...guest,...data},now).error,'request')
})

test('cancel invites when the host goes offline, the room closes or a race starts', () => {
  for (const action of ['offline','leave','start','timeout']) {
    const {online,invite,rooms} = lobby()
    online.handle('host',invite,now)
    const {id} = online.handle('guest',guest,now).inbox[0]
    if (action === 'offline') online.handle('host',{op:action},now)
    if (action === 'leave') rooms.handle({op:action,key,code},now)
    if (action === 'start') {
      rooms.handle({op:'join',code,key:'b'.repeat(43),car:5,name:'Bình'},now)
      rooms.handle({op:action,key,code},now)
    }
    const result = online.handle('guest',{...guest,op:'accept',id},now+(action==='timeout'?17000:1))
    assert.equal(result.code,undefined)
    assert.equal(result.error,'expired')
    assert.deepEqual(result.inbox,[])
    if (action==='offline' || action==='timeout') assert.deepEqual(result.people,[])
  }
})

test('an unanswered invite expires even when everyone stays online', () => {
  const {online,invite,rooms} = lobby()
  online.handle('host',invite,now)
  for (let t=now+10000;t<=now+30000;t+=10000) {
    rooms.handle({op:'sync',code,key},t)
    online.handle('host',{...host,room:undefined,keepRoom:true},t)
    assert.equal(online.handle('guest',guest,t).inbox.length,1)
  }
  assert.deepEqual(online.handle('guest',guest,now+35000).inbox,[])
})

test('static directory is scoped to the host and directory, independent of race links', () => {
  const id = url => directoryId(new URL(url))
  assert.equal(id('https://example.org/game/'),id('https://example.org/game/index.html#race=123456'))
  assert.notEqual(id('https://example.org/game/'),id('https://example.org/other/'))
})

test('a host can invite seven different drivers into an eight-seat room', () => {
  const rooms=new RaceRooms()
  const directory=lanDirectory(rooms)
  rooms.handle({op:'create',code,key,setup:{...setup,capacity:8},car:host.car,name:host.name},now)
  for(let i=1;i<=8;i++)directory.handle(i,{...guest,name:'P'+i},now)
  const owner={...host,room:{...host.room,capacity:8}}
  const {people}=directory.handle('host',owner,now)
  const invite=target=>directory.handle('host',{...owner,op:'invite',target},now)
  for(let i=0;i<7;i++)assert.equal(invite(people[i].id).sent.length,i+1)
  assert.equal(invite(people[7].id).error,'wait')
  for(let i=1;i<=7;i++){
    const {inbox}=directory.handle(i,guest,now)
    assert.equal(inbox[0].capacity,8)
    assert.equal(directory.handle(i,{...guest,op:'accept',id:inbox[0].id},now).code,code)
    const row=rooms.handle({op:'join',code,key:String(i).repeat(43),car:guest.car,name:'P'+i},now)
    assert.equal(!!row.start,i===7)
  }
})
