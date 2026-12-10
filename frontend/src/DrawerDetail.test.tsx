import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { copyName, DeleteTool, Detail, itemKey, type Item } from './DrawerDetail'
import { TABS, TabBody } from './DrawerTabs'
import { blueprintChoices } from './Pickers'
import { useStore } from './core/store'
import { STAFFING_ID, type ModelProvider } from './core/domain/types'
import * as sim from './core/domain/sim'
import { AIRPORT_BLUEPRINT } from './core/data/presets'

it('picks no blueprint for an employee whose blueprint is gone, so saving waits for one', () => {
  const w = useStore.getState().world
  const r = Object.values(w.replicas)[0]
  const was = r.blueprintId
  const sheet = () => {
    Object.assign(useStore.getInitialState(), useStore.getState())
    const noop = () => {}
    return renderToStaticMarkup(<Detail item={{ kind: 'crewEdit', id: r.id }} teamId={r.teamId} depth={0} covered={false} leaving={false}
      onGone={noop} onBack={noop} onDone={noop} onClear={noop} onPush={noop} />)
  }
  const saveOff = (html: string) => /<button type="submit" class="fx-save" disabled=""/.test(html)
  try {
    expect(saveOff(sheet())).toBe(false)
    r.blueprintId = 'preset-assistant'
    expect(saveOff(sheet())).toBe(true)
  } finally {
    r.blueprintId = was
  }
})

it('shows how many tokens a provider\'s models can read: its own, the one set, or the 128K guess', () => {
  const w = useStore.getState().world
  const sheet = (p: ModelProvider) => {
    w.providers[p.id] = p
    // the server render reads the store's initial state
    Object.assign(useStore.getInitialState(), useStore.getState())
    const noop = () => {}
    return renderToStaticMarkup(<Detail item={{ kind: 'provider', id: p.id }} teamId="" depth={0} covered={false} leaving={false}
      onGone={noop} onBack={noop} onDone={noop} onClear={noop} onPush={noop} />)
  }
  const base = { name: 'P', baseUrl: '', auth: { kind: 'apiKey' as const, keyHint: 'x' }, models: [] }
  try {
    expect(sheet({ ...base, id: 'w1', kind: 'anthropic' })).toContain('Context window</h3><p class="fx-d-text"><code>1,000,000</code>')
    expect(sheet({ ...base, id: 'w2', kind: 'google', contextWindow: 200_000 })).toContain('<code>200,000</code>')
    expect(sheet({ ...base, id: 'w3', kind: 'compatible' })).toContain('<code>128,000</code>')
  } finally {
    for (const id of ['w1', 'w2', 'w3']) delete w.providers[id]
  }
})

it('offers to read a provider\'s models again only when it can answer', () => {
  const w = useStore.getState().world
  const sheet = (p: ModelProvider) => {
    w.providers[p.id] = p
    Object.assign(useStore.getInitialState(), useStore.getState())
    const noop = () => {}
    return renderToStaticMarkup(<Detail item={{ kind: 'provider', id: p.id }} teamId="" depth={0} covered={false} leaving={false}
      onGone={noop} onBack={noop} onDone={noop} onClear={noop} onPush={noop} />)
  }
  const base = { name: 'P', kind: 'anthropic' as const, baseUrl: '', models: [] }
  try {
    expect(sheet({ ...base, id: 'r1', auth: { kind: 'apiKey', keyHint: 'x' } })).toContain('aria-label="重新讀取模型"')
    expect(sheet({ ...base, id: 'r2', auth: { kind: 'subscription', signedIn: true } })).toContain('aria-label="重新讀取模型"')
    expect(sheet({ ...base, id: 'r3', auth: { kind: 'subscription' } })).not.toContain('重新讀取模型')
  } finally {
    for (const id of ['r1', 'r2', 'r3']) delete w.providers[id]
  }
})

