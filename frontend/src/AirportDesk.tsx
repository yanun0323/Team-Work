// The airport staff's desk: a slip with their face in the map's lower right, opening the airport's chats in a drawer
// over the right half. A chat picked from the list opens in the drawer in its place, with the way back before its name;
// what a message opens (a file, a picture, a provider) is taped on the left as a detail sheet. The slip carries the same
// signs as a building's name tag: a ring counting the replies under way and a badge counting the chats waiting on the
// user. It stays below its own drawer, which stops short of it, and closes the drawer again; it goes off the bottom
// edge while anything else covers the map. A click on the map or Esc puts away the sheets, then the drawer with the chat
// on it; it opens again on what it was left on (see leftOn).

import { useEffect, useRef, useState, type RefObject } from 'react'
import { tr } from './core/i18n'
import { teamAlerts, teamWork } from './core/model'
import { useStore } from './core/store'
import { AIRPORT_STAFF_LOOK } from './core/domain/sim'
import { PixelFace } from './core/voxel/PixelFace'
import { ChatSheet } from './ChatSheet'
import { SheetStack, useMapClickSheets, useSheets } from './Drawer'
import { Chats } from './DrawerTabs'
import { itemKey, type Item } from './DrawerDetail'
import { useOpenedFromNotice } from './notices'
import { usePrefs, type DeskPage } from './prefs'
import { keepLeftOn, leftOn, sheetsStill, type LeftOn } from './leftOn'
import type { World } from './core/domain/types'
import { usePaste } from './paste'
import { TagAlerts, TagWork } from './World'
import { useUnderWide, WideCover } from './WideSheets'

/** The slip in the lower right; `away` while something else covers the map, `open` while its drawer is out. */
export function DeskButton({ away, open = false, buttonRef, onClick }: { away: boolean; open?: boolean; buttonRef?: RefObject<HTMLButtonElement | null>; onClick: () => void }) {
  const w = useStore((s) => s.world)
  return (
    <div className="fx-desk-slot" data-tucked={away ? '' : undefined} inert={away || undefined} aria-hidden={away || undefined}>
      <button ref={buttonRef} type="button" className="fx-tag fx-desk-trigger" aria-label={tr('機場服務人員')} title={tr('機場服務人員')}
        aria-expanded={open} aria-controls={open ? 'fx-desk' : undefined} onClick={onClick}>
        <PixelFace look={AIRPORT_STAFF_LOOK} name={tr('機場服務人員')} size={34} />
        <span className="fx-desk-work"><TagWork n={teamWork(w, '')} /></span>
        <TagAlerts {...teamAlerts(w, '')} />
      </button>
    </div>
  )
}

/** What the drawer shows: the list, a chat started here (`newChat`), or a saved chat. */
export type View = { kind: 'list' } | { kind: 'newChat' } | { kind: 'chat'; id: string }
const LIST: View = { kind: 'list' }

/** A view as kept for 關閉前頁面: `list`, `newChat`, or `chat:` and the chat's id. */
const pageOf = (v: View) => (v.kind === 'chat' ? `chat:${v.id}` : v.kind)

/**
 * What the drawer opens on, as 預設服務人員頁面 says. With `last`, whatever it was left on: the list, a new chat, or that
 * chat with the sheets open over it, or the list when the chat has been deleted since; a new chat the first time.
 */
export function deskStart(w: World, page: DeskPage, left: LeftOn | null = leftOn('desk')): { view: View; sheets: Item[] } {
  if (page === 'new') return { view: { kind: 'newChat' }, sheets: [] }
  if (page === 'list') return { view: LIST, sheets: [] }
  const was = left?.page ?? 'newChat'
  const sheets = left ? sheetsStill(w, left.sheets) : []
  if (was === 'list') return { view: LIST, sheets: [] }
  if (!was.startsWith('chat:')) return { view: { kind: 'newChat' }, sheets }
  const id = was.slice('chat:'.length)
  return w.chats[id]?.teamId === '' ? { view: { kind: 'chat', id }, sheets } : { view: LIST, sheets: [] }
}

