// The main Fusion game view: a pixel-art island town in the sea. One building per company.
// Clicking a building flies the camera to it, opens it up and shows the company file in a drawer.

import { tr } from './core/i18n'
import { LanguageMenu } from './LanguageMenu'
import { MapControls } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject, type SetStateAction } from 'react'
import { version } from '../package.json'
import { guardUnload, leaveTeam } from './fileDrafts'
import { placeOf, useOpenRequest, useSystemNotices } from './notices'
import * as THREE from 'three'
import { inTerminal, keepsEscape, officePeople, teamAlerts, teamWork } from './core/model'
import { homeWorld, useStore } from './core/store'
import { closeGhost as leaveGhost, usePeers } from './core/towers'
import { createGhost, ghostsOf, ghostState, moveGhost, openGhost, opens, seedFeed, useFeeds, watchGhosts, type Feed } from './core/ghosts'
import { landmarksOf, staffingSpotOf } from './core/landmarks'
import { landmarkName } from './LandmarkRoads'
import { SiteMotion } from './SiteMotion'
import { siteBoxes } from './siteBoxes'
import { GhostDrawer } from './Ghost'
import { PeerFace } from './TowerPanel'
import { LabelLayer, LabelProjector, type LabelSpec } from './core/voxel/labels'
import { Airport } from './Airport'
import { PowerTower } from './PowerTower'
import { StaffingAgency } from './StaffingAgency'
import { StaffingPanel } from './StaffingPanel'
import { TowerPanel } from './TowerPanel'
import { Profile, ProfileButton } from './Profile'
import { WalkKeys } from './WalkKeys'
import { useWalkKeys } from './walkByHand'
import { IslandBar } from './IslandBar'
import { useIsland, useMapIsland } from './core/island'
import { presencePlace, reportPresence, useMe, useVisitors, visitorsAt, watchIsland, watchVisitors } from './core/towers'
import { lookOf } from './core/profile'
import { seedOf } from './figureStyle'
import { Ambient, shadowHalf } from './Ambient'
import { fitSunShadow, seenPoints, SHADOW_MAP, sunDepthBias, sunNormalBias } from './sunShadow'
import { Building, BuildingPreview, CUT, FLOOR, ROOF_TOP } from './Building'
import { CAMERA_DISTANCE, drawerWidth, focusTarget, focusView, hidesPoint, homeOnOpen, islandView, ISO_DIR, SCREEN_RIGHT, MAX_ZOOM, MIN_ZOOM, shotAt, type FocusBox, type Return, type Shot } from './camera'
import { Drawer, putAwaySheets, useLeftSheets } from './Drawer'
import { putAwaySampleSheet } from './HelpLooks'
import { Settings } from './Settings'
import { Help } from './Help'
import { notesDue } from './releaseNotes'
import { FADE_SECONDS } from './Fade'
import { Island, useLand } from './Island'
import { MapGrid } from './MapGrid'
import { useProjectBytes, useProjectSizePolling, useSizesKnown } from './projectSize'
import { canMove, dockFace, placeProblem, siteId, STAFFING_ID, STAFFING_LOT, CELL, cellCenter, POWER_TOWER, STAFFING, floorsOf, layoutTown, sameSpot, PLOT_CELLS, REACH_CELLS, randomLook, HALL_LIFT, TERMINAL, rectCenter, spotCenter, TREE_CELLS, type BuildingLook, type Spot, type Town } from './layout'
import { NewCompanySheet, Placer, PlotOutline, type GhostPick } from './NewCompany'
import { request } from './core/backend'
import { createTeam } from './core/domain/sim'
import type { Ghost, LandmarkKind, Look, Team, World as WorldData } from './core/domain/types'
import { MOCK } from './core/mode'
import { attempt } from './core/ops'
import { Ocean } from './Ocean'
import { followed, pickFollowTarget, Strollers, type FollowTarget } from './People'
import { FigureBatch } from './FigureBatch'
import { ShaderWarmup } from './ShaderWarmup'
import { crowdSize } from './walk'
import { watchIdle } from './idleFollow'
import { NO_OUTLINE_LAYER, PixelPass } from './PixelPass'
import { canPaste, inPaste, pasteIn } from './paste'
import { toonInstanced } from './toon'
import { showDebug, usePrefs } from './prefs'
import { debugDaylight, glowing, light, lightAt, MIN_SUN_ELEVATION, phaseOf } from './daylight'
import { DaylightDebug } from './DaylightDebug'
import { CleanMacDebug } from './CleanMacDebug'
import { FpsDebug, FrameCounter } from './FpsDebug'
import { IndoorLights } from './IndoorLight'
import { footpathBoxes, LANTERN, pathLampBoxes, propBoxes, signalBoxes, type Box } from './streetProps'
import { TrafficLights } from './TrafficLights'
import { playSound, useSound } from './sound'
import { Brand, useQuotaPolling } from './Brand'
import { introFor, nextIntro, revealBoot, type Intro } from './boot'
import { startIntro, useVoyage } from './voyagePath'
import { Voyage } from './Voyage'

const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** How tall what stands on each landmark gets, in world units, for the camera to take it all in when shown. */
const SITE_HEIGHT: Record<LandmarkKind, number> = { park: 6, hill: 6, pond: 3, dock: 4, clock: 21 }

// the notes of every version, loaded only when they open

/** Keyboard panning speed in screen pixels per second (Shift doubles it). */
const KEY_PAN_PX = 700
/** Key code → [screen right, screen up]. */
const PAN_KEYS: Record<string, [number, number]> = {
  KeyW: [0, 1], KeyS: [0, -1], KeyA: [-1, 0], KeyD: [1, 0],
  ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
}
/** A press that moved further than this, in pixels, was a pan, not a click. */
const CLICK_SLOP = 5
/** How long the tip says why a plot can't go where it was clicked. */
const MISS_SHOWN_MS = 3000

/** The tip's words for a click where a new company's plot can't go. */
const missText = (problem: 'taken' | 'far') =>
  problem === 'taken' ? tr('這裡已經有公司或機場，試試旁邊的海上') : tr('離島太遠了，請在格線範圍內挑選')


const NO_LABELS: LabelSpec[] = []

/** The longest the screen's controls stay off it at startup waiting for the plane to bring the camera in. */
const AWAY_LIMIT_MS = 15000

/** Finished tasks per company. */
const doneOf = (w: ReturnType<typeof useStore.getState>['world'], teamId: string) =>
  Object.values(w.tasks).filter((t) => t.teamId === teamId && t.stage === 'done').length

/**
 * Only what decides the town's shape: companies and ghost companies in order, their names, and the employees and
 * finished tasks that size and dress their buildings; and the landmarks grown. A ghost company's come from its
 * computer's follow (`ghostShape`).
 */
function townKey(s: ReturnType<typeof useStore.getState>) {
  const w = homeWorld(s)
  return [
    ...Object.values(w.teams).map((t) => [t.createdAt, `${t.id}\t${t.name}\t${Object.values(w.replicas).filter((r) => r.teamId === t.id).length}\t${doneOf(w, t.id)}\t${JSON.stringify(t.plot)}`] as const),
    ...ghostsOf(w).map((g) => [g.createdAt, `${g.id}\t${g.name}\t${g.peerId}\t${g.teamId}\t${JSON.stringify(g.plot)}`] as const),
  ].sort((a, b) => a[0] - b[0]).map((x) => x[1]).join('\n') + `\n${JSON.stringify(landmarksOf(w))}\n${staffingSpotOf(w)}`
}

/** The head count, finished tasks and name of each ghost company's company, as its computer's follow has them. */
function ghostShape(home: WorldData, feeds: Record<string, Feed>) {
  return ghostsOf(home).map((g) => {
    const there = feeds[g.peerId]?.world
    const team = there?.teams[g.teamId]
    if (!there || !team) return `${g.id}`
    return `${g.id}\t${team.name}\t${Object.values(there.replicas).filter((r) => r.teamId === g.teamId).length}\t${doneOf(there, g.teamId)}`
  }).join('\n')
}

const count = (n: number) => (n > 99 ? '99+' : n)

/** Goes up each time `n` does, so a badge keyed by it replays its entrance; going down changes nothing. */
function useRises(n: number) {
  const [last, setLast] = useState({ n, rises: 0 })
  if (n !== last.n) setLast({ n, rises: last.rises + (n > last.n ? 1 : 0) })
  return last.rises + (n > last.n ? 1 : 0)
}

/** Before a company's name, clear of the alerts on its corner: a grey ring spinning round how many chats and tasks it has under way; nothing while idle. */
/**
 * Which corners of the main screen slide away. The top right goes under anything over the map; the top left stays beside
 * a drawer on the right, and goes only once a sheet covers the left too, the help is open, or the screen is too narrow
 * to keep it clear of the drawer.
 */
export function cornersAway({ help, drawer, sheets, narrow }: { help: boolean; drawer: boolean; sheets: boolean; narrow: boolean }) {
  return { left: help || sheets || (drawer && narrow), right: help || drawer }
}

/** Narrower than this, a drawer's least width of 380px leaves no room beside it for the clock. */
const NARROW = '(max-width: 640px)'

function useNarrow() {
  return useSyncExternalStore((changed) => {
    if (typeof matchMedia !== 'function') return () => {}
    const q = matchMedia(NARROW)
    q.addEventListener('change', changed)
    return () => q.removeEventListener('change', changed)
  }, () => typeof matchMedia === 'function' && matchMedia(NARROW).matches)
}

export function TagWork({ chats, tasks }: ReturnType<typeof teamWork>) {
  const n = chats + tasks
  if (!n) return null
  const label = tr('{n} 件工作進行中', { n })
  return (
    <span className="fx-tag-work" title={label}>
      <span aria-hidden="true">{n > 9 ? '9+' : n}</span>
      <span className="fx-sr">{label}</span>
    </span>
  )
}

/** On a tag, the paired computers that have it open now, by name. */
export function TagVisitors({ names }: { names: string[] }) {
  if (!names.length) return null
  return <span className="fx-tag-visitors" title={names.join(', ')}>{names.join(', ')}</span>
}

/** What a ghost company's tag says to a screen reader after its name: whose it is, and why it can't be worked when it can't. */
const GHOST_STATE = {
  online: '', view: '只能檢視', offline: '連不上', lost: '不能使用', gone: '已關閉',
} as const

/**
 * A ghost company's name tag: its owner's face before its name, a lock when it can only be looked at, and greyed while
 * it can't be reached. Its work and what waits for the user come from its computer's follow.
 */
