// The company file: a newspaper sheet taped over the right half of the map. It is pasted on when a company
// opens and turned away like a page when it closes. The head names the company, its folder and target
// branch; the tabs below hold its chats, employees (grouped under their blueprints), memory, files and settings. Anything in them that
// opens shows its detail on a sheet over the upper left of the map (DrawerDetail). There is no close
// button: a click on the map puts everything away, or, with the preference off, the detail sheets first.

import { useIsland, useRemote } from './core/island'
import { GhostOwner } from './Ghost'
import { tr } from './core/i18n'
import { openFolder } from './core/ops'
import { MOCK } from './core/mode'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { usePaste } from './paste'
import { useUnderWide, WideCover } from './WideSheets'
import { create } from 'zustand'
import { chatWaiting, inTerminal, keepsEscape } from './core/model'
import { Prereqs, usePrereqs } from './PrereqStamps'
import { useStore } from './core/store'
import { paletteOf } from './Building'
import { BranchIcon, Detail, itemKey, type Item } from './DrawerDetail'
import { TabBody, TABS, tabOr, type Tab } from './DrawerTabs'
import { LAST_PAGE, usePrefs } from './prefs'
import { keepLeftOn, leftOn, sheetsStill } from './leftOn'
import { fmtBytes, useProjectBytes } from './projectSize'
import type { BuildingLook } from './layout'
import type { Team } from './core/domain/types'
import { useOpenedFromNotice, type OpenTarget } from './notices'
import { NotesPin } from './Notes'
import { answerLeaving, unsavedIn, useFileDrafts } from './fileDrafts'

const Terminal = lazy(() => import('./Terminal'))

/** Asks before leaving this company while files in it have unsaved changes (see leaveTeam). */
function LeaveAsk({ teamId }: { teamId: string }) {
  const asking = useFileDrafts((s) => s.leaving?.teamId === teamId)
  const count = useFileDrafts((s) => unsavedIn(s.drafts, teamId).length)
  if (!asking) return null
  return <LeavePrompt count={count} onAnswer={answerLeaving} />
}

/** Whether to leave a company whose files have unsaved changes; Esc stays. The drafts stay either way. */
export function LeavePrompt({ count, onAnswer }: { count: number; onAnswer: (leave: boolean) => void }) {
  return (
    <div className="fx-files-leave" role="alertdialog" aria-labelledby="fx-files-leave"
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onAnswer(false) } }}>
      <span id="fx-files-leave">{tr('{count} 個檔案還沒儲存', { count })}</span>
      <button type="button" className="fx-tool fx-tool-text fx-hit" autoFocus onClick={() => onAnswer(false)}>{tr('留下')}</button>
      <button type="button" className="fx-tool fx-tool-ask fx-hit" onClick={() => onAnswer(true)}>{tr('離開')}</button>
    </div>
  )
}

type Rect = [number, number, number, number, string]

