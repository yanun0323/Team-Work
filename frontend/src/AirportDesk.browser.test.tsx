// The airport staff's drawer: a chat picked from the list opens in the drawer in its place, the way back returns to the
// list, and Esc or a click on the map puts the drawer away with the chat on it.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { userEvent } from 'vitest/browser'
import './fusion.css'
import { DeskDrawer } from './AirportDesk'
import { putAwaySheets } from './Drawer'
import { emptyWorld } from './core/backend'
import { seedWorld } from './core/data/seed'
import { AIRPORT_STAFF_LOOK } from './core/domain/sim'
import { useStore } from './core/store'
import { DEFAULT_PREFS, usePrefs } from './prefs'

let root: Root | null = null
let box: HTMLDivElement | null = null

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', async () => Response.json({}))
  const w = emptyWorld()
  w.chats.c1 = { id: 'c1', teamId: '', replicaId: '', name: '', look: AIRPORT_STAFF_LOOK, model: 'gpt-5', tokens: 0, createdAt: 1,
    title: '換金鑰', messages: [{ from: 'user', at: 1, text: '幫我換金鑰' }] }
  w.chats.c2 = { id: 'c2', teamId: '', replicaId: '', name: '', look: AIRPORT_STAFF_LOOK, model: 'gpt-5', tokens: 0, createdAt: 2,
    messages: [{ from: 'user', at: 2, text: '整理各公司的待辦' }] }
  useStore.setState({ world: w })
  // these start from the list; what it opens on by default is checked on its own
  usePrefs.setState({ defaultDeskPage: 'list' })
  localStorage.removeItem('team-work.left-on.desk')
})

afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  box?.remove()
  box = null
  usePrefs.setState({ defaultDeskPage: DEFAULT_PREFS.defaultDeskPage })
  vi.unstubAllGlobals()
})

async function open() {
  box = document.createElement('div')
  box.className = 'fusion-stage'
  document.body.append(box)
  root = createRoot(box)
  await act(async () => root!.render(<DeskDrawer leaving={false} onGone={() => {}} />))
}

const desk = () => document.getElementById('fx-desk')!
const inChat = () => !!desk().querySelector('.fx-room')
const row = () => [...desk().querySelectorAll<HTMLButtonElement>('.fx-chat-row')].find((x) => x.textContent?.includes('換金鑰'))!
const named = () => desk().querySelector<HTMLInputElement>('.fx-room-title')!.value

it('opens a picked chat in the drawer, and goes back to the list by its back button', async () => {
  await open()
  expect(document.querySelector('.fx-detail')).toBeNull()
  await act(async () => row().click())
  expect(inChat()).toBe(true)
  expect(named()).toBe('換金鑰')
  expect(document.querySelector('.fx-detail')).toBeNull()
  await act(async () => desk().querySelector<HTMLButtonElement>('.fx-room-back')!.click())
  expect(inChat()).toBe(false)
  expect(row()).not.toBeNull()
})

it('leaves the chat on screen on Esc or a click on the map, for the drawer to close with it', async () => {
  await open()
  await act(async () => row().click())
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))
  expect(inChat()).toBe(true)
  // nothing holds the click: the drawer closes
  expect(putAwaySheets()).toBe(false)
  expect(inChat()).toBe(true)
})

it('goes to another chat from the clock among its tools, which lists them by name with the one on screen marked', async () => {
  await open()
  await act(async () => row().click())
  const clock = desk().querySelector<HTMLButtonElement>('button[aria-label="對話紀錄"]')!
  expect(clock).not.toBeNull()
  await act(async () => clock.click())
  const items = [...document.querySelectorAll<HTMLButtonElement>('.fx-handoff-menu [role="menuitem"]')]
  // the latest first, as in the list; only the names
  expect(items.map((x) => x.textContent)).toEqual(['整理各公司的待辦', '換金鑰'])
  expect(items[1].getAttribute('aria-current')).toBe('true')
  await act(async () => items[0].click())
  expect(document.querySelector('.fx-handoff-menu')).toBeNull()
  expect(desk().querySelector<HTMLInputElement>('.fx-room-title')!.placeholder).toBe('整理各公司的待辦')
  expect(document.querySelector('.fx-detail')).toBeNull()
})

it('starts a new chat in place of the one on screen from the plus before the clock', async () => {
  await open()
  await act(async () => row().click())
  const tools = [...desk().querySelectorAll<HTMLButtonElement>('.fx-tools > button, .fx-tools > .fx-handoff > button')].map((x) => x.getAttribute('aria-label'))
  expect(tools.indexOf('新對話')).toBe(tools.indexOf('對話紀錄') - 1)
  await act(async () => desk().querySelector<HTMLButtonElement>('.fx-tools button[aria-label="新對話"]')!.click())
  expect(desk().querySelector('.fx-room-title')).toBeNull()
  expect(desk().querySelector('.fx-room-new')?.textContent).toBe('新對話')
  // already a new one: only the clock, to go back to one of the chats
  expect(desk().querySelector('.fx-tools button[aria-label="新對話"]')).toBeNull()
  expect(desk().querySelector('.fx-tools button[aria-label="對話紀錄"]')).not.toBeNull()
})

