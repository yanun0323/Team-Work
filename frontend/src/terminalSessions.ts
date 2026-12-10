// The shells of the company terminals, and the airport's (teamId ''). A session belongs here rather than to the screen, so that with 保留終端機
// on it runs while nothing shows it, and goes on where it was when its company opens again. Closing the app
// closes the connections, which ends the shells. This computer's shells and those of the ghost companies here are
// kept that way; one opened while visiting another island ends on leaving it, as nothing here leads back to it.

import { FitAddon } from '@xterm/addon-fit'
import { Terminal as XTerm } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { MOCK } from './core/mode'
import { useStore } from './core/store'
import { useFeeds } from './core/ghosts'
import { apiBase, islandScope, remoteIsland, socketUrl, useIsland } from './core/island'
import type { World } from './core/domain/types'
import { mockShell, type ShellSocket } from './mockShell'
import { usePrefs } from './prefs'
import { terminalKey } from './terminalKeys'

/**
 * Whose shell it is: this computer's (`home`), a ghost company's on this island (`ghost`), or one opened while
 * visiting another island, or that island's airport while one of its ghost companies is open (`visit`).
 */
type Kind = 'home' | 'ghost' | 'visit'

interface Session {
  /** The computer it runs on: '' for this one, else the paired computer's id. */
  peer: string
  teamId: string
  kind: Kind
  term: XTerm
  socket: ShellSocket
  /** What xterm draws into; moved in and out of the page whole. */
  el: HTMLDivElement
  fit: FitAddon
  shown: boolean
  ended: boolean
  onEnded: (ended: boolean) => void
  onLeave: () => void
}

/** By `islandScope(teamId)`: company ids, and the airport's '', are only unique on their own computer. */
const sessions = new Map<string, Session>()

/** Where a company's shell is asked for; the airport's (teamId '') starts at home and has its own. */
export const terminalPath = (teamId: string) => `${apiBase()}${terminalRoute(teamId)}`
const terminalRoute = (teamId: string) => (teamId ? `/teams/${teamId}/terminal` : '/airport/terminal')

function start(teamId: string, host: HTMLElement): Session {
  const el = document.createElement('div')
  el.className = 'fx-terminal-xterm'
  host.append(el)
  const term = new XTerm({
    cursorBlink: true, fontSize: 13, scrollback: 5000,
    // Option is Alt for the shell and its programs, as they expect, not the Mac's special characters
    macOptionIsMeta: true,
    fontFamily: 'ui-monospace, "SF Mono", Menlo, "PingFang TC", monospace',
    theme: { background: '#18181b', foreground: '#e8e6df', cursor: '#e8e6df', red: '#ff6b6b' },
  })
  const fit = new FitAddon()
  term.loadAddon(fit)
  term.open(el)
  fit.fit()
  const socket: ShellSocket = MOCK
    ? mockShell(!teamId)
    : new WebSocket(socketUrl(`${terminalRoute(teamId)}?cols=${term.cols}&rows=${term.rows}`))
  socket.binaryType = 'arraybuffer'
  const island = remoteIsland()
  const kind: Kind = !island ? 'home' : island.ghost?.teamId === teamId && teamId ? 'ghost' : 'visit'
  const s: Session = { peer: island?.id ?? '', teamId, kind, term, socket, el, fit, shown: true, ended: false, onEnded: () => {}, onLeave: () => {} }
  socket.onmessage = (m) => term.write(new Uint8Array(m.data as ArrayBuffer))
  socket.onclose = () => {
    s.ended = true
    s.onEnded(true)
  }
  const send = (data: string | Uint8Array<ArrayBuffer>) => { if (socket.readyState === WebSocket.OPEN) socket.send(data) }
  const encoder = new TextEncoder()
  // As if typed: the shell picks it up once its startup files have run, and stays open afterwards.
  const command = usePrefs.getState().terminalCommand.trim()
  socket.onopen = () => { if (command) send(encoder.encode(`${command}\r`)) }
  term.onData((d) => send(encoder.encode(d)))
  term.onBinary((d) => send(Uint8Array.from(d, (c) => c.charCodeAt(0))))
  term.onResize(({ cols, rows }) => send(JSON.stringify({ cols, rows })))
  term.attachCustomKeyEventHandler((e) => {
    if (e.key === 'F6') {
      if (e.type === 'keydown') s.onLeave()
      return false
    }
    const key = terminalKey(e)
    if (!key) return true
    // Command+Left would otherwise also go back a page in the browser. Every phase is claimed, or the
    // keypress of Shift+Enter would still reach the shell as a plain Enter.
    e.preventDefault()
    if (e.type !== 'keydown') return false
    if ('send' in key) send(encoder.encode(key.send))
    else if (key.run === 'clear') term.clear()
    else if (key.run === 'scrollTop') term.scrollToTop()
    else term.scrollToBottom()
    return false
  })
  return s
}

