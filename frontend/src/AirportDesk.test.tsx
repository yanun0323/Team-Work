import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { useStore } from './core/store'
import { createAirportChat } from './core/domain/sim'
import { DeskButton, DeskDrawer, deskStart } from './AirportDesk'
import { emptyWorld } from './core/backend'
import { DEFAULT_PREFS, usePrefs } from './prefs'
import { AIRPORT_STAFF_LOOK } from './core/domain/sim'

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
  usePrefs.setState({ defaultDeskPage: 'list' })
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
    usePrefs.setState({ defaultDeskPage: DEFAULT_PREFS.defaultDeskPage })
  }
})

it('opens on a new chat, the list, or wherever it was left, as 預設服務人員頁面 says', () => {
  const w = emptyWorld()
  const chat = (id: string, teamId: string) => ({ id, teamId, replicaId: '', name: '', look: AIRPORT_STAFF_LOOK, model: 'm', tokens: 0, createdAt: 0,
    messages: [{ from: 'user' as const, at: 1, text: id }] })
  w.chats.seen = chat('seen', '')
  w.chats.company = chat('company', 't')
  const file = { kind: 'file' as const, path: 'a.md' }
  const left = (page: string) => ({ page, sheets: [file] })
  expect(deskStart(w, 'new', left('chat:seen'))).toEqual({ view: { kind: 'newChat' }, sheets: [] })
  expect(deskStart(w, 'list', left('chat:seen'))).toEqual({ view: { kind: 'list' }, sheets: [] })
  // left on a chat with a sheet over it, the list or a new chat: that again
  expect(deskStart(w, 'last', left('chat:seen'))).toEqual({ view: { kind: 'chat', id: 'seen' }, sheets: [file] })
  expect(deskStart(w, 'last', left('list'))).toEqual({ view: { kind: 'list' }, sheets: [] })
  expect(deskStart(w, 'last', left('newChat'))).toEqual({ view: { kind: 'newChat' }, sheets: [file] })
  // never opened: a new chat
  expect(deskStart(w, 'last', null)).toEqual({ view: { kind: 'newChat' }, sheets: [] })
  // a chat deleted since, or not the airport's: the list
  expect(deskStart(w, 'last', left('chat:gone'))).toEqual({ view: { kind: 'list' }, sheets: [] })
  expect(deskStart(w, 'last', left('chat:company'))).toEqual({ view: { kind: 'list' }, sheets: [] })
})

it('opens where it was left when nothing says otherwise, on a new chat the first time', () => {
  expect(DEFAULT_PREFS.defaultDeskPage).toBe('last')
  expect(deskStart(emptyWorld(), DEFAULT_PREFS.defaultDeskPage, null).view).toEqual({ kind: 'newChat' })
})