it('lists a provider\'s users under the model each runs on, with a way to move them all off it', () => {
  const w = useStore.getState().world
  const [a, b] = Object.values(w.replicas)
  const was = [a.model, b.model]
  w.providers.g1 = { id: 'g1', name: 'G', kind: 'openai', baseUrl: '', auth: { kind: 'apiKey', keyHint: 'x' }, models: ['m-one', 'm-two', 'm-free'] }
  Object.assign(a, { model: 'm-two' })
  Object.assign(b, { model: 'm-one' })
  Object.assign(useStore.getInitialState(), useStore.getState())
  const noop = () => {}
  const sheet = (item: Item) => renderToStaticMarkup(<Detail item={item} teamId="" depth={0} covered={false} leaving={false}
    onGone={noop} onBack={noop} onDone={noop} onClear={noop} onPush={noop} />)
  try {
    const html = sheet({ kind: 'provider', id: 'g1' })
    // in the provider's order, and only models someone runs on
    expect(html.indexOf('<code>m-one</code>')).toBeLessThan(html.indexOf('<code>m-two</code>'))
    expect(html).not.toContain('<code>m-free</code>')
    expect(html.match(/換模型/g)).toHaveLength(2)
    const swap = sheet({ kind: 'swapModel', id: 'm-one' })
    expect(swap).toContain('替換 m-one')
    expect(swap).toContain('替換 1 人')
  } finally {
    delete w.providers.g1
    Object.assign(a, { model: was[0] })
    Object.assign(b, { model: was[1] })
  }
})

it('keeps a delete that cannot be done now reachable, saying why to the keyboard and a screen reader too', () => {
  const html = renderToStaticMarkup(<DeleteTool what="來源" disabled why="還有 2 個藍圖或員工使用這個來源，無法刪除" onConfirm={() => {}} />)
  expect(html).not.toContain('disabled=""')
  expect(html).toContain('aria-disabled="true"')
  const id = html.match(/aria-describedby="([^"]+)"/)![1]
  expect(html).toContain(`<span id="${id}" class="fx-tool-why">還有 2 個藍圖或員工使用這個來源，無法刪除</span>`)
  // one that can delete is a plain bin, asking first
  expect(renderToStaticMarkup(<DeleteTool what="來源" onConfirm={() => {}} />)).not.toContain('aria-disabled')
})

it('deletes a blueprint in use by moving everyone on it, in every company, to another one picked first', () => {
  const w = useStore.getState().world
  const base = Object.values(w.replicas)[0]
  const bp = w.blueprints[base.blueprintId] ?? Object.values(w.blueprints).find((b) => !b.owner)!
  const team = w.teams[base.teamId]
  w.blueprints['bp-old'] = { ...bp, id: 'bp-old', name: 'Old', owner: undefined }
  w.blueprints['bp-spare'] = { ...bp, id: 'bp-spare', name: 'Spare', owner: undefined }
  w.teams['team-far'] = { ...team, id: 'team-far', name: 'Far Co' }
  w.replicas['rep-here'] = { ...base, id: 'rep-here', name: 'Here', blueprintId: 'bp-old' }
  w.replicas['rep-far'] = { ...base, id: 'rep-far', teamId: 'team-far', name: 'Faraway', blueprintId: 'bp-old' }
  const noop = () => {}
  const sheet = (item: Item) => {
    Object.assign(useStore.getInitialState(), useStore.getState())
    return renderToStaticMarkup(<Detail item={item} teamId={team.id} depth={0} covered={false} leaving={false}
      onGone={noop} onBack={noop} onDone={noop} onClear={noop} onPush={noop} />)
  }
  try {
    // in use: a bin that opens the sheet, not one that cannot be pressed
    const detail = sheet({ kind: 'blueprint', id: 'bp-old' })
    expect(detail).toContain('aria-expanded="false" aria-label="刪除"')
    expect(detail).not.toContain('aria-disabled')
    // no one on it: the bin that asks first, as before
    const spare = sheet({ kind: 'blueprint', id: 'bp-spare' })
    expect(spare).toContain('aria-label="刪除"')
    expect(spare).not.toContain('aria-expanded="false" aria-label="刪除"')
    // built-in: no bin at all
    expect(sheet({ kind: 'blueprint', id: AIRPORT_BLUEPRINT })).not.toContain('aria-label="刪除"')

    const form = sheet({ kind: 'blueprintDelete', id: 'bp-old' })
    expect(form).toContain('刪除 Old')
    expect(form).toContain('<b>Here</b></li>')
    expect(form).toContain('<b>Faraway</b><span>Far Co</span>')
    expect(form).toContain('<button type="submit" class="fx-save" disabled="">轉移並刪除</button>')
    // gone meanwhile: says so
    expect(sheet({ kind: 'blueprintDelete', id: 'bp-none' })).not.toContain('轉移並刪除')

    const choices = blueprintChoices(w, ['bp-spare'], '', 'bp-old')
    expect(choices).not.toContain('bp-old')
    expect(choices).not.toContain('bp-spare')
    expect(choices).not.toContain(AIRPORT_BLUEPRINT)
    expect(choices.length).toBeGreaterThan(0)
  } finally {
    for (const id of ['rep-here', 'rep-far']) delete w.replicas[id]
    for (const id of ['bp-old', 'bp-spare']) delete w.blueprints[id]
    delete w.teams['team-far']
  }
})