/** The airport's chats, over the right half of the map. */
export function DeskDrawer({ leaving, onGone }: {
  leaving: boolean
  /** Called when the drawer has turned away. */
  onGone: () => void
}) {
  const paste = usePaste(leaving, onGone)
  const page = useRef<HTMLDivElement>(null)
  const [first] = useState(() => deskStart(useStore.getState().world, usePrefs.getState().defaultDeskPage))
  const [view, setView] = useState<View>(first.view)
  // Sending keeps the same newChat page; pressing + again needs a fresh ChatSheet.
  const [newChatKey, setNewChatKey] = useState(0)
  // a new chat, once sent: kept as that chat, though it stays on screen as it was
  const [made, setMade] = useState<string | null>(null)
  const sheets = useSheets(first.sheets)
  const { top, back, push, swap } = sheets
  const under = useUnderWide(top >= 0 && !leaving)
  // the chat a sheet was opened from goes with the sheets when it is left
  const turn = (next: View) => {
    back(-1, false)
    setMade(null)
    if (next.kind === 'newChat') setNewChatKey((key) => key + 1)
    setView(next)
  }
  const w = useStore((s) => s.world)
  // a chat deleted from elsewhere leaves the list on screen
  const gone = view.kind === 'chat' && !w.chats[view.id]
  useEffect(() => {
    if (gone) setView(LIST)
  }, [gone])
  // what is on screen is what the drawer is left on, for 關閉前頁面; not while it goes, so closing keeps it
  const kept = view.kind === 'newChat' && made ? `chat:${made}` : pageOf(view)
  useEffect(() => {
    if (!leaving) keepLeftOn('desk', kept, sheets.kept)
  }, [leaving, kept, sheets.kept])
  // a clicked notification about an airport chat
  useOpenedFromNotice('', leaving, (x) => turn({ kind: 'chat', id: x.id }))
  const inChat = view.kind !== 'list'
  // a click on the map may put away the sheets before the drawer (see putAwaySheets); the chat goes with the drawer
  useMapClickSheets(sheets, leaving)
  // the list, on opening and on coming back to it: the focus goes to the first thing that can be done there (a chat takes
  // it into its own box)
  const viewKey = view.kind === 'newChat' ? newChatKey : pageOf(view)
  useEffect(() => {
    if (view.kind === 'list') page.current?.querySelector<HTMLElement>('button:not(:disabled)')?.focus({ preventScroll: true })
  }, [viewKey])
  const title = useRef<HTMLHeadingElement>(null)
  const shown = sheets.layers.filter((l) => !l.leaving).at(-1)?.item
  return (
    <>
    <aside id="fx-desk" className={leaving ? 'fx-drawer leaving' : 'fx-drawer'} aria-label={tr('機場服務人員')}
      aria-hidden={leaving || undefined} inert={leaving || undefined} {...paste}>
      <span className="fx-tape fx-tape-l" aria-hidden="true" />
      <span className="fx-tape fx-tape-r" aria-hidden="true" />
      <div className="fx-sheet" inert={under || undefined}>
        {/* keyed, so the chat and the list each turn in like a fresh page */}
        <div key={viewKey} ref={page} className={inChat ? 'fx-page fx-desk-room' : 'fx-page'}>
          {view.kind === 'list'
            ? <Chats teamId="" open={null} onOpen={(x: Item) => turn(x.kind === 'chat' ? { kind: 'chat', id: x.id } : { kind: 'newChat' })} />
            : (
              <ChatSheet inactive={top >= 0 || leaving} id={view.kind === 'chat' ? view.id : undefined} teamId="" title={title} tid="fx-desk-chat"
                onBack={() => turn(LIST)} onPickChat={(x) => turn({ kind: 'chat', id: x })}
                onNewChat={() => turn({ kind: 'newChat' })} onStarted={setMade}
                crewOpen={shown?.kind === 'crew'} onCrew={(x) => push({ kind: 'crew', id: x })}
                onFile={(path) => push({ kind: 'file', path })} onSkill={(chat, name) => push({ kind: 'skill', chat, name })}
                image={shown?.kind === 'image' ? shown.key : null}
                onImage={(key, image, chat) => (shown?.kind === 'image' ? swap : push)({ kind: 'image', key, image, chat })}
                onHandOff={(x) => turn({ kind: 'chat', id: x })}
                chat={null} onOpenChat={(x) => turn({ kind: 'chat', id: x })}
                made={shown?.kind === 'blueprint' || shown?.kind === 'provider' ? shown : null}
                onOpenMade={(x) => (shown && itemKey(shown) === itemKey({ kind: x.kind, id: x.id }) ? back(-1) : sheets.open({ kind: x.kind, id: x.id }))}
                onProvider={(x) => push({ kind: 'providerEdit', id: x })} onGoneChat={() => turn(LIST)} />
            )}
        </div>
      </div>
      {under && <WideCover onClick={() => back(-1)} />}
    </aside>
    <SheetStack sheets={sheets} teamId="" leaving={leaving} />
    </>
  )
}
