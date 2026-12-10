// Shared preferences; real clients read and write them through the backend.

import { create } from 'zustand'
import { MOCK } from './core/mode'
import { localRequest, request } from './core/backend'
import { remoteIsland } from './core/island'
import { attempt } from './core/ops'
import type { Tab } from './DrawerTabs'
import type { Daylight } from './daylight'

/** The airport's tabs. */
export const AIRPORT_TABS = [
  { id: 'providers', label: '模型供應商' },
  { id: 'blueprints', label: '員工藍圖' },
  { id: 'sources', label: '來源#tab' },
  { id: 'stats', label: '統計' },
  { id: 'terminal', label: '終端機' },
  { id: 'prefs', label: '設定' },
] as const
export type AirportTab = (typeof AIRPORT_TABS)[number]['id']

/** The tab asked for, or the first one if the app no longer has it (or none was kept for 關閉前頁面 yet). */
export const airportTabOr = (wanted: string): AirportTab =>
  wanted === 'sound' ? 'prefs' : AIRPORT_TABS.find((x) => x.id === wanted)?.id ?? 'providers'

/** For a company, the airport or its staff to open on whatever it showed when it was last put away (see leftOn). */
export const LAST_PAGE = 'last'
export const LAST_PAGE_LABEL = '關閉前頁面'

export const MUSIC_STYLES = [
  { id: 'bossa', label: '輕快波莎' },
  { id: 'chiptune', label: '復古遊戲' },
  { id: 'piano', label: '輕柔鋼琴' },
  { id: 'ambient', label: '空靈氛圍' },
] as const
export type MusicStyle = (typeof MUSIC_STYLES)[number]['id']

export const AUTO_VIEWS = { panZoom: '位移和縮放', pan: '位移', off: '關閉#view' } as const
/** panZoom flies there, zooms in and locks the view; pan goes there at the same zoom and locks only panning; off leaves the camera alone. */
export type AutoView = keyof typeof AUTO_VIEWS

/** How long, in seconds, the map may be left alone before the camera follows someone on the island; 0 is off. The backend checks the same. */
export const IDLE_FOLLOWS = [0, 5, 15, 30, 60, 300, 900, 1800, 3600, 10800] as const

export const IDLE_FOLLOW_TARGETS = { map: '僅地圖人物', all: '所有人物' } as const
export type IdleFollowTarget = keyof typeof IDLE_FOLLOW_TARGETS

export const MAP_CLICKS = { home: '直接回到主畫面', sheets: '先關閉頁面' } as const
/** What a click on the map does while a company or the airport is open: close it at once, or first put away its open detail sheets. */
export type MapClick = keyof typeof MAP_CLICKS

/** What the airport staff's desk opens on: wherever it was left when last closed, a new chat, or its chats. */
export const DESK_PAGES = { [LAST_PAGE]: LAST_PAGE_LABEL, new: '新對話', list: '對話列表' } as const
export type DeskPage = keyof typeof DESK_PAGES

export const AUTO_TABS = { off: '關#switch', chats: '開：未讀對話優先' } as const
/** Opens a company or the airport on its chats while one waits on the user; off always opens the default tab. */
export type AutoTab = keyof typeof AUTO_TABS

export const BUSY_ANIMATIONS = { off: '關閉#view', money: '撒錢', shout: '粗線條' } as const
/** money tosses bills off one side of a busy building, then the other; shout flickers cartoon strokes off both sides; off shows neither (the progress ring on the label stays). */
export type BusyAnimation = keyof typeof BUSY_ANIMATIONS

export const DAYLIGHTS = { real: '跟隨真實時間', minecraft: 'Minecraft', day: '永遠白天', night: '永遠夜晚' } as const satisfies Record<Daylight, string>

