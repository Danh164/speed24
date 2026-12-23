// Run with Playwright installed and Chrome available: node tests/online-browser.mjs
import {once} from 'node:events'
import {strict as assert} from 'node:assert'
import {raceServer} from '../race-server.mjs'
import {RaceRooms} from '../race-room.mjs'
import {eightDrivers} from './eight-drivers.mjs'

const {chromium} = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const rooms = new RaceRooms()
const server = raceServer(undefined,rooms)
server.listen(0,'127.0.0.1')
await once(server,'listening')
const url = 'http://127.0.0.1:' + server.address().port
const web = process.argv.includes('--web')
const items = process.argv.includes('--items')
const errors = []
const sockets = new Map()

// Exercise real PeerJS data channels between the two browsers. Replace only
// the public signalling server and keep ICE candidates on the local machine.
async function staticSite(page) {
  await page.addInitScript(() => {
    window.RTCPeerConnection = class extends RTCPeerConnection {
      constructor(config) { super({...config, iceServers:[]}) }
    }
  })
  await page.routeWebSocket('**/*', socket => {
    const id = new URL(socket.url()).searchParams.get('id')
    if (!id || sockets.has(id)) return socket.send(JSON.stringify({type:'ID-TAKEN'}))
    sockets.set(id, socket)
    socket.onClose(() => sockets.delete(id))
    socket.onMessage(frame => {
      const {type, dst, payload} = JSON.parse(frame)
      if (dst) sockets.get(dst)?.send(JSON.stringify({type, src:id, payload}))
    })
    socket.send(JSON.stringify({type:'OPEN'}))
  })
  await page.route(url+'/?diagnostics', async route => {
    const response = await route.fetch()
    const body = (await response.text()).replace(/<meta name="speed24-lan"[^>]*>/,'')
    await route.fulfill({response, body})
  })
}
let browser
async function driver(name, width, height) {
  const page = await browser.newPage({viewport:{width,height}})
  page.setDefaultTimeout(30000)
  page.on('pageerror', e => { errors.push(e.message); console.error(e.message) })
  page.on('console', m => { if (m.type() === 'error') console.error(m.text().slice(0,180)) })
  await page.route('**/*', route => route.request().url().startsWith(url+'/') ? route.continue() : route.abort())
  if (web) await staticSite(page)
  await page.goto(url+'/?diagnostics')
  await page.locator('#driverName').fill(name,{timeout:90000})
  await page.locator('.launchDrive').click()
  await page.locator('.onlineEntry').waitFor()
  assert.equal(await page.evaluate(() => !window.app.friends.lan), web)
  console.log(name, 'entered', web ? 'WebRTC' : 'LAN')
  return page
}
const screenshot = (page,name) => process.env.SHOTS ? page.screenshot({path:process.env.SHOTS+'/'+name+'.png'}) : null
async function soloItems() {
  const page=await driver('Đạo cụ',1280,800)
  await page.setViewportSize({width:390,height:844})
  await screenshot(page,'item-home-phone')
  await page.setViewportSize({width:1280,height:800})
  await screenshot(page,'item-home')
  await page.locator('[data-action="items"]').click()
  await screenshot(page,'item-menu')
  await page.locator('[data-action="raceNow"]').click()
  await page.locator('.itemSlot').waitFor()
  await page.evaluate(()=>{
    state.d=93
    state.l=8
    app.itemMode.field.random=()=>0
    app.invalidate()
  })
  await screenshot(page,'item-boxes')
  await page.keyboard.down('w')
  await page.waitForFunction(()=>app.itemMode.view?.held)
  await page.keyboard.up('w')
  await screenshot(page,'item-picked')
  await page.keyboard.press('g')
  await page.waitForFunction(()=>app.itemMode.view?.boost>0)
  assert.equal(await page.evaluate(()=>state.itemFx),1)
  await screenshot(page,'item-used')
  console.log('Solo pickup, use and boost passed')
  const leader=await page.evaluate(()=>{
    state.traffic[0].d=420
    state.traffic[1].d=640
    app.itemMode.field.random=()=>.75
    state.d=330
    return state.traffic[1].name
  })
  await page.waitForFunction(()=>app.itemMode.view?.held==='pulse' && app.itemMode.view.leader===2)
  assert.equal(await page.locator('.itemSlot small').textContent(),'Top 1 · '+leader)
  await page.keyboard.press('g')
  await page.waitForFunction(()=>app.itemMode.field.players[2].slow>0)
  assert.equal(await page.evaluate(()=>state.traffic[1].itemFx),-1)
  assert.equal(await page.evaluate(()=>app.itemMode.field.players[1].slow),0)
  console.log('Solo pulse hit the leading AI driver')
  await page.evaluate(()=>{
    // Isolate the player's shot from random AI counterattacks.
    for(const bot of app.itemMode.field.players.slice(1))bot.think=Infinity
    app.itemMode.field.random=()=>.95
    state.traffic[0].d=665
    state.traffic[1].d=585
    state.d=545
  })
  await page.waitForFunction(()=>app.itemMode.view?.held==='rocket' && app.itemMode.view.leader===1)
  await page.keyboard.press('g')
  await page.waitForFunction(()=>app.itemMode.scene.pool.rocket.used>0)
  await screenshot(page,'rocket-flight')
  await page.waitForFunction(()=>app.itemMode.field.players[1].rocketHits===1 && state.traffic[0].wrecked)
  assert.ok(await page.evaluate(()=>state.traffic[0].bodyWear>0 && state.traffic[0].lastImpact.critical))
  await screenshot(page,'rocket-hit')
  console.log('Rocket destroyed the leading AI car')
  await page.evaluate(()=>app.restart(0,'drive'))
  assert.equal(await page.locator('.itemSlot').count(),0)
  await page.evaluate(()=>app.menu.show('pause'))
  await page.locator('[data-action="race"]').click()
  await page.locator('[data-action="raceNow"]').click()
  assert.equal(await page.evaluate(()=>app.itemMode.field),null)
  assert.equal(await page.locator('.itemSlot').count(),0)
}