/** The top of a building's stamp: its roof, as on the map, in a few pixels. */
function crownOf(style: BuildingLook['style'], p: ReturnType<typeof paletteOf>): Rect[] {
  const pyramid = (c: string): Rect[] => [[6, 0, 4, 1, c], [4, 1, 8, 1, c], [2, 2, 12, 1, c], [0, 3, 16, 1, c]]
  switch (style) {
    case 'tower': return [[12, 0, 1, 1, '#ff5a4a']]
    case 'brick': return [[3, 0, 3, 1, '#9a6a44']]
    case 'studio': return [[2, 0, 5, 1, '#62b955'], [9, 0, 4, 1, '#33507a']]
    case 'loft': return [[2, 0, 2, 1, p.wall], [6, 0, 2, 1, p.wall], [10, 0, 2, 1, p.wall]]
    case 'timber': return [...pyramid(p.roof), [10, 0, 2, 2, p.trim]]
    case 'classic': return [[6, 0, 4, 1, p.roof], [5, 1, 6, 1, p.roof]]
    case 'tech': return [[3, 0, 1, 1, p.sign]]
    case 'pagoda': return [[7, 0, 2, 1, p.sign], [4, 1, 8, 1, p.roof], [0, 2, 16, 1, p.roof]]
    case 'deco': return [[7, 0, 2, 1, p.sign], [5, 1, 6, 1, p.wall], [5, 2, 6, 1, p.sign]]
    case 'eco': return [[1, 0, 3, 1, '#4fa848'], [6, 0, 2, 1, '#62b955'], [11, 0, 3, 1, '#4fa848']]
    case 'villa': return pyramid(p.roof)
    case 'lighthouse': return [[2, 0, 4, 1, p.trim], [3, 1, 2, 1, '#ffe7a3'], [2, 2, 4, 1, p.wall]]
    case 'hut': return [[4, 0, 8, 1, p.roof], [1, 1, 14, 1, p.roof], [0, 2, 16, 1, p.roof], [13, 0, 2, 1, '#4fa848']]
    case 'castle': return [[0, 0, 3, 3, p.roof], [13, 0, 3, 3, p.roof], [4, 2, 2, 1, p.wall], [7, 2, 2, 1, p.wall], [10, 2, 2, 1, p.wall]]
    case 'canal': return [[6, 0, 4, 1, p.wall], [4, 1, 8, 1, p.wall], [2, 2, 12, 1, p.wall], [7, 0, 2, 1, p.trim]]
    case 'glasshouse': return [[4, 0, 8, 1, p.roof], [2, 1, 12, 1, p.roof], [1, 2, 14, 1, p.roof], [7, 0, 2, 3, p.trim]]
    case 'sweets': return [[7, 0, 2, 1, '#d22b1f'], [5, 1, 6, 1, '#f1e8da'], [5, 2, 6, 1, p.awning]]
  }
}

/** The company's building, front on, in its own colours, under its style's roof. */
export function BuildingIcon({ look }: { look: BuildingLook }) {
  const p = paletteOf(look)
  const windows = []
  for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) {
    windows.push(<rect key={`${x}${y}`} x={3 + x * 3.5} y={4 + y * 3} width={2} height={2} fill={(x + y * 2) % 5 === 1 ? '#ffe08a' : p.glass} />)
  }
  return (
    <svg className="fx-icon" viewBox="0 0 16 16" aria-hidden="true" shapeRendering="crispEdges">
      <rect x={1} y={2} width={14} height={13} fill={p.wall} />
      <rect x={1} y={1} width={14} height={2} fill={p.trim} />
      <rect x={1} y={13} width={14} height={2} fill={p.trim} />
      {windows}
      <rect x={6.5} y={12} width={3} height={3} fill="#2c3f52" />
      <rect x={5.5} y={11} width={5} height={1} fill={p.awning} />
      {crownOf(look.style, p).map(([x, y, w, h, c], i) => <rect key={`c${i}`} x={x} y={y} width={w} height={h} fill={c} />)}
    </svg>
  )
}

/** A company's stamp, name, folder and target branch: the head of its file, and of its block on the board. */
/** `bytes` is how big the project on the target branch is; it is left out until known, and when there is nothing to add up. */
export function CompanyTitle({ team, look, canOpenFolder, bytes = 0, children }: { team: Team; look: BuildingLook; canOpenFolder?: boolean; bytes?: number; children: ReactNode }) {
  // on another island Finder would open on that computer's screen
  const remote = useRemote()
  const size = fmtBytes(bytes)
  return (
    <div className="fx-title">
      <BuildingIcon look={look} />
      <div className="fx-title-text">
        {children}
        <p className="fx-where">
          <span className="fx-folder">
            <code title={tr('專案位置')}>{team.folder}</code>
            {canOpenFolder && !MOCK && !remote && (
              <button type="button" className="fx-tool fx-hit fx-folder-open" aria-label={tr('在 Finder 打開')} title={tr('在 Finder 打開')} onClick={() => openFolder(team.id)}>
                <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                  <path d="M1.75 12.5v-9h4.2l1.5 1.75h6.8v7.25z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
                </svg>
              </button>
            )}
          </span>
          <span className="fx-branch" title={tr('目標分支')}>
            <BranchIcon />
            <span className="fx-sr">{tr('目標分支 ')}</span>
            <code>{team.targetBranch}</code>
          </span>
          {size && <span className="fx-size" title={tr('目標分支的檔案大小')}>{size}</span>}
        </p>
      </div>
    </div>
  )
}

