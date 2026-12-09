import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { seedWorld } from './core/data/seed'
import * as sim from './core/domain/sim'
import { STAFFING_ID, worksIn, type World } from './core/domain/types'
import { crewOf, strands, teamReplicas } from './core/model'
import { copyReplica } from './core/ops'
import { useStore } from './core/store'
import { Detail, type Item } from './DrawerDetail'
import { AIRPORT, CELL, PLOT_CELLS, RUNWAY_CELLS, RUNWAY_LINE, STAFFING, STAFFING_LOT, canPlace, layoutTown, placeProblem, shownSpots } from './layout'
import { CopyForm, copyLevel, packLine } from './StaffingSheets'
import type { CopyPreview } from './core/ops'

const world = (): World => structuredClone(seedWorld('zh'))
const teamOf = (w: World) => Object.values(w.teams).sort((a, b) => a.createdAt - b.createdAt)[0]
const shared = (w: World, name = 'Hal') => sim.hire(w, STAFFING_ID, Object.values(w.blueprints).find((b) => !b.owner)!.id, name, undefined, { model: 'fake', effort: 'default' })

describe('the staffing agency in the simulator', () => {
  it('is picked by every company, after its own', () => {
    const w = world()
    const [a, b] = Object.values(w.teams)
    const hal = shared(w)
    expect(worksIn(hal, a.id) && worksIn(hal, b.id)).toBe(true)
    expect(worksIn(hal, STAFFING_ID)).toBe(false)
    expect(crewOf(w, a.id).map((r) => r.id)).toContain(hal.id)
    expect(crewOf(w, b.id).map((r) => r.id)).toContain(hal.id)
    // a company's own come first; the agency's own list is only theirs
    expect(crewOf(w, a.id)[0].teamId).toBe(a.id)
    expect(crewOf(w, STAFFING_ID).map((r) => r.id)).toEqual([hal.id])
  })

  it('moves someone into the agency as the same employee, with their memory and chats, once', () => {
    const w = world()
    const team = teamOf(w)
    const [bo] = teamReplicas(w, team.id)
    bo.memory = [{ id: 'm', text: 'x', source: 'user', at: 0 }]
    const memory = structuredClone(bo.memory)
    const company = structuredClone(team.memory)
    const chat = sim.createChat(w, { teamId: team.id, replicaId: bo.id, text: 'hi' })
    const moved = sim.moveReplica(w, bo.id, STAFFING_ID)
    expect(moved.id).toBe(bo.id)
    expect(w.replicas[bo.id]).toMatchObject({ teamId: STAFFING_ID, memory })
    expect(w.chats[chat.id].replicaId).toBe(bo.id)
    expect(w.teams[team.id].memory).toEqual(company)
    expect(() => sim.moveReplica(w, bo.id, STAFFING_ID)).toThrow()
    expect(Object.values(w.replicas).filter((r) => r.name === bo.name)).toHaveLength(1)
  })

  it('copies someone with their memory, leaving theirs as it was', () => {
    const w = world()
    const team = teamOf(w)
    const [bo] = teamReplicas(w, team.id)
    bo.memory = [{ id: 'm', text: 'x', source: 'user', at: 0 }]
    const copy = sim.hire(w, team.id, bo.blueprintId, 'Bo-1', undefined, {}, undefined, bo.id)
    expect(copy.memory).toEqual(bo.memory)
    copy.memory.pop()
    expect(bo.memory).toHaveLength(1)
  })

  it('keeps their own memory moving from the agency into a company, too', () => {
    const w = world()
    const team = teamOf(w)
    const hal = shared(w)
    sim.remember(w, hal.id, '先寫結論', 'chat', true)
    const moved = sim.moveReplica(w, hal.id, team.id)
    expect(w.replicas[moved.id].memory.map((m) => m.text)).toEqual(['先寫結論'])
  })

  it('keeps a company one employee able to work there, its own or the agency\'s, and lets the agency go empty', () => {
    const w = world()
    const [team, other] = Object.values(w.teams).sort((a, b) => a.createdAt - b.createdAt)
    const own = teamReplicas(w, team.id)
    for (const r of own.slice(1)) sim.fire(w, r.id)
    expect(strands(w, own[0].id)).toBe(true)
    const before = JSON.stringify(w)
    expect(() => sim.fire(w, own[0].id)).toThrow()
    expect(JSON.stringify(w)).toBe(before)
    // with someone at the agency, the company's last own may go
    const hal = shared(w)
    expect(strands(w, own[0].id)).toBe(false)
    sim.fire(w, own[0].id)
    expect(teamReplicas(w, team.id)).toEqual([])
    // then the agency's only one stays, and does not move to another company
    expect(strands(w, hal.id)).toBe(true)
    const after = JSON.stringify(w)
    expect(() => sim.fire(w, hal.id)).toThrow()
    expect(() => sim.moveReplica(w, hal.id, other.id)).toThrow()
    expect(JSON.stringify(w)).toBe(after)
    // with another at the agency, they may go
    shared(w, 'Ivy')
    sim.fire(w, hal.id)
    expect(w.replicas[hal.id]).toBeUndefined()
  })

  it('lets the agency go empty while every company has its own', () => {
    const w = world()
    const hal = shared(w)
    expect(strands(w, hal.id)).toBe(false)
    sim.fire(w, hal.id)
    expect(teamReplicas(w, STAFFING_ID)).toEqual([])
  })

})

