import {STAGE, FINISH_WAIT, resetTiming, recordFinish, settle} from './race-room.js'

// Local split-screen uses the same timing and classification as hosted rooms,
// with the existing pause-aware clock shared by the two views.
export function beginSplit(link) {
  link.players = [link.first,link.second].map(() => ({onGrid:true, active:true, d:0}))
  resetTiming(link)
  link.guest.finishTimes = link.finishTimes
  link.guest.finishDeadline = 0
}

export function stepSplit(link) {
  const {first,second,clock} = link
  if (first.menu?.page) clearWait(second)
  for (const [seat,app] of [first,second].entries()) {
    link.players[seat].d = app.state.d
    if (app.state.finished) recordFinish(link,seat,clock)
  }
  link.guest.finishDeadline = link.finishDeadline
  settle(link,clock)
  if (!link.result) return false
  link.guest.result = link.result
  second.clearInput()
  second.hud.root.hidden = true
  clearWait(second)
  link.game.finish()
  return true
}

export function validTiming(row) {
  if (!Number.isInteger(row.reviewing) || row.reviewing < 0 || row.reviewing > row.cars.length) return false
  if (!row.start) return true
  const times = row.finishTimes
  return Number.isSafeInteger(row.finishDeadline) && row.finishDeadline >= 0 &&
    Array.isArray(times) && times.length === row.cars.length &&
    times.every(t => t === null || Number.isSafeInteger(t) && t >= 0)
}

function clearWait(app) {
  app.finishWait?.remove()
  app.finishWait = null
}

function time(ms) {
  const digits = n => String(n).padStart(2,'0')
  return digits(Math.floor(ms/60000))+':'+digits(Math.floor(ms/1000)%60)+'.'+String(ms%1000).padStart(3,'0')
}

export function updateFinishHud(app) {
  const link = app.duo.link
  if (!link?.finishDeadline || !link.match || link.result || app.menu.page) {
    if (app.finishWait) clearWait(app)
    return
  }
  const {finishTimes:times,seat,finishDeadline,clock} = link
  const finished = times[seat] != null
  const left = Math.max(0, Math.min(FINISH_WAIT,finishDeadline-clock))
  const seconds = Math.ceil(left/1000)
  const count = times.filter(t => t != null).length
  const total = times.filter((t,i) => t != null || link.active?.[i] !== false).length
  const key = [finished,count,total,seconds].join('-')
  if (app.finishWait?.dataset.key === key) return
  if (!app.finishWait) {
    const box = app.finishWait = document.createElement('aside')
    box.lang = 'vi'
    box.setAttribute('role','timer')
    document.body.append(box)
  }
  const box = app.finishWait
  box.dataset.key = key
  box.className = 'finishWait' + (finished?' atLine':' onTrack') + (seconds<=5?' closing':'')
  box.innerHTML = '<div><b>'+(finished?'Đã về đích · '+time(times[seat]):'Thời gian còn lại')+
    '</b>'+(finished?'<small>Chờ các tay đua khác · '+count+'/'+total+' đã về đích</small>':'')+
    '</div><strong>'+seconds+'<span> s</span></strong><i style="width:'+left/FINISH_WAIT*100+'%"></i>'
}

export function returnToRoom(friends) {
  const {app,link} = friends
  if (link.local || link.closed || !link.active?.[0]) {
    friends.leave()
    if (link.local) friends.mode = 'split'
    app.menu.show('match')
  } else {
    link.wake('lobby')
  }
}

// Detach the old simulation but retain the transport, seat key and room code.
export function openLobby(friends) {
  const {app} = friends
  app.duo.link = null
  app.duo.locked = false
  app.restart(friends.link.setup.sector*STAGE,'drive')
  friends.mode = 'choose'
  friends.notice = ''
  app.menu.show('match')
  app.online.update()
}

export function roomNote(link) {
  if (link.reviewing) return 'Đang chờ '+link.reviewing+' tay đua xem kết quả.'
  if (!link.host) return 'Đang chờ chủ phòng bắt đầu…'
  if (link.round && link.cars.length === link.setup.capacity) return 'Phòng đã đủ người. Bấm Start race để đua tiếp.'
  return link.setup.capacity === 2 ? 'Tự bắt đầu khi có người tham gia.' :
    'Có thể bắt đầu từ 2 người. Tự bắt đầu khi đủ '+link.setup.capacity+' người.'
}

const cupNames = ['Vàng','Bạc','Đồng']
function cup(rank) {
  return '<svg class="finishCup cup'+rank+'" viewBox="0 0 40 40" role="img" aria-label="Cúp '+cupNames[rank-1]+
    '"><path d="M10 9H3q0 13 13 13M30 9h7q0 13-13 13" fill="none" stroke="currentColor" stroke-width="3"/>'+
    '<path fill="currentColor" d="M9 5h22c0 12-3 18-9 19v6l6 2v3H12v-3l6-2v-6C12 23 9 17 9 5Z"/>'+
    '<path fill="#151c25" opacity=".66" d="m20 9 1.6 3.4 3.7.5-2.7 2.7.7 3.8-3.3-1.8-3.3 1.8.7-3.8-2.7-2.7 3.7-.5Z"/>'+
    '<path d="M9 5h22M12 35h16" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>'
}

export function raceResults(link,row,cars,sections) {
  const {result,seat,names,finishTimes=[],active,local,closed,reviewing} = link
  const order = link.order || [result.winner,...link.cars.map((_,i)=>i).filter(i=>i!==result.winner)]
  const focus = local ? order[0] : seat
  const place = order.indexOf(focus)+1
  const award = place <= 3 && finishTimes[focus] != null
  const heading = award ? 'Cúp '+cupNames[place-1] : finishTimes[focus]!=null ? 'Hoàn thành' :
    result.reason==='left' ? 'Đối thủ đã rời cuộc đua' : 'Chưa về đích'
  const ranking = order.map((i,index) => {
    const rank = index+1
    const finished = finishTimes[i]!=null
    const label = finished ? time(finishTimes[i]) : result.left?.[i] || closed && i!==seat ? 'Đã rời' :
      result.reason==='left' ? 'Còn lại' : 'Hết giờ'
    return '<li'+(i===focus?' aria-current="true"':'')+'><span class="raceRank">'+rank+'</span>'+
      (finished && rank<=3 ? cup(rank) : '<span></span>')+
      '<div><b>'+(names?.[i]||'P'+(i+1))+(i===seat&&!local?' · Bạn':'')+'</b><small>'+cars[link.cars[i]].name+
      '</small></div><time>'+label+'</time></li>'
  }).join('')
  const players = active?.filter(Boolean).length ?? 2
  const votes = link.votes?.filter((yes,i)=>yes && active[i]).length || 0
  const again = !closed && !reviewing && players>1 && !link.votes?.[seat]
  const track = (local ? names[focus]+' · ' : '')+sections[link.setup.sector].name
  return '<div class="stack lobbyBody scoreBoard" lang="vi"><div class="prizeBand">'+
    (award?cup(place):'')+'<div><small>'+track+' · Hạng '+place+'/'+order.length+'</small><strong>'+heading+
    '</strong></div></div><ol class="raceRanks">'+ranking+'</ol>'+
    row('match-lobby','Quay lại phòng','duo')+
    (again?row('match-again',votes?'Đua lại · '+votes+'/'+players:'Đua lại','restart'):'')+
    (link.votes?.[seat]?'<p class="driveNote">Đã chọn đua lại · '+votes+'/'+players+'</p>':'')+
    row('match-leave','Rời phòng','road')+'</div>'
}
