// What each tab of the company file shows. All of it reads the live world, so it moves with the simulation.

import { listOf, tr, type Key } from './core/i18n'
import { useEffect, useState } from 'react'
import type { TeamSettings } from './core/domain/types'
import { BlueprintIcon } from './BlueprintIcon'
import { byBlueprint, chatMindOf, chatPeople, chatPreview, chatOrder, chatSign, chatWho, mindOf } from './crew'
import { ChatFaces } from './ChatFaces'
import { busyIn, crewOf, fmtTokens, useNearEdge } from './core/model'
import { useStore } from './core/store'
import { useIsland } from './core/island'
import { RemoveGhost } from './Ghost'
import { PixelFace } from './core/voxel/PixelFace'
import { Select, Stepper, WaitBadge } from './Controls'
import { editTeam, refreshPrompt } from './core/ops'
import { itemKey, memoryPreview, PinTool, type Item } from './DrawerDetail'
import { blocked } from './prereqs'
import { Prereqs, usePrereqs } from './PrereqStamps'
import { Files } from './FileBrowser'

export type Tab = 'chats' | 'crew' | 'memory' | 'terminal' | 'files' | 'settings'

export const TABS: { id: Tab; label: Key }[] = [
  { id: 'chats', label: '對話#tab' },
  { id: 'crew', label: '員工#tab' },
  { id: 'memory', label: '記憶庫' },
  { id: 'files', label: '檔案瀏覽' },
  { id: 'terminal', label: '終端機' },
  { id: 'settings', label: '設定' },
]

/** The tab to open on: the wanted one, or 對話 where it does not exist, as with one an older version had. */
export const tabOr = (wanted: Tab): Tab => (TABS.some((x) => x.id === wanted) ? wanted : 'chats')

/** Which item's detail sheet is open (by itemKey), and how to open one. */
interface Opens { teamId: string; open: string | null; onOpen: (x: Item) => void }

/** The terminal is not here: the company file keeps it apart, so it outlasts a change of tab. */
export function TabBody({ tab, onReplace, ...p }: Opens & { tab: Exclude<Tab, 'terminal'>; onReplace?: (x: Item | null) => void }) {
  if (tab === 'files') return <Files {...p} onReplace={onReplace} />
  if (tab === 'chats') return <Chats {...p} />
  if (tab === 'crew') return <Crew {...p} />
  if (tab === 'memory') return <TeamMemories {...p} />
  return <Settings {...p} />
}

/** The props that make something open its detail sheet; it stays shaded while the sheet is open. */
function opener(x: Item, { open, onOpen }: Opens) {
  return { type: 'button' as const, 'aria-expanded': open === itemKey(x), 'aria-controls': 'fx-detail', onClick: () => onOpen(x) }
}

function Empty({ children }: { children: string }) {
  return <p className="fx-empty">{children}</p>
}

/**
 * How many chats a list draws as it opens, and draws more of each time the reader scrolls near its end. A company can
 * have hundreds, more than a screen holds many times over; drawing them all as it opened held up the camera flying to
 * it, in WebKit most of all.
 */
export const FIRST_CHATS = 40