const sheet = (item: Item, teamId: string) => {
  Object.assign(useStore.getInitialState(), useStore.getState())
  const noop = () => {}
  return renderToStaticMarkup(<Detail item={item} teamId={teamId} depth={0} covered={false} leaving={false}
    onGone={noop} onBack={noop} onDone={noop} onClear={noop} onPush={noop} onOpen={noop} />)
}

describe('the sheets', () => {
  it('moves a company employee into the agency as they are', () => {
    const w = useStore.getState().world
    const team = teamOf(w)
    const r = teamReplicas(w, team.id)[0]
    const html = sheet({ kind: 'move', id: r.id }, team.id)
    expect(html).not.toContain('移動後是新的員工')
    expect(html).not.toContain('交接給')
    expect(html).toMatch(/<button type="submit" class="fx-save">移動<\/button>/)
  })

  it('lets an agency employee go at once, and offers the move to a company', () => {
    useStore.setState((s) => { shared(s.world, 'Quinn') })
    const w = useStore.getState().world
    const hal = Object.values(w.replicas).find((r) => r.name === 'Quinn')!
    try {
      const fire = sheet({ kind: 'fire', id: hal.id }, STAFFING_ID)
      expect(fire).not.toContain('交接給')
      expect(fire).toMatch(/<button type="submit" class="fx-save">解僱<\/button>/)
      const detail = sheet({ kind: 'crew', id: hal.id }, STAFFING_ID)
      expect(detail).toContain('aria-label="移到公司"')
      const move = sheet({ kind: 'move', id: hal.id }, STAFFING_ID)
      expect(move).toContain('移到')
      expect(move).toContain('移動後是新的員工：保留個人記憶，但不會帶走以前的對話；公司記憶留在原公司')
      expect(move).toMatch(/<button type="submit" class="fx-save">移動<\/button>/)
    } finally {
      useStore.setState((s) => { delete s.world.replicas[hal.id] })
    }
  })
})

const preview = (p: Partial<CopyPreview> = {}): CopyPreview => ({
  name: 'Bo', look: { skin: '', hair: '', shirt: '', pants: '', extra: 'none' }, model: 'claude-x', effort: 'high',
  blueprint: { name: 'Dev', prompt: '', tools: [] }, models: ['gpt-y'], thinking: { 'gpt-y': ['default', 'low'] },
  packs: [
    { kind: 'git', repo: 'https://github.com/a/skills', skills: ['tdd'] },
    { kind: 'local', path: '/Users/b/.agents/skills', skills: ['lint'] },
    { kind: 'missing', skills: null },
  ],
  modelOk: false, effortOk: false, presetOk: false, ...p,
})

describe('copying from another island', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('starts on skill sources only, and has the model picked rather than put in its place', () => {
    const html = renderToStaticMarkup(<CopyForm preview={preview()} send={() => new Promise(() => {})} />)
    expect(html).toMatch(/<input type="radio"[^>]*checked=""[^>]*\/><span>只複製技能來源設定<\/span>/)
    expect(html).toContain('這座島沒有 claude-x，請選擇要用的模型')
    expect(html).toContain('選擇模型')
    expect(html).toMatch(/<button type="submit" class="fx-save" disabled="">複製<\/button>/)
    // a folder there is to pick again, and what the other computer could not read is not offered as working
    expect(html).toContain('對方電腦上的資料夾，複製後要重新指定')
    expect(html).toContain('對方也讀不到，不會複製')
  })

  it('keeps their model when this island has it', () => {
    const html = renderToStaticMarkup(<CopyForm preview={preview({ models: ['claude-x'], thinking: { 'claude-x': ['default', 'high'] }, modelOk: true, effortOk: true })} send={() => new Promise(() => {})} />)
    expect(html).not.toContain('請選擇要用的模型')
    expect(html).toMatch(/<button type="submit" class="fx-save">複製<\/button>/)
  })

  it('has a thinking level their model does not take picked, not put in its place', () => {
    const html = renderToStaticMarkup(<CopyForm preview={preview({ models: ['claude-x'], thinking: { 'claude-x': ['default', 'low'] }, modelOk: true, effortOk: false })} send={() => new Promise(() => {})} />)
    expect(html).toContain('claude-x 沒有思考等級 high，請重新選擇')
    expect(html).toContain('選擇思考等級')
    expect(html).toMatch(/<button type="submit" class="fx-save" disabled="">複製<\/button>/)
  })

  it('keeps a level only while the model picked takes it', () => {
    const p = preview({ models: ['claude-x', 'gpt-y'], thinking: { 'claude-x': ['default', 'high'], 'gpt-y': ['default', 'low'] }, modelOk: true, effortOk: true })
    expect(copyLevel(p, 'claude-x', 'high')).toBe('high')
    // another model without it: picked again, never turned into default
    expect(copyLevel(p, 'gpt-y', 'high')).toBe('')
    expect(copyLevel(p, 'gpt-y', 'low')).toBe('low')
    expect(copyLevel(p, 'claude-x', 'low')).toBe('')
    expect(copyLevel(p, '', 'high')).toBe('')
  })

  it('says what each source becomes in either mode', () => {
    const [git, local, missing] = preview().packs
    expect(packLine(git, 'source')).toMatchObject({ state: 'ok', note: '在這台重新取得：tdd' })
    expect(packLine(local, 'source').state).toBe('missing')
    expect(packLine(local, 'files')).toMatchObject({ state: 'ok', note: '複製檔案：lint' })
    expect(packLine(missing, 'files').state).toBe('missing')
  })

  it("goes to this computer's backend with the action's own key, the same on a retry", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ replica: { id: 'rep-9', name: 'Bo' }, missing: [] }), { status: 201 }))
    vi.stubGlobal('fetch', f)
    await copyReplica('peer 1', 'rep-1', { skills: 'source', model: 'm', effort: 'default' }, 'key-1')
    await copyReplica('peer 1', 'rep-1', { skills: 'source', model: 'm', effort: 'default' }, 'key-1')
    const calls = f.mock.calls as unknown as Array<[string, RequestInit]>
    expect(calls.map((c) => c[0])).toEqual(['/api/v1/towers/peers/peer%201/employees/rep-1/copy', '/api/v1/towers/peers/peer%201/employees/rep-1/copy'])
    expect(calls.map((c) => (c[1].headers as Record<string, string>)['Idempotency-Key'])).toEqual(['key-1', 'key-1'])
  })
})