export function GhostTag({ name, right, ghost, state, there, face, owner }: {
  name: string; right: boolean; ghost: Ghost; state: ReturnType<typeof ghostState>; there: WorldData | null; face?: Look; owner: string
}) {
  const reached = opens(state) && !!there?.teams[ghost.teamId]
  const said = GHOST_STATE[state]
  return (
    <span className={`fx-tag fx-tag-ghost${right ? ' fx-tag-right' : ''}${reached ? '' : ' fx-tag-ghost-off'}`}>
      {reached && <TagWork {...teamWork(there!, ghost.teamId)} />}
      <PeerFace look={face} name={owner} size={14} />
      {name}
      {state === 'view' && (
        <svg className="fx-tag-lock" viewBox="0 0 12 12" width="11" height="11" aria-hidden="true">
          <rect x="2" y="5.5" width="8" height="5.5" rx="1" fill="currentColor" />
          <path d="M4 5.5V4a2 2 0 0 1 4 0v1.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      )}
      <span className="fx-sr">{`，${tr('{name} 的公司', { name: owner || tr('好友') })}${said ? `，${tr(said)}` : ''}`}</span>
      {reached && <TagAlerts {...teamAlerts(there!, ghost.teamId)} />}
    </span>
  )
}

/** On a company's tag: its unread chats and the tasks waiting for a reply, apart. */
export function TagAlerts({ waitingChats, waitingTasks }: ReturnType<typeof teamAlerts>) {
  const chatRises = useRises(waitingChats), taskRises = useRises(waitingTasks)
  if (!waitingChats && !waitingTasks) return null
  return (
    <span className="fx-tag-alerts">
      {waitingChats > 0 && (
        <span key={`chat-${chatRises}`} className="fx-badge fx-tag-alert fx-tag-alert-chat" title={tr('{n} 則對話待處理', { n: waitingChats })}>
          <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><path d="M1.5 2h9v6.5H5L2.5 10.8V8.5h-1z" fill="currentColor" /></svg>
          <span aria-hidden="true">{count(waitingChats)}</span>
          <span className="fx-sr">{tr('{n} 則對話待處理', { n: waitingChats })}</span>
        </span>
      )}
      {waitingTasks > 0 && (
        <span key={`task-${taskRises}`} className="fx-badge fx-tag-alert" title={tr('{n} 個任務待回覆', { n: waitingTasks })}>
          <span aria-hidden="true">{count(waitingTasks)}</span>
          <span className="fx-sr">{tr('{n} 個任務待回覆', { n: waitingTasks })}</span>
        </span>
      )}
    </span>
  )
}

// Each of the island's own buildings has a cue of its own, played when its panel opens.
const PANEL_SOUND = { settings: 'soundOpenAirport', tower: 'soundOpenTower', staffing: 'soundOpenStaffing' } as const

export function World() {
  useSound()
  useSystemNotices()
  useQuotaPolling()
  const { crowd, planes, clouds, autoView, zoomSensitivity, idleFollowTarget, debug: debugPref } = usePrefs()
  const debug = showDebug(debugPref)
  // taking off for another island: the airport's own plane keeps off the runway
  const takingOff = useVoyage((s) => s.leaving)
  // the screen's controls and panels slide off the screen while a plane has the camera, and back on once it has
  // landed (fusion.css, `data-away`); never left off it should no flight start (no WebGL, say)
  const away = useVoyage((s) => s.away)
  useEffect(() => {
    const timer = setTimeout(() => {
      const v = useVoyage.getState()
      if (v.away && !v.active) useVoyage.setState({ away: false })
    }, AWAY_LIMIT_MS)
    return () => clearTimeout(timer)
  }, [])
  // the simulation changes the world ten times a second; rebuild the town only when its shape changes
  const key = useStore(townKey)
  const ghostKey = useFeeds((f) => ghostShape(homeWorld(useStore.getState()), f))
  // each project's size, asked again whenever a task is finished; only a change of storeys reshapes the town
  const teamIds = useStore((s) => Object.keys(homeWorld(s).teams).sort().join('\n'))
  useProjectSizePolling(teamIds, useStore((s) => String(Object.values(homeWorld(s).tasks).filter((t) => t.stage === 'done').length)))
  const landing = useLanding(teamIds)
  const floorsKey = useProjectBytes((b) => Object.keys(b).sort().map((id) => `${id}:${floorsOf(b[id])}`).join())
  const town = useMemo(() => {
    void key
    void floorsKey
    void ghostKey
    const w = homeWorld(useStore.getState())
    const feeds = useFeeds.getState()
    const bytes = useProjectBytes.getState()
    const members = (w: WorldData, id: string) => Object.values(w.replicas).filter((r) => r.teamId === id).length
    const lots = [
      ...Object.values(w.teams).map((t) => ({ createdAt: t.createdAt, lot: { id: t.id, name: t.name, members: members(w, t.id), done: doneOf(w, t.id), bytes: bytes[t.id], ...t.plot } })),
      // a ghost company's building is sized and dressed as its company is, on its own computer
      ...ghostsOf(w).map((g) => {
        const there = feeds[g.peerId]?.world
        const team = there?.teams[g.teamId]
        return {
          createdAt: g.createdAt,
          lot: {
            id: g.id, name: team?.name ?? g.name, members: team ? members(there!, g.teamId) : 0, done: team ? doneOf(there!, g.teamId) : 0,
            bytes: bytes[g.id], ...g.plot, ghost: { peerId: g.peerId, teamId: g.teamId },
          },
        }
      }),
    ].sort((a, b) => a.createdAt - b.createdAt).map((x) => x.lot)
    // closed companies leave their land behind
    return layoutTown(lots, true, landmarksOf(w), staffingSpotOf(w))
  }, [key, floorsKey, ghostKey])
  const land = useLand(town)

  // founding a company: first put its plot anywhere on the map, then fill in the company on a sheet
  const [placing, setPlacing] = useState(false)
  const [spot, setSpot] = useState<Spot | null>(null)
  // the new company's building, rolled when its plot is picked and again with the die on its sheet
  const [look, setLook] = useState<BuildingLook>(randomLook)
  const pickSpot = (s: Spot) => {
    setLook(randomLook())
    setSpot(s)
  }
  // or a friend island's company picked on the sheet, standing on the plot in its own look
  const [ghostPick, setGhostPick] = useState<GhostPick | null>(null)
  useEffect(() => { if (!spot) setGhostPick(null) }, [spot])
  // a click where the plot can't go says why in the tip for a while, rather than doing nothing
  // an object, so the same reason twice in a row still starts the timer again
  const [missed, setMissed] = useState<{ problem: 'taken' | 'far' } | null>(null)
  const missSpot = (s: Spot) => setMissed({ problem: placeProblem(town, s) ?? 'far' })
  useEffect(() => {
    if (!missed) return
    const t = setTimeout(() => setMissed(null), MISS_SHOWN_MS)
    return () => clearTimeout(t)
  }, [missed])
  useEffect(() => {
    if (!placing) setMissed(null)
  }, [placing])
  const act = useStore((s) => s.act)
  // editing the map: pick a company, then put its plot somewhere else
  const [editing, setEditing] = useState(false)
  const [moving, setMoving] = useState<string | null>(null)
  // the camera following someone, once the map is left alone a while: one of the people out on the island, or an
  // employee in their office. A different one each time, until the next click, drag, wheel, key or mouse move
  const strollers = crowd ? crowdSize(town) : 0
  // every employee of a company on the map, as `id<TAB>teamId<TAB>name` lines
  const crewLines = useStore((s) => Object.values(s.world.replicas).filter((r) => s.world.teams[r.teamId])
    .map((r) => `${r.id}\t${r.teamId}\t${r.name}`).sort().join('\n'))
  const staff = useMemo(() => crewLines.split('\n').filter(Boolean).map((line) => {
    const [id, teamId, name] = line.split('\t')
    return { id, teamId, name }
  }), [crewLines])
  const [following, setFollowing] = useState<FollowTarget | null>(null)
  const lastFollowed = useRef<FollowTarget | null>(null)
  // a press that stopped following: it may click whatever it is on, but doesn't drag the map until it ends
  const pressHeld = useRef(false)
  // the buildings standing in front of the person followed, cut away so they show
  const [cutAway, setCutAway] = useState<string[]>([])

  // a drawer over the right half that belongs to no company: the settings, the power tower's, the staffing agency's, or the user's profile
  const [panel, setPanel] = useState<'settings' | 'tower' | 'staffing' | 'profile' | null>(null)
  const settingsOpen = panel !== null
  // settings opened by clicking the airport rather than by a tutorial step: the camera goes to the airport
  const [byAirport, setByAirport] = useState(false)
  useEffect(() => {
    if (panel !== 'settings') setByAirport(false)
  }, [panel])
  // a landmark picked on the profile's roads: the camera goes there rather than following the user, until it is
  // picked again or the profile closes
  const [sight, setSight] = useState<LandmarkKind | null>(null)
  useEffect(() => {
    if (panel !== 'profile') setSight(null)
  }, [panel])
  const shownSite = panel === 'profile' && autoView !== 'off' ? town.sites.find((s) => s.kind === sight) ?? null : null
  const siteShown = !!shownSite
  // the help, or on the same sheet what changed in each version: by itself on the first launch after an update (it
  // waits off the screen through the landing)
  const [helpOpen, setHelpOpen] = useState<false | 'help' | 'notes'>(() => (!MOCK && notesDue(localStorage, version) ? 'notes' : false))
  // the corners' buttons slide away while the help, a drawer or the new company's sheet is over the map; once they are
  // back, focus returns to the one that opened it: the help's, the user's face, or the new-company button
  const helpButton = useRef<HTMLButtonElement>(null)
  const profileButton = useRef<HTMLButtonElement>(null)
  const newButton = useRef<HTMLButtonElement>(null)
  const refocus = useRef<RefObject<HTMLButtonElement | null> | null>(null)
  const [selected, setSelectedNow] = useState<string | null>(null)
  // leaving a company whose files have unsaved changes first asks (the file browser's drafts)
  const selectedNow = useRef(selected)
  selectedNow.current = selected
  const setSelected = useCallback((next: SetStateAction<string | null>) => {
    const cur = selectedNow.current
    const want = typeof next === 'function' ? next(cur) : next
    // opening one from the map: the island's change and the drawer's both inside the transition that pastes the
    // drawer on, which on a big window spares a frame drawn the slow way before it starts
    if (want !== cur) leaveTeam(cur, () => (cur === null && want !== null && canPaste() ? pasteIn(() => setSelectedNow(want)) : setSelectedNow(want)))
  }, [])
  useEffect(guardUnload, [])
  // another island, or back home: whatever was open belonged to the island left
  const remote = useMapIsland() !== ''
  // the user, out on their own island among its people (`Strollers`, the first of them)
  const meNow = useMe((s) => s.me)
  const me = useMemo(() => {
    if (!meNow || remote) return null
    const look = lookOf(meNow)
    return { look, seed: look.style ?? seedOf(meNow.id) }
  }, [meNow, remote])
  // with their profile open, the camera follows them as the settings' automatic view says: flying in, or just panning
  const meFollow = panel === 'profile' && !!me && autoView !== 'off' && !siteShown
  // and meanwhile W, A, S and D walk them about; with reduced motion nobody on the island moves
  const walkable = meFollow && !calm
  useWalkKeys(walkable)
  const tracked = useMemo<FollowTarget | null>(() => (meFollow ? { kind: 'stroller', index: 0 } : following), [meFollow, following])
  useEffect(() => {
    followed.stroller = tracked?.kind === 'stroller' ? tracked.index : -1
    followed.crew = tracked?.kind === 'crew' ? tracked.id : ''
    followed.seen = false
    if (!tracked) return
    // someone never drawn (an office with no seat left for them) isn't waited for
    const t = setTimeout(() => {
      if (!followed.seen) setFollowing(null)
    }, FOLLOW_SEEN_MS)
    return () => clearTimeout(t)
  }, [tracked])
  // a ghost company opened or closed leaves the map where it is
  const islandId = useMapIsland()
  const firstIsland = useRef(true)
  useEffect(() => {
    if (firstIsland.current) { firstIsland.current = false; return }
    setSelectedNow(null)
    setPanel(null)
    setHelpOpen(false)
    setPlacing(false)
    setSpot(null)
    setEditing(false)
    setMoving(null)
  }, [islandId])
  useEffect(() => (MOCK ? undefined : watchIsland()), [])
  // the computers on this island, for their marks on the map; and, on another island, what this page has open there
  useEffect(() => watchVisitors(), [])
  // the paired computers with ghost companies here, for those companies' buildings and tags
  useEffect(() => watchGhosts(), [])
  // the ghost company whose drawer works on its computer now, if one is open
  const ghostOpen = useIsland((s) => s.island?.ghost?.id ?? null)
  const selectedLot = selected ? town.lots.find((l) => l.id === selected) : undefined
  // the open company's id where its drawer works: a ghost company's on its own computer, once open there
  const selectedTeam = selectedLot?.ghost ? (ghostOpen === selectedLot.id ? selectedLot.ghost.teamId : null) : selected
  const place = presencePlace(selectedTeam, byAirport && panel === 'settings')
  const placeNow = useRef(place)
  placeNow.current = place
  const presence = useRef<ReturnType<typeof reportPresence> | null>(null)
  useEffect(() => {
    presence.current = reportPresence(() => placeNow.current)
    return () => presence.current?.stop()
  }, [])
  useEffect(() => presence.current?.tell(), [place])
  // a clicked notification: whatever is under way on the map gives way, then its company or the airport opens, which
  // opens the task or chat itself. One gone by now opens nothing; declining to leave unsaved files stays put
  const asked = useOpenRequest((s) => s.asked)
  const loaded = useStore((s) => s.loaded)
  useEffect(() => {
    if (!asked || !loaded) return
    useOpenRequest.setState({ asked: null })
    const teamId = placeOf(homeWorld(useStore.getState()), asked)
    if (teamId === null) return
    setHelpOpen(false)
    setPlacing(false)
    setSpot(null)
    setEditing(false)
    setMoving(null)
    const cur = selectedNow.current
    leaveTeam(cur === teamId ? null : cur, () => {
      useOpenRequest.setState({ ready: { ...asked, teamId } })
      if (teamId) {
        setPanel(null)
        setSelectedNow(teamId)
      } else {
        setSelectedNow(null)
        setByAirport(true)
        setPanel('settings')
      }
    })
  }, [asked, loaded])
  // the building under the pointer: it darkens and its name tag lifts
  const [hovered, setHovered] = useState<string | null>(null)
  const hover = useCallback((id: string, on: boolean) => setHovered((cur) => (on ? id : cur === id ? null : cur)), [])
  const open = selected ? town.lots.find((l) => l.id === selected) : undefined
  // the settings drawer is closed the same ways as a company's; the new company's sheet goes back to
  // picking a plot, and picking stops only on Esc or its own button, since the map is still being explored
  const close = useCallback((key = false) => {
    if (helpOpen) {
      // a click on the map may put away the sheet over the help first, as with a drawer's detail sheets
      if (!key && putAwaySampleSheet()) return
      setHelpOpen(false)
      refocus.current = helpButton
      return
    }
    if (moving) {
      setMoving(null)
      return
    }
    if (editing) {
      if (key) setEditing(false)
      return
    }
    if (spot) {
      setSpot(null)
      refocus.current = newButton
      return
    }
    if (placing) {
      if (key) setPlacing(false)
      return
    }
    // a click on the map may put away the drawer's detail sheets first (Esc does so on its own)
    if (!key && putAwaySheets()) return
    setSelected(null)
    if (panel === 'profile') refocus.current = profileButton
    setPanel(null)
  }, [panel, spot, placing, editing, moving, helpOpen])
  useEffect(() => {
    if (!open && !settingsOpen && !placing && !editing && !helpOpen) return
    // a draft in a box keeps its Esc, and with it the drawer it is written in
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !inTerminal(e) && !keepsEscape(e.target) && close(true)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, settingsOpen, placing, editing, helpOpen, close])
  // the watch reads the latest of these, as it outlives renders
  const idle = useRef({ main: false, following: false, strollers: 0, staff })
  idle.current = { main: !selected && !panel && !placing && !editing && !helpOpen, following: following !== null, strollers, staff }
  useEffect(() => {
    const watch = watchIdle(window, {
      seconds: () => usePrefs.getState().idleFollow,
      canStart: () => idle.current.main && (idle.current.strollers > 0 || (usePrefs.getState().idleFollowTarget === 'all' && idle.current.staff.length > 0)),
      following: () => idle.current.following,
      start: () => {
        const next = pickFollowTarget(idle.current.strollers, idle.current.staff, lastFollowed.current, usePrefs.getState().idleFollowTarget)
        if (!next) return
        lastFollowed.current = next
        idle.current.following = true
        setFollowing(next)
      },
      stop: (e) => {
        if (e.type === 'pointerdown') pressHeld.current = true
        idle.current.following = false
        setFollowing(null)
      },
      onMap: (e) => e.target instanceof Element && !!e.target.closest('.fusion-canvas'),
      focused: () => document.hasFocus(),
    })
    return watch.dispose
  }, [])
  // anything else taking the view, or the person no longer being about, lets them go
  const gone = following?.kind === 'stroller' ? following.index >= strollers : following?.kind === 'crew' && (idleFollowTarget !== 'all' || !staff.some((r) => r.id === following.id))
  useEffect(() => {
    if (selected || panel || placing || editing || helpOpen || gone) setFollowing(null)
  }, [selected, panel, placing, editing, helpOpen, gone])
  // an employee followed: their office stays cut away the whole time, and their name shows over them
  const followedCrew = following?.kind === 'crew' ? staff.find((r) => r.id === following.id) : undefined
  // a company closed while it was being moved is let go
  const stands = (id: string) => {
    const w = homeWorld(useStore.getState())
    return !!w.teams[id] || !!w.ghosts?.[id] || id === STAFFING_ID || landmarksOf(w).some((l) => siteId(l.kind) === id)
  }
  useEffect(() => {
    if (moving && !stands(moving)) setMoving(null)
  }, [moving, key])
  // a company that was closed puts its file away
  useEffect(() => {
    if (selected && !stands(selected)) setSelectedNow(null)
  }, [selected, key])
  // The simulator pins its generated layout in memory; real positions arrive in team records.
  useEffect(() => {
    if (!MOCK) return
    const missing = town.lots.filter((lot) => !lot.ghost && !homeWorld(useStore.getState()).teams[lot.id]?.plot)
    if (missing.length) useStore.setState((s) => {
      for (const lot of missing) s.world.teams[lot.id].plot = { at: lot.at, style: lot.style, seed: lot.seed }
    })
  }, [town])
  // the company moves with its look; the land it leaves goes back to the sea. Put back where it was,
  // nothing changes
  const moveTo = (at: Spot) => {
    const lot = town.lots.find((l) => l.id === moving)
    const site = town.sites.find((s) => siteId(s.kind) === moving)
    setMoving(null)
    // the staffing agency and the landmarks keep where they stand on the backend, apart from the companies
    if (moving === STAFFING_ID && !sameSpot(town.staffingAt, at)) {
      if (MOCK) useStore.setState((s) => { s.world.places = { ...s.world.places, staffing: { id: STAFFING_ID, at } } })
      else void attempt(() => request('PATCH', '/places/staffing', { at }))
    }
    if (site && !sameSpot(site.at, at)) {
      // the pier turns to face open sea wherever it goes; the backend turns it there itself
      const face = site.kind === 'dock' ? dockFace(town, at) ?? undefined : undefined
      if (MOCK) useStore.setState((s) => { const l = s.world.landmarks?.[site.kind]; if (l) { l.at = at; if (face !== undefined) l.face = face } })
      else void attempt(() => request('PATCH', `/landmarks/${site.kind}`, { at }))
    }
    if (!lot || sameSpot(lot.at, at)) return
    const plot = { at, style: lot.style, seed: lot.seed }
    if (lot.ghost) void attempt(() => moveGhost(lot.id, plot))
    else if (MOCK) useStore.setState((s) => { s.world.teams[lot.id].plot = plot })
    else void attempt(() => request('PATCH', `/teams/${lot.id}`, { plot }))
  }
  const pickMoving = (id: string) => setMoving((cur) => (cur === id ? null : id))
  const found = (input: Parameters<typeof createTeam>[1]) => {
    if (!spot) return
    // the town's shape is settled as it is now, with the new company on its plot
    const settle = (id: string) => {
      if (MOCK) useStore.setState((s) => { s.world.teams[id].plot = { at: spot, ...look } })
      setSpot(null)
      setPlacing(false)
      setSelected(id)
    }
    if (MOCK) {
      let id = ''
      act((w) => void (id = createTeam(w, input).id))
      return settle(id)
    }
    // the sheet stays open if the backend turns it down, so nothing typed is lost
    void attempt(() => request<Team>('POST', '/teams', { ...input, plot: { at: spot, ...look } })).then((team) => {
      if (!team) return
      useStore.setState((s) => { s.world.teams[team.id] = team })
      settle(team.id)
    })
  }

  // a friend island's company put up here: it opens at once, from the world just read of that island
  const foundGhost = (pick: GhostPick) => {
    if (!spot) return
    const at = spot
    void attempt(() => createGhost({ peerId: pick.peerId, teamId: pick.teamId, name: pick.name, plot: { at, ...pick.look } })).then((g) => {
      if (!g) return
      seedFeed(pick.peerId, pick.world)
      useStore.setState((s) => {
        const w = s.home ?? s.world
        w.ghosts = { ...w.ghosts, [g.id]: g }
      })
      setSpot(null)
      setPlacing(false)
      setSelected(g.id)
    })
  }

  const airportShown = byAirport && panel === 'settings'
  const towerShown = panel === 'tower'
  const staffingShown = panel === 'staffing'
  const focus = useMemo<FocusBox | null>(() => {
    if (autoView === 'off') return null
    if (shownSite) {
      const [x, z] = rectCenter(town, shownSite.plot)
      // the whole of its ground, and the tallest of what stands on it: the clock tower, a bandstand's roof
      return { x, z, w: shownSite.plot.w * CELL, d: shownSite.plot.d * CELL, height: SITE_HEIGHT[shownSite.kind] }
    }
    if (towerShown) {
      const [x, z] = rectCenter(town, town.airport)
      // the tower with some of the airfield round it, so it is clear where on the island it stands
      return { x: x + POWER_TOWER.x, z: z + POWER_TOWER.z, w: POWER_TOWER.w * 4, d: POWER_TOWER.d * 4, height: POWER_TOWER.h + 2 }
    }
    if (staffingShown) {
      const [x, z] = rectCenter(town, town.staffing)
      // the rotunda with its lawn round it
      return { x, z, w: STAFFING.w * 2.4, d: STAFFING.d * 2.4, height: STAFFING.h + 2 }
    }
    if (airportShown) {
      const [x, z] = rectCenter(town, town.airport)
      // the terminal alone, as it stands cut away, from corner to corner of the free area
      const { x0, x1, z0, z1 } = TERMINAL
      return { x: x + (x0 + x1) / 2, z: z + (z0 + z1) / 2, w: x1 - x0, d: z1 - z0, height: CUT + HALL_LIFT }
    }
    if (spot) {
      const [x, z] = spotCenter(spot)
      return { x, z, w: PLOT_CELLS * CELL, d: PLOT_CELLS * CELL, height: 2 }
    }
    if (!open) return null
    const [x, z] = rectCenter(town, open.building)
    // the cut-away ground floor, with room above for the name tags
    return { x, z, w: open.building.w * CELL, d: open.building.d * CELL, height: CUT + 1.2 }
  }, [open, spot, town, airportShown, towerShown, staffingShown, shownSite, autoView])

  // one `id<TAB>name` line per employee of the open company
  // the empty id is the airport's chats
  const alerts = useStore((s) => ['', ...Object.keys(homeWorld(s).teams)].map((id) => {
    const a = teamAlerts(homeWorld(s), id), b = teamWork(homeWorld(s), id)
    return `${id}\t${a.waitingChats}\t${a.waitingTasks}\t${b.chats}\t${b.tasks}`
  }).join('\n'))
  // the ghost companies' tags, from their computers' follows and how each computer stands
  const peers = usePeers((s) => s.peers)
  const feeds = useFeeds()
  const ghostTags = useMemo(() => {
    const out = new Map<string, { ghost: Ghost; state: ReturnType<typeof ghostState>; there: WorldData | null; face?: Look; owner: string }>()
    for (const g of ghostsOf(homeWorld(useStore.getState()))) {
      const peer = peers?.find((p) => p.id === g.peerId)
      out.set(g.id, { ghost: g, state: ghostState(g, peers, feeds[g.peerId]), there: feeds[g.peerId]?.world ?? null, face: peer?.look, owner: peer?.name ?? '' })
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peers, feeds, key])
  // the open company's people: on the ghost company's own computer while it is open there
  const crewNames = useStore((s) => (selectedTeam ? officePeople(s.world, selectedTeam).map((r) => `${r.id}\t${r.name}`).join('\n') : ''))
  // the airport's tag is in words, so it changes with the language
  const language = useStore((s) => s.world.language)
  const visitors = useVisitors((s) => s.visitors)
  const labels = useMemo(() => {
    // People move about, so each tag follows the point its person writes every frame
    const crew = crewNames.split('\n').filter(Boolean).map((line): LabelSpec => {
      const [id, name] = line.split('\t')
      return { id: `fusion-crew-${id}`, tone: 'fusion-crew', text: name }
    })
    if (followedCrew && !crew.some((c) => c.id === `fusion-crew-${followedCrew.id}`)) {
      crew.push({ id: `fusion-crew-${followedCrew.id}`, tone: 'fusion-crew', text: followedCrew.name })
    }
    const [ax, az] = rectCenter(town, town.airport)
    const airport: LabelSpec = {
      id: 'fusion-airport', at: [ax + AIRPORT_TAG[0], AIRPORT_TAG[1], az + AIRPORT_TAG[2]],
      tone: hovered === AIRPORT_ID && !open && !settingsOpen && !placing && !editing ? 'fusion lifted' : 'fusion',
      text: <span className={visitorsAt(visitors, 'airport').length ? 'fx-tag fx-tag-visited' : 'fx-tag'}><TagWork {...teamWork(homeWorld(useStore.getState()), '')} />{tr('機場')}<TagAlerts {...teamAlerts(homeWorld(useStore.getState()), '')} /><TagVisitors names={visitorsAt(visitors, 'airport')} /></span>,
      onClick: selectAirport,
    }
    const tower: LabelSpec = {
      id: 'fusion-tower', at: [ax + POWER_TOWER.x, POWER_TOWER.h + 2.2, az + POWER_TOWER.z],
      tone: hovered === TOWER_ID && !open && !settingsOpen && !placing && !editing ? 'fusion lifted' : 'fusion',
      text: <span className="fx-tag fx-tag-right">{tr('基地台')}</span>,
      onClick: selectTower,
    }
    const [sx, sz] = rectCenter(town, town.staffing)
    const staffing: LabelSpec = {
      id: 'fusion-staffing', at: [sx, STAFFING.h + 1.6, sz],
      tone: (hovered === STAFFING_HOVER && !open && !settingsOpen && !placing) || moving === STAFFING_ID ? 'fusion lifted' : 'fusion',
      text: <span className="fx-tag">{tr('移民署')}</span>,
      onClick: selectStaffing,
    }
    const tags = town.lots.map((l, i): LabelSpec => {
      const [x, z] = rectCenter(town, l.building)
      const ghost = ghostTags.get(l.id)
      if (ghost) return {
        id: `fusion-${l.id}`, at: [x, l.floors * FLOOR + ROOF_TOP + 0.8, z], tone: (hovered === l.id && !open && !settingsOpen && !placing) || moving === l.id ? 'fusion lifted' : 'fusion',
        text: <GhostTag name={l.name} right={i % 2 === 0} {...ghost} />,
        onClick: () => (helpOpen ? close() : editing ? pickMoving(l.id) : placing ? close() : settingsOpen ? close() : setSelected(l.id)),
      }
      return {
        id: `fusion-${l.id}`, at: [x, l.floors * FLOOR + ROOF_TOP + 0.8, z], tone: (hovered === l.id && !open && !settingsOpen && !placing) || moving === l.id ? 'fusion lifted' : 'fusion',
        // the slip is an inner element: tilting the button itself would swing it round the screen corner,
        // because its tilt applies after the transform that places it. The tilt goes by the company's place
        // in town, so it doesn't change when the open company's tag leaves
        text: <span className={`${i % 2 ? 'fx-tag' : 'fx-tag fx-tag-right'}${visitorsAt(visitors, `team:${l.id}`).length ? ' fx-tag-visited' : ''}`}><TagWork {...teamWork(homeWorld(useStore.getState()), l.id)} />{l.name}<TagAlerts {...teamAlerts(homeWorld(useStore.getState()), l.id)} /><TagVisitors names={visitorsAt(visitors, `team:${l.id}`)} /></span>,
        // with a company open, another company's tag goes straight to that company
        onClick: () => (helpOpen ? close() : editing ? pickMoving(l.id) : placing ? close() : settingsOpen ? close() : setSelected(l.id)),
      }
    })
    // while editing the map, the landmarks are named too, to be picked and moved
    const sites = !editing ? [] : town.sites.map((s): LabelSpec => {
      const [x, z] = rectCenter(town, s.plot)
      return {
        id: `fusion-${siteId(s.kind)}`, at: [x, SITE_HEIGHT[s.kind] + 0.8, z],
        tone: hovered === siteId(s.kind) || moving === siteId(s.kind) ? 'fusion lifted' : 'fusion',
        text: <span className="fx-tag">{landmarkName(s.kind, s.stage)}</span>,
        onClick: () => (helpOpen ? close() : pickMoving(siteId(s.kind))),
      }
    })
    // the open company's own name is in the drawer, and its roof is cut away
    return [...(panel === 'settings' ? [] : [airport]), ...(panel === 'tower' ? [] : [tower]), ...(panel === 'staffing' ? [] : [staffing]), ...tags.filter((t) => t.id !== `fusion-${open?.id}`), ...sites, ...crew]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [town, open, crewNames, followedCrew, hovered, hover, settingsOpen, panel, placing, editing, moving, helpOpen, close, language, alerts, visitors, ghostTags])

  // the names wait while a plane brings the camera in, then fade in on the island
  const voyaging = useVoyage((s) => s.active)
  const shownLabels = useFadingLabels(voyaging ? NO_LABELS : labels)
  const help = useLingering(helpOpen || null)
  // the drawer stays a moment after closing, to fade out
  const drawer = useLingering(selected)
  // a ghost company's drawer works on its own computer: it is opened there as its drawer comes, before it is drawn,
  // and left once the drawer has gone or another company's comes. One that can't be reached gets a sheet saying why
  const drawerLot = drawer.value ? town.lots.find((l) => l.id === drawer.value) : undefined
  const lastGhost = useRef<Ghost | undefined>(undefined)
  const drawerGhost = drawerLot?.ghost ? homeWorld(useStore.getState()).ghosts?.[drawerLot.id] ?? (lastGhost.current?.id === drawerLot.id ? lastGhost.current : undefined) : undefined
  lastGhost.current = drawerGhost
  const openedGhost = useRef<string | null>(null)
  useLayoutEffect(() => {
    const g = drawer.value ? homeWorld(useStore.getState()).ghosts?.[drawer.value] : undefined
    if (g && opens(ghostState(g, usePeers.getState().peers, useFeeds.getState()[g.peerId]))) {
      if (useIsland.getState().island?.ghost?.id !== g.id) openGhost(g)
      openedGhost.current = g.id
    } else {
      openedGhost.current = null
      leaveGhost()
    }
  }, [drawer.value])
  // closed on its own (its computer no longer lets this one in, say): its file goes too
  useEffect(() => {
    if (ghostOpen || !openedGhost.current) return
    if (selectedNow.current === openedGhost.current) setSelectedNow(null)
    openedGhost.current = null
  }, [ghostOpen])
  const settings = useLingering(panel)
  const sheet = useLingering(spot ? 'new' : null)
  // the corners' controls slide off the screen while what is over the map covers them, and back once it has gone
  const sheetsOut = useLeftSheets((s) => s.count > 0)
  const narrow = useNarrow()
  const corners = cornersAway({ help: !!help.value, drawer: !!(drawer.value || settings.value || sheet.value), sheets: sheetsOut, narrow })
  const chrome = !corners.right
  useEffect(() => {
    if (!chrome || !refocus.current) return
    refocus.current.current?.focus({ preventScroll: true })
    refocus.current = null
  }, [chrome])
  // the hint while placing a company or editing the map; it keeps its words as it slides away
  const tipNow = placing && missed ? missText(missed.problem) : placing ? tr('在格線範圍內挑選地點，海上也可以')
    : editing ? (moving ? (town.lots.some((l) => l.id === moving) ? tr('選取公司新地點') : tr('選取新地點')) : tr('選取想要移動的公司或設施')) : ''
  const [tip, setTip] = useState(tipNow)
  if (tipNow && tipNow !== tip) setTip(tipNow)

  // while one company is open, a click anywhere else on the map closes it
  // while one is open, a click on any building, its own office included, closes it as the land and sea do
  // and while the settings are open, the click only puts them away
  const select = useCallback((id: string) => (helpOpen || settingsOpen || placing ? close() : editing ? pickMoving(id)
    : selected ? close() : setSelected(id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [settingsOpen, placing, editing, helpOpen, close, selected])

  // a company's file whooshes open, also when going straight from one company to the next; the island's own buildings each have their own cue
  useEffect(() => { if (selected) playSound('soundOpenTeam') }, [selected])
  useEffect(() => { if (panel && panel !== 'profile') playSound(PANEL_SOUND[panel]) }, [panel])

  // the power tower opens its panel, always this computer's; it can't be moved either
  function selectTower() {
    if (helpOpen || settingsOpen || placing || selected) close()
    else if (!editing) setPanel('tower')
  }

  // the staffing agency opens its file; while editing the map, it is picked to be moved
  function selectStaffing() {
    if (helpOpen || settingsOpen || placing || selected) close()
    else if (editing) pickMoving(STAFFING_ID)
    else setPanel('staffing')
  }

  // the airport opens the settings; it can't be moved, so while editing the map it does nothing
  function selectAirport() {
    if (helpOpen || settingsOpen || placing || selected) close()
    else if (!editing) {
      setByAirport(true)
      setPanel('settings')
    }
  }

  // clicks on empty land or sea close the drawer (see close); a drag that pans the map doesn't
  const down = useRef<[number, number]>([0, 0])
  const span = town.span
  return (
    <div className="fusion-stage" data-away={away ? '' : undefined} onPointerDownCapture={(e) => void (down.current = [e.clientX, e.clientY])}>
    {/* pixel art: PixelPass scales the low-res picture up with hard edges, and `image-rendering: pixelated` keeps
        them sharp on Retina, so dpr 1 is enough. PixelPass draws into its own targets with their own depth, so the
        canvas needs none. It also paces the frames, hence demand. */}
    <Canvas className="fusion-canvas" shadows="basic" dpr={1} frameloop="demand" orthographic
      gl={{ antialias: false, depth: false, stencil: false }}
      camera={{ position: ISO_DIR.clone().multiplyScalar(CAMERA_DISTANCE).toArray(), zoom: 20, near: 1, far: 600 }}
      onPointerMissed={(e) => {
        if (e.type === 'click' && Math.hypot(e.clientX - down.current[0], e.clientY - down.current[1]) <= CLICK_SLOP) close()
      }}
      onCreated={({ gl, raycaster }) => {
        gl.toneMapping = THREE.NoToneMapping
        // the open building's see-through shell is on this layer and should still take clicks
        raycaster.layers.enable(NO_OUTLINE_LAYER)
      }}>
      <Sun reach={span} top={town.top} />
      <IndoorLights />
      <Ocean map={land.sea} calm={calm} />
      <Island town={town} land={land} />
      <Pavement town={town} />
      {(placing || editing) && <MapGrid town={town} moved={moving ?? undefined} />}
      <StreetProps town={town} />
      <TrafficLights town={town} />
      <SiteMotion town={town} />
      {/* each person fades in on their own (see Strollers): a Fade round them all would fight theirs over the same meshes */}
      {(crowd || me) && <Strollers town={town} field={land.field} crowd={crowd} me={me} walked={walkable} />}
      <Trees town={town} />
      {tracked !== null && <FollowCut town={town} onChange={setCutAway} />}
      {town.lots.map((lot) => (
        <Building key={lot.id} lot={lot} town={town} open={lot.id === selected} cut={tracked !== null && (cutAway.includes(lot.id) || followedCrew?.teamId === lot.id)} another={!!open && lot !== open}
          hover={!selected && !settingsOpen && !placing && (hovered === lot.id || moving === lot.id)} onHover={hover} onSelect={select} />
      ))}
      <Airport town={town} open={panel === 'settings'} calm={calm || !planes} away={takingOff} still={editing} onSelect={selectAirport} onHover={(on) => hover(AIRPORT_ID, on)}
        hover={hovered === AIRPORT_ID && !selected && !settingsOpen && !placing && !editing && !helpOpen} />
      <PowerTower town={town} still={editing} onSelect={selectTower} onHover={(on) => hover(TOWER_ID, on)}
        hover={hovered === TOWER_ID && !selected && !settingsOpen && !placing && !editing && !helpOpen} />
      <StaffingAgency town={town} onSelect={selectStaffing} onHover={(on) => hover(STAFFING_HOVER, on)}
        hover={(hovered === STAFFING_HOVER && !selected && !settingsOpen && !placing && !helpOpen) || moving === STAFFING_ID} />
      {editing && <SitePicks town={town} hovered={hovered} moving={moving} onHover={hover} onPick={(id) => (helpOpen ? close() : pickMoving(id))} />}
      {placing && <Placer town={town} picked={spot} onPick={pickSpot} onMiss={missSpot} />}
      {spot && <BuildingPreview look={ghostPick?.look ?? look} at={spot} ghost={!!ghostPick} />}
      {moving && <Placer key={moving} town={town} picked={null} onPick={moveTo} moved={moving} can={(s) => canMove(town, moving, s)} size={moving === STAFFING_ID ? STAFFING_LOT.w : PLOT_CELLS} />}
      <Ambient town={town} calm={calm} clouds={clouds} planes={planes} />
      {!calm && <Voyage town={town} landing={landing} clouds={clouds} />}
      <MapControls makeDefault enableRotate={false} enableDamping dampingFactor={0.12} screenSpacePanning={false}
        minZoom={MIN_ZOOM} maxZoom={MAX_ZOOM} zoomSpeed={ZOOM_SPEED * zoomSensitivity / 100} />
      <CameraRig town={town} radius={town.radius} span={span} top={town.top} focus={focus} focusKey={!focus ? null : shownSite ? `site:${shownSite.kind}` : towerShown ? 'tower' : staffingShown ? 'staffing' : airportShown ? 'airport' : selected ?? (spot ? `spot:${spot}` : null)}
        panOnly={autoView === 'pan'} blocked={(settingsOpen && !meFollow && (autoView === 'panZoom' || !(airportShown || towerShown || staffingShown || siteShown))) || !!helpOpen} wide={(placing || editing) && !selected ? town.middle : null}
        following={!tracked ? false : meFollow && autoView === 'pan' ? 'pan' : 'zoom'} aside={meFollow} held={pressHeld} landing={landing} />
      <LabelProjector />
      <FigureBatch />
      <ShaderWarmup />
      <PixelPass pixel={2} />
      {debug && <FrameCounter />}
    </Canvas>
    <LabelLayer labels={shownLabels} />
    <div className="fx-top-left" {...tucked(corners.left)}>
      <Brand />
    </div>
    {debug && (
      <div className="fx-debug">
        <FpsDebug />
        {MOCK && <CleanMacDebug />}
        <DaylightDebug />
      </div>
    )}
    <div className="fx-walk" {...tucked(!walkable)}>
      <WalkKeys />
    </div>
    <div className="fx-map-tip" {...tucked(!chrome || !tipNow)}>
      <p className="fx-corner-note fx-tag" role="status">{tip}</p>
    </div>
    <div className="fx-corner" {...tucked(!chrome)}>
      {/* the one button a mode leaves stays put, under the pointer; the rest go up off the screen and wait there */}
      <div className="fx-slot" {...tucked(editing)}>
        <button ref={newButton} type="button" className="fx-corner-text fx-tag" onClick={() => setPlacing(!placing)}>
          <TwoWay now={placing ? tr('取消') : tr('＋ 新公司')} other={placing ? tr('＋ 新公司') : tr('取消')} />
        </button>
      </div>
      <div className="fx-slot" {...tucked(placing)}>
        <button type="button" className="fx-corner-text fx-tag" aria-pressed={editing}
          onClick={() => { setEditing(!editing); setMoving(null) }}>
          <TwoWay now={editing ? tr('完成#button') : tr('編輯地圖')} other={editing ? tr('編輯地圖') : tr('完成#button')} />
        </button>
      </div>
      <div className="fx-slot" {...tucked(placing || editing)}><LanguageMenu /></div>
      <div className="fx-slot" {...tucked(placing || editing)}>
        <button ref={helpButton} type="button" className="fx-settings-trigger fx-tag" aria-label={tr('說明')} onClick={() => setHelpOpen('help')}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3" />
            <path d="M12 17h.01" />
          </svg>
        </button>
      </div>
      <div className="fx-slot" {...tucked(placing || editing)}>
        <ProfileButton buttonRef={profileButton} onClick={() => setPanel('profile')} />
      </div>
    </div>
    {sheet.value && <NewCompanySheet leaving={sheet.leaving} onGone={sheet.gone} onCreate={found} look={look} onReroll={() => setLook(randomLook())}
      onGhost={setGhostPick} onCreateGhost={foundGhost} />}
    {help.value && <Help initialTab={help.value} leaving={help.leaving} onGone={help.gone} />}
    {settings.value === 'settings' && <Settings leaving={settings.leaving} onGone={settings.gone} />}
    {settings.value === 'tower' && <TowerPanel leaving={settings.leaving} onGone={settings.gone} onProfile={() => setPanel('profile')} />}
    {settings.value === 'profile' && <Profile leaving={settings.leaving} onGone={settings.gone}
      sight={{ shown: shownSite?.kind ?? null, onShow: !remote && autoView !== 'off' && town.sites.length ? setSight : undefined }} />}
    {settings.value === 'staffing' && <StaffingPanel leaving={settings.leaving} onGone={settings.gone} />}
    <IslandBar />
    {drawer.value && drawerGhost && drawerLot && (ghostOpen === drawerGhost.id
      ? <Drawer teamId={drawerGhost.teamId} look={drawerLot} leaving={drawer.leaving} onGone={drawer.gone} />
      : <GhostDrawer ghost={drawerGhost} look={drawerLot} leaving={drawer.leaving} onGone={drawer.gone} />)}
    {drawer.value && !drawerLot?.ghost && (
      <Drawer teamId={drawer.value} look={drawerLot ?? { style: 'tower', seed: 0 }}
        leaving={drawer.leaving} onGone={drawer.gone} />
    )}
    </div>
  )
}

/**
 * Props for something on the map's edge that slides off the screen when `away` (fusion.css, `data-tucked`), out of
 * reach of the pointer and the keyboard, and back when not, rather than coming and going at once.
 */
const tucked = (away: boolean) => ({ 'data-tucked': away ? '' : undefined, inert: away || undefined, 'aria-hidden': away || undefined })

/** A button's words, as wide as the words it turns into, so it stays the same size under the pointer either way. */
function TwoWay({ now, other }: { now: string; other: string }) {
  return <span className="fx-two-way"><span>{now}</span><span aria-hidden="true">{other}</span></span>
}

/** How long to wait for the person picked to follow to be drawn before giving up on them, in milliseconds. */
const FOLLOW_SEEN_MS = 3000

/** How long a building stays cut away after the person followed comes out from behind it, in seconds. */
const CUT_LINGER = 1.5
/** Points on a stroller checked for being hidden: feet and head, either side, in world units. */
const FOLLOW_PROBES: Array<[number, number]> = [[0.2, -0.35], [0.2, 0.35], [1.6, -0.35], [1.6, 0.35]]

/** Tells which buildings hide the person followed, each frame; one stays listed a moment after, so it doesn't flicker. */
function FollowCut({ town, onChange }: { town: Town; onChange: (ids: string[]) => void }) {
  const boxes = useMemo(() => town.lots.map((l) => {
    const [x, z] = rectCenter(town, l.building)
    return { id: l.id, box: { x, z, w: l.building.w * CELL, d: l.building.d * CELL, height: l.floors * FLOOR + ROOF_TOP } }
  }), [town])
  const seen = useRef(new Map<string, number>())
  const shown = useRef('')
  useEffect(() => () => onChange([]), [onChange])
  useFrame(({ clock }) => {
    if (!followed.seen) return
    const now = clock.elapsedTime
    const p = new THREE.Vector3()
    for (const { id, box } of boxes) {
      const hit = FOLLOW_PROBES.some(([up, side]) => hidesPoint(box, p.copy(followed.at).addScaledVector(SCREEN_RIGHT, side).setY(followed.at.y + up)))
      if (hit) seen.current.set(id, now)
    }
    const ids = boxes.filter(({ id }) => now - (seen.current.get(id) ?? -Infinity) < CUT_LINGER).map(({ id }) => id)
    const key = ids.join()
    if (key !== shown.current) {
      shown.current = key
      onChange(ids)
    }
  })
  return null
}

/** The airport's id among hovered things, and where its name tag sits: above the middle of the terminal roof. */
const AIRPORT_ID = 'airport'
/** The power tower's id among hovered things. */
const TOWER_ID = 'tower'
/** The staffing agency's id among hovered things; no company's id looks like it. */
const STAFFING_HOVER = 'staffing-agency'

/**
 * While editing the map, each landmark's ground takes a click to pick it to be moved, outlined while under the
 * pointer or picked. Nothing is drawn but the outline.
 */
function SitePicks({ town, hovered, moving, onHover, onPick }: {
  town: Town
  hovered: string | null
  moving: string | null
  onHover: (id: string, on: boolean) => void
  onPick: (id: string) => void
}) {
  return <>
    {town.sites.map((s) => {
      const id = siteId(s.kind)
      const [x, z] = rectCenter(town, s.plot)
      const on = hovered === id || moving === id
      return (
        <group key={id}>
          <mesh position={[x, SITE_HEIGHT[s.kind] / 2, z]} layers={NO_OUTLINE_LAYER}
            onClick={(e) => { e.stopPropagation(); if (e.delta <= 5) onPick(id) }}
            onPointerOver={(e) => { e.stopPropagation(); onHover(id, true); document.body.style.cursor = 'pointer' }}
            onPointerOut={() => { onHover(id, false); document.body.style.cursor = '' }}>
            <boxGeometry args={[s.plot.w * CELL, SITE_HEIGHT[s.kind], s.plot.d * CELL]} />
            <meshBasicMaterial colorWrite={false} depthWrite={false} />
          </mesh>
          {on && <PlotOutline x={x} z={z} size={s.plot.w * CELL} on={moving === id} bad={false} />}
        </group>
      )
    })}
  </>
}
const AIRPORT_TAG: [number, number, number] = [(TERMINAL.x0 + TERMINAL.x1) / 2, TERMINAL.h + 2.5, (TERMINAL.z0 + TERMINAL.z1) / 2]

/** Wheel zoom speed; three.js's default of 1 jumps too far per notch. */
const ZOOM_SPEED = 0.45

/** CSS fades, matching the 3D ones. */
const FADE_MS = FADE_SECONDS * 1000

/**
 * Keeps the last non-null value after it turns null, flagged as leaving, until `gone` is called (when its
 * fade-out ends). With reduced motion there is no fade, so it goes at once. Where sheets paste on through View
 * Transitions, a value coming from nothing is held back until one has started and then given inside it (paste.ts
 * `pasteIn`), so the sheet is first drawn only as the picture that pastes it on.
 */
function useLingering<T extends string>(value: T | null): { value: T | null; leaving: boolean; gone: () => void } {
  const [kept, setKept] = useState(value)
  const [paste] = useState(canPaste)
  const opening = paste && value !== null && kept === null && !inPaste()
  if (value !== null && value !== kept && !opening) setKept(value)
  if (value === null && kept !== null && calm) setKept(null)
  useLayoutEffect(() => {
    if (opening && value !== null) pasteIn(() => setKept(value))
  }, [opening, value])
  const gone = useCallback(() => setKept(null), [])
  return { value: opening ? null : value ?? kept, leaving: value === null && kept !== null, gone }
}

/**
 * Labels fade in through CSS when they mount; a label that goes away is kept for one fade with a `leaving`
 * class (and no click) so it can fade out where it was.
 */
function useFadingLabels(labels: LabelSpec[]): LabelSpec[] {
  const [leaving, setLeaving] = useState<LabelSpec[]>([])
  const last = useRef(labels)
  useEffect(() => {
    const now = new Set(labels.map((l) => l.id))
    const gone = last.current.filter((l) => !now.has(l.id))
    last.current = labels
    if (!gone.length) return
    const goneIds = new Set(gone.map((l) => l.id))
    setLeaving((cur) => [
      ...cur.filter((l) => !now.has(l.id) && !goneIds.has(l.id)),
      ...gone.map((l) => ({ ...l, tone: `${l.tone} leaving`, onClick: l.onClick && (() => {}) })),
    ])
    // not cleared when labels change again: each batch removes itself
    // with room to spare: a busy frame can start the CSS fade late
    setTimeout(() => setLeaving((cur) => cur.filter((l) => !goneIds.has(l.id))), calm ? 0 : FADE_MS + 300)
  }, [labels])
  return useMemo(() => {
    const now = new Set(labels.map((l) => l.id))
    return [...labels, ...leaving.filter((l) => !now.has(l.id))]
  }, [labels, leaving])
}

/**
 * The sky, the light from it and the sun (the moon by night), at the time of day the preferences follow. The sun's
 * shadow box covers what the camera sees (`fitSunShadow`), at most the town and the clouds passing over it, from
 * wherever the sun stands. `top` is the height of the tallest building.
 */
function Sun({ reach, top }: { reach: number; top: number }) {
  const half = shadowHalf(reach)
  // off in the preferences: no shadow map is drawn at all
  const shadows = usePrefs((s) => s.shadows)
  const daylight = usePrefs((s) => s.daylight)
  const sun = useRef<THREE.DirectionalLight>(null)
  const sky = useRef<THREE.HemisphereLight>(null)
  const background = useRef<THREE.Color>(null)
  // how deep the town and its clouds reach along the sunlight, even with the sun at its lowest
  const depth = half * Math.SQRT2 * Math.cos(THREE.MathUtils.degToRad(MIN_SUN_ELEVATION)) + 12
  const distance = depth + 30
  // the frames run all the time anyway (PixelPass), so this costs no extra ones
  useFrame(({ camera }) => {
    lightAt(debugDaylight.phase ?? phaseOf(daylight, new Date()), light)
    background.current?.copy(light.sky)
    if (sky.current) {
      sky.current.color.copy(light.above)
      sky.current.groundColor.copy(light.below)
      sky.current.intensity = light.fill
    }
    if (sun.current) {
      sun.current.color.copy(light.sun)
      sun.current.intensity = light.strength
      const fit = fitSunShadow(seenPoints(camera, top), light.toSun, half)
      sun.current.target.position.copy(fit.center)
      sun.current.target.updateMatrixWorld()
      sun.current.position.copy(fit.center).addScaledVector(light.toSun, distance)
      const box = sun.current.shadow.camera
      if (box.right !== fit.half) {
        box.left = box.bottom = -fit.half
        box.right = box.top = fit.half
        box.updateProjectionMatrix()
        sun.current.shadow.normalBias = sunNormalBias(fit.half)
      }
    }
    for (const m of glowing) m.emissiveIntensity = light.glow
  })
  return (
    <>
      <color ref={background} attach="background" args={[light.sky]} />
      <hemisphereLight ref={sky} args={[light.above, light.below, light.fill]} />
      <directionalLight ref={sun} position={light.toSun.clone().multiplyScalar(distance).toArray()} intensity={light.strength} color={light.sun} castShadow={shadows}
        shadow-mapSize={[SHADOW_MAP, SHADOW_MAP]} shadow-bias={sunDepthBias(1, distance + depth)} shadow-normalBias={sunNormalBias(half)}
        shadow-camera-left={-half} shadow-camera-right={half} shadow-camera-top={half} shadow-camera-bottom={-half}
        shadow-camera-near={1} shadow-camera-far={distance + depth} />
    </>
  )
}

/**
 * Fits the island on first load, pans with WASD / arrow keys, and keeps the view over the island. Opening a
 * building flies to it and locks the view; closing it flies back to where the player was and unlocks. With
 * the auto view preference at pan, it goes there at the player's zoom and only panning locks; at off there is
 * no `focus`, so the camera neither moves nor locks.
 */
/** How long the camera takes to fly to a building and back, in seconds. */
const FLY_SECONDS = 0.9

/** An open office fills a bit more than the free area: its empty outer floor corners may be cut off. */
const OFFICE_ZOOM = 1.14

/** Following someone on the island: zoomed in at least this far, the view catching up at this rate per second. */
const FOLLOW_ZOOM = MAX_ZOOM
const FOLLOW_RATE = 5
/** How long the camera takes to get to the person it starts following, in seconds. */
const FOLLOW_ENTER_SECONDS = 2.5
/** The height on a stroller kept in the middle of the screen, in world units: about their waist. */
const FOLLOW_AIM = 0.8


/** The longest the clouds wait over another island for its world and its companies' sizes, before parting on what has come. */
const LANDING_LIMIT_MS = 15000

/**
 * Gone to another island, or back: counts each arrival once its world and every company's size are in, so the
 * camera lands on the whole town at once and the clouds part (`coverIsland`, `revealBoot`), rather than showing
 * the airport alone while the buildings come; sizes kept from the last visit will do, and are asked again after.
 * Never later than `LANDING_LIMIT_MS`.
 */
function useLanding(teamIds: string) {
  const islandId = useMapIsland()
  const arriving = useStore((s) => s.arriving)
  const sized = useSizesKnown(teamIds)
  const [landing, setLanding] = useState(0)
  const [waiting, setWaiting] = useState(false)
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    setWaiting(true)
  }, [islandId])
  useEffect(() => {
    if (!waiting) return
    const land = () => {
      setWaiting(false)
      setLanding((n) => n + 1)
    }
    if (!arriving && sized) return land()
    const timer = setTimeout(land, LANDING_LIMIT_MS)
    return () => clearTimeout(timer)
  }, [waiting, arriving, sized])
  return landing
}

function CameraRig({ town, radius, span, top, focus, focusKey, panOnly, blocked, wide, following, aside, held, landing }: {
  town: Town; radius: number; span: number; top: number; focus: FocusBox | null; focusKey: string | null; panOnly: boolean; blocked: boolean
  /** Placing a new company: the middle of the town, which is shown with the sea a new plot may go on. */
  wide: [number, number] | null
  /** The camera stays on `followed`: zoomed in, the player neither panning nor zooming; or, at `'pan'`, at the player's zoom. */
  following: false | 'zoom' | 'pan'
  /** The person followed stays in the middle of the screen the right-hand drawer leaves free. */
  aside: boolean
  /** Set by a press that stopped following: the map isn't dragged until the press ends. */
  held: { current: boolean }
  /** Counts arrivals on another island (or back): each lands the camera on it again, as the clouds part. */
  landing: number
}) {
  const controls = useThree((s) => s.controls) as unknown as (THREE.EventDispatcher<{ start: object }> & { target: THREE.Vector3; update: () => void; enabled: boolean; enablePan: boolean; zoomToCursor: boolean; minZoom: number }) | null
  const gl = useThree((s) => s.gl)
  const camera = useThree((s) => s.camera) as THREE.OrthographicCamera
  const size = useThree((s) => s.size)
  const fitted = useRef(false)
  const keys = useRef(new Set<string>())
  const bootKind = useRef<Intro['kind'] | undefined>(undefined)
  const bootFrames = useRef(0)
  const landed = useRef(landing)

  // the zoom that fits a grid `reach` wide, with its tallest building, in view
  const fit = (reach: number) => {
    // seen from the corner, the grid's screen width is its diagonal; its height is that, foreshortened by the tilt
    const across = (reach * 2) / Math.SQRT2
    // plus the tallest building, which stands up out of the grid on screen
    const tall = across * ISO_DIR.y + top * Math.sqrt(1 - ISO_DIR.y ** 2)
    return THREE.MathUtils.clamp(Math.min((size.width * 0.85) / across, (size.height * 0.8) / tall), MIN_ZOOM, MAX_ZOOM)
  }
  const voyaging = useVoyage((s) => s.active)
  useEffect(() => {
    // arrived on another island: fit it afresh, with the short landing; unless a plane is bringing the camera in
    const travel = landing !== landed.current
    if (travel) {
      landed.current = landing
      if (useVoyage.getState().active) return
      fitted.current = false
      bootFrames.current = 0
    }
    if (fitted.current || !size.width || !size.height || !controls) return
    fitted.current = true
    const shot = islandView(town, size)
    controls.minZoom = Math.min(MIN_ZOOM, shot.zoom)
    controls.target.copy(shot.target)
    const distance = Math.max(CAMERA_DISTANCE, town.radius * 3)
    camera.position.copy(shot.target).addScaledVector(ISO_DIR, distance)
    camera.far = distance * 3
    camera.lookAt(shot.target)
    const intro = travel ? introFor(true, calm) : nextIntro(localStorage, calm)
    bootKind.current = intro?.kind
    camera.zoom = shot.zoom
    camera.updateProjectionMatrix()
    // a plane brings the camera in from over the sea (Voyage), from its first frame
    if (intro) startIntro(intro)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    controls.update()
  }, [camera, controls, size, town, landing])
  // the sea all round where a new plot may go
  const around = (REACH_CELLS + PLOT_CELLS) * CELL

  // where the camera is flying to, and the view to go back to when the building closes
  const fly = useRef<{ from: Shot; to: Shot; time: number; seconds?: number } | null>(null)
  const home = useRef<Shot | null>(null)
  // the flight back out once the building closes, kept past a press that stops it, which may be a click opening the next
  const back = useRef<Return | null>(null)
  /** Starts a flight from wherever the camera is now. */
  const flyTo = (to: Shot) => {
    if (controls) fly.current = { from: { target: controls.target.clone(), zoom: camera.zoom }, to, time: 0 }
  }
  const locked = useRef(false)
  // panning to a building and staying on it, while the player zooms: `aim` is where to look at a given zoom
  const pan = useRef<{ from: THREE.Vector3; aim: (zoom: number) => THREE.Vector3; time: number } | null>(null)
  const panLocked = useRef(false)
  // whether the view left `home` zoomed in by us, so going back should undo the zoom too
  const zoomed = useRef(false)
  useEffect(() => {
    if (!wide || !controls) return
    // pull back over the middle of the town, if not already far enough out
    flyTo({ target: new THREE.Vector3(wide[0], 0, wide[1]), zoom: Math.min(camera.zoom, fit(span + around)) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!wide, controls])
  useEffect(() => {
    if (!controls) return
    if (focus) {
      // remember the player's view only when coming from the map, not when switching companies
      // mid-flight (say, back from following someone), the view being flown to is the one to come back to
      if (!home.current) home.current = homeOnOpen({ target: controls.target, zoom: camera.zoom }, fly.current?.to ?? null, back.current)
      back.current = null
      const view = { width: size.width, height: size.height, coverRight: drawerWidth(size.width) }
      if (panOnly) {
        fly.current = null
        pan.current = { from: controls.target.clone(), aim: (zoom) => focusTarget(focus, view, zoom), time: 0 }
      } else {
        pan.current = null
        zoomed.current = true
        flyTo(focusView(focus, view, focusKey === 'airport' || focusKey === 'tower' || focusKey === 'staffing' || focusKey?.startsWith('spot:') ? 1 : OFFICE_ZOOM, focusKey === 'airport'))
      }
    } else {
      pan.current = null
      if (home.current) {
        const to = zoomed.current ? home.current : { target: home.current.target, zoom: camera.zoom }
        flyTo(to)
        back.current = { to }
      }
      home.current = null
      zoomed.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey, panOnly, controls])
  // the zoom to settle at while following someone, or null when not
  const followZoom = useRef<number | null>(null)
  // getting to the person followed: from where the view was, and how far in, in seconds
  const followEnter = useRef<{ from: Shot | null; time: number }>({ from: null, time: 0 })
  // the view before following someone, gone back to when it stops
  const beforeFollow = useRef<Shot | null>(null)
  // following at the player's zoom, panning along only (`following` is 'pan')
  const followedPanning = useRef(false)
  useEffect(() => {
    if (!following) {
      followZoom.current = null
      const back = beforeFollow.current
      beforeFollow.current = null
      if (!back) return
      // only panned along: back to where it was, at the zoom the player has now
      if (followedPanning.current) back.zoom = camera.zoom
      // a company or the airport opening took over the view: closing it comes back here instead
      if (focus) {
        if (home.current) home.current = back
      } else flyTo(back)
      return
    }
    followedPanning.current = following === 'pan'
    // mid-flight, the view being flown to is the one to come back to
    // switching between flying in and panning keeps the view to come back to
    if (!beforeFollow.current) beforeFollow.current = fly.current ? { target: fly.current.to.target.clone(), zoom: fly.current.to.zoom }
      : controls ? { target: controls.target.clone(), zoom: camera.zoom } : null
    fly.current = null
    pan.current = null
    followZoom.current = Math.max(camera.zoom, FOLLOW_ZOOM)
    followEnter.current = { from: null, time: 0 }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [following, camera])
  useEffect(() => {
    locked.current = !!focus || blocked || !!following || voyaging
    // the wheel still zooms while the view pans to stay on a building, or on whom it follows
    panLocked.current = !blocked && !voyaging && (following ? following === 'pan' : !!focus && panOnly)
    if (controls) {
      controls.enabled = !held.current && (!locked.current || panLocked.current)
      controls.enablePan = !panLocked.current
    }
    if (locked.current) keys.current.clear()
    // whatever the camera was doing, the plane takes over; the view to go back to was on the island left
    if (voyaging) {
      fly.current = null
      pan.current = null
      home.current = null
      back.current = null
      zoomed.current = false
    }
  }, [focus, panOnly, blocked, following, controls, held, voyaging])
  useEffect(() => {
    if (!controls) return
    const up = () => {
      if (!held.current) return
      held.current = false
      controls.enabled = !locked.current || panLocked.current
    }
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
    return () => {
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', up, true)
    }
  }, [controls, held])
  useEffect(() => {
    if (!controls) return
    const cancel = () => {
      // a click fires this too: note where the flight back stopped, to tell a click from a drag later (homeOnOpen)
      if (fly.current && back.current && fly.current.to === back.current.to) {
        back.current.stoppedAt = controls.target.clone()
        back.current.stoppedZoom = camera.zoom
      }
      fly.current = null
    }
    controls.addEventListener('start', cancel)
    return () => controls.removeEventListener('start', cancel)
  }, [controls, camera])
  // the wheel zooms in towards the pointer, but out about the middle of the screen: decided for each wheel
  // step just before the controls see it (they listen on the canvas; this listens on its parent, capturing)
  useEffect(() => {
    const host = gl.domElement.parentElement
    if (!controls || !host) return
    // zooming towards the pointer would pan, which is locked while panned to a building
    const pick = (e: WheelEvent) => void (controls.zoomToCursor = e.deltaY < 0 && !panLocked.current)
    host.addEventListener('wheel', pick, { capture: true, passive: true })
    return () => host.removeEventListener('wheel', pick, { capture: true })
  }, [controls, gl])

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (e.ctrlKey || e.metaKey || e.altKey || !(e.code in PAN_KEYS || e.key === 'Shift')) return
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return
      // keys pressed inside the drawer scroll the drawer, and an open building holds the view still
      if (el?.closest?.('.fx-drawer') || locked.current) return
      keys.current.add(e.code)
      if (PAN_KEYS[e.code]) fly.current = null
      if (e.code.startsWith('Arrow')) e.preventDefault()
    }
    const up = (e: KeyboardEvent) => void keys.current.delete(e.code)
    const clear = () => keys.current.clear()
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', clear)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', clear)
    }
  }, [])

  useFrame((_, delta) => {
    if (!controls) return
    // the second frame with the camera in place: the first has compiled and drawn the scene
    if (fitted.current && bootFrames.current < 2 && ++bootFrames.current === 2) revealBoot(bootKind.current)
    // a plane has the camera (Voyage)
    if (useVoyage.getState().active) return
    const t = controls.target
    let ax = 0
    let az = 0
    for (const k of keys.current) {
      ax += PAN_KEYS[k]?.[0] ?? 0
      az += PAN_KEYS[k]?.[1] ?? 0
    }
    if (ax || az) {
      // screen directions flattened onto the ground; same on-screen speed at any zoom
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize()
      const fwd = new THREE.Vector3(right.z, 0, -right.x)
      const fast = keys.current.has('ShiftLeft') || keys.current.has('ShiftRight') ? 2 : 1
      const step = (KEY_PAN_PX * fast * Math.min(delta, 0.05)) / camera.zoom
      const move = right.multiplyScalar(ax).add(fwd.multiplyScalar(az)).normalize().multiplyScalar(step)
      t.add(move)
      camera.position.add(move)
    }
    if (pan.current) {
      // the zoom stays the player's, even mid-way; the building stays centred as it changes
      const f = pan.current
      f.time += Math.min(delta, 0.05)
      const p = calm ? 1 : Math.min(1, f.time / FLY_SECONDS)
      const goal = f.aim(camera.zoom)
      const offset = camera.position.clone().sub(t)
      t.copy(p === 1 ? goal : f.from.clone().lerp(goal, 1 - (1 - p) ** 3))
      camera.position.copy(t).add(offset)
    }
    if (fly.current) {
      const f = fly.current
      // fast at first, settling gently; straight there when motion is reduced
      f.time += Math.min(delta, 0.05)
      const p = calm ? 1 : THREE.MathUtils.clamp(f.time / (f.seconds ?? FLY_SECONDS), 0, 1)
      const shot = shotAt(f.from, f.to, 1 - (1 - p) ** 3)
      // the camera keeps its offset from what it looks at; it lands exactly on the goal, so closing a
      // building returns to the very same view
      const offset = camera.position.clone().sub(t)
      t.copy(p === 1 ? f.to.target : shot.target)
      camera.position.copy(t).add(offset)
      camera.zoom = p === 1 ? f.to.zoom : shot.zoom
      camera.updateProjectionMatrix()
      if (p === 1) {
        fly.current = null
      }
    }
    if (followZoom.current !== null && followed.seen) {
      // the person's waist, slid along the line of sight down to the ground the camera looks at
      const panning = followedPanning.current
      const zoom = panning ? camera.zoom : followZoom.current
      const goal = followed.at.clone().setY(followed.at.y + FOLLOW_AIM)
      // to the middle of what the drawer leaves free, half its width left of the screen's middle
      if (aside) goal.addScaledVector(SCREEN_RIGHT, drawerWidth(size.width) / 2 / zoom)
      goal.addScaledVector(ISO_DIR, -goal.y / ISO_DIR.y)
      const offset = camera.position.clone().sub(t)
      const enter = followEnter.current
      if (!enter.from) enter.from = { target: t.clone(), zoom: camera.zoom }
      enter.time += Math.min(delta, 0.05)
      const p = calm ? 1 : Math.min(1, enter.time / FOLLOW_ENTER_SECONDS)
      if (p < 1) {
        // on the way there, easing in and out; the goal moves with the person, so the flight bends to meet them
        const u = p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2
        const shot = shotAt(enter.from, { target: goal, zoom: panning ? enter.from.zoom : zoom }, u)
        t.copy(shot.target)
        if (!panning) camera.zoom = shot.zoom
      } else {
        // there: keep up with them, a little softly
        const k = calm ? 1 : 1 - Math.exp(-FOLLOW_RATE * Math.min(delta, 0.05))
        t.lerp(goal, k)
        camera.zoom = zoom
      }
      camera.position.copy(t).add(offset)
      camera.updateProjectionMatrix()
    }
    // the view's center stays over the island, so it can't be lost at sea; not while flying or with a
    // building open, whose view may sit a little past it (pulling it back would bend the flight)
    const lim = radius + 6 + (wide ? around : 0)
    const cx = THREE.MathUtils.clamp(t.x, -lim, lim)
    const cz = THREE.MathUtils.clamp(t.z, -lim, lim)
    if (!fly.current && !locked.current && (cx !== t.x || cz !== t.z)) {
      camera.position.x += cx - t.x
      camera.position.z += cz - t.z
      t.x = cx
      t.z = cz
    }
    controls.update()
  })
  return null
}


const UNIT = new THREE.BoxGeometry(1, 1, 1)

/** Many static boxes in one draw call, toon-lit. Build `boxes` in a useMemo. */
function Batch({ boxes, glow }: { boxes: Box[]; glow?: string }) {
  const ref = useRef<THREE.InstancedMesh>(null)
  const material = useMemo(() => toonInstanced(glow), [glow])
  useEffect(() => () => {
    glowing.delete(material)
    material.dispose()
  }, [material])
  useLayoutEffect(() => {
    const mesh = ref.current
    if (!mesh) return
    const o = new THREE.Object3D()
    const c = new THREE.Color()
    boxes.forEach((b, i) => {
      o.position.set(...b.p)
      o.scale.set(...b.s)
      o.updateMatrix()
      mesh.setMatrixAt(i, o.matrix)
      mesh.setColorAt(i, c.set(b.c))
    })
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [boxes])
  if (!boxes.length) return null
  return <instancedMesh key={boxes.length} ref={ref} args={[UNIT, material, boxes.length]} castShadow receiveShadow />
}

/** Paved plot cells, a touch above the grass, in a checker of their own; and the footpaths between them. */
/** A ghost company's paving: the projected blue of its building, edged in dashes, every other cell round the rim. */
const GHOST_PAVE = ['#c3d2e6', '#ccd9eb'] as const
const GHOST_DASH = '#7d9cc8'

function Pavement({ town }: { town: Town }) {
  const boxes = useMemo(() => {
    const out: Box[] = []
    const ghosts = new Set(town.lots.filter((l) => l.ghost).map((l) => l.plot))
    for (const r of [...town.lots.map((l) => l.plot), town.staffing]) for (let z = r.z; z < r.z + r.d; z++) for (let x = r.x; x < r.x + r.w; x++) {
      const [cx, cz] = cellCenter(town, x, z)
      const rim = x === r.x || z === r.z || x === r.x + r.w - 1 || z === r.z + r.d - 1
      const c = !ghosts.has(r) ? ((x + z) % 2 ? '#c9c4d6' : '#d3cfdf')
        : rim && (x + z) % 2 === 0 ? GHOST_DASH : GHOST_PAVE[(x + z) % 2]
      out.push({ p: [cx, 0.04, cz], s: [CELL, 0.08, CELL], c })
    }
    out.push(...footpathBoxes(town))
    return out
  }, [town])
  return <Batch boxes={boxes} />
}

/**
 * Lamp posts, planters and benches on the paved rings round the buildings, and the lamps and traffic lights along the
 * footpaths (the traffic lights' lamps are `TrafficLights`), and everything in the park but its trees; less detail
 * drops the lamps, the lights and the flowers.
 */
function StreetProps({ town }: { town: Town }) {
  const detail = usePrefs((s) => s.detail)
  const boxes = useMemo(() => [
    ...town.lots.flatMap((l) => propBoxes(town, l, detail)), ...pathLampBoxes(town, detail), ...signalBoxes(town, detail),
    ...town.sites.flatMap((s) => siteBoxes(town, s, detail)),
  ], [town, detail])
  // the lamps' lanterns shine after dark
  const [lit, rest] = useMemo(() => [boxes.filter((b) => b.glow), boxes.filter((b) => !b.glow)], [boxes])
  return <>
    <Batch boxes={rest} />
    <Batch boxes={lit} glow={LANTERN} />
  </>
}

const LEAVES = [['#4fa848', '#62b955'], ['#3e8f55', '#4c9f62'], ['#e5883a', '#f0a04a']]

/** Blocky trees, each centred on its own TREE_CELLS × TREE_CELLS patch, 2 to 4 cells tall. */
function Trees({ town }: { town: Town }) {
  const boxes = useMemo(() => {
    const out: Box[] = []
    for (const t of town.trees) {
      const [cx, cz] = cellCenter(town, t.x, t.z)
      const x = cx + ((TREE_CELLS - 1) * CELL) / 2
      const z = cz + ((TREE_CELLS - 1) * CELL) / 2
      const h = t.height * CELL
      // taller trees are slimmer: a 2-cell tree is the bushiest
      const wide = TREE_CELLS * CELL * (t.height === 2 ? 0.62 : t.height === 3 ? 0.56 : 0.5)
      // a trunk that shows below the leaves, a big crown and a smaller top
      const trunk = h * 0.42
      const [a, b] = LEAVES[t.variant]
      out.push({ p: [x, trunk / 2, z], s: [0.25 * CELL, trunk, 0.25 * CELL], c: '#8a5a36' })
      out.push({ p: [x, trunk + h * 0.2, z], s: [wide, h * 0.4, wide], c: a })
      out.push({ p: [x, trunk + h * 0.49, z], s: [wide * 0.6, h * 0.18, wide * 0.6], c: b })
    }
    return out
  }, [town])
  return <Batch boxes={boxes} />
}
