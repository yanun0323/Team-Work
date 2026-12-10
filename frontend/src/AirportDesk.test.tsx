import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { useStore } from './core/store'
import { createAirportChat } from './core/domain/sim'
import { DeskButton, DeskDrawer } from './AirportDesk'

it('is the airport staff on a slip, counting the airport chats that wait on the user', () => {
  const world = useStore.getState().world
  const quiet = renderToStaticMarkup(<DeskButton away={false} onClick={() => {}} />)
  expect(quiet).toContain('class="fx-tag fx-desk-trigger" aria-label="機場服務人員"')
  expect(quiet).not.toContain('fx-tag-alert-chat')
  const c = createAirportChat(world, { model: 'm', effort: 'default', text: '嗨' })
  c.unread = true
  c.replyAt = undefined
  try {
    expect(renderToStaticMarkup(<DeskButton away={false} onClick={() => {}} />)).toContain('1 則對話待處理')
  } finally {
    delete world.chats[c.id]
  }
})

it('goes off the screen, out of reach, while something covers the map', () => {
  const html = renderToStaticMarkup(<DeskButton away onClick={() => {}} />)
  expect(html).toContain('<div class="fx-desk-slot" data-tucked="" inert="" aria-hidden="true">')
})

it('stays out while its own drawer is, marked open, to close it again', () => {
  const html = renderToStaticMarkup(<DeskButton away={false} open onClick={() => {}} />)
  expect(html).toContain('<div class="fx-desk-slot">')
  expect(html).toContain('aria-expanded="true" aria-controls="fx-desk"')
})

it("opens the airport's chats in a drawer, as a company's file, with only the airport's listed", () => {
  const world = useStore.getState().world
  const c = createAirportChat(world, { model: 'm', effort: 'default', text: '機場的對話' })
  try {
    const html = renderToStaticMarkup(<DeskDrawer leaving={false} onGone={() => {}} />)
    expect(html).toContain('<aside id="fx-desk" class="fx-drawer" aria-label="機場服務人員"')
    expect(html).not.toContain('<h1')
    expect(html).toContain('＋ 新對話')
    expect(html).toContain('機場的對話')
    const company = Object.values(world.chats).find((x) => x.teamId)
    if (company) expect(html).not.toContain(`>${company.title || company.messages[0]?.text}<`)
  } finally {
    delete world.chats[c.id]
  }
})
