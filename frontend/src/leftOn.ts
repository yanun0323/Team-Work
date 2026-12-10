// What a drawer showed when it was put away: its page (a tab, or the desk's list, new chat or chat) and the detail
// sheets open over it, kept on this computer for each island and across restarts, for the 關閉前頁面 preferences.

import { islandScope } from './core/island'
import type { World } from './core/domain/types'
import type { Item } from './DrawerDetail'

export interface LeftOn { page: string; sheets: Item[] }

/** The drawers: the airport staff's desk, the airport, and each company. */
export type Where = 'desk' | 'airport' | `team:${string}`

const key = (where: Where) => islandScope(`team-work.left-on.${where}`)

/** What the drawer was left on here, on the island shown; null before it was ever opened, or without storage. */
export function leftOn(where: Where): LeftOn | null {
  try {
    const got = JSON.parse(localStorage.getItem(key(where)) ?? 'null') as Partial<LeftOn> | null
    return got && typeof got.page === 'string' ? { page: got.page, sheets: Array.isArray(got.sheets) ? got.sheets : [] } : null
  } catch {
    return null
  }
}

/** Keeps what the drawer shows now, to open on it again. */
export function keepLeftOn(where: Where, page: string, sheets: Item[]) {
  try { localStorage.setItem(key(where), JSON.stringify({ page, sheets })) } catch { /* private mode, or no storage */ }
}

/** Whether what a sheet shows is still there: an employee, blueprint, chat, provider or source may have gone since. */
function still(w: World, x: Item): boolean {
  switch (x.kind) {
    case 'crew': case 'crewEdit': case 'fire': case 'move': case 'copyHome': return !!w.replicas[x.id]
    case 'blueprint': case 'blueprintEdit': case 'blueprintDelete': return !!w.blueprints[x.id]
    case 'chat': return !!w.chats[x.id]
    case 'skill': return !!w.chats[x.chat]
    case 'provider': case 'providerEdit': return !!w.providers[x.id]
    case 'source': return !!w.sources[x.id]
    case 'sourceSkill': return !!w.sources[x.source]
    // a picture is carried whole, and moving every employee to another model is done there and then: neither is kept
    case 'image': case 'swapModel': return false
    default: return true
  }
}

/** The sheets to open again: those under the first one whose subject is gone, as each was opened from the one below. */
export function sheetsStill(w: World, sheets: Item[]): Item[] {
  const end = sheets.findIndex((x) => !x || typeof x.kind !== 'string' || !still(w, x))
  return end < 0 ? sheets : sheets.slice(0, end)
}