async function splitRace() {
  const page = await driver('P1',1280,800)
  await page.locator('[data-action="match"]').click()
  if(items)await page.locator('[data-action="match-items"]').click()
  await page.locator('[data-action="match-split"]').click()
  await page.locator('[data-action="match-play"]').click()
  await page.waitForFunction(() => app.friends.link?.second?.state.pair && !app.duo.locked,null,{timeout:90000})
  if(items){
    await page.evaluate(()=>{
      const link=app.friends.link
      const rolls=[.2,0]
      link.field.random=()=>rolls.shift()
      state.d=state.entry+142
      link.second.state.d=state.entry+120
    })
    await page.waitForFunction(()=>app.itemMode.view?.held==='shield' && app.friends.link.second.itemMode.view?.held==='boost')
    await page.keyboard.press('g')
    await page.keyboard.press('l')
    await page.waitForFunction(()=>app.itemMode.view.shield>0 && app.friends.link.second.itemMode.view.boost>0)
    console.log('P1 and P2 used separate items')
    await page.evaluate(()=>{
      const link=app.friends.link
      link.field.random=()=>.55
      state.d=state.entry+330
      link.second.state.d=state.entry+370
    })
    await page.waitForFunction(()=>app.itemMode.view?.held==='mine' && app.itemMode.view.leader===1)
    await page.keyboard.press('g')
    await page.waitForFunction(()=>app.friends.link.second.itemMode.view?.traps[0]?.target===1)
    await page.evaluate(()=>{app.friends.link.second.state.d=state.entry+460})
    await page.waitForFunction(()=>app.friends.link.second.itemMode.view?.slow>0)
    assert.equal(await page.evaluate(()=>app.itemMode.view.slow),0)
    console.log('Only the leading split-screen player hit the mine')
  }
  for (const seat of [1,0]) {
    await page.evaluate(seat => {
      const state = (seat ? app.friends.link.second : app).state
      state.d = state.finishAt - .1
      state.vel = 32
      state.started = true
    },seat)
    if (seat) {
      await page.locator('.finishWait.onTrack').waitFor()
      await page.frameLocator('#splitView').locator('.finishWait.atLine').waitFor()
      const card = await page.locator('.finishWait.onTrack').boundingBox()
      assert.ok(card.x + card.width <= page.viewportSize().width / 2)
      await screenshot(page,'split-wait')
    }
  }
  await page.locator('.scoreBoard').waitFor()
  await screenshot(page,'split-results')
  assert.match(await page.locator('.raceRanks li').first().textContent(),/P2/)
  assert.match(await page.locator('.prizeBand').textContent(),/P2.*Cúp Vàng/)
  await page.locator('[data-action="match-lobby"]').click()
  await page.locator('[data-action="match-play"]').waitFor()
  assert.equal(await page.locator('#splitView').count(),0)
  console.log('Split-screen waiting, podium and return passed')
}

async function changeRoomCar(page,tab,id) {
  const code = await page.locator('#roomNumber').inputValue()
  await page.locator('[data-action="match-garage"]').click()
  await page.locator('[data-action="tab-'+tab+'"]').click()
  await page.locator('[data-action="car-'+id+'"]').click()
  await page.waitForFunction(id => !app.menu.busy && state.carId===id && app.friends.link.cars[app.friends.link.seat]===id,id)
  await page.locator('[data-action="back"]').filter({hasText:'Về phòng'}).click()
  assert.equal(await page.locator('#roomNumber').inputValue(),code)
}