it('copies an employee into a new hire sheet filled in from them, where they work', () => {
  const w = useStore.getState().world
  const r = Object.values(w.replicas).find((x) => x.teamId in w.teams && x.model !== 'claude-sonnet-5')!
  Object.assign(useStore.getInitialState(), useStore.getState())
  const noop = () => {}
  const sheet = (item: Item, teamId: string) => renderToStaticMarkup(<Detail item={item} teamId={teamId} depth={0} covered={false} leaving={false}
    onGone={noop} onBack={noop} onDone={noop} onClear={noop} onPush={noop} />)
  expect(sheet({ kind: 'crew', id: r.id }, r.teamId)).toContain('aria-label="複製"')
  // opened from another company's sheet stack, it still hires into theirs
  const html = sheet({ kind: 'newCrew', copyOf: r.id }, 'elsewhere')
  expect(html).toContain(`複製 ${r.name}`)
  expect(html).toContain(`value="${r.name}-1"`)
  expect(html).toContain(r.model)
  expect(html).toContain('>新增</button>')
  expect(sheet({ kind: 'newCrew', copyOf: 'gone' }, r.teamId)).not.toContain('>新增</button>')
})

it('shows what an employee works by in a dashed box, the blueprint as a button that opens it, and no recent work', () => {
  const w = useStore.getState().world
  const r = Object.values(w.replicas).find((x) => x.teamId in w.teams && w.blueprints[x.blueprintId] && !w.blueprints[x.blueprintId].owner)!
  const bp = w.blueprints[r.blueprintId]
  const pushed: Item[] = []
  const noop = () => {}
  const sheet = (above?: Item) => renderToStaticMarkup(<Detail item={{ kind: 'crew', id: r.id }} teamId={r.teamId} depth={0} covered={false} leaving={false}
    above={above} onGone={noop} onBack={noop} onDone={noop} onClear={noop} onPush={(x) => pushed.push(x)} />)
  const html = sheet()
  expect(html).not.toContain('最近的工作')
  expect(html).toContain('員工藍圖')
  expect(html).toMatch(new RegExp(`<button type="button" class="fx-row fx-hit" aria-expanded="false">.*<b>${bp.name}</b>`))
  expect(html).toContain('class="fx-bp-facts"')
  expect(sheet({ kind: 'blueprint', id: bp.id })).toContain('aria-expanded="true"')

  // their own settings: in the same dashed box, with no blueprint to open
  const own = { ...bp, id: 'bp-own', name: 'Own', owner: r.id }
  // rendered on the server, the store is read from its initial state
  const set = (world: typeof w) => {
    useStore.setState({ world })
    Object.assign(useStore.getInitialState(), useStore.getState())
  }
  set({ ...w, blueprints: { ...w.blueprints, [own.id]: own }, replicas: { ...w.replicas, [r.id]: { ...r, blueprintId: own.id } } })
  try {
    const mine = sheet()
    expect(mine).toContain('class="fx-bp-facts"')
    expect(mine).not.toContain('員工藍圖')
  } finally {
    set(w)
  }
})