/** A company's chats or, with no company, the airport's: the pinned on top, then the latest activity first, and a new one. */
export function Chats(p: Opens) {
  const w = useStore((s) => s.world)
  const chats = Object.values(w.chats).filter((c) => c.teamId === p.teamId).sort(chatOrder)
  const needs = usePrereqs(p.teamId, p.teamId ? 'chats' : 'airportChats')
  // how many are drawn, for the company whose list it is; another company's starts again from the first
  const [drawn, setDrawn] = useState({ teamId: p.teamId, n: FIRST_CHATS })
  const n = drawn.teamId === p.teamId ? drawn.n : FIRST_CHATS
  const shown = chats.slice(0, n)
  const rest = chats.length > n
  const end = useNearEdge(() => setDrawn({ teamId: p.teamId, n: n + FIRST_CHATS }), rest, `${p.teamId}:${n}`)
  return (
    <div className="fx-d-groups fx-crew-groups">
      <Prereqs list={needs} />
      <button className="fx-task fx-task-new fx-flow-new fx-hit" disabled={blocked(needs)} {...opener({ kind: 'newChat' }, p)}>{tr('＋ 新對話')}</button>
      {!chats.length && <Empty>{tr('還沒有對話')}</Empty>}
      {chats.length > 0 && (
        <ul className="fx-list">
          {shown.map((c, i) => {
            const pinned = c.pinnedAt !== undefined
            // a rule under the last pinned chat sets the pinned apart from the rest
            const lastPinned = pinned && i + 1 < chats.length && chats[i + 1].pinnedAt === undefined
            const { name } = chatWho(w, c)
            const people = chatPeople(w, c)
            const meeting = people.length > 1
            const speaking = c.speaker ? people.find((x) => x.id === c.speaker)?.name ?? name : name
            const sign = chatSign(c)
            // the airport's are all with its staff, whose face is the desk's own: the title leads, the model under it
            const airport = !p.teamId
            return (
              <li key={c.id} className={pinned ? `fx-chat-item fx-chat-pinned${lastPinned ? ' fx-chat-pinned-last' : ''}` : 'fx-chat-item'}><button className={`fx-row fx-chat-row fx-hit${airport ? ' fx-chat-plain' : ''}`} {...opener({ kind: 'chat', id: c.id }, p)}>
                {/* the slot stays when empty, so the faces line up */}
                <span className="fx-chat-sign">
                  {sign === 'replying' && (
                    <span className="fx-chat-replying">
                      <span aria-hidden="true"><i /><i /><i /></span>
                      <span className="fx-sr">{tr('{name} 正在回覆', { name: speaking })}</span>
                    </span>
                  )}
                  {sign === 'question' && <WaitBadge inline />}
                  {sign === 'unread' && <span className="fx-chat-unread" title={tr('有未讀回覆')}><span className="fx-sr">{tr('有未讀回覆')}</span></span>}
                </span>
                {!airport && <ChatFaces people={people} size={34} card />}
                {airport ? (
                  <span className="fx-row-main">
                    <b className="fx-chat-lead">{c.title || chatPreview(c)}</b>
                    <span className="fx-chat-meta"><span className="fx-chat-model">{chatMindOf(w, c)}</span>{c.tokens > 0 && <span className="fx-chat-tokens">{fmtTokens(c.tokens)} Token</span>}</span>
                  </span>
                ) : <span className="fx-row-main">
                  <b><span className="fx-chat-title">{c.title || chatPreview(c)}</span>{c.tokens > 0 && <span className="fx-chat-tokens">{fmtTokens(c.tokens)} Token</span>}</b>
                  <span className="fx-chat-who">{meeting ? listOf(people.map((x) => x.name)) : <>{name}<span className="fx-chat-model">{chatMindOf(w, c)}</span></>}</span>
                </span>}
              </button><PinTool chat={c} className="fx-chat-pin" /></li>
            )
          })}
          {/* scrolled near, the next FIRST_CHATS are drawn */}
          {rest && <li ref={end} aria-hidden="true" />}
        </ul>
      )}
    </div>
  )
}