export interface Prefs {
  /** Music and effects stop while the app or page is not the one in use. */
  muteInBackground: boolean
  /** The Mac app posts macOS notifications for what waits on the user, and counts it on its Dock icon. */
  systemNotices: boolean
  musicStyle: MusicStyle
  /** Independent channel levels, 0–100; zero mutes the channel. */
  musicVolume: number
  effectsVolume: number
  /** Silence a channel without losing its level. */
  musicMuted: boolean
  effectsMuted: boolean
  soundTakeoff: boolean
  soundLanding: boolean
  soundFlyover: boolean
  soundUI: boolean
  soundNotice: boolean
  /** Opening a company, and each of the island's own buildings: the airport, the tower and the immigration office. */
  soundOpenTeam: boolean
  soundOpenAirport: boolean
  soundOpenTower: boolean
  soundOpenStaffing: boolean
  /** The sea round the island, looping in the background. */
  soundWaves: boolean
  /** Small decorations: desk items, plants, street lamps and planters, airport fittings, foam on the sea. */
  detail: boolean
  /** The sun casts shadows. */
  shadows: boolean
  /** People out on the island, outside the companies. */
  crowd: boolean
  /** The plane that lands and takes off, and planes passing over; off, the plane stays at its stand. */
  planes: boolean
  /** Low clouds and the shadows of the high ones. */
  clouds: boolean
  /** The time of day the town shows: the computer's clock, a 20-minute Minecraft day, or always day or night. */
  daylight: Daylight
  /** A company's terminal runs on when the company closes, until the app does. */
  keepTerminals: boolean
  /** The debug strip in the map's corner: frame rate, draw calls, time of day. Dev builds always show it. */
  debug: boolean
  /** The detail sheets cover the whole window, over the company file, instead of the left half. */
  wideSheets: boolean
  mapClick: MapClick
  /** What the camera does on opening a company or the airport, or picking a plot. */
  autoView: AutoView
  /** What a company's building shows while it is at work. */
  busyAnimation: BusyAnimation
  /** How fast the wheel zooms the map, in percent of the normal speed. */
  zoomSensitivity: number
  /** Seconds the map is left alone before the camera picks someone on the island to follow; 0 turns it off. */
  idleFollow: number
  /** Map people only, or also employees inside offices. */
  idleFollowTarget: IdleFollowTarget
  /** Typed into each terminal as it starts; empty runs nothing. */
  terminalCommand: string
  /** The tab a company's file opens on, or where it was left. */
  defaultTab: Tab | typeof LAST_PAGE
  /** The tab the airport opens on, or where it was left. */
  defaultAirportTab: AirportTab | typeof LAST_PAGE
  /** What the airport staff's desk opens on. */
  defaultDeskPage: DeskPage
  /** On opening, a tab with something waiting comes before the default tab. */
  autoTab: AutoTab
  /** Names each new chat from its first message with this model; empty turns it off. */
  chatTitleModel: string
  chatTitleEffort: string
  /** The provider every employee draws pictures with; empty gives nobody image_gen. */
  imageProvider: string
  imageModel: string
  /** The built-in blueprints read skills from ~/.codex/ and ~/.claude/. */
  codexSkills: boolean
  claudeSkills: boolean
  /** Left out of every list to pick from and out of employees' tools; whatever is already on them keeps them. */
  hiddenBlueprints: string[]
  /** How full, in percent, a chat on a model of 1M tokens or more, 256K or more, 128K or more, or less may get before it is summed up. */
  compact1M: number
  compact256K: number
  compact128K: number
  compactSmall: number
  /** Experimental, this computer's own: employees get semantic_search after the app restarts with it on. */
  semanticSearch: boolean
  /** Experimental, the island's: employees with read-only tools also get exec, a sandboxed script that chains them, from their next model call. */
  codeMode: boolean
}

/** The compaction percentages as they come, and their range; the backend checks the same. */
export const COMPACT_DEFAULTS = { compact1M: 40, compact256K: 90, compact128K: 95, compactSmall: 95 } satisfies Partial<Prefs>
export const COMPACT_SHARE = { min: 10, max: 100 }