it('starts another chat from the plus right after sending the first message, keeping the original in history', async () => {
  useStore.setState({ world: seedWorld() })
  usePrefs.setState({ defaultDeskPage: 'new' })
  await open()
  await act(async () => { await userEvent.fill(desk().querySelector('textarea')!, '查詢航班') })
  await act(async () => desk().querySelector<HTMLButtonElement>('.fx-room-send')!.click())
  expect(desk().querySelector('.fx-room-log')?.textContent).toContain('查詢航班')
  await act(async () => desk().querySelector<HTMLButtonElement>('button[aria-label="新對話"]')!.click())
  expect(desk().querySelector('.fx-room-new')?.textContent).toBe('新對話')
  expect(desk().querySelector('.fx-room-log')?.textContent).not.toContain('查詢航班')
  expect(document.activeElement).toBe(desk().querySelector('textarea'))
  await act(async () => desk().querySelector<HTMLButtonElement>('button[aria-label="對話紀錄"]')!.click())
  const original = [...document.querySelectorAll<HTMLButtonElement>('.fx-handoff-menu [role="menuitem"]')].find((x) => x.textContent === '查詢航班')!
  await act(async () => original.click())
  expect(desk().querySelector('.fx-room-log')?.textContent).toContain('查詢航班')
})

it('picks the model by provider and then its thinking level from the bar of the box', async () => {
  useStore.setState((s) => {
    s.world.providers.o = { id: 'o', name: 'OpenAI', kind: 'openai', auth: { kind: 'apiKey', keyHint: '' }, baseUrl: '', models: ['gpt-5', 'gpt-5-mini'], thinking: { 'gpt-5': ['low', 'high'] } }
    s.world.providers.c = { id: 'c', name: 'Claude', kind: 'compatible', auth: { kind: 'apiKey', keyHint: '' }, baseUrl: '', models: ['claude-x'], thinking: { 'claude-x': ['low', 'max'] } }
  })
  await open()
  await act(async () => row().click())
  const model = () => desk().querySelector<HTMLButtonElement>('.fx-room-bar button[aria-label^="模型"]')!
  const level = () => desk().querySelector<HTMLButtonElement>('.fx-room-bar button[aria-label^="思考等級"]')!
  expect(model().getAttribute('aria-label')).toBe('模型：gpt-5')
  expect(level().getAttribute('aria-label')).toBe('思考等級：default')
  await act(async () => model().click())
  const menu = document.querySelector('.fx-handoff-menu')!
  expect([...menu.querySelectorAll('.fx-slip-group')].map((x) => x.textContent)).toEqual(['OpenAI', 'Claude'])
  const picks = [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
  expect(picks.map((x) => x.textContent)).toEqual(['gpt-5', 'gpt-5-mini', 'claude-x'])
  // it opens on the one in use
  expect(picks[0].getAttribute('aria-current')).toBe('true')
  expect(document.activeElement).toBe(picks[0])
  await act(async () => picks[2].click())
  expect(model().getAttribute('aria-label')).toBe('模型：claude-x')
  expect(useStore.getState().world.chats.c1.model).toBe('claude-x')
  await act(async () => level().click())
  const levels = [...document.querySelectorAll<HTMLButtonElement>('.fx-handoff-menu [role="menuitem"]')]
  expect(levels.map((x) => x.textContent)).toEqual(['default', 'low', 'max'])
  await act(async () => levels[2].click())
  expect(level().getAttribute('aria-label')).toBe('思考等級：max')
  expect(useStore.getState().world.chats.c1.effort).toBe('max')
})

it('does not change what the chat runs on while a reply is being written', async () => {
  useStore.setState((s) => { s.world.chats.c1.replyAt = 1 })
  await open()
  await act(async () => row().click())
  expect(desk().querySelector<HTMLButtonElement>('.fx-room-bar button[aria-label^="模型"]')!.disabled).toBe(true)
  expect(desk().querySelector<HTMLButtonElement>('.fx-room-bar button[aria-label^="思考等級"]')!.disabled).toBe(true)
})

it('opens on a new chat by default, its box ready to write in', async () => {
  usePrefs.setState({ defaultDeskPage: DEFAULT_PREFS.defaultDeskPage })
  await open()
  expect(desk().querySelector('.fx-room-new')?.textContent).toBe('新對話')
  expect(document.activeElement?.tagName).toBe('TEXTAREA')
})

it('opens again on whatever it was left on: a chat, the list, or a new chat', async () => {
  usePrefs.setState({ defaultDeskPage: 'last' })
  const again = async () => {
    await act(async () => root!.unmount())
    box!.remove()
    await open()
  }
  // the first time, a new chat
  await open()
  expect(desk().querySelector('.fx-room-new')).not.toBeNull()
  // left on the list
  await act(async () => desk().querySelector<HTMLButtonElement>('.fx-room-back')!.click())
  await again()
  expect(inChat()).toBe(false)
  // left on a chat, even with another written in since
  await act(async () => row().click())
  useStore.setState((s) => { s.world.chats.c2.messages.push({ from: 'agent', at: 99, text: '新的回覆' }) })
  await again()
  expect(named()).toBe('換金鑰')
  // left on a new chat
  await act(async () => desk().querySelector<HTMLButtonElement>('.fx-tools button[aria-label="新對話"]')!.click())
  await again()
  expect(desk().querySelector('.fx-room-new')?.textContent).toBe('新對話')
  // a chat deleted since it was left on: the list
  await act(async () => desk().querySelector<HTMLButtonElement>('.fx-room-back')!.click())
  await act(async () => row().click())
  await act(async () => root!.unmount())
  box!.remove()
  useStore.setState((s) => { delete s.world.chats.c1 })
  await open()
  expect(inChat()).toBe(false)
})
