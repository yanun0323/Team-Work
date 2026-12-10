import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./core/mode', () => ({ MOCK: false }))
vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    cols = 80
    rows = 24
    loadAddon() {}
    open() {}
    onData() {}
    onBinary() {}
    onResize() {}
    attachCustomKeyEventHandler() {}
    write() {}
    dispose() {}
    focus() {}
    scrollToBottom() {}
  },
}))
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { fit() {} } }))
vi.mock('@xterm/xterm/css/xterm.css', () => ({}))

import { emptyWorld } from './core/backend'
import type { Ghost, World } from './core/domain/types'
import { openGhost, useFeeds } from './core/ghosts'
import { useIsland } from './core/island'
import { useStore } from './core/store'
import { closeGhost, usePeers } from './core/towers'
import { usePrefs } from './prefs'
import { showTerminal, terminalPath } from './terminalSessions'

/** The connections the terminals asked for, newest last. */
let sockets: FakeSocket[] = []
class FakeSocket {
  static OPEN = 1
  readyState = 1
  binaryType = ''
  closed = false
  onopen = null
  onmessage = null
  onclose = null
  constructor(readonly url: string) { sockets.push(this) }
  send() {}
  close() { this.closed = true }
}

const ghost: Ghost = { id: 'ghost-1', peerId: 'b', teamId: 'team-9', name: 'Acme', plot: { at: [20, -8], style: 'castle', seed: 3 }, createdAt: 5 }
const team = (id: string) => ({ id, name: id, createdAt: 1, plot: { at: [-8, -8], style: 'villa', seed: 1 } }) as never
const mine = (): World => ({ ...emptyWorld(), teams: { t1: team('t1') }, ghosts: { [ghost.id]: ghost } })
/** The friend's island: the ghost's company, and one with the same id as a company here. */
const there = (): World => ({ ...emptyWorld(), teams: { 'team-9': team('team-9'), t1: team('t1') } })

/** Shows a terminal and takes it off the page again, as leaving its company does; returns its connection. */
function look(teamId: string) {
  const before = sockets.length
  showTerminal(teamId, { append() {}, clientWidth: 0 } as never, { ended() {}, leave() {} })()
  if (sockets.length > before) return sockets[sockets.length - 1]
  return [...sockets].reverse().find((s) => !s.closed && s.url.startsWith(`ws://app${terminalPath(teamId)}?`))!
}

/** Goes to the friend's island, or back home, the way towers.ts does once the plane has flown. */
function travel(to: 'b' | null) {
  useStore.getState().leaveIsland()
  useIsland.setState({ island: to ? { id: to, name: 'Studio' } : null })
  useStore.setState({ world: to ? there() : mine(), arriving: false })
}

beforeEach(() => {
  sockets = []
  vi.stubGlobal('WebSocket', FakeSocket)
  vi.stubGlobal('location', { protocol: 'http:', host: 'app' })
  vi.stubGlobal('document', { createElement: () => ({ className: '', remove() {} }) })
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  usePrefs.setState({ keepTerminals: true, terminalCommand: '' })
  usePeers.setState({ peers: [{ id: 'b', name: 'Studio', status: 'online', allowInbound: false, pairedAt: 1, access: 'view', granted: 'operate' }] })
  useFeeds.setState({ b: { world: there(), open: true } }, true)
  useIsland.setState({ island: null, notice: '' })
  useStore.setState({ world: mine(), home: null, loaded: true, arriving: false })
})
afterEach(() => {
  closeGhost()
  useIsland.setState({ island: null, notice: '' })
  // ends every shell left from the test
  usePrefs.setState({ keepTerminals: false })
  vi.unstubAllGlobals()
})

it("asks for a company's shell in its folder, and the airport's at home", () => {
  expect(terminalPath('t1')).toBe('/api/v1/teams/t1/terminal')
  expect(terminalPath('')).toBe('/api/v1/airport/terminal')
})

describe('with 保留終端機 on', () => {
  it("keeps this computer's shells while a ghost company is open, and ends a company's once it closes", () => {
    const company = look('t1')
    const airport = look('')
    openGhost(ghost)
    expect([company.closed, airport.closed]).toEqual([false, false])
    // while it is open, this island's own world is set aside but still heard
    useStore.setState((s) => { s.home!.teams = {} })
    expect([company.closed, airport.closed]).toEqual([true, false])
    closeGhost()
    expect(look('')).toBe(airport)
    expect(sockets).toHaveLength(2)
  })

  it("keeps a ghost company's shell after closing it, until it is taken off this island", () => {
    openGhost(ghost)
    const shell = look('team-9')
    expect(shell.url).toBe('ws://app/api/v1/remote/b/teams/team-9/terminal?cols=80&rows=24')
    closeGhost()
    expect(shell.closed).toBe(false)
    openGhost(ghost)
    expect(look('team-9')).toBe(shell)
    closeGhost()
    useStore.setState((s) => { s.world.ghosts = {} })
    expect(shell.closed).toBe(true)
  })

  it("ends a ghost company's shell once its company is closed on its computer", () => {
    openGhost(ghost)
    const shell = look('team-9')
    closeGhost()
    useFeeds.setState({ b: { world: { ...there(), teams: {} }, open: true } })
    expect(shell.closed).toBe(true)
  })

  it("ends what was opened visiting another island on leaving it, and keeps this computer's apart", () => {
    const company = look('t1')
    const airport = look('')
    travel('b')
    expect([company.closed, airport.closed]).toEqual([false, false])
    // the same ids there are that computer's own shells
    const theirCompany = look('t1')
    const theirAirport = look('')
    expect(theirCompany.url).toBe('ws://app/api/v1/remote/b/teams/t1/terminal?cols=80&rows=24')
    expect(theirAirport.url).toBe('ws://app/api/v1/remote/b/airport/terminal?cols=80&rows=24')
    expect(look('')).toBe(theirAirport)
    travel(null)
    expect([theirCompany.closed, theirAirport.closed]).toEqual([true, true])
    expect([company.closed, airport.closed]).toEqual([false, false])
    expect(look('t1')).toBe(company)
    expect(sockets.filter((s) => s.url.includes('/remote/b/'))).toHaveLength(2)
  })
})