it('names a copy with the first free number', () => {
  const w = structuredClone(useStore.getState().world)
  const r = Object.values(w.replicas)[0]
  expect(copyName(w, r.name)).toBe(`${r.name}-1`)
  w.replicas.x = { ...r, id: 'x', name: `${r.name}-1` }
  expect(copyName(w, r.name)).toBe(`${r.name}-2`)
})

it('lists the staffing agency\'s employees on a company\'s 員工 tab too, faded, and none faded on the agency\'s own', () => {
  const w = useStore.getState().world
  const team = Object.values(w.teams)[0]
  const own = Object.values(w.replicas).find((r) => r.teamId === team.id)!
  const hal = sim.hire(w, STAFFING_ID, own.blueprintId, 'Hal', undefined, { model: 'fake', effort: 'default' })
  const tab = (teamId: string) => {
    Object.assign(useStore.getInitialState(), useStore.getState())
    return renderToStaticMarkup(<TabBody tab="crew" teamId={teamId} open={null} onOpen={() => {}} />)
  }
  const row = (html: string, name: string) => html.match(new RegExp(`<button class="([^"]*)"[^>]*>(?:(?!</button>).)*<b>${name}</b>`))?.[1]
  try {
    const company = tab(team.id)
    expect(row(company, 'Hal')).toContain('fx-row-faded')
    expect(row(company, own.name)).not.toContain('fx-row-faded')
    expect(row(tab(STAFFING_ID), 'Hal')).not.toContain('fx-row-faded')
  } finally {
    delete w.replicas[hal.id]
  }
})

it('offers a new chat with an employee on their sheet in a company they work in, the agency\'s too, and only there', () => {
  const w = useStore.getState().world
  const team = Object.values(w.teams)[0]
  const own = Object.values(w.replicas).find((r) => r.teamId === team.id)!
  const hal = sim.hire(w, STAFFING_ID, own.blueprintId, 'Hal', undefined, { model: 'fake', effort: 'default' })
  const sheet = (id: string, teamId: string) => {
    Object.assign(useStore.getInitialState(), useStore.getState())
    const noop = () => {}
    return renderToStaticMarkup(<Detail item={{ kind: 'crew', id }} teamId={teamId} depth={0} covered={false} leaving={false}
      onGone={noop} onBack={noop} onDone={noop} onClear={noop} onPush={noop} />)
  }
  const chat = 'aria-label="新對話"'
  try {
    expect(sheet(own.id, team.id)).toContain(chat)
    expect(sheet(hal.id, team.id)).toContain(chat)
    // the agency's own panel and the settings have no chats
    expect(sheet(hal.id, STAFFING_ID)).not.toContain(chat)
    expect(sheet(own.id, '')).not.toContain(chat)
    // a sheet keyed by who it is with, apart from the plain new chat
    expect(itemKey({ kind: 'newChat', with: hal.id })).toBe(`newChat:${hal.id}`)
    expect(itemKey({ kind: 'newChat' })).toBe('newChat')
  } finally {
    delete w.replicas[hal.id]
  }
})

it('puts 記憶庫 in its own company tab and keeps company memory out of 設定', () => {
  const w = useStore.getState().world
  const team = Object.values(w.teams)[0]
  expect(TABS.map((t) => t.id)).toContain('memory')
  const settingsHtml = renderToStaticMarkup(<TabBody tab="settings" teamId={team.id} open={null} onOpen={() => {}} />)
  expect(settingsHtml).not.toContain('新增公司記憶')
  expect(settingsHtml).not.toContain('＋ 新記憶')
})