function Crew(p: Opens) {
  const { teamId } = p
  const w = useStore((s) => s.world)
  // a company's own, then the staffing agency's, who can work here too and are shown faded
  const crew = crewOf(w, teamId)
  const needs = usePrereqs(teamId, 'crew')
  return (
    <div className="fx-d-groups fx-crew-groups">
      <Prereqs list={needs} />
      <button className="fx-task fx-task-new fx-flow-new fx-hit" disabled={blocked(needs)} {...opener({ kind: 'newCrew' }, p)}>{tr('＋ 新增員工')}</button>
      {!crew.length && <Empty>{tr('還沒有員工')}</Empty>}
      {byBlueprint(w, crew).map(({ bp, gone, list }) => (
        <section key={bp?.id ?? (gone ? 'gone' : '')} className="fx-d-group" aria-label={bp?.name ?? (gone ? tr('藍圖已不存在') : tr('自訂'))}>
          {/* the group's title is its blueprint, which opens on a sheet of its own; their own settings open with each of them */}
          {bp ? (
            <h4><button className="fx-bp-head fx-hit" {...opener({ kind: 'blueprint', id: bp.id }, p)}>
              <span aria-hidden="true"><BlueprintIcon look={bp.look} name={bp.name} size={24} /></span>{bp.name}<span className="fx-count">{list.length}</span>
            </button></h4>
          ) : <h4 className={gone ? 'fx-bp-gone' : undefined}>{gone ? tr('藍圖已不存在') : tr('自訂')}<span className="fx-count">{list.length}</span></h4>}
          <ul className="fx-list">
            {list.map((r) => (
              <li key={r.id}><button className={r.teamId === teamId ? 'fx-row fx-hit' : 'fx-row fx-row-faded fx-hit'} {...opener({ kind: 'crew', id: r.id }, p)}>
                <PixelFace look={r.look} name={r.name} size={34} />
                <span className="fx-row-main"><b>{r.name}</b><span>{mindOf(r)}</span></span>
                {/* idle people show nothing; busy ones are writing a reply here */}
                {busyIn(w, r, teamId) && <span className="fx-pill fx-pill-on">{tr('回覆中')}</span>}
              </button></li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

/** The company's shared memory: a button to add one, then a list of previews opening in the detail panel. */
export function TeamMemories(p: Opens) {
  const w = useStore((s) => s.world)
  const notes = w.teams[p.teamId]?.memory ?? []
  return (
    <div className="fx-d-groups fx-crew-groups">
      <button className="fx-task fx-task-new fx-flow-new fx-hit" {...opener({ kind: 'newTeamMemory' }, p)}>{tr('＋ 新記憶')}</button>
      {!notes.length && <Empty>{tr('還沒有記憶')}</Empty>}
      {notes.length > 0 && (
        <ul className="fx-list">
          {notes.map((m) => (
            <li key={m.id}>
              <button className="fx-row fx-row-plain fx-hit" {...opener({ kind: 'teamMemory', id: m.id }, p)}>
                <span className="fx-row-main"><span className="fx-memory-row">{memoryPreview(m.text)}</span></span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Settings({ teamId, ...p }: Opens) {
  const team = useStore((s) => s.world.teams[teamId])
  const ghost = useIsland((s) => s.island?.ghost?.id ?? '')
  const act = useStore((s) => s.act)
  // the prompt is the project's AGENTS.md: coming back to the app may mean it was just edited elsewhere
  useEffect(() => {
    const refresh = () => refreshPrompt(teamId)
    refresh()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [teamId])
  // gone, while the file turns away
  if (!team) return null
  const num = (key: keyof TeamSettings, label: string, unit: string, min: number, step: number) => (
    <Stepper
      label={label} unit={unit} min={min} step={step} value={team.settings[key]}
      onChange={(v) => act((x) => editTeam(x, teamId, { settings: { ...x.teams[teamId].settings, [key]: v } }))}
    />
  )
  return (
    <div className="fx-fields">
      <label className="fx-field">
        <span>{tr('名稱')}</span>
        <input className="fx-control" value={team.name} onChange={(e) => act((x) => editTeam(x, teamId, { name: e.target.value }))} />
      </label>
      <Select
        label={tr('目標分支')} value={team.targetBranch} options={team.branches}
        onChange={(v) => act((x) => editTeam(x, teamId, { targetBranch: v }))}
      />
      <label className="fx-field fx-field-top">
        <span>{tr('公司員工規則')}</span>
        <textarea className="fx-control" rows={6} value={team.prompt}
          onChange={(e) => act((x) => editTeam(x, teamId, { prompt: e.target.value }))} />
      </label>
      <hr />
      {num('timeoutMin', tr('回覆逾時'), tr('分鐘'), 1, 1)}
      <hr />
      {/* a ghost company is only taken off this island: the company on its own computer is theirs to close */}
      {ghost ? <RemoveGhost id={ghost} /> : <button className="fx-save fx-danger" {...opener({ kind: 'disband' }, { teamId, ...p })}>{tr('解散公司')}</button>}
    </div>
  )
}