async function onlineRace() {
  const host = await driver('Chủ phòng',1280,800)
  const guest = await driver('Tay đua 2',390,844)
  await host.getByText('2 online').waitFor()
  await screenshot(guest,'home')
  console.log('Two drivers online')
  await guest.locator('[data-action="match"]').click()
  await guest.locator('[data-action="match-online"]').click()
  await guest.locator('[data-action="match-online-toggle"]').click()
  await host.getByText('1 online').waitFor()
  await guest.locator('[data-action="match-online-toggle"]').click()
  await host.getByText('2 online').waitFor()
  await guest.keyboard.press('Escape')
  await guest.keyboard.press('Escape')
  await guest.locator('.onlineEntry').waitFor()
  console.log('Hide, show and return to home')
  if(items){
    await host.locator('[data-action="items"]').click()
    await host.locator('[data-action="item-room"]').click()
    assert.match(await host.locator('[data-action="match-items"]').textContent(), /Đua đạo cụ/)
    await host.locator('[data-action="match-online"]').click()
  }else await host.locator('.onlineEntry').click()
  const invite = host.locator('button.onlinePlayer').filter({hasText:'Tay đua 2'})
  await invite.waitFor()
  await screenshot(host,'drivers')
  await invite.click()
  await host.locator('#roomNumber').waitFor()
  await guest.locator('#raceOffer').waitFor()
  assert.match(await guest.locator('#raceOffer').innerText(),/Chủ phòng/)
  assert.equal(await host.evaluate(() => window.app.online.profile().room), undefined)
  assert.equal(await guest.evaluate(() => window.app.online.data.inbox[0].code), undefined)
  if(items)assert.match(await guest.locator('#raceOffer').innerText(),/Đạo cụ/)
  await screenshot(guest,'offer')
  await guest.locator('[data-reply=decline]').click()
  await host.locator('[data-action="match-online"]').click()
  await host.getByText('Đã từ chối',{exact:true}).waitFor()
  console.log('Invite declined')
  await invite.click()
  await guest.locator('[data-reply=accept]').click()
  await guest.locator('#roomNumber').waitFor()
  await host.locator('[data-action="match-online-back"]').click()
  assert.equal(await guest.locator('#roomNumber').inputValue(),await host.locator('#roomNumber').inputValue())
  await host.locator('[data-action="match-start"]').waitFor()
  await changeRoomCar(guest,2,14)
  await host.waitForFunction(() => app.friends.link.cars[1]===14)
  await changeRoomCar(host,1,1)
  await guest.waitForFunction(() => app.friends.link.cars[0]===1)
  console.log('Guest and host changed vehicles in the same room')
  await screenshot(guest,'room-phone')
  await screenshot(host,'room')
  await host.locator('[data-action="match-start"]').click()
  for (const page of [host,guest]) await page.waitForFunction(() => window.app.friends.link?.start && window.app.state.pair?.match)
  assert.equal(await host.evaluate(() => state.carId),1)
  assert.equal(await guest.evaluate(() => state.carId),14)
  console.log('Two drivers joined the same room and started')
  const code = await host.evaluate(() => app.friends.link.code)
  async function crossLine(page) {
    await page.waitForFunction(() => !app.duo.locked && state.pair?.match)
    // Move close to the timing gate. The real driving tick and its finish event
    // still have to cross the line and send the final network frame.
    await page.evaluate(() => {
      state.d = state.finishAt - .1
      state.vel = 32
      state.started = true
    })
    await page.waitForFunction(() => state.finished)
  }
  if(items){
    if(web)await host.evaluate(()=>{
      const link=app.friends.link
      link.online.rooms.rooms.get(link.code).items.random=()=>.95
    })
    else {
      const rolls=[.2,.95]
      rooms.rooms.get(code).items.random=()=>rolls.shift()??0
    }
    for (const [page,d] of [[host,145],[guest,120]]) {
      await page.waitForFunction(()=>!app.duo.locked)
      await page.evaluate(d=>{state.d=state.entry+d},d)
      await page.waitForFunction(()=>app.itemMode.view?.held)
    }
    assert.equal(await host.evaluate(()=>app.itemMode.view.held),web?'rocket':'shield')
    assert.equal(await guest.evaluate(()=>app.itemMode.view.held),'rocket')
    await screenshot(guest,'item-guest')
    await guest.locator('.itemSlot').click()
    await guest.waitForFunction(()=>!app.itemMode.view.held)
    await host.waitForFunction(()=>app.itemMode.view.incoming>app.friends.link.clock)
    assert.match(await host.locator('.itemStatus').textContent(),/Tên lửa đang tới/)
    if(web){
      await screenshot(host,'rocket-warning')
      await host.waitForFunction(()=>state.wrecked && state.bodyWear>0 && state.rocketHits===1)
      await screenshot(host,'rocket-damage')
      await host.keyboard.press('r')
      await host.waitForFunction(()=>!state.wrecked && state.bodyWear===0)
      await guest.evaluate(()=>{state.d=state.entry+230})
      await host.waitForFunction(()=>app.itemMode.view.leader===1)
      await host.keyboard.press('g')
      await guest.waitForFunction(()=>state.wrecked && state.rocketHits===1)
      assert.equal(await host.evaluate(()=>state.wrecked),false)
      await guest.keyboard.press('r')
      await guest.waitForFunction(()=>!state.wrecked && state.bodyWear===0)
      console.log('Both rocket hits caused repairable damage after a lead change')
    }else{
      await host.keyboard.press('g')
      await host.waitForFunction(()=>app.itemMode.view.event==='blocked')
      assert.equal(await host.evaluate(()=>state.rocketHits),0)
      console.log('LAN shield blocked the incoming rocket')
    }
    await host.waitForFunction(()=>!app.itemMode.view.held)
    console.log('Both drivers received and used items')
  } else assert.equal(await host.locator('.itemSlot').count(),0)
  await crossLine(host)
  await host.locator('.finishWait.atLine').waitFor()
  await guest.locator('.finishWait.onTrack').waitFor()
  if(items)await guest.waitForFunction(()=>app.itemMode.view?.leader===1)
  assert.equal(await guest.evaluate(() => app.menu.page), '')
  await screenshot(host,'finish-wait')
  await crossLine(guest)
  for (const page of [host,guest]) {
    await page.locator('.scoreBoard').waitFor()
    assert.match(await page.locator('.raceRanks li').first().textContent(),/Chủ phòng/)
    assert.equal(await page.locator('.raceRanks .finishCup').count(),2)
  }
  await screenshot(guest,'results-phone')
  await screenshot(host,'results-desktop')
  await guest.locator('[data-action="match-lobby"]').click()
  await guest.locator('#roomNumber').waitFor()
  assert.equal(await guest.locator('#roomNumber').inputValue(),code)
  await changeRoomCar(guest,1,0)
  await host.locator('.scoreBoard').waitFor()
  assert.equal(await host.evaluate(() => app.friends.link.cars[1]),14)
  await host.locator('[data-action="match-lobby"]').click()
  await host.locator('[data-action="match-start"]').waitFor()
  assert.equal(await host.locator('#roomNumber').inputValue(),code)
  await host.locator('[data-action="match-start"]').click()
  for (const page of [host,guest]) {
    await page.waitForFunction(() => app.friends.link?.round === 2 && state.pair?.match && !state.finished)
    assert.deepEqual(await page.evaluate(() => app.friends.link.cars),[1,0])
    assert.equal(await page.locator('.finishWait').count(),0)
    if(items)await page.waitForFunction(()=>app.itemMode.view?.token===0)
  }
  if(items){
    await guest.waitForFunction(()=>!app.duo.locked)
    await guest.evaluate(()=>{state.d=state.entry+90})
    for(const page of [host,guest])await page.waitForFunction(()=>app.itemMode.view?.leader===1 && app.itemMode.view.effects[1][0]>state.entry+80)
  }
  console.log('Wait, ranking, cups, lobby and second round passed')
  if (process.argv.includes('--timeout')) {
    await crossLine(guest)
    await host.locator('.finishWait.onTrack').waitFor()
    await host.locator('.scoreBoard').waitFor({timeout:40000})
    for (const page of [host,guest]) {
      await page.locator('.scoreBoard').waitFor()
      assert.equal(await page.evaluate(() => app.friends.link.result.reason),'timeout')
      assert.equal(await page.locator('.raceRanks .finishCup').count(),1)
      assert.match(await page.locator('.raceRanks li').last().textContent(),/Hết giờ/)
    }
    console.log('Real 30 second timeout passed')
  }
}
try {
  browser = await chromium.launch({channel:'chrome', headless:true, args:['--disable-background-networking','--mute-audio','--enable-unsafe-swiftshader']})
  if (process.argv.includes('--solo-items')) await soloItems()
  else if (process.argv.includes('--split')) await splitRace()
  else if (process.argv.includes('--eight')) await eightDrivers(await driver('Chủ phòng',1280,800),screenshot)
  else await onlineRace()
  assert.deepEqual(errors,[])
} finally {
  await browser?.close()
  server.close()
}
