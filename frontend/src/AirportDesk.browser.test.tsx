// The airport staff's drawer: a chat picked from the list opens in the drawer in its place, and Esc or the way back
// returns to the list before the drawer itself goes.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import './fusion.css'
import { DeskDrawer } from './AirportDesk'
import { putAwaySheets } from './Drawer'
import { emptyWorld } from './core/backend'
import { AIRPORT_STAFF_LOOK } from './core/domain/sim'
import { useStore } from './core/store'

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
})

afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  box?.remove()
  box = null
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

it('goes back to the list on Esc or a click on the map, before the drawer closes', async () => {
  await open()
  await act(async () => row().click())
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))
  expect(inChat()).toBe(false)
  await act(async () => row().click())
  let held = false
  await act(async () => { held = putAwaySheets() })
  expect(held).toBe(true)
  expect(inChat()).toBe(false)
  // back on the list, nothing holds the click: the drawer closes
  expect(putAwaySheets()).toBe(false)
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