describe('where the staffing agency stands', () => {
  it('has its own ground past the airport east end, clear of the runway line, that no company can take', () => {
    expect(STAFFING_LOT.x).toBeGreaterThanOrEqual(AIRPORT.x + AIRPORT.w)
    expect(STAFFING_LOT.z).toBeGreaterThanOrEqual(AIRPORT.z)
    expect(STAFFING_LOT.z + STAFFING_LOT.d).toBeLessThanOrEqual(AIRPORT.z + AIRPORT.d)
    // the runway's line, with the approach kept clear of trees either side of it (layout.ts APPROACH_CELLS)
    expect(STAFFING_LOT.z + STAFFING_LOT.d).toBeLessThanOrEqual(AIRPORT.z + RUNWAY_LINE - RUNWAY_CELLS / 2 - 3)
    expect(STAFFING.w).toBeLessThanOrEqual(STAFFING_LOT.w * CELL)
    expect(STAFFING.d).toBeLessThanOrEqual(STAFFING_LOT.d * CELL)
    const town = layoutTown([])
    expect(town.staffing).toEqual({ ...STAFFING_LOT, x: STAFFING_LOT.x + town.cols / 2, z: STAFFING_LOT.z + town.rows / 2 })
    for (let z = town.staffing.z; z < town.staffing.z + town.staffing.d; z++) for (let x = town.staffing.x; x < town.staffing.x + town.staffing.w; x++) {
      expect(town.ground[z * town.cols + x]).toBe('pave')
    }
    const on: [number, number] = [STAFFING_LOT.x - 4, STAFFING_LOT.z - 2]
    expect(canPlace(town, on)).toBe(false)
    expect(placeProblem(town, on)).toBe('taken')
  })

  it('shows a company saved on its ground at the nearest free spot, and leaves the others where they are', () => {
    const plot = (at: [number, number]) => ({ x: at[0], z: at[1], w: PLOT_CELLS, d: PLOT_CELLS })
    const apart = (a: { x: number; z: number; w: number; d: number }, b: typeof a, gap: number) =>
      a.x >= b.x + b.w + gap || b.x >= a.x + a.w + gap || a.z >= b.z + b.d + gap || b.z >= a.z + a.d + gap
    const saved: [number, number] = [STAFFING_LOT.x - 3, STAFFING_LOT.z - 3]
    const elsewhere: [number, number] = [40, 20]
    const town = layoutTown([
      { id: 'on', name: 'On', members: 1, at: saved },
      { id: 'off', name: 'Off', members: 1, at: elsewhere },
    ])
    const [on, off] = town.lots
    expect(off.at).toEqual(elsewhere)
    expect(on.at).not.toEqual(saved)
    for (const r of [STAFFING_LOT, AIRPORT, plot(off.at)]) expect(apart(plot(on.at), r, 2)).toBe(true)
    // the nearest: no spot closer to the saved one is clear
    const d = (on.at[0] - saved[0]) ** 2 + (on.at[1] - saved[1]) ** 2
    for (let dz = -8; dz <= 8; dz++) for (let dx = -8; dx <= 8; dx++) {
      if (dx * dx + dz * dz >= d) continue
      const p = plot([saved[0] + dx, saved[1] + dz])
      expect([STAFFING_LOT, AIRPORT, plot(off.at)].every((r) => apart(p, r, 2)), `${dx},${dz}`).toBe(false)
    }
    // the same saved spots always show the same way
    expect(shownSpots([saved, elsewhere])).toEqual([on.at, elsewhere])
  })
})
