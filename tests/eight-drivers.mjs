import assert from 'node:assert/strict'

// Run one full game and seven independent network clients. They share the page's
// loaded vehicle resources so this test doesn't need eight WebGL renderers.
export async function eightDrivers(page, screenshot) {
  await page.getByText('1 online').waitFor()
  await page.locator('[data-action="match"]').click()
  const size = page.locator('[data-action="match-capacity"]')
  assert.match(await size.textContent(), /8 drivers/)
  await size.click()
  assert.match(await size.textContent(), /2 drivers/)
  await page.keyboard.press('ArrowLeft')
  assert.match(await size.textContent(), /8 drivers/)
  if(process.argv.includes('--items'))await page.locator('[data-action="match-items"]').click()
  await page.locator('[data-action="match-create"]').click()
  await page.locator('#roomNumber').waitFor()
  await page.evaluate(async () => {
    const {driverName,gridOffset,STAGE} = await import('/assets/race-room.js')
    const Transport = app.online.transport.constructor
    const Link = app.friends.link.constructor
    window.guests = Array.from({length:7}, (_,i) => {
      const name = 'Tay đua '+(i+2)
      const transport = new Transport(driverName)
      const profile = {name, car:0, state:'ready'}
      const guest = {
        lan:app.friends.lan, app:{prefs:{driver:name}, state:{carId:0}, menu:{}},
        pulse: () => transport.request({...profile,op:'pulse'}),
        async accept() {
          const {inbox} = await this.pulse()
          if (inbox.length!==1 || inbox[0].capacity!==8) throw Error('Missing invitation for '+name)
          const {code} = await transport.request({...profile,op:'accept',id:inbox[0].id})
          if (code!==app.friends.link.code) throw Error('Wrong room')
          this.link = new Link(this,code)
          await this.link.begin()
        },
        start(link) {
          const l = gridOffset(link.seat,link.active)
          this.app.state.pair = {
            frame:() => {
              if (!state.pair) return
              const pair = this.sim ??= new state.pair.constructor(link.seat,link.cars)
              const driver = Object.create(state)
              Object.assign(driver,{l, d:this.done?state.finishAt:link.setup.sector*STAGE+(this.offset||0), finished:!!this.done})
              return pair.frame(driver,app.prefs,link.clock,false)
            }
          }
        },
        refresh(){}, finish(){}, failed(reason){throw Error(name+' '+reason)}
      }
      return guest
    })
    await Promise.all(guests.map(g=>g.pulse()))
  })
  await page.getByText('8 online').waitFor()
  await page.locator('[data-action="match-online"]').click()
  for (let n=1;n<=7;n++) {
    await page.locator('button.onlinePlayer').first().click()
    await page.waitForFunction(total => app.online.data.sent.length === total,n)
  }
  await page.evaluate(() => Promise.all(guests.map(g=>g.accept())))
  await page.waitForFunction(() => state.pair?.count===8 && state.pair.peers.filter(p=>p.active).length===7)
  const positions = await page.evaluate(() => [state.l,...state.pair.peers.map(p=>p.l)].sort((a,b)=>a-b))
  for(let i=1;i<8;i++)assert.ok(positions[i]-positions[i-1]>3,JSON.stringify(positions))
  console.log('Seven invitations accepted, eight drivers on the grid',positions)
  await screenshot(page,'eight-start')
  await page.waitForFunction(() => !app.duo.locked)
  if(process.argv.includes('--items') && process.argv.includes('--web')){
    await page.evaluate(()=>{
      const link=app.friends.link
      link.online.rooms.rooms.get(link.code).items.random=()=>.45
      for(const guest of guests)guest.offset=200+guest.link.seat*10
    })
    await page.waitForFunction(()=>app.itemMode.view?.leader===7 && app.itemMode.view.effects.slice(1).every(e=>e[0]>=state.entry+200))
    await page.evaluate(()=>{state.d=state.entry+120})
    await page.waitForFunction(()=>app.itemMode.view?.held==='bolt')
    const hint=page.locator('.itemSlot small')
    assert.equal(await hint.textContent(),'Top 1 · '+await page.evaluate(()=>app.friends.link.names[7]))
    await page.evaluate(()=>{guests.find(g=>g.link.seat===3).offset=300})
    await page.waitForFunction(()=>app.itemMode.view?.leader===3)
    assert.equal(await hint.textContent(),'Top 1 · '+await page.evaluate(()=>app.friends.link.names[3]))
    await screenshot(page,'eight-target')
    await page.keyboard.press('g')
    await page.waitForFunction(()=>app.itemMode.view?.effects[3][4]>0)
    assert.deepEqual(await page.evaluate(()=>app.itemMode.view.effects.flatMap((e,i)=>e[4]?[i]:[])),[3])
    await page.waitForFunction(()=>guests.find(g=>g.link.seat===3).link.items?.slow>0)
    console.log('Only the new leader received the bolt in an eight-player race')
    await page.evaluate(()=>{
      const link=app.friends.link
      link.online.rooms.rooms.get(link.code).items.random=()=>.95
      guests.find(g=>g.link.seat===7).offset=420
    })
    await page.waitForFunction(()=>app.itemMode.view.leader===7)
    await page.evaluate(()=>{state.d=state.entry+330})
    await page.waitForFunction(()=>app.itemMode.view.held==='rocket')
    await page.keyboard.press('g')
    await page.waitForFunction(()=>guests.find(g=>g.link.seat===7).link.items?.rocketHits===1)
    assert.deepEqual(await page.evaluate(()=>guests.filter(g=>g.link.items.rocketHits).map(g=>g.link.seat)),[7])
    console.log('Only the latest leader received rocket damage')
  }
  await page.evaluate(() => {
    for (const guest of guests) guest.done=true
    state.d=state.finishAt-.1
    state.vel=32
    state.started=true
  })
  await page.locator('.scoreBoard').waitFor()
  await page.waitForFunction(() => guests.every(g => g.link.result))
  const orders = await page.evaluate(() => [app.friends.link,...guests.map(g=>g.link)].map(link=>link.order))
  assert.equal(new Set(orders[0]).size,8)
  for(const order of orders) assert.deepEqual(order,orders[0])
  assert.equal(await page.locator('.raceRanks li').count(),8)
  assert.equal(await page.locator('.raceRanks .finishCup').count(),3)
  await screenshot(page,'eight-results')
  await page.setViewportSize({width:390,height:844})
  await screenshot(page,'eight-phone')
  await page.locator('[data-action="match-lobby"]').click()
  await page.locator('#roomNumber').waitFor()
  console.log('Identical standings and three trophies in the eight-player room')
}
