// 關閉前頁面: a company's file and the airport open again on the tab and the detail sheets they were put away with,
// those Esc or a click on the map put away just before the drawer closed included.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import './fusion.css'
import { seedWorld } from './core/data/seed'
import { teamReplicas } from './core/model'
import { useStore } from './core/store'
import { Drawer, putAwaySheets } from './Drawer'
import { Settings } from './Settings'
import { DEFAULT_PREFS, usePrefs } from './prefs'

let root: Root | null = null
let box: HTMLDivElement | null = null

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', async () => Response.json({}))
  useStore.getState().act((w) => { Object.assign(w, structuredClone(seedWorld('zh'))) })
  usePrefs.setState({ defaultTab: 'last', defaultAirportTab: 'last', autoTab: 'off' })
  for (const k of Object.keys(localStorage)) if (k.startsWith('team-work.left-on.')) localStorage.removeItem(k)
})

afterEach(async () => {
  await act(async () => root?.unmount())
  box?.remove()
  root = null
  box = null
  usePrefs.setState({ defaultTab: DEFAULT_PREFS.defaultTab, defaultAirportTab: DEFAULT_PREFS.defaultAirportTab, autoTab: DEFAULT_PREFS.autoTab })
  vi.unstubAllGlobals()
})

const world = () => useStore.getState().world
const teams = () => Object.values(world().teams).sort((a, b) => a.createdAt - b.createdAt)
const look = { style: 'tower', seed: 0 } as const

async function show(node: React.ReactNode) {
  if (!box) {
    box = document.createElement('div')
    box.className = 'fusion-stage'
    document.body.append(box)
    root = createRoot(box)
  }
  await act(async () => root!.render(node))
}

async function shut() {
  await act(async () => root!.unmount())
  box!.remove()
  root = null
  box = null
}

const selected = () => document.querySelector('[role="tab"][aria-selected="true"]')?.id
const tab = (id: string) => document.getElementById(id) as HTMLButtonElement

it("opens a company's file again on the tab and the employee's sheet it was left with, each company its own", async () => {
  const [a, b] = teams()
  const bo = teamReplicas(world(), a.id)[0]
  await show(<Drawer teamId={a.id} look={look} leaving={false} onGone={() => {}} />)
  // the first time, the chats
  expect(selected()).toBe('fx-tab-chats')
  await act(async () => tab('fx-tab-crew').click())
  const row = [...document.querySelectorAll<HTMLButtonElement>('#fx-panel button')].find((x) => x.textContent?.includes(bo.name))!
  await act(async () => row.click())
  expect(document.querySelectorAll('.fx-detail:not(.leaving)')).toHaveLength(1)
  // another company in the same file: its own first page, with no sheet
  await show(<Drawer teamId={b.id} look={look} leaving={false} onGone={() => {}} />)
  expect(selected()).toBe('fx-tab-chats')
  expect(document.querySelectorAll('.fx-detail:not(.leaving)')).toHaveLength(0)
  await shut()
  // put away and opened again: the first company as it was left
  await show(<Drawer teamId={a.id} look={look} leaving={false} onGone={() => {}} />)
  expect(selected()).toBe('fx-tab-crew')
  expect(document.querySelectorAll('.fx-detail:not(.leaving)')).toHaveLength(1)
  expect(document.querySelector('.fx-detail')!.textContent).toContain(bo.name)
})

it('opens a company on the tab picked in the settings when that is not 關閉前頁面', async () => {
  const [a] = teams()
  await show(<Drawer teamId={a.id} look={look} leaving={false} onGone={() => {}} />)
  await act(async () => tab('fx-tab-memory').click())
  await shut()
  usePrefs.setState({ defaultTab: 'crew' })
  await show(<Drawer teamId={a.id} look={look} leaving={false} onGone={() => {}} />)
  expect(selected()).toBe('fx-tab-crew')
})