export const DEFAULT_PREFS: Prefs = { muteInBackground: true, systemNotices: true, musicStyle: 'bossa', soundNotice: true, soundOpenTeam: true, soundOpenAirport: true, soundOpenTower: true, soundOpenStaffing: true, soundWaves: true, musicVolume: 50, effectsVolume: 100, musicMuted: false, effectsMuted: false, soundTakeoff: true, soundLanding: true, soundFlyover: true, soundUI: true, detail: true, shadows: true, crowd: true, planes: true, clouds: true, daylight: 'minecraft', keepTerminals: false, debug: false, wideSheets: false, mapClick: 'sheets', autoView: 'panZoom', busyAnimation: 'money', zoomSensitivity: 100, idleFollow: 15, idleFollowTarget: 'map', terminalCommand: '', defaultTab: 'last', defaultAirportTab: 'last', defaultDeskPage: 'last', autoTab: 'chats', chatTitleModel: '', chatTitleEffort: '', imageProvider: '', imageModel: '', codexSkills: true, claudeSkills: true, hiddenBlueprints: [], ...COMPACT_DEFAULTS, semanticSearch: false, codeMode: true }

/** The debug strip shows in dev builds, and elsewhere once the `debug` preference turns it on. */
export const showDebug = (on: boolean) => import.meta.env.DEV || on

/** The range of `zoomSensitivity`; the backend checks the same. */
export const ZOOM_SENSITIVITY = { min: 20, max: 300 }

export const usePrefs = create<Prefs & { set: (p: Partial<Prefs>) => void }>()((set) => ({
  ...DEFAULT_PREFS,
  // `make dev-mock` starts silent; unmute from the settings.
  ...(import.meta.env.MODE === 'mock' && { musicMuted: true, effectsMuted: true }),
  set: (patch) => {
    if (MOCK) return set(patch)
    if (!remoteIsland()) return void attempt(() => request('PATCH', '/settings/preferences', patch))
    // on another island its work settings are the other computer's; the interface stays this computer's, whose
    // changes are not heard there, so the screen follows at once
    const [island, own] = splitPrefs(patch)
    if (Object.keys(island).length) void attempt(() => request('PATCH', '/settings/preferences', island))
    if (Object.keys(own).length) {
      set(own)
      void attempt(() => localRequest('PATCH', '/settings/preferences', own))
    }
  },
}))

/**
 * Preferences about how an island works, which on another island are that computer's: they change what runs there.
 * Every other preference is about this screen, and stays this computer's wherever it looks.
 */
export const ISLAND_PREFS = ['terminalCommand', 'chatTitleModel', 'chatTitleEffort', 'imageProvider', 'imageModel', 'codexSkills', 'claudeSkills',
  'hiddenBlueprints', 'compact1M', 'compact256K', 'compact128K', 'compactSmall', 'codeMode'] as const satisfies ReadonlyArray<keyof Prefs>

/**
 * Saves some of the island's work settings, as `set` does, for a control that waits on the answer: true once saved,
 * false when it failed and the reason has been shown. The screen follows when the island's world says so.
 */
export async function saveIslandPrefs(patch: Partial<Pick<Prefs, (typeof ISLAND_PREFS)[number]>>): Promise<boolean> {
  if (MOCK) {
    usePrefs.setState(patch)
    return true
  }
  return (await attempt(() => request('PATCH', '/settings/preferences', patch).then(() => true))) === true
}

/** A change of preferences, as [the island's work settings, the interface's own]. */
export function splitPrefs(p: Partial<Prefs>): [Partial<Prefs>, Partial<Prefs>] {
  const island: Record<string, unknown> = {}, own: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(p)) ((ISLAND_PREFS as readonly string[]).includes(k) ? island : own)[k] = v
  return [island as Partial<Prefs>, own as Partial<Prefs>]
}