function close(key: string) {
  const s = sessions.get(key)
  if (!s) return
  sessions.delete(key)
  s.socket.onclose = null
  s.socket.close()
  s.term.dispose()
  s.el.remove()
}

let watching = false

/**
 * The worlds the store holds now, by computer ('' for this one): this island's, unless another one's has taken its
 * place, and the other computer's shown. None while one is still coming.
 */
function worlds(state: { world: World; home: World | null; arriving: boolean }): Map<string, World> {
  const out = new Map<string, World>()
  if (state.arriving) return out
  const island = remoteIsland()
  // with a ghost company just closed, `home` is gone and the world is this island's again before the island says so
  if (state.home) out.set('', state.home)
  else if (!island || island.ghost) out.set('', state.world)
  if (island && (!island.ghost || state.home)) out.set(island.id, state.world)
  return out
}

/**
 * What ends a session nobody is looking at: its company closing, its ghost company taken off this island, leaving
 * the island it was opened on, or 保留終端機 being turned off.
 */
function watch() {
  if (watching) return
  watching = true
  useStore.subscribe((state) => {
    if (!sessions.size) return
    const known = worlds(state)
    const here = known.get('')
    for (const [key, s] of [...sessions]) {
      const w = known.get(s.peer)
      // the airport's ('') is no company and stays
      if (w && s.teamId && !w.teams[s.teamId]) close(key)
      else if (here && s.kind === 'ghost' && !Object.values(here.ghosts ?? {}).some((g) => g.peerId === s.peer && g.teamId === s.teamId)) close(key)
    }
  })
  // a ghost company's, while it is not open, by what its computer's follow says
  useFeeds.subscribe((feeds) => {
    for (const [key, s] of [...sessions]) {
      const feed = feeds[s.peer]
      if (s.kind === 'ghost' && feed?.open && feed.world && !feed.world.teams[s.teamId]) close(key)
    }
  })
  // leaving an island ends what was opened visiting it, kept or not: nothing here leads back to it
  useIsland.subscribe((state, before) => {
    if (state.island === before.island) return
    const visiting = state.island && !state.island.ghost ? state.island.id : null
    for (const [key, s] of [...sessions]) if (s.kind === 'visit' && s.peer !== visiting) close(key)
  })
  usePrefs.subscribe((prefs) => {
    if (prefs.keepTerminals) return
    for (const [key, s] of [...sessions]) if (!s.shown) close(key)
  })
}

/**
 * Shows a company's terminal in `host`, starting its shell or going back to the one kept for it. The returned
 * function takes it off the page, which ends the shell unless 保留終端機 is on.
 */
export function showTerminal(teamId: string, host: HTMLElement, on: { ended: (ended: boolean) => void; leave: () => void }) {
  watch()
  const key = islandScope(teamId)
  let s = sessions.get(key)
  if (s) host.append(s.el)
  else sessions.set(key, s = start(teamId, host))
  const session = s
  session.shown = true
  session.onEnded = on.ended
  session.onLeave = on.leave
  on.ended(session.ended)
  session.fit.fit()
  session.term.scrollToBottom()
  // a hidden tab has no size to fit to
  const size = new ResizeObserver(() => { if (host.clientWidth > 0) session.fit.fit() })
  size.observe(host)
  return () => {
    size.disconnect()
    session.onEnded = () => {}
    session.onLeave = () => {}
    session.shown = false
    session.el.remove()
    // already ended on its own, its key may hold a new one by now
    if (!usePrefs.getState().keepTerminals && sessions.get(key) === session) close(key)
  }
}

export const focusTerminal = (teamId: string) => sessions.get(islandScope(teamId))?.term.focus()

/** Ends a company's shell, so that the next `showTerminal` starts a new one. */
export const endTerminal = (teamId: string) => close(islandScope(teamId))
