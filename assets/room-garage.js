// The current car stays usable until the model is ready AND the host confirms
// the change. A full room can start racing during either of those operations.
export async function chooseRoomCar(link, id) {
  const {app} = link.game
  if (link.change || link.start || link.local || link.stopped || id === app.state.carId) return
  const change = link.change = {id, round:link.round}
  app.menu.busy = true
  const row = app.menu.root.querySelector('[data-action="car-'+id+'"]')
  if (row) {
    row.setAttribute('aria-busy','true')
    row.querySelector('span:not(.ordinal)').textContent = 'Đang tải xe…'
  }
  try {
    await app.game.model(id)
    if (link.change !== change) return
    if (link.start || link.stopped || link.round !== change.round) {
      cancelRoomCar(link)
      return
    }
    if (row) row.querySelector('span:not(.ordinal)').textContent = 'Đang xác nhận…'
    link.wake('car')
  } catch {
    if (link.change !== change) return
    cancelRoomCar(link)
    app.menu.build()
    app.online.message('Không tải được xe. Bạn vẫn giữ xe hiện tại.')
  }
}

export function cancelRoomCar(link) {
  if (!link.change) return
  link.change = null
  if (link.pending === 'car') link.pending = null
  link.game.app.menu.busy = false
}

// Accept only the current model or the exact model we asked to switch to.
export function expectedCar(link, op, row) {
  if (op === 'car' && link.change && row?.cars?.[row.seat] === link.change.id) return link.change.id
  return link.game.app.state.carId
}

export async function confirmRoomCar(link, op, row) {
  if (op !== 'car' && !row.start) return
  const {app} = link.game
  const {id} = link.change
  if (op === 'car' && row.cars[row.seat] === id) await app.select(id)
  else if (!row.start) app.online.message('Chưa thể đổi xe. Hãy thử lại.')
  cancelRoomCar(link)
  if (!row.start && app.menu.page === 'garage') app.menu.build()
}