it('opens the airport again on the tab and the provider sheet it was left with, and not one deleted since', async () => {
  const provider = Object.values(world().providers)[0]
  await show(<Settings leaving={false} onGone={() => {}} />)
  // the first time, the providers
  expect(selected()).toBe('fx-settings-tab-providers')
  const row = [...document.querySelectorAll<HTMLButtonElement>('#fx-settings-panel button')].find((x) => x.textContent?.includes(provider.name))!
  await act(async () => row.click())
  await act(async () => tab('fx-settings-tab-blueprints').click())
  await shut()
  await show(<Settings leaving={false} onGone={() => {}} />)
  expect(selected()).toBe('fx-settings-tab-blueprints')
  expect(document.querySelectorAll('.fx-detail:not(.leaving)')).toHaveLength(1)
  await shut()
  useStore.getState().act((w) => { delete w.providers[provider.id] })
  await show(<Settings leaving={false} onGone={() => {}} />)
  expect(selected()).toBe('fx-settings-tab-blueprints')
  expect(document.querySelectorAll('.fx-detail')).toHaveLength(0)
})

const esc = () => act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))
const sheetsOut = () => document.querySelectorAll('.fx-detail:not(.leaving)').length

async function withProviderSheet() {
  const provider = Object.values(world().providers)[0]
  await show(<Settings leaving={false} onGone={() => {}} />)
  const row = [...document.querySelectorAll<HTMLButtonElement>('#fx-settings-panel button')].find((x) => x.textContent?.includes(provider.name))!
  await act(async () => row.click())
  expect(sheetsOut()).toBe(1)
}

it('keeps the sheets Esc or a click on the map put away just before the drawer closed', async () => {
  await withProviderSheet()
  await esc()
  expect(sheetsOut()).toBe(0)
  await shut()
  await show(<Settings leaving={false} onGone={() => {}} />)
  expect(sheetsOut()).toBe(1)
  // the same with a click on the map
  let held = false
  await act(async () => { held = putAwaySheets() })
  expect(held).toBe(true)
  expect(sheetsOut()).toBe(0)
  await shut()
  await show(<Settings leaving={false} onGone={() => {}} />)
  expect(sheetsOut()).toBe(1)
})

it('keeps every sheet several presses of Esc put away, but none once something else was done before closing', async () => {
  const [a] = teams()
  const bo = teamReplicas(world(), a.id)[0]
  await show(<Drawer teamId={a.id} look={look} leaving={false} onGone={() => {}} />)
  await act(async () => tab('fx-tab-crew').click())
  await act(async () => [...document.querySelectorAll<HTMLButtonElement>('#fx-panel button')].find((x) => x.textContent?.includes(bo.name))!.click())
  // the employee's blueprint on top of them
  await act(async () => document.querySelector<HTMLButtonElement>('.fx-detail .fx-bp-link, .fx-detail button[aria-controls]')?.click())
  const before = sheetsOut()
  expect(before).toBeGreaterThan(0)
  for (let i = 0; i < before; i++) await esc()
  expect(sheetsOut()).toBe(0)
  await shut()
  await show(<Drawer teamId={a.id} look={look} leaving={false} onGone={() => {}} />)
  expect(selected()).toBe('fx-tab-crew')
  expect(sheetsOut()).toBe(before)
  // put away, then another tab: closed on that tab with nothing over it
  await esc()
  if (before > 1) for (let i = 1; i < before; i++) await esc()
  await act(async () => tab('fx-tab-memory').click())
  await shut()
  await show(<Drawer teamId={a.id} look={look} leaving={false} onGone={() => {}} />)
  expect(selected()).toBe('fx-tab-memory')
  expect(sheetsOut()).toBe(0)
})

it('does not keep a sheet put away by its own way back', async () => {
  await withProviderSheet()
  // the cover beside a wide sheet, or a sheet's own button, are not Esc or the map
  await act(async () => document.querySelector<HTMLButtonElement>('#fx-settings-tab-blueprints')!.click())
  await act(async () => document.querySelector<HTMLButtonElement>('#fx-settings-tab-providers')!.click())
  const row = [...document.querySelectorAll<HTMLButtonElement>('#fx-settings-panel button')].find((x) => x.getAttribute('aria-expanded') === 'true')!
  // opening it again from the list puts it away
  await act(async () => row.click())
  expect(sheetsOut()).toBe(0)
  await shut()
  await show(<Settings leaving={false} onGone={() => {}} />)
  expect(sheetsOut()).toBe(0)
})