/**
 * What a company's file opens on: a chat waiting on the user first while 自動切換預設頁面 is on, then 預設公司頁面, which with
 * 關閉前頁面 is the tab and sheets it was left on (the chats the first time).
 */
function startOf(teamId: string): { tab: Tab; sheets: Item[] } {
  const { autoTab, defaultTab } = usePrefs.getState()
  const w = useStore.getState().world
  const left = defaultTab === LAST_PAGE ? leftOn(`team:${teamId}`) : null
  const tab = autoTab !== 'off' && chatWaiting(w, teamId) ? 'chats' : tabOr((left?.page ?? defaultTab) as Tab)
  return { tab, sheets: left ? sheetsStill(w, left.sheets) : [] }
}

function TerminalPrereqs({ teamId }: { teamId: string }) {
  return <Prereqs list={usePrereqs(teamId, 'terminal')} />
}

export function Drawer({ teamId, look, leaving, onGone }: {
  teamId: string
  look: BuildingLook
  leaving: boolean
  /** Called when the page has turned away. */
  onGone: () => void
}) {
  const paste = usePaste(leaving, onGone)
  // a company that was just closed stays on the page while it turns away
  const live = useStore((s) => s.world.teams[teamId])
  const last = useRef(live)
  if (live) last.current = live
  const team = live ?? (last.current?.id === teamId ? last.current : undefined)
  const [first] = useState(() => startOf(teamId))
  const [tab, setTab] = useState<Tab>(first.tab)
  // the company the tab and sheets on screen are for, which they are kept under, for 關閉前頁面
  const [shownTeam, setShownTeam] = useState(teamId)
  const shownFor = useRef(teamId)
  // the company whose terminal has been opened: its shell then runs until the file closes or changes company
  const [terminalTeam, setTerminalTeam] = useState<string | null>(tab === 'terminal' ? teamId : null)
  const [terminalFocus, setTerminalFocus] = useState(0)
  const title = useRef<HTMLHeadingElement>(null)
  const tabs = useRef<Array<HTMLButtonElement | null>>([])
  const sheets = useSheets(first.sheets)
  const { back, restore } = sheets
  useMapClickSheets(sheets, leaving)
  const under = useUnderWide(sheets.top >= 0 && !leaving)
  // a ghost company: the friend it belongs to, and its size as asked of their computer, kept under the ghost's id
  const ghostId = useIsland((s) => (s.island?.ghost?.teamId === teamId ? s.island.ghost.id : ''))
  const ghostPeer = useIsland((s) => (s.island?.ghost?.teamId === teamId ? s.island.id : ''))
  const bytes = useProjectBytes((b) => b[ghostId || teamId] ?? 0)
  // a new company: move focus to its name, and put away the last company's sheets for those this one was left with
  useEffect(() => {
    title.current?.focus({ preventScroll: true })
    let start = first
    if (shownFor.current !== teamId) {
      shownFor.current = teamId
      start = startOf(teamId)
      setTab(start.tab)
      setShownTeam(teamId)
      if (start.sheets.length) restore(start.sheets)
      else back(-1, false)
    }
    if (start.tab === 'terminal') {
      setTerminalTeam(teamId)
      setTerminalFocus((n) => n + 1)
    }
    // `first` is what it opened on, for the first company only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamId, back, restore])
  // what is on screen is what the file is left on; not while it goes, so closing keeps it
  useEffect(() => {
    if (!leaving) keepLeftOn(`team:${shownTeam}`, tab, sheets.kept)
  }, [leaving, shownTeam, tab, sheets.kept])
  // after the opening effect above, so the asked-for tab wins over the one it starts on
  useOpenedFromNotice(teamId, leaving, (x) => {
    setTab('chats')
    openOnce(sheets, x)
  })
  if (!team) return null
  const base = sheets.layers[0]

  // arrow keys move between tabs, as in any tab list
  const onTabKey = (e: KeyboardEvent) => {
    const i = TABS.findIndex((x) => x.id === tab)
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[e.key]
    if (next === undefined) return
    e.preventDefault()
    const j = (next + TABS.length) % TABS.length
    pick(TABS[j].id)
    tabs.current[j]?.focus()
  }
  // the detail sheets stay open across tabs, until the company closes
  const pick = (next: Tab) => {
    sheets.settle()
    if (next === 'terminal') setTerminalTeam(teamId)
    setTab(next)
  }

  return (
    <>
    {/* while turning away it is already closed: hidden from assistive tech and from the pointer */}
    <aside className={leaving ? 'fx-drawer leaving' : 'fx-drawer'} aria-labelledby="fx-drawer-title"
      aria-hidden={leaving || undefined} inert={leaving || undefined} {...paste}>
      <span className="fx-tape fx-tape-l" aria-hidden="true" />
      <span className="fx-tape fx-tape-r" aria-hidden="true" />
      <NotesPin teamId={teamId} open={base?.item.kind === 'notes' && !base.leaving} onOpen={() => sheets.open({ kind: 'notes' })} inert={under} />
      <div className="fx-sheet" inert={under || undefined}>
        <header className="fx-head">
          <CompanyTitle team={team} look={look} canOpenFolder bytes={bytes}>
            <h1 id="fx-drawer-title" ref={title} tabIndex={-1}>{team.name}</h1>
            {ghostPeer && <GhostOwner peerId={ghostPeer} />}
          </CompanyTitle>
          <div className="fx-tabs" role="tablist" aria-label={tr('公司檔案')} onKeyDown={onTabKey}>
            {TABS.map((x, i) => (
              <button key={x.id} ref={(el) => void (tabs.current[i] = el)} type="button" role="tab"
                id={`fx-tab-${x.id}`} aria-controls="fx-panel" aria-selected={tab === x.id} tabIndex={tab === x.id ? 0 : -1}
                onClick={() => {
                  pick(x.id)
                  if (x.id === 'terminal') setTerminalFocus((n) => n + 1)
                }}>
                {tr(x.label)}
              </button>
            ))}
          </div>
        </header>
        <LeaveAsk teamId={teamId} />
        {/* keyed, so each tab turns in like a fresh page */}
        {tab !== 'terminal' && (
          <section key={tab} id="fx-panel" className="fx-page" role="tabpanel" aria-labelledby={`fx-tab-${tab}`}>
            <TabBody tab={tab} teamId={teamId} open={base && !base.leaving ? itemKey(base.item) : null} onOpen={sheets.open}
              onReplace={(x) => (x ? sheets.restore([x]) : sheets.back(-1))} />
          </section>
        )}
        {terminalTeam === teamId && (
          <section id={tab === 'terminal' ? 'fx-panel' : undefined} className="fx-page fx-page-terminal" role="tabpanel"
            aria-labelledby="fx-tab-terminal" hidden={tab !== 'terminal'}>
            <TerminalPrereqs teamId={teamId} />
            <Suspense fallback={null}>
              <Terminal key={teamId} teamId={teamId} focusRequest={terminalFocus}
                onLeave={() => tabs.current[TABS.findIndex((x) => x.id === 'terminal')]?.focus()} />
            </Suspense>
          </section>
        )}
      </div>
      {under && <WideCover onClick={() => back(-1)} />}
    </aside>
    <SheetStack sheets={sheets} teamId={teamId} leaving={leaving} />
    </>
  )
}

const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** A sheet in the stack, and what had focus when it was taped on (focus goes back there when it goes). */
// key: the sheet's own, kept when `swap` changes what is on it, so it does not slide in again
type Layer = { item: Item; leaving: boolean; from: HTMLElement | null; key?: string }

/**
 * The stack of detail sheets. Opening from the company file starts a fresh stack, and opening its bottom
 * item again puts the stack away; `push` tapes a sheet on top, or swaps the top one once there are
 * `MAX_SHEETS`; `swap` changes what the top sheet shows, in place; `back(d)` puts away every sheet above depth
 * d (-1: all of them). A sheet put away stays for its fade-out (`leaving`) until `gone`; with reduced
 * motion there is none, so it goes at once.
 */
const MAX_SHEETS = 4

export type Sheets = ReturnType<typeof useSheets>

export function useSheets(initial: Item[] = []) {
  // a drawer opened again where it was left starts with the sheets it had (see leftOn)
  const [layers, setLayers] = useState<Layer[]>(() => initial.map((item) => ({ item, leaving: false, from: null })))
  // focus to restore once the sheet under it is no longer covered (inert) and can take it
  const refocus = useRef<HTMLElement | null>(null)
  useEffect(() => {
    refocus.current?.focus({ preventScroll: true })
    refocus.current = null
  }, [layers])
  // the sheets as they were before Esc or a click on the map put them away, while nothing else has been done since: a
  // drawer closed next is left with them, for 關閉前頁面 (see `kept`)
  const [stash, setStash] = useState<Item[] | null>(null)
  const drop = (ls: Layer[], from: number) => (calm ? ls.slice(0, from) : ls.map((l, i) => (i >= from ? { ...l, leaving: true } : l)))
  const open = useCallback((x: Item) => {
    const from = document.activeElement as HTMLElement | null
    setStash(null)
    setLayers((ls) => (ls[0] && !ls[0].leaving && itemKey(ls[0].item) === itemKey(x) ? drop(ls, 0)
      : [{ item: x, leaving: false, from }]))
  }, [])
  const push = useCallback((x: Item) => {
    const from = document.activeElement as HTMLElement | null
    setStash(null)
    setLayers((ls) => {
      const live = ls.filter((l) => !l.leaving)
      if (live.length < MAX_SHEETS) return [...live, { item: x, leaving: false, from }]
      return [...live.slice(0, MAX_SHEETS - 1), { item: x, leaving: false, from: live[MAX_SHEETS - 1].from }]
    })
  }, [])
  const swap = useCallback((x: Item) => {
    setStash(null)
    setLayers((ls) => {
      const live = ls.filter((l) => !l.leaving)
      const top = live[live.length - 1]
      if (!top) return [{ item: x, leaving: false, from: document.activeElement as HTMLElement | null }]
      return [...live.slice(0, -1), { ...top, item: x, key: top.key ?? itemKey(top.item) }]
    })
  }, [])
  const putAway = useCallback((depth: number, restore: boolean) => {
    setLayers((ls) => {
      if (restore) refocus.current = ls[depth + 1]?.from ?? document.getElementById(`fx-detail-title-${depth}`)
      return drop(ls, depth + 1)
    })
  }, [])
  const back = useCallback((depth: number, restore = true) => {
    setStash(null)
    putAway(depth, restore)
  }, [putAway])
  const live = useMemo(() => layers.filter((l) => !l.leaving).map((l) => l.item), [layers])
  /** As `back`, for Esc and a click on the map: what they put away is still what the drawer is left with. */
  const dismiss = useCallback((depth: number) => {
    setStash((s) => s ?? live)
    putAway(depth, true)
  }, [live, putAway])
  /** Something else was done in the drawer (another tab): what Esc or the map put away is no longer kept. */
  const settle = useCallback(() => setStash(null), [])
  /** The sheets the drawer is left with if it closes now. */
  const kept = stash ?? live
  const gone = useCallback((depth: number) => setLayers((ls) => (ls[depth]?.leaving ? ls.slice(0, depth) : ls)), [])
  /** Puts these sheets out in place of those there, as they were left (another company opened in the same file). */
  const restore = useCallback((xs: Item[]) => {
    setStash(null)
    setLayers(xs.map((item) => ({ item, leaving: false, from: null })))
  }, [])
  // for the keyboard, Esc puts away the top sheet, then the drawer; this runs before the map's own Esc handler
  const top = layers.filter((l) => !l.leaving).length - 1
  useEffect(() => {
    if (top < 0) return
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || inTerminal(e)) return
      // an open drop-down list, a floating menu such as the hand-off one, or a box with a draft in it takes Esc for itself
      if (keepsEscape(e.target)) return
      e.stopPropagation()
      dismiss(top - 1)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [top, dismiss])
  return { layers, top, open, push, swap, back, dismiss, settle, kept, gone, restore }
}

// what a click on the map calls first while the open company or airport has detail sheets
let sheetsAway: (() => void) | null = null

/** Lets a click on the map put away the open drawer's detail sheets; returns the release. */
export function holdSheets(away: () => void) {
  sheetsAway = away
  return () => {
    if (sheetsAway === away) sheetsAway = null
  }
}

/** While the drawer is open with sheets on it, a click on the map may put them away (see putAwaySheets). */
export function useMapClickSheets({ top, dismiss }: Sheets, leaving: boolean) {
  const open = top >= 0 && !leaving
  useEffect(() => (open ? holdSheets(() => dismiss(-1)) : undefined), [open, dismiss])
}

/**
 * A click on the map puts away the open drawer's detail sheets, unless the preference has the click close the
 * drawer at once; false when it should close the drawer.
 */
export function putAwaySheets() {
  if (!sheetsAway || usePrefs.getState().mapClick !== 'sheets') return false
  sheetsAway()
  return true
}

/** Opens a chat as the only sheet; one already showing it stays, where opening it again would close it. */
export function openOnce(sheets: Sheets, x: OpenTarget) {
  const item: Item = { kind: 'chat', id: x.id }
  const top = sheets.layers[0]
  if (!top || top.leaving || itemKey(top.item) !== itemKey(item)) sheets.open(item)
}

/** How many sheet stacks have a sheet out over the left of the screen, where the main screen's top left gives way. */
export const useLeftSheets = create<{ count: number }>(() => ({ count: 0 }))

/** Counts this stack among those over the left while `shown`. */
export function useCoversLeft(shown: boolean) {
  useEffect(() => {
    if (!shown) return
    useLeftSheets.setState((s) => ({ count: s.count + 1 }))
    return () => useLeftSheets.setState((s) => ({ count: s.count - 1 }))
  }, [shown])
}

/** The detail sheets opened from a drawer, over the upper left of the map. */
export function SheetStack({ sheets, teamId, leaving }: { sheets: Sheets; teamId: string; leaving: boolean }) {
  const { layers, top, back } = sheets
  // until the last one has gone, those going away included
  useCoversLeft(layers.length > 0)
  return layers.map((l, i) => (
    <Detail key={`${i}:${l.key ?? itemKey(l.item)}`} item={l.item} teamId={teamId} depth={i}
      covered={i < top} above={i < top ? layers[i + 1]?.item : undefined} leaving={leaving || l.leaving}
      onGone={() => sheets.gone(i)} onBack={() => back(i)} onDone={() => back(i - 1)} onClear={() => back(i - 2)} onPush={sheets.push} onSwap={sheets.swap} />
  ))
}
