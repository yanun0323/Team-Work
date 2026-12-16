import { ImagePreview } from './ImagePreview'
// The detail sheets: anything in the company file or the settings that can be opened (a chat, an employee, a
// blueprint, importing a blueprint) is shown on a sheet taped over the upper left of the map. Sheets stack: editing an employee
// tapes an edit sheet over theirs, a little lower and to the right, and clicking the strip of the sheet
// below that still shows puts the top one away unsaved. They read the live world.

import { shownUrl, useRemote } from './core/island'
import { tr } from './core/i18n'
import { useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import { blueprintUsers, gitSources, type OwnSettings } from './core/domain/sim'
import { STAFFING_ID, TOOLS, worksIn, type Attachment, type Blueprint, type Chat, type BlueprintSource, type GitSource, type LocalSkills, type Look, type MemoryEntry, type ModelProvider, type ProviderKind, type Replica, type SkillPack, type Source, type Tool, type World } from './core/domain/types'
import { keptState, sourceName, sourceState, sourceText, toolName } from './source'
import { strands, hireList, unhidden, fmtDateTime, teamReplicas } from './core/model'
import { useNow, useStore } from './core/store'
import { PixelFace } from './core/voxel/PixelFace'
import { BlueprintIcon, pinLook } from './BlueprintIcon'
import { BlueprintSelect, crewOrder, CrewRow } from './Pickers'
import { seedOf } from './People'
import { Standee } from './Standee'
import { usePrefs } from './prefs'
import { ClaudeAccount } from './ClaudeAccount'
import { Markdown } from './Markdown'
import { LookEditor } from './LookEditor'
import { useMe } from './core/towers'
import { Reroll, Select, Switcher, Toggle } from './Controls'
import { blueprintGone, blueprintLabel, chatPreview, CONTEXT_UNKNOWN, providerWindow, DEFAULT_EFFORT, effortsOf, isCustom, mindOf, modelGroups, modelsOf, offeredGroups, randomLook, swapPlan } from './crew'
import { MOCK } from './core/mode'
import { githubAddress, parseGithub, shortRepo, wholeRef } from './github'
import { blueprintToYaml } from './blueprintYaml'
import { blocked } from './prereqs'
import { Prereqs, usePrereqs } from './PrereqStamps'
import { SkillPicker } from './SkillPicker'
import { NewSource, SourceDetail } from './Sources'
import { authLabel, isImageSubscription, mockThinking, PROVIDER_KINDS, providerUrl, SUBSCRIPTIONS } from './providers'
import { AIRPORT_BLUEPRINT, isLocked } from './core/data/presets'
import { sourceOfId } from './core/domain/sources'
import type { SkillText } from './core/domain/types'
import { addProvider, fixedContext, providerUsers, updateProvider, type ProviderLogin, DEFAULT_MODEL } from './core/domain/sim'
import { request } from './core/backend'
import { addTeamMemory, attempt, blueprintSkills, deleteBlueprint, deleteMemory, deleteTeamMemory, editMemory, editTeamMemory, deleteProvider, deleteTeam, hideBlueprint, fireNow, hire, pinChat, projectImageUrl, readChatSkill, readProjectFile, readSourceSkill, refreshModels, refreshStaleModels, replaceModel, saveBlueprint, setModelsHidden, updateReplica } from './core/ops'
import { SubscriptionLogin } from './SubscriptionLogin'
import { NotesSheet } from './Notes'
import { FileDetail, FileEdit } from './FileSheets'
import { CodeFile } from './Highlight'
import { ChatSheet } from './ChatSheet'
import { CopyHomeSheet, MoveIcon, MoveSheet, PlaneIcon } from './StaffingSheets'
import { useWideClass, WideTool } from './WideSheets'

export type Item =
  | { kind: 'crew'; id: string }
  | { kind: 'blueprint'; id: string }
  | { kind: 'crewEdit'; id: string }
  /** With copyOf, the sheet starts filled in from that employee. */
  | { kind: 'newCrew'; copyOf?: string }
  | { kind: 'fire'; id: string }
  /** Moving an employee between a company and the staffing agency. */
  | { kind: 'move'; id: string }
  /** Copying an employee of the island shown, another computer's, to this computer's staffing agency. */
  | { kind: 'copyHome'; id: string }
  /** Deleting a blueprint employees are made from: they move to another one first. */
  | { kind: 'blueprintDelete'; id: string }
  | { kind: 'chat'; id: string }
  /** With `with`, the new chat starts with that employee picked. */
  | { kind: 'newChat'; with?: string }
  /** A file in the company's folder as it is now, and a skill of someone in a chat, that a message mentions. */
  | { kind: 'file'; path: string }
  | { kind: 'fileEdit'; path: string }
  | { kind: 'skill'; chat: string; name: string }
  /** A picture at full width; `key` says where it was opened from, and `chat` what it belongs to. */
  | { kind: 'image'; key: string; image: Attachment; chat?: string }
  /** The user's own look and name, from their profile. */
  | { kind: 'look' }
  /** With copyOf, the sheet starts filled in from that blueprint. */
  | { kind: 'newBlueprint'; copyOf?: string }
  | { kind: 'provider'; id: string }
  | { kind: 'providerEdit'; id: string }
  | { kind: 'newProvider' }
  /** Moving everyone on model `id` to another, across the island. */
  | { kind: 'swapModel'; id: string }
  | { kind: 'blueprintEdit'; id: string }
  | { kind: 'disband' }
  /** The company's notes, from the note pinned to its file. */
  | { kind: 'notes' }
  | { kind: 'source'; id: string }
  /** One of a source's skills, by its path among the source's items. */
  | { kind: 'sourceSkill'; source: string; path: string }
  | { kind: 'newSource' }
  | { kind: 'teamMemory'; id: string }
  | { kind: 'newTeamMemory' }

export const itemKey = (x: Item) =>
  x.kind === 'newBlueprint' ? `newBlueprint:${x.copyOf ?? ''}` : x.kind === 'newCrew' && x.copyOf ? `newCrew:${x.copyOf}` : x.kind === 'newChat' && x.with ? `newChat:${x.with}` : x.kind === 'newChat' || x.kind === 'look' || x.kind === 'newCrew' || x.kind === 'newProvider' || x.kind === 'disband' || x.kind === 'notes' || x.kind === 'newSource' || x.kind === 'newTeamMemory' ? x.kind : x.kind === 'file' || x.kind === 'fileEdit' ? `${x.kind}:${x.path}` : x.kind === 'skill' ? `skill:${x.chat}:${x.name}` : x.kind === 'sourceSkill' ? `sourceSkill:${x.source}:${x.path}` : x.kind === 'image' ? `image:${x.key}` : `${x.kind}::${x.id}`

/** How far across each sheet in the stack sits, from the left (0) to right beside the company file (1). */
const SHEET_ACROSS = [0, 1, 1 / 3, 2 / 3]

export function Detail({ item, teamId, depth, covered, above, leaving, onGone, onBack, onDone, onClear, onPush, onSwap }: {
  item: Item
  /** The open company; empty when opened from the settings, which belong to no company. */
  teamId: string
  /** How many sheets lie under this one. */
  depth: number
  /** Another sheet lies on top: this one only shows a strip, and a click on it puts the others away. */
  covered: boolean
  /** The sheet lying directly on this one, if any. */
  above?: Item
  leaving: boolean
  onGone: () => void
  /** Put away every sheet above this one. */
  onBack: () => void
  /** Put away this sheet too (an edit, once saved). */
  onDone: () => void
  /** Put away this sheet and the one under it (a hand-over, once the employee is gone). */
  onClear: () => void
  /** Tape another sheet on top. */
  onPush: (x: Item) => void
  /** Change what the sheet on top shows, in place (the next picture). */
  onSwap?: (x: Item) => void
}) {
  const title = useRef<HTMLHeadingElement>(null)
  const sheet = useRef<HTMLElement>(null)
  // a fresh sheet (it is keyed by item): move focus to its title, unless what is on it took the focus already (a chat's box)
  useEffect(() => {
    if (!sheet.current?.contains(document.activeElement)) title.current?.focus({ preventScroll: true })
  }, [])
  const id = `fx-detail-title-${depth}`
  // scrolled down: the sheet's tools get a strip of paper behind them, so what scrolls by does not run under them
  const [scrolled, setScrolled] = useState(false)
  const wide = useWideClass()
  return (
    <aside ref={sheet} id={depth === 0 ? 'fx-detail' : undefined} className={`fx-detail${wide}${leaving ? ' leaving' : ''}`}
      style={{ '--depth': depth, '--across': SHEET_ACROSS[depth] ?? 0 } as CSSProperties} aria-labelledby={id}
      aria-hidden={leaving || undefined} inert={leaving || undefined}
      onAnimationEnd={(e) => { if (leaving && e.target === e.currentTarget) onGone() }}>
      <span className="fx-tape fx-tape-l" aria-hidden="true" />
      <div className={`fx-sheet${scrolled ? ' fx-scrolled' : ''}`} inert={covered || undefined}>
        <div className="fx-detail-body" onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 0)}>
          {item.kind === 'image' && <ImageDetail item={item} title={title} tid={id} />}
          {item.kind === 'look' && <LookSheet title={title} tid={id} />}
          {item.kind === 'file' && (teamId && !MOCK
            ? <FileDetail teamId={teamId} path={item.path} title={title} tid={id} editing={above?.kind === 'fileEdit'}
                onEdit={() => onPush({ kind: 'fileEdit', path: item.path })}
                onMoved={onSwap && ((path) => onSwap({ kind: 'file', path }))} onGone={onDone} />
            : <ProjectFileDetail teamId={teamId} path={item.path} title={title} tid={id} />)}
          {item.kind === 'fileEdit' && <FileEdit teamId={teamId} path={item.path} title={title} tid={id} onDone={onDone} />}
          {item.kind === 'skill' && (
            <SkillDetail name={`$${item.name}`} at={`${item.chat}:${item.name}`} title={title} tid={id}
              read={(signal) => readChatSkill(useStore.getState().world, item.chat, item.name, signal)} />
          )}
          {item.kind === 'sourceSkill' && (
            <SkillDetail name={item.path.split('/').pop() ?? item.path} at={`${item.source}:${item.path}`} title={title} tid={id}
              read={(signal) => readSourceSkill(useStore.getState().world, item.source, item.path, signal)} />
          )}
          {item.kind === 'crew' && (
            <CrewDetail id={item.id} teamId={teamId} title={title} tid={id} editing={above?.kind === 'crewEdit'} firing={above?.kind === 'fire'}
              chatting={above?.kind === 'newChat'} onChat={() => onPush({ kind: 'newChat', with: item.id })}
              moving={above?.kind === 'move'} copying={above?.kind === 'copyHome'} duplicating={above?.kind === 'newCrew'}
              onEdit={() => onPush({ kind: 'crewEdit', id: item.id })} onFire={() => onPush({ kind: 'fire', id: item.id })}
              onMove={() => onPush({ kind: 'move', id: item.id })} onCopy={() => onPush({ kind: 'copyHome', id: item.id })}
              onDuplicate={() => onPush({ kind: 'newCrew', copyOf: item.id })}
              blueprintOpen={above?.kind === 'blueprint' ? above.id : null} onBlueprint={(x) => onPush({ kind: 'blueprint', id: x })} />
          )}
          {item.kind === 'provider' && (
            <ProviderDetail id={item.id} title={title} tid={id} editing={above?.kind === 'providerEdit'}
              onEdit={() => onPush({ kind: 'providerEdit', id: item.id })} onGoneProvider={onDone}
              swapping={above?.kind === 'swapModel' ? above.id : null} onSwapModel={(m) => onPush({ kind: 'swapModel', id: m })} />
          )}
          {item.kind === 'swapModel' && <SwapModel from={item.id} title={title} tid={id} onDone={onDone} />}
          {(item.kind === 'providerEdit' || item.kind === 'newProvider') && (
            <ProviderEdit id={item.kind === 'providerEdit' ? item.id : null} title={title} tid={id} onDone={onDone} />
          )}
          {item.kind === 'blueprint' && (
            <BlueprintDetail id={item.id} teamId={teamId} title={title} tid={id} editing={above?.kind === 'blueprintEdit'}
              copying={above?.kind === 'newBlueprint'} onEdit={() => onPush({ kind: 'blueprintEdit', id: item.id })}
              onCopy={() => onPush({ kind: 'newBlueprint', copyOf: item.id })} onGoneBlueprint={onDone}
              deleting={above?.kind === 'blueprintDelete'} onDelete={() => onPush({ kind: 'blueprintDelete', id: item.id })} />
          )}
          {(item.kind === 'blueprintEdit' || item.kind === 'newBlueprint') && (
            <BlueprintEdit id={item.kind === 'blueprintEdit' ? item.id : null} copyOf={item.kind === 'newBlueprint' ? item.copyOf : undefined}
              title={title} tid={id} onDone={onDone} />
          )}
          {item.kind === 'source' && (
            <SourceDetail id={item.id} title={title} tid={id} open={above?.kind === 'sourceSkill' ? above.path : null}
              onSkill={(path) => onPush({ kind: 'sourceSkill', source: item.id, path })}
              openItem={above?.kind === 'blueprint' ? itemKey(above) : null} onItem={onPush} onGoneSource={onDone} />
          )}
          {item.kind === 'newSource' && <NewSource title={title} tid={id} onDone={onDone} />}
          {(item.kind === 'crewEdit' || item.kind === 'newCrew') && (
            <CrewEdit id={item.kind === 'crewEdit' ? item.id : null} copyOf={item.kind === 'newCrew' ? item.copyOf : undefined} teamId={teamId}
              title={title} tid={id} onDone={onDone} />
          )}
          {item.kind === 'fire' && <Fire id={item.id} title={title} tid={id} onDone={onClear} />}
          {item.kind === 'move' && <MoveSheet id={item.id} title={title} tid={id} onDone={onClear} />}
          {item.kind === 'copyHome' && <CopyHomeSheet id={item.id} title={title} tid={id} />}
          {item.kind === 'blueprintDelete' && <BlueprintDelete id={item.id} teamId={teamId} title={title} tid={id} onDone={onClear} />}
          {(item.kind === 'chat' || item.kind === 'newChat') && (
            <ChatSheet inactive={covered || leaving} id={item.kind === 'chat' ? item.id : undefined} pick={item.kind === 'newChat' ? item.with : undefined} teamId={teamId} title={title} tid={id}
              crewOpen={above?.kind === 'crew'} onCrew={(x) => onPush({ kind: 'crew', id: x })}
              onFile={(path) => onPush({ kind: 'file', path })} onSkill={(chat, name) => onPush({ kind: 'skill', chat, name })}
              image={above?.kind === 'image' ? above.key : null} onImage={(key, image, chat) => (above?.kind === 'image' && onSwap ? onSwap : onPush)({ kind: 'image', key, image, chat })}
              onHandOff={(x) => onPush({ kind: 'chat', id: x })}
              chat={above?.kind === 'chat' ? above.id : null} onOpenChat={(x) => onPush({ kind: 'chat', id: x })}
              made={above?.kind === 'blueprint' || above?.kind === 'provider' ? above : null}
              onOpenMade={(x) => onPush({ kind: x.kind, id: x.id })}
              onProvider={(x) => onPush({ kind: 'providerEdit', id: x })} onGoneChat={onDone} />
          )}
          {item.kind === 'disband' && <Disband teamId={teamId} title={title} tid={id} onDone={onDone} />}
          {item.kind === 'notes' && <NotesSheet teamId={teamId} title={title} tid={id} />}
          {item.kind === 'newTeamMemory' && <NewTeamMemory teamId={teamId} title={title} tid={id} onDone={onDone} />}
          {item.kind === 'teamMemory' && (
            <TeamMemoryDetail teamId={teamId} id={item.id} title={title} tid={id} onDone={onDone}
              open={above} onCrew={(x) => onPush({ kind: 'crew', id: x })} onChat={(x) => onPush({ kind: 'chat', id: x })} />
          )}
        </div>
        <WideTool />
      </div>
      {covered && !leaving && <button type="button" className="fx-detail-cover" aria-label={tr('收起上面那張，回到這張')} onClick={onBack} />}
    </aside>
  )
}

type Title = React.RefObject<HTMLHeadingElement | null>
export type Head = { title: Title; tid: string }

export function Heading({ title, tid, children }: Head & { children: React.ReactNode }) {
  return <h2 id={tid} ref={title} tabIndex={-1}>{children}</h2>
}

/** The user's look and name, on a sheet beside their profile; always this computer's. */
function LookSheet(h: Head) {
  const me = useMe((s) => s.me)
  return (
    <>
      <header className="fx-d-head"><Heading {...h}>{tr('編輯角色')}</Heading></header>
      {me ? <LookEditor key={me.id} me={me} /> : <p className="fx-empty" role="status">{tr('載入中…')}</p>}
    </>
  )
}

export function Gone(h: Head) {
  return <Heading {...h}>{tr('已經不在了')}</Heading>
}

/** A titled block; `tool` sits at the end of the title, acting on the whole block. */
export function Section({ name, tool, children }: { name: string; tool?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="fx-d-sec">
      <h3>{name}{tool}</h3>
      {children}
    </section>
  )
}

/** A git branch, drawn small before its name. */
export const BranchIcon = () => (
  <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
    <path d="M5 3v10M5 9c0-3 6-1 6-5" stroke="currentColor" strokeWidth="1.6" fill="none" />
    <circle cx="5" cy="3" r="1.6" fill="currentColor" /><circle cx="5" cy="13" r="1.6" fill="currentColor" /><circle cx="11" cy="4" r="1.6" fill="currentColor" />
  </svg>
)

function CrewDetail({ id, teamId, editing, firing, moving, copying, duplicating, chatting, blueprintOpen, onEdit, onFire, onMove, onCopy, onDuplicate, onChat, onBlueprint, ...h }: Head & {
  id: string
  /** The company the sheet is open in; empty in the settings, the agency's own in its panel. */
  teamId: string
  /** The new chat with them, started from here, is open on the sheet above. */
  chatting: boolean
  onChat: () => void
  /** The blueprint open on the sheet above, if any. */
  blueprintOpen: string | null
  onBlueprint: (id: string) => void
  editing: boolean
  firing: boolean
  moving: boolean
  copying: boolean
  /** The sheet hiring a copy of them, where they work, is open. */
  duplicating: boolean
  onEdit: () => void
  onFire: () => void
  onMove: () => void
  onCopy: () => void
  onDuplicate: () => void
}) {
  const w = useStore((s) => s.world)
  const act = useStore((s) => s.act)
  // on another computer's island, its employees can be copied to this computer's staffing agency
  const remote = useRemote()
  const r = w.replicas[id]
  if (!r) return <Gone {...h} />
  const doing = doingOf(w, r)
  // the only one able to work at a company stays; moving into the agency, they still work there
  const alone = strands(w, r.id)
  const shared = r.teamId === STAFFING_ID
  const moveLabel = shared ? tr('移到公司') : tr('移到人力資源署')
  return (
    <>
      <div className="fx-tools">
        {/* a chat with them starts only in a company they can work in */}
        {worksIn(r, teamId) && (
          <button type="button" className="fx-tool fx-hit" onClick={onChat} aria-expanded={chatting} aria-label={tr('新對話')} title={tr('新對話')}>
            <ChatIcon />
          </button>
        )}
        <EditTool onClick={onEdit} open={editing} />
        {remote && !MOCK && (
          <button type="button" className="fx-tool fx-hit" onClick={onCopy} aria-expanded={copying}
            aria-label={tr('複製到我的人力資源署')} title={tr('複製到我的人力資源署')}>
            <PlaneIcon />
          </button>
        )}
        {!remote && (
          <button type="button" className="fx-tool fx-hit" onClick={onDuplicate} aria-expanded={duplicating} aria-label={tr('複製')} title={tr('複製')}>
            <CopyIcon />
          </button>
        )}
        <button type="button" className="fx-tool fx-hit" onClick={onMove} aria-expanded={moving} disabled={shared && !Object.keys(w.teams).length}
          aria-label={moveLabel} title={moveLabel}>
          <MoveIcon />
        </button>
        <button type="button" className="fx-tool fx-hit" onClick={onFire} aria-expanded={firing} disabled={alone}
          aria-label={tr('解僱')} title={alone ? tr('公司至少要有一位員工') : tr('解僱')}>
          <BinIcon />
        </button>
      </div>
      <header className="fx-d-head fx-d-who">
        <PixelFace look={r.look} name={r.name} size={52} />
        <div>
          <Heading {...h}>{r.name}</Heading>
          <p className="fx-d-meta">
            <span className={blueprintGone(w, r) ? 'fx-bp-gone' : undefined}>{blueprintLabel(w, r)}</span>
            <span>{mindOf(r)}</span>
            {doing ? <span className="fx-pill fx-pill-on">{doing}</span> : <span>{tr('沒有工作')}</span>}
          </p>
        </div>
      </header>
      {/* what they work by, read only, set apart in a dashed box as on the employee form */}
      {!blueprintGone(w, r) && (isCustom(w, r) ? <div className="fx-bp-facts"><BlueprintFacts bp={w.blueprints[r.blueprintId]} /></div> : (
        <Section name={tr('員工藍圖')}>
          <ul className="fx-list fx-list-bare">
            <li>
              <button type="button" className="fx-row fx-hit" aria-expanded={blueprintOpen === r.blueprintId} onClick={() => onBlueprint(r.blueprintId)}>
                <span aria-hidden="true"><BlueprintIcon look={w.blueprints[r.blueprintId].look} name={w.blueprints[r.blueprintId].name} size={26} /></span>
                <span className="fx-row-main"><b>{w.blueprints[r.blueprintId].name}</b></span>
              </button>
            </li>
          </ul>
          <div className="fx-bp-facts"><BlueprintFacts bp={w.blueprints[r.blueprintId]} /></div>
        </Section>
      ))}
      <Section name={tr('個人記憶 {length}', { length: r.memory.length })}>
        {r.memory.length === 0 ? <p className="fx-d-muted">{tr('還沒有記憶')}</p> : (
          <ul className="fx-d-memory">
            {r.memory.map((m) => (
              <MemoryNote key={m.id} note={m} onSave={(text) => act((x) => editMemory(x, r.id, m.id, text))}
                onDelete={() => act((x) => deleteMemory(x, r.id, m.id))} />
            ))}
          </ul>
        )}
      </Section>
    </>
  )
}

/**
 * One note, which the user can correct or remove. `onSave` may be waited on: the note stays open, saving and not to be
 * typed into, until it answers, and stays open when it answers false. `onDelete` may be waited on as DeleteTool's is.
 */
function MemoryNote({ note, author, onSave, onDelete }: {
  note: MemoryEntry
  author?: string
  onSave: (text: string) => Promise<boolean> | void
  onDelete: () => Promise<unknown> | void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  if (draft !== null) {
    const text = draft.trim()
    const save = async (e: React.FormEvent) => {
      e.preventDefault()
      if (saving) return
      if (text && text !== note.text) {
        setSaving(true)
        const ok = await onSave(text)
        setSaving(false)
        if (ok === false) return
      }
      setDraft(null)
    }
    return (
      <li>
        <form className="fx-d-reply" onSubmit={save}>
          <textarea className="fx-control" rows={3} value={draft} autoFocus aria-label={tr('記憶')} readOnly={saving}
            onChange={(e) => setDraft(e.target.value)} />
          <div className="fx-d-merge-acts">
            <button type="button" className="fx-add" disabled={saving} onClick={() => setDraft(null)}>{tr('取消')}</button>
            <button type="submit" className="fx-save" disabled={!text || saving}>{saving ? tr('儲存中…') : tr('儲存')}</button>
          </div>
        </form>
      </li>
    )
  }
  return (
    <li className="fx-d-note">
      <span>
        {note.text}
        {author && <span className="fx-d-muted">{` · ${author}`}</span>}
      </span>
      <div className="fx-d-note-tools">
        <EditTool onClick={() => setDraft(note.text)} />
        <DeleteTool what={tr('記憶')} onConfirm={onDelete} />
      </div>
    </li>
  )
}

const MEMORY_PREVIEW = 40

/** The opening characters of a note on one line, for the company's memory list. */
export function memoryPreview(text: string, limit = MEMORY_PREVIEW) {
  const clean = text.replace(/\s+/g, ' ').trim()
  const chars = [...clean]
  return chars.length > limit ? `${chars.slice(0, limit).join('')}…` : clean
}

/** Opens on a detail sheet to write a new note into the company's memory; closes once saved. */
export function NewTeamMemory({ teamId, onDone, ...h }: Head & { teamId: string; onDone: () => void }) {
  const act = useStore((s) => s.act)
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const t = text.trim()
    if (!t || saving) return
    setSaving(true)
    const note = await attempt(() => addTeamMemory(act, teamId, t))
    setSaving(false)
    if (note) onDone()
  }
  return (
    <>
      <header className="fx-d-head"><Heading {...h}>{tr('新記憶')}</Heading></header>
      <form className="fx-d-form" onSubmit={save}>
        <textarea className="fx-control" rows={6} value={text} autoFocus aria-label={tr('新增公司記憶')} readOnly={saving}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit() }} />
        <div className="fx-d-actions">
          <button type="submit" className="fx-save" disabled={!text.trim() || saving}>{saving ? tr('儲存中…') : tr('儲存')}</button>
        </div>
      </form>
    </>
  )
}

/** One company memory note on a detail sheet: who wrote it, where it came from and when above the full text, which the user can correct or remove. */
export function TeamMemoryDetail({ teamId, id, onDone, open, onCrew, onChat, ...h }: Head & {
  teamId: string
  id: string
  onDone: () => void
  /** The sheet open above this one, to mark the button that opened it. */
  open?: Item
  onCrew?: (replicaId: string) => void
  onChat?: (chatId: string) => void
}) {
  const w = useStore((s) => s.world)
  const act = useStore((s) => s.act)
  const note = w.teams[teamId]?.memory.find((m) => m.id === id)
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  if (!note) return <Gone {...h} />
  const chat = note.chatId ? w.chats[note.chatId] : undefined
  const created = note.createdAt ?? note.at
  const modified = note.createdAt !== undefined && note.at > note.createdAt
  const editing = draft !== null
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (saving || draft === null) return
    const text = draft.trim()
    if (!text) return
    if (text !== note.text) {
      setSaving(true)
      const saved = await attempt(() => editTeamMemory(act, teamId, note.id, text))
      setSaving(false)
      if (!saved) return
    }
    setDraft(null)
  }
  const remove = async () => {
    const ok = await attempt(() => deleteTeamMemory(act, teamId, note.id).then(() => true))
    if (ok) onDone()
  }
  const author = note.by ? w.replicas[note.by] : undefined
  const isOpen = (kind: string, x: string) => open?.kind === kind && 'id' in open && open.id === x
  return (
    <>
      <div className="fx-tools">
        <EditTool pressed={editing} onClick={() => { if (!saving) setDraft(editing ? null : note.text) }} />
        <DeleteTool what={tr('記憶')} onConfirm={remove} />
      </div>
      <header className="fx-d-head">
        <Heading {...h}>{tr('公司記憶')}</Heading>
        <p className="fx-d-meta fx-memory-meta">
          {author ? (
            <span className="fx-d-owner">
              <button type="button" className="fx-hit" aria-expanded={isOpen('crew', author.id)} onClick={() => onCrew?.(author.id)}>
                <PixelFace look={author.look} name={author.name} size={18} />{author.name}
              </button>
            </span>
          ) : <span>{note.by ? tr('已離職員工') : tr('使用者建立')}</span>}
          {chat && (
            <span className="fx-d-owner">
              <button type="button" className="fx-hit" aria-expanded={isOpen('chat', chat.id)} onClick={() => onChat?.(chat.id)}>
                <span className="fx-memory-from">{chat.title || chatPreview(chat)}</span>
              </button>
            </span>
          )}
          <span>{fmtDateTime(created)}</span>
          {modified && <span>{tr('修改於 {time}', { time: fmtDateTime(note.at) })}</span>}
        </p>
      </header>
      {editing ? (
        <form className="fx-d-form" onSubmit={save}>
          <textarea className="fx-control" rows={6} value={draft} autoFocus aria-label={tr('記憶')} readOnly={saving} data-esc="box"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && !saving) { e.stopPropagation(); setDraft(null) }
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit()
            }} />
          <div className="fx-d-actions">
            <button type="submit" className="fx-save" disabled={!draft.trim() || saving}>{saving ? tr('儲存中…') : tr('儲存')}</button>
            <button type="button" className="fx-add" disabled={saving} onClick={() => setDraft(null)}>{tr('取消')}</button>
          </div>
        </form>
      ) : (
        <p className="fx-d-text">{note.text}</p>
      )}
    </>
  )
}

/** The chat someone is writing a reply in right now, or null when idle. */
function doingOf(w: World, r: Replica) {
  const chat = Object.values(w.chats).find((c) => c.replyAt !== undefined && (c.speaker ?? c.replicaId) === r.id)
  return chat ? chat.title || chatPreview(chat) : null
}

/** A model provider: how it is reached, the models it offers, and who runs on them. */
function ProviderDetail({ id, editing, onEdit, onGoneProvider, swapping, onSwapModel, ...h }: Head & {
  id: string
  editing: boolean
  onEdit: () => void
  /** Called once the provider is deleted, to put its sheet away. */
  onGoneProvider: () => void
  /** The model whose replacing is open on the sheet above. */
  swapping: string | null
  onSwapModel: (model: string) => void
}) {
  const w = useStore((s) => s.world)
  const act = useStore((s) => s.act)
  const p = w.providers[id]
  if (!p) return <Gone {...h} />
  const crew = providerUsers(w, p.id)
  const remove = () => {
    onGoneProvider()
    act((x) => void deleteProvider(x, id))
    // the backend lets go of a deleted provider itself; the mock keeps preferences apart from the world
    if (MOCK && usePrefs.getState().imageProvider === id) usePrefs.getState().set({ imageProvider: '', imageModel: '' })
  }
  return (
    <>
      <div className="fx-tools">
        {(p.auth.kind === 'apiKey' || p.auth.signedIn) && <RefreshModelsTool id={id} />}
        <EditTool onClick={onEdit} open={editing} />
        <DeleteTool what={tr('供應商')} onConfirm={remove} disabled={crew.length > 0} why={tr('還有 {length} 位員工使用這個供應商，無法刪除', { length: crew.length })} />
      </div>
      <header className="fx-d-head"><Heading {...h}>{p.name}</Heading></header>
      <Section name={tr('類型')}><p className="fx-d-text">{PROVIDER_KINDS[p.kind].label}</p></Section>
      <Section name={tr('連線方式')}><p className="fx-d-text">{authLabel(p)}</p></Section>
      {p.auth.kind === 'apiKey' && (
        <>
          <Section name={tr('Base URL')}><p className="fx-d-text"><code>{providerUrl(p)}</code></p></Section>
          <Section name={tr('API Key')}><p className="fx-d-text"><code>{p.auth.keyHint ? `••••${p.auth.keyHint}` : tr('沒有')}</code></p></Section>
        </>
      )}
      <Section name={tr('Context window')}><p className="fx-d-text"><code>{providerWindow(p).toLocaleString('en-US')}</code></p></Section>
      <Section name={tr('模型#list')} tool={p.models.length > 0 && <AllModelsTool p={p} />}>
        {p.models.length === 0 ? <p className="fx-d-muted">{tr('沒有')}</p> : (
          <p className="fx-d-chips fx-d-mono">
            {p.models.map((m) => {
              const on = !p.hidden?.includes(m)
              return (
                <button key={m} type="button" className={on ? undefined : 'fx-chip-out'} aria-pressed={on}
                  onClick={() => act((x) => void setModelsHidden(x, id, [m], on))}>{m}</button>
              )
            })}
          </p>
        )}
      </Section>
      <Section name={tr('使用中的員工')}>
        {crew.length === 0 ? <p className="fx-d-muted">{tr('沒有人')}</p> : (
          <div className="fx-d-groups fx-d-model-groups">
            {p.models.filter((m) => crew.some((r) => r.model === m)).map((m) => (
              <div key={m} className="fx-d-group">
                <h4><code>{m}</code>
                  <button type="button" className="fx-d-sec-tool" aria-expanded={swapping === m} onClick={() => onSwapModel(m)}>{tr('換模型')}</button>
                </h4>
                <People list={crew.filter((r) => r.model === m)} />
              </div>
            ))}
          </div>
        )}
      </Section>
    </>
  )
}

/** Where an employee works: their company, or the staffing agency. */
const placeName = (w: World, r: Replica) => (r.teamId === STAFFING_ID ? tr('人力資源署') : w.teams[r.teamId]?.name ?? '')

/** Employees anywhere on the island, each with where they work and, given `end`, what ends on the right. */
function People({ list, end }: { list: Replica[]; end?: (r: Replica) => React.ReactNode }) {
  const w = useStore((s) => s.world)
  return (
    <ul className="fx-d-people">
      {list.map((r) => (
        <li key={r.id}>
          <PixelFace look={r.look} name={r.name} size={26} /><b>{r.name}</b><span>{placeName(w, r)}</span>{end?.(r)}
        </li>
      ))}
    </ul>
  )
}

/** What the thinking level list shows for leaving each employee their own. */
const KEEP_EFFORT = ''

/**
 * Move everyone on model `from`, in every company and the staffing agency, to another model in one go: all or none.
 * Each keeps their thinking level unless one is picked for all, or the new model does not take theirs.
 */
function SwapModel({ from, onDone, ...h }: Head & { from: string; onDone: () => void }) {
  const w = useStore((s) => s.world)
  const act = useStore((s) => s.act)
  const [to, setTo] = useState('')
  const [effort, setEffort] = useState(KEEP_EFFORT)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState('')
  const groups = offeredGroups(w).map((g) => ({ ...g, models: g.models.filter((m) => m !== from) })).filter((g) => g.models.length > 0)
  const models = groups.flatMap((g) => g.models)
  const levels = to ? effortsOf(w, to) : [DEFAULT_EFFORT]
  // a level the new model does not take goes back to each keeping their own
  const level = effort === KEEP_EFFORT || levels.includes(effort) ? effort : KEEP_EFFORT
  const plan = swapPlan(w, from, to, level === KEEP_EFFORT ? undefined : level)
  const moved = new Map(plan.map((x) => [x.r.id, x.effort]))
  const go = (e: React.FormEvent) => {
    e.preventDefault()
    if (!to || !plan.length || busy) return
    setBusy(true)
    setFailed('')
    replaceModel(act, from, to, level === KEEP_EFFORT ? undefined : level)
      .then(onDone, (err: Error) => { setBusy(false); setFailed(err.message) })
  }
  return (
    <form className="fx-d-form" onSubmit={go} aria-busy={busy}>
      <header className="fx-d-head"><Heading {...h}>{tr('替換 {model}', { model: from })}</Heading></header>
      <div className="fx-fields">
        <Select label={tr('新模型')} value={to} options={models} onChange={setTo} onOpen={refreshStaleModels}
          groups={groups.map((g) => ({ label: g.label, count: g.models.length }))}
          groupOf={(m) => groups.findIndex((g) => g.models.includes(m))} />
        <Select label={tr('思考等級')} value={level} options={[KEEP_EFFORT, ...levels]} disabled={!to}
          labelOf={(x) => (x === KEEP_EFFORT ? tr('保留各自的設定') : x)} onChange={setEffort} />
      </div>
      <Section name={tr('使用中的員工')}>
        {plan.length === 0 ? <p className="fx-d-muted">{tr('沒有人')}</p> : (
          <People list={plan.map((x) => x.r)} end={(r) => {
            const next = to ? moved.get(r.id) : undefined
            return (
              <span className="fx-d-effort">
                {next && next !== r.effort ? <><s>{r.effort}</s> → <b>{next}</b></> : r.effort}
              </span>
            )
          }} />
        )}
      </Section>
      {failed && <p className="fx-room-warn" role="alert">{failed}</p>}
      <button type="submit" className="fx-save" disabled={busy || !to || !plan.length}>
        {tr('替換 {length} 人', { length: plan.length })}
      </button>
    </form>
  )
}

/** Turns all of a provider's models off while any is on, and all back on once none is. */
function AllModelsTool({ p }: { p: ModelProvider }) {
  const act = useStore((s) => s.act)
  const anyOn = p.models.some((m) => !p.hidden?.includes(m))
  return (
    <button type="button" className="fx-d-sec-tool" onClick={() => act((x) => void setModelsHidden(x, p.id, p.models, anyOn))}>
      {anyOn ? tr('全部關閉') : tr('全部打開')}
    </button>
  )
}

/**
 * Asks a provider for its models now, turning while it waits; the list comes back as a change to the world. It stays
 * focusable while it turns, so the keyboard does not lose its place; a second press then does nothing.
 */
function RefreshModelsTool({ id }: { id: string }) {
  const [busy, setBusy] = useState(false)
  const refresh = async () => {
    if (busy) return
    setBusy(true)
    await attempt(() => refreshModels(id))
    setBusy(false)
  }
  const label = busy ? tr('正在讀取模型') : tr('重新讀取模型')
  return (
    <button type="button" className="fx-tool fx-hit fx-spin-tool" aria-busy={busy} aria-label={label} title={label} onClick={refresh}>
      <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
        <path d="M13 8a5 5 0 1 1-1.46-3.54M12.8 2v3h-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  )
}

/** How many tokens a provider's models can read, typed or picked from the usual sizes; empty leaves the 128K guess. */
export function ContextWindowField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const id = useId()
  return (
    <div className="fx-field">
      <label htmlFor={id}>{tr('Context window')}</label>
      <span className="fx-unit">
        <input id={id} className="fx-control" type="number" inputMode="numeric" min={8_000} max={10_000_000} step={1_000} value={value}
          placeholder={String(CONTEXT_UNKNOWN)} onChange={(e) => onChange(e.target.value)} />
        {([['128K', 128_000], ['256K', 256_000], ['1M', 1_000_000]] as const).map(([label, n]) => (
          <button key={label} type="button" className="fx-window-pick fx-hit" aria-pressed={value === String(n)} onClick={() => onChange(String(n))}>{label}</button>
        ))}
      </span>
    </div>
  )
}

/**
 * Add a model provider (`id` null) or change one. A new one takes the models its kind lists, so none
 * are typed; the kind stays once added. Anthropic and OpenAI can be signed in to with a Claude or
 * ChatGPT subscription instead of a key. A key is taken whole, and only its last four characters kept;
 * left empty when editing, the old one stays.
 */
function ProviderEdit({ id, onDone, ...h }: Head & { id: string | null; onDone: () => void }) {
  const act = useStore((s) => s.act)
  const old = useStore((s) => (id ? s.world.providers[id] : undefined))
  const [kind, setKind] = useState<ProviderKind>(old?.kind ?? 'anthropic')
  const [auth, setAuth] = useState<'apiKey' | 'subscription'>(old?.auth.kind ?? 'apiKey')
  const [name, setName] = useState(old?.name ?? PROVIDER_KINDS.anthropic.label)
  const [named, setNamed] = useState(!!old)
  const [url, setUrl] = useState(old?.baseUrl ?? '')
  const [windowSize, setWindowSize] = useState(old?.contextWindow ? String(old.contextWindow) : '')
  const [key, setKey] = useState('')
  const [signedIn, setSignedIn] = useState(old?.auth.kind === 'subscription')
  const [loginError, setLoginError] = useState(false)
  // checked while it is the one that draws; a new one starts checked only when none does yet
  const [imageDefault, setImageDefault] = useState(() => {
    const now = usePrefs.getState().imageProvider
    return old ? now === old.id : !useStore.getState().world.providers[now]
  })
  // what a signed-in Claude account offers; only a new provider asks, as editing one keeps its sign-in
  const [claudeModels, setClaudeModels] = useState<string[]>([])
  // ChatGPT: the backend signs in a provider it has, so one is made when the user starts, and thrown away if
  // they leave before saving
  const [made, setMade] = useState<string | null>(null)
  const madeProvider = useStore((s) => (made ? s.world.providers[made] : undefined))
  const keepMade = useRef(false)
  const madeNow = useRef<string | null>(null)
  madeNow.current = made
  useEffect(() => () => {
    if (madeNow.current && !keepMade.current) void request('DELETE', `/providers/${madeNow.current}`).catch(() => {})
  }, [])
  const startChatGPT = async () => {
    const p = await attempt(() => request<{ id: string }>('POST', '/providers', { name, kind, login: { kind: 'subscription' } }))
    if (p) setMade(p.id)
  }
  if (id && !old) return <Gone {...h} />
  const sub = SUBSCRIPTIONS[kind]
  const nameFor = (k: ProviderKind, a: typeof auth) => (a === 'subscription' ? tr('{a} 訂閱', { a: SUBSCRIPTIONS[k] }) : PROVIDER_KINDS[k].label)
  const pickKind = (k: ProviderKind) => {
    const a = SUBSCRIPTIONS[k] ? auth : 'apiKey'
    setKind(k)
    setAuth(a)
    setSignedIn(false)
    setClaudeModels([])
    if (!named) setName(nameFor(k, a))
  }
  const pickAuth = (a: typeof auth) => {
    setAuth(a)
    setLoginError(false)
    setClaudeModels([])
    if (!named) setName(nameFor(kind, a))
  }
  const custom = kind === 'compatible'
  const claude = !old && kind === 'anthropic' && auth === 'subscription'
  const draws = isImageSubscription({ kind, auth: { kind: auth } })
  // a key is asked for unless one is kept already, or the provider needs none
  const needKey = !custom && !(old?.auth.kind === 'apiKey')
  const save = (e: React.FormEvent) => {
    e.preventDefault()
    const account = (old ?? madeProvider)?.auth
    const done = claude ? claudeModels.length > 0 : MOCK ? signedIn : account?.kind === 'subscription' && !!account.signedIn
    if (auth === 'subscription' && !done) return setLoginError(true)
    const login: ProviderLogin | null = auth === 'subscription'
      ? (old?.auth.kind === 'subscription' ? null : { kind: 'subscription' })
      : { kind: 'apiKey', apiKey: key }
    const image = draws ? { imageDefault } : {}
    const contextWindow = fixedContext(kind) ? undefined : Number(windowSize) || 0
    if (!MOCK) {
      // the form stays open if the backend turns it down, for a key that does not work, say
      void attempt(async () => {
        if (made) await request('PATCH', `/providers/${made}`, { name, ...image })
        else if (old) await request('PATCH', `/providers/${old.id}`, { name, baseUrl: url, login, contextWindow, ...image })
        else {
          const p = await request<{ id: string }>('POST', '/providers', { name, kind, baseUrl: url, login: login ?? { kind: 'subscription' }, contextWindow, ...image })
          // Claude Code is signed in already by now; the backend only has to see it
          if (claude) await request('POST', `/providers/${p.id}/login`, {})
        }
        keepMade.current = true
        onDone()
      })
      return
    }
    const models = claude ? claudeModels : PROVIDER_KINDS[kind].models
    let saved = old?.id ?? ''
    act((x) => {
      if (old) updateProvider(x, old.id, { name, baseUrl: url, login, contextWindow })
      else saved = addProvider(x, { name, kind, baseUrl: url, login: login ?? { kind: 'subscription' }, models, thinking: mockThinking(kind, models), contextWindow }).id
    })
    // the mock keeps preferences apart from the world, so it follows the backend here
    const prefs = usePrefs.getState()
    if (draws && imageDefault) prefs.set({ imageProvider: saved, imageModel: '' })
    else if (draws && prefs.imageProvider === saved) prefs.set({ imageProvider: '', imageModel: '' })
    onDone()
  }
  return (
    <form className="fx-d-form" onSubmit={save}>
      <header className="fx-d-head"><Heading {...h}>{old ? tr('編輯 {name}', { name: old.name }) : tr('新增模型供應商')}</Heading></header>
      <div className="fx-fields">
        {!old && (
          <Select label={tr('類型')} value={kind} options={Object.keys(PROVIDER_KINDS)} labelOf={(k) => PROVIDER_KINDS[k as ProviderKind].label}
            onChange={(k) => pickKind(k as ProviderKind)} />
        )}
        {sub && (
          <Switcher label={tr('連線方式')} value={auth} options={['apiKey', 'subscription'] as const}
            labelOf={(a) => (a === 'apiKey' ? tr('API Key') : tr('{sub} 訂閱', { sub }))} onChange={pickAuth} />
        )}
        <label className="fx-field">
          <span>{tr('名稱')}</span>
          <input className="fx-control" value={name} required pattern=".*\S.*" title={tr('名稱不可為空')}
            onChange={(e) => { setName(e.target.value); setNamed(true) }} />
        </label>
        {auth === 'apiKey' ? (
          <>
            <label className="fx-field">
              <span>{tr('Base URL')}</span>
              <input className="fx-control" type="url" value={url} required={custom} spellCheck={false} autoComplete="off"
                placeholder={PROVIDER_KINDS[kind].url || 'http://localhost:11434/v1'} onChange={(e) => setUrl(e.target.value)} />
            </label>
            <label className="fx-field">
              <span>{tr('API Key')}</span>
              <input className="fx-control" type="password" value={key} required={needKey} spellCheck={false} autoComplete="off"
                placeholder={old?.auth.kind === 'apiKey' && old.auth.keyHint ? `••••${old.auth.keyHint}` : undefined}
                onChange={(e) => setKey(e.target.value)} />
            </label>
          </>
        ) : claude ? (
          <>
            <ClaudeAccount describedBy={loginError ? 'fx-login-error' : undefined}
              onModels={(m) => { setClaudeModels(m); if (m.length) setLoginError(false) }} />
            {loginError && <p id="fx-login-error" className="fx-field-error">{tr('請先登入 {sub}', { sub })}</p>}
          </>
        ) : !MOCK ? (
          <>
            {old || made
              ? <SubscriptionLogin id={old?.id ?? (made as string)} />
              : (
                <div className="fx-field">
                  <span>{tr('帳號')}</span>
                  <button type="button" className="fx-control fx-login fx-hit" onClick={() => void startChatGPT()}>{tr('登入 {sub}', { sub })}</button>
                </div>
              )}
            {loginError && <p id="fx-login-error" className="fx-field-error">{tr('請先登入 {sub}', { sub })}</p>}
          </>
        ) : (
          <>
            <div className="fx-field">
              <span>{tr('帳號')}</span>
              {signedIn ? (
                <p className="fx-signed" role="status">{tr('✓ 已登入 {sub}', { sub })}</p>
              ) : (
                // stands in for the provider's own sign-in page, opened in the browser
                <button type="button" className="fx-control fx-login fx-hit" aria-describedby={loginError ? 'fx-login-error' : undefined}
                  onClick={() => { setSignedIn(true); setLoginError(false) }}>{tr('登入 {sub}', { sub })}</button>
              )}
            </div>
            {loginError && <p id="fx-login-error" className="fx-field-error">{tr('請先登入 {sub}', { sub })}</p>}
          </>
        )}
        {!fixedContext(kind) && <ContextWindowField value={windowSize} onChange={setWindowSize} />}
        {draws && <Toggle label={tr('作為預設圖片生成供應商')} checked={imageDefault} onChange={setImageDefault} />}
      </div>
      <button type="submit" className="fx-save">{old ? tr('儲存') : tr('新增')}</button>
    </form>
  )
}

function BlueprintDetail({ id, teamId, editing, copying, deleting, onEdit, onCopy, onGoneBlueprint, onDelete, ...h }: Head & {
  id: string
  teamId: string
  editing: boolean
  copying: boolean
  /** The sheet that moves its employees to another blueprint before deleting it is open. */
  deleting: boolean
  onEdit: () => void
  onCopy: () => void
  /** Called once the blueprint is deleted, to put its sheet away. */
  onGoneBlueprint: () => void
  /** Open that sheet, for a blueprint employees are made from. */
  onDelete: () => void
}) {
  const w = useStore((s) => s.world)
  const act = useStore((s) => s.act)
  const now = useNow()
  const bp = w.blueprints[id]
  const hidden = usePrefs((s) => s.hiddenBlueprints.includes(id))
  if (!bp) return <Gone {...h} />
  // from the settings: everyone made from it, in every company
  const crew = (teamId ? teamReplicas(w, teamId) : Object.values(w.replicas)).filter((r) => r.blueprintId === bp.id)
  // anyone at all, in any company, keeps it
  const users = blueprintUsers(w, bp.id).length
  const remove = () => {
    onGoneBlueprint()
    act((x) => void deleteBlueprint(x, id))
  }
  return (
    <>
      <div className="fx-tools">
        {!isLocked(id) && <EditTool onClick={onEdit} open={editing} />}
        <button type="button" className="fx-tool fx-hit" onClick={onCopy} aria-expanded={copying} aria-label={tr('複製')} title={tr('複製')}>
          <CopyIcon />
        </button>
        {id !== AIRPORT_BLUEPRINT && <HideTool hidden={hidden} onChange={(on) => act((x) => hideBlueprint(x, id, on))} />}
        {!isLocked(id) && (users > 0
          ? (
            <button type="button" className="fx-tool fx-hit" onClick={onDelete} aria-expanded={deleting} aria-label={tr('刪除')} title={tr('刪除')}>
              <BinIcon />
            </button>
          )
          : <DeleteTool what={tr('藍圖')} onConfirm={remove} />)}
      </div>
      <header className="fx-d-head fx-d-who">
        <BlueprintIcon look={bp.look} name={bp.name} size={52} />
        <Heading {...h}>{bp.name}</Heading>
      </header>
      <Section name={tr('來源')}><ul className="fx-src-list"><SourceRow source={sourceOfId(bp.id) ? w.sources[sourceOfId(bp.id)] ?? null : bp.source} now={now} /></ul></Section>
      <BlueprintFacts bp={bp} />
      <Section name={tr('使用中的員工')}>
        {crew.length === 0 ? <p className="fx-d-muted">{tr('沒有人')}</p> : (
          <ul className="fx-d-people">
            {crew.map((r) => <li key={r.id}><PixelFace look={r.look} name={r.name} size={26} /><b>{r.name}</b><span>{doingOf(w, r) ?? tr('沒有工作')}</span></li>)}
          </ul>
        )}
      </Section>
    </>
  )
}

/** What those who work by a blueprint are given, to read: its prompt, note, skills and tools. */
function BlueprintFacts({ bp }: { bp: Blueprint }) {
  const now = useNow()
  const sources = useStore((s) => s.world.sources)
  // what each pack that takes every skill turns out to bring; read again whenever the packs change
  const packs = JSON.stringify(bp.skills)
  const [found, setFound] = useState<(string[] | null)[]>([])
  useEffect(() => {
    setFound([])
    if (!bp.skills.some((p) => !p.include)) return
    const ask = new AbortController()
    blueprintSkills(useStore.getState().world, bp.id, ask.signal).then(setFound, () => {})
    return () => ask.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bp.id, packs])
  return (
    <>
      {bp.prompt && <Section name={tr('Prompt')}><p className="fx-d-text fx-d-quote">{bp.prompt}</p></Section>}
      {bp.comment && <Section name={tr('備註')}><p className="fx-d-text">{bp.comment}</p></Section>}
      <Section name={tr('技能')}>
        {bp.skills.length === 0 ? <p className="fx-d-muted">{tr('沒有')}</p> : (
          <ul className="fx-src-list">
            {bp.skills.map((p, i) => (
              <SourceRow key={i} source={p.sourceId ? sources[p.sourceId] ?? null : p.source ?? null} folder={p.path} now={now}>
                <p className="fx-d-chips">
                  {/* every skill: what was read, or 全部 until then or when it cannot be read */}
                  {(p.include ?? found[i])?.map((x) => <span key={x}>{x}</span>) ?? <span className="fx-chip-all">{tr('全部')}</span>}
                  {found[i]?.length === 0 && !p.include && <span className="fx-chip-all">{tr('沒有')}</span>}
                  {p.exclude.map((x) => <span key={x} className="fx-chip-out"><span className="fx-sr">{tr('排除 ')}</span>{x}</span>)}
                </p>
              </SourceRow>
            ))}
          </ul>
        )}
      </Section>
      <Section name={tr('工具')}>
        {bp.tools.length === 0 ? <p className="fx-d-muted">{tr('沒有')}</p> : (
          // in the order of TOOLS, whatever order they were allowed in
          <p className="fx-d-chips">{TOOLS.filter((t) => bp.tools.includes(t)).map((t) => <span key={t}>{toolName(t)}</span>)}</p>
        )}
      </Section>
    </>
  )
}

/**
 * One place a blueprint reads from (`source` null: the blueprint's own repo), with whether its upstream
 * was found and how the last update went; `children` is what it brings, under it.
 */
function SourceRow({ source: given, folder, now, children }: {
  /** A source kept apart is shown as one, with `folder` its folder read. */
  source: BlueprintSource | LocalSkills | Source | null
  folder?: string
  now: number
  children?: React.ReactNode
}) {
  if (given && 'id' in given) {
    const state = keptState(given, now)
    return (
      <li className="fx-src">
        <p className="fx-src-head">
          <code>{[sourceName(given), folder].filter(Boolean).join(' / ')}</code>
          {given.kind === 'local' && <span className="fx-d-muted">{tr('本機')}</span>}
          {state && <span className={`fx-src-state fx-src-${state.tone}`}>{state.label}</span>}
        </p>
        {state?.note && <p className={state.tone === 'bad' ? 'fx-src-note fx-src-note-bad' : 'fx-src-note'}>{state.note}</p>}
        {children}
      </li>
    )
  }
  const source = given
  const state = source?.kind === 'git' ? sourceState(source, now) : null
  return (
    <li className="fx-src">
      <p className="fx-src-head">
        {!source ? <span>{tr('藍圖本身')}</span> : source.kind === 'yaml' || source.kind === 'preset' ? <span>{sourceText(source)}</span> : <code>{sourceText(source)}</code>}
        {source?.kind === 'git' && source.private && <span className="fx-d-muted">{tr('私有')}</span>}
        {source?.kind === 'local' && <span className="fx-d-muted">{tr('本機')}</span>}
        {state && <span className={`fx-src-state fx-src-${state.tone}`}>{state.label}</span>}
      </p>
      {state?.note && <p className={state.tone === 'bad' ? 'fx-src-note fx-src-note-bad' : 'fx-src-note'}>{state.note}</p>}
      {children}
    </li>
  )
}

/** Same repo at the same version and folder: the one already known keeps what is known about its upstream. */
const keepSource = (old: Blueprint | undefined, next: GitSource) =>
  (old ? gitSources(old) : []).find((s) => s.repo === next.repo && s.ref === next.ref && (s.path ?? '') === (next.path ?? '')) ?? next

/**
 * A blueprint as saved: what was read or kept, with the look picked on the form, which wins over the one it had.
 */
export function blueprintOf(id: string, look: Look, bp: Omit<Blueprint, 'id' | 'look'>): Blueprint {
  const { look: _was, ...rest } = bp as Partial<Blueprint>
  return { ...(rest as typeof bp), id, look }
}

/**
 * Add a blueprint (`id` null) by filling it in, or change one. One from GitHub keeps its repo, typed as
 * `owner/repo` or pasted as any GitHub address: a version in it (branch, tag or commit) moves to the version
 * field. With no version the default branch is used. A new one's icon is rolled at random. Nothing changes
 * until it is saved.
 */
function BlueprintEdit({ id, copyOf, onDone, ...h }: Head & { id: string | null; copyOf?: string; onDone: () => void }) {
  const act = useStore((s) => s.act)
  const old = useStore((s) => (id ? s.world.blueprints[id] : undefined))
  const language = useStore((s) => s.world.language)
  // what the form starts from: a copy takes the text as it is shown now
  const from = useStore((s) => (copyOf ? s.world.blueprints[copyOf] : old))
  const was = from?.source
  // new ones are filled in here; one already from GitHub stays tied to its repo
  const kind = was?.kind === 'git' ? 'git' : 'local'
  const [repo, setRepo] = useState(was?.kind === 'git' ? shortRepo(was.repo) : '')
  const [ref, setRef] = useState(was?.kind === 'git' ? was.ref : '')
  const [prompt, setPrompt] = useState(from?.prompt ?? '')
  const [comment, setComment] = useState(from?.comment ?? '')
  const [packs, setPacks] = useState<SkillPack[]>(from?.skills ?? [])
  const [tools, setTools] = useState<Tool[]>(from?.tools ?? ['readFile', 'writeFile'])
  const [name, setName] = useState(old?.name ?? (from ? (language === 'en' ? `${from.name} copy` : tr('{name} 副本', { name: from.name })) : ''))
  const [named, setNamed] = useState(!!from)
  // the face it is drawn with now, fixed, so the form shows the same one whatever name it goes by
  const [look, setLook] = useState<Look>(() => (old ? pinLook(old.look, old.name) : randomLook()))
  const [repoError, setRepoError] = useState(false)
  const repoField = useRef<HTMLInputElement>(null)
  if (id && !old) return <Gone {...h} />
  const follow = (src: string) => {
    if (!named) setName((src.split(/[/\\:]/).filter(Boolean).pop() ?? '').replace(/\.git$/, ''))
  }
  // an address becomes owner/repo, and the version in it goes to the version field
  const takeRepo = (text: string) => {
    const g = parseGithub(text)
    if (!g) return false
    setRepo(shortRepo(githubAddress(g)))
    // a blueprint is read from the top of its repo, so a folder in the address is part of the version
    if (g.ref) setRef(wholeRef(g))
    setRepoError(false)
    follow(g.repo)
    return true
  }
  const hash = () => Math.random().toString(16).slice(2, 9)
  const keep = (bp: Omit<Blueprint, 'id' | 'look'>) => {
    act((x) => saveBlueprint(x, id, (key) => blueprintOf(key, look, bp)))
    onDone()
  }
  const save = (e: React.FormEvent) => {
    e.preventDefault()
    const now = MOCK ? useStore.getState().world.now : Date.now() / 1000
    if (kind === 'local') {
      const form = { name: name.trim(), prompt: prompt.trim(), comment: comment.trim(), skills: packs, tools: TOOLS.filter((t) => tools.includes(t)) }
      return keep({ ...form, source: { kind: 'yaml', text: blueprintToYaml(form, useStore.getState().world.sources) } })
    }
    const g = parseGithub(repo)
    if (!g) {
      setRepoError(true)
      repoField.current?.focus()
      return
    }
    const version = (wholeRef(g) || ref).trim()
    // the simulator makes up a version; the backend finds the real one once the blueprint is saved
    const commit = MOCK ? hash() : ''
    const source = keepSource(old, {
      kind: 'git', repo: githubAddress(g), ref: version, commit, latestRef: version, latest: commit, private: false,
      upstream: true, update: { at: now, ok: true },
    })
    // the same repo and version: what it was read as stands
    if (old && was === source) return keep({ ...old, name: name.trim() })
    // the prompt and skills are the repo's own; the prototype has no files to read them from, and with the
    // backend an empty prompt means its AGENTS.md. The tools start read and write only.
    keep({
      name: name.trim(), source, prompt: MOCK ? tr('（從 AGENTS.md 讀取）') : '', comment: '',
      skills: [{ source: null, include: MOCK ? ['code-review', 'tdd', 'summarize'] : null, exclude: [] }], tools: ['readFile', 'writeFile'],
    })
  }
  return (
    <form className="fx-d-form" onSubmit={save}>
      <header className="fx-d-head fx-d-who">
        <BlueprintIcon look={look} name={name || old?.name || tr('新藍圖')} size={52} />
        <Heading {...h}>{old ? tr('編輯 {name}', { name: old.name }) : tr('新增員工藍圖')}</Heading>
      </header>
      <div className="fx-fields">
        <div className="fx-field fx-field-top">
          <span>{tr('樣式')}</span>
          <div className="fx-look">
            <BlueprintIcon look={look} name={tr('藍圖樣式')} size={96} />
            <Reroll onClick={() => setLook(randomLook())} label={tr('隨機樣式')} />
          </div>
        </div>
        <label className="fx-field">
          <span>{tr('名稱')}</span>
          {/* not blank: spaces alone are no name */}
          <input className="fx-control" value={name} required pattern=".*\S.*" title={tr('名稱不可為空')}
            onChange={(e) => { setName(e.target.value); setNamed(true) }} />
        </label>
        {kind === 'git' ? (
          <>
            <label className="fx-field">
              <span>Repo</span>
              <input ref={repoField} className="fx-control" value={repo} required spellCheck={false} autoComplete="off"
                placeholder="owner/repo" aria-invalid={repoError || undefined} aria-describedby={repoError ? 'fx-repo-error' : undefined}
                onChange={(e) => { setRepo(e.target.value); setRepoError(false); follow(e.target.value) }}
                onPaste={(e) => { if (takeRepo(e.clipboardData.getData('text'))) e.preventDefault() }}
                onBlur={() => repo.trim() && takeRepo(repo)} />
            </label>
            {repoError && <p id="fx-repo-error" className="fx-field-error">{tr('請輸入 owner/repo 或 GitHub 網址')}</p>}
            <label className="fx-field">
              <span>{tr('版本')}</span>
              <input className="fx-control" value={ref} onChange={(e) => setRef(e.target.value)} spellCheck={false} autoComplete="off"
                placeholder={tr('留空為預設分支')} />
            </label>
          </>
        ) : (
          <>
            <label className="fx-field fx-field-top">
              <span>{tr('Prompt')}</span>
              <textarea className="fx-control" rows={8} value={prompt} placeholder={tr('可留空')} onChange={(e) => setPrompt(e.target.value)} />
            </label>
            <label className="fx-field fx-field-top">
              <span>{tr('備註')}</span>
              <textarea className="fx-control" rows={2} value={comment} placeholder={tr('可留空')} onChange={(e) => setComment(e.target.value)} />
            </label>
          </>
        )}
      </div>
      {kind === 'local' && (
        <>
          <SkillPicker packs={packs} onChange={setPacks} />
          <ToolPicks tools={tools} setTools={setTools} />
        </>
      )}
      <button type="submit" className="fx-save">{old ? tr('儲存') : tr('新增')}</button>
    </form>
  )
}

/** Which of the tools are allowed, to tick. */
function ToolPicks({ tools, setTools }: { tools: Tool[]; setTools: React.Dispatch<React.SetStateAction<Tool[]>> }) {
  return (
    <Section name={tr('工具')}>
      <div className="fx-tool-picks" role="group" aria-label={tr('允許的工具')}>
        {TOOLS.map((t) => (
          <label key={t}>
            <input type="checkbox" className="fx-tick" checked={tools.includes(t)}
              onChange={(e) => setTools((ts) => (e.target.checked ? [...ts, t] : ts.filter((x) => x !== t)))} />
            {toolName(t)}
          </label>
        ))}
      </div>
    </Section>
  )
}

const NAMES = ['Nova', 'Orin', 'Pip', 'Quill', 'Rune', 'Sage', 'Tess', 'Uma', 'Vex', 'Wren', 'Yuki', 'Zed', 'Bo', 'Cleo', 'Dax', 'Eli']

/** The first free `name-1`, `name-2`… for a copy of someone, as a copied flow is named. */
export function copyName(w: World, name: string) {
  const taken = new Set(Object.values(w.replicas).map((x) => x.name))
  let n = 1
  while (taken.has(`${name}-${n}`)) n++
  return `${name}-${n}`
}

/**
 * Hire someone (`id` null) or change an employee, as a draft: nothing changes until it is saved. Their look
 * (the face here and the figure in the office) can be rolled again at random. With `copyOf`, a new hire starts as a
 * copy of that employee, where they work: settings, model, look and their own memory.
 */
function CrewEdit({ id, copyOf, teamId: here, onDone, ...h }: Head & { id: string | null; copyOf?: string; teamId: string; onDone: () => void }) {
  const w = useStore((s) => s.world)
  const act = useStore((s) => s.act)
  const r = id ? w.replicas[id] : undefined
  const src = !id && copyOf ? w.replicas[copyOf] : undefined
  // what the form starts from: the one being changed, or the one being copied
  const seed = r ?? src
  const teamId = src?.teamId ?? here
  // their own settings, when they work by those rather than a blueprint
  const mine = seed && isCustom(w, seed) ? w.blueprints[seed.blueprintId] : undefined
  const listed = (x?: string) => (x && w.blueprints[x] && !w.blueprints[x].owner ? x : undefined)
  const [name, setName] = useState(() => r?.name ?? (src ? copyName(w, src.name) : NAMES.find((n) => !Object.values(w.replicas).some((x) => x.name === n)) ?? 'Nova'))
  const [mode, setMode] = useState<'blueprint' | 'custom'>(mine ? 'custom' : 'blueprint')
  // one whose blueprint is gone picks another here: none is picked for them
  // so is one for a copy whose blueprint is hidden, which cannot be hired from
  const [bp, setBp] = useState(() => (seed && (blueprintGone(w, seed) || (src && !mine && usePrefs.getState().hiddenBlueprints.includes(src.blueprintId)))
    ? '' : listed(mine ? mine.from : seed?.blueprintId) ?? unhidden(hireList(w), usePrefs.getState().hiddenBlueprints)[0]?.id ?? ''))
  // the settings of their own being written, and what they were copied from: theirs, or the blueprint copied
  const [base, setBase] = useState<Blueprint | undefined>(mine)
  const [prompt, setPrompt] = useState(mine?.prompt ?? '')
  const [packs, setPacks] = useState<SkillPack[]>(() => (mine ? ownPacks(mine) : []))
  const [tools, setTools] = useState<Tool[]>(mine?.tools ?? ['readFile', 'writeFile'])
  const [model, setModel] = useState(seed?.model ?? (MOCK ? DEFAULT_MODEL : modelsOf(w)[0] ?? ''))
  const [effort, setEffort] = useState(seed?.effort ?? DEFAULT_EFFORT)
  // what the model takes decides; another model that doesn't take this level starts on the default
  const levels = effortsOf(w, model)
  const level = levels.includes(effort) ? effort : DEFAULT_EFFORT
  const [look, setLook] = useState<Look>(() => (seed ? { ...seed.look } : randomLook()))
  // what a new hire needs may go while this is open; changing an employee needs nothing of it
  const needs = usePrereqs(teamId, 'crew').filter((x) => !id && x.blocks)
  if ((id && !r) || (copyOf && !id && !src)) return <Gone {...h} />
  const picked = w.blueprints[bp]
  const from = base && (base.owner ? base.from : base.id)
  // filling in their own settings from a blueprint, or blank ones for none: what was written here gives way to it
  const take = (bpId: string) => {
    const b = w.blueprints[bpId]
    setBase(b)
    setPrompt(b?.prompt ?? '')
    setPacks(b ? ownPacks(b) : [])
    setTools(b?.tools ?? [])
  }
  const save = (e: React.FormEvent) => {
    e.preventDefault()
    let own: OwnSettings | undefined
    if (mode === 'custom') {
      const skills = packs
      const form = { name: name.trim(), prompt: prompt.trim(), comment: '', skills, tools: TOOLS.filter((t) => tools.includes(t)) }
      // a copy of a blueprint from GitHub keeps its repo, whose AGENTS.md stands in for an empty prompt
      const source: BlueprintSource = base?.source.kind === 'git' ? base.source : { kind: 'yaml', text: blueprintToYaml(form, w.sources) }
      own = { source, prompt: form.prompt, comment: '', skills, tools: form.tools, ...(from && { from }) }
    }
    act((x) => {
      if (!id) return void hire(x, teamId, own ? '' : bp, name.trim(), look, { model, effort: level }, own, src?.id)
      updateReplica(x, id, { name: name.trim(), blueprintId: own ? x.replicas[id]?.blueprintId ?? bp : bp, model, effort: level, look }, own)
    })
    onDone()
  }
  return (
    <form className="fx-d-form" onSubmit={save}>
      <header className="fx-d-head fx-d-who">
        <PixelFace look={look} name={name || '?'} size={52} />
        <Heading {...h}>{r ? tr('編輯 {name}', { name: r.name }) : src ? tr('複製 {name}', { name: src.name }) : tr('新增員工')}</Heading>
      </header>
      <div className="fx-fields">
        <div className="fx-field fx-field-top">
          <span>{tr('外型')}</span>
          <div className="fx-look">
            <Standee look={look} seed={look.style ?? seedOf(r?.id ?? '')} />
            <Reroll onClick={() => setLook(randomLook())} label={tr('隨機外型')} />
          </div>
        </div>
        <label className="fx-field">
          <span>{tr('名字')}</span>
          <input className="fx-control" value={name} onChange={(e) => setName(e.target.value)} required />
        </label>
        <Select label={tr('模型')} value={model} options={modelsOf(w).includes(model) || !model ? modelsOf(w) : [...modelsOf(w), model]} onChange={setModel} onOpen={refreshStaleModels}
          groups={modelGroups(w).map((g) => ({ label: g.label, count: g.models.length }))}
          groupOf={(m) => modelGroups(w).findIndex((g) => g.models.includes(m))} />
        <Select label={tr('思考等級')} value={level} options={levels} onChange={setEffort} />
        <Switcher label={tr('設定方式')} value={mode} options={['blueprint', 'custom'] as const}
          labelOf={(x) => (x === 'blueprint' ? tr('使用員工藍圖') : tr('自訂'))} onChange={setMode} />
        {mode === 'blueprint' ? <BlueprintSelect label={tr('員工藍圖#kind')} value={bp} onChange={setBp} /> : (
          <>
            <BlueprintSelect label={tr('從員工藍圖匯入')} value={listed(from) ?? ''} none onChange={take} />
            <label className="fx-field fx-field-top">
              <span>{tr('Prompt')}</span>
              <textarea className="fx-control" rows={8} value={prompt} onChange={(e) => setPrompt(e.target.value)}
                placeholder={base?.source.kind === 'git' ? tr('留空則使用 {repo} 的 AGENTS.md', { repo: shortRepo(base.source.repo) }) : tr('可留空')} />
            </label>
          </>
        )}
      </div>
      {mode === 'blueprint' ? picked && (
        <>
          {/* what the blueprint gives, read only, set apart from what is filled in here */}
          <div className="fx-bp-facts"><BlueprintFacts bp={picked} /></div>
        </>
      ) : (
        <>
          <SkillPicker key={from ?? ''} packs={packs} onChange={setPacks} />
          <ToolPicks tools={tools} setTools={setTools} />
        </>
      )}
      <Prereqs list={needs} />
      <button type="submit" className="fx-save" disabled={!name.trim() || (mode === 'blueprint' && !bp) || blocked(needs)}>{r ? tr('儲存') : tr('新增')}</button>
    </form>
  )
}

/** A blueprint's skill packs, each naming where it reads from: those of its own repo name the repo. */
function ownPacks(bp: Blueprint): SkillPack[] {
  const own = bp.source.kind === 'git' ? bp.source : null
  return bp.skills.flatMap((p) => (p.sourceId || p.source ? [p] : own ? [{ ...p, source: own }] : []))
}

/** Let an employee go: their chats end with them; their notes in the company's memory stay. */
function Fire({ id, onDone, ...h }: Head & { id: string; onDone: () => void }) {
  const w = useStore((s) => s.world)
  const act = useStore((s) => s.act)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState('')
  const r = w.replicas[id]
  if (!r) return <Gone {...h} />
  const go = (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setFailed('')
    fireNow(act, id).then(onDone, (err: Error) => { setBusy(false); setFailed(err.message) })
  }
  return (
    <form className="fx-d-form" onSubmit={go} aria-busy={busy}>
      <header className="fx-d-head fx-d-who">
        <PixelFace look={r.look} name={r.name} size={52} />
        <Heading {...h}>{tr('解僱 {name}', { name: r.name })}</Heading>
      </header>
      {failed && <p className="fx-room-warn" role="alert">{failed}</p>}
      <button type="submit" className="fx-save" disabled={busy}>{tr('解僱')}</button>
    </form>
  )
}

/**
 * Delete a blueprint employees are made from. Everyone on it, in every company, moves to the one picked here first;
 * their names, looks, models and memories stay.
 */
function BlueprintDelete({ id, teamId, onDone, ...h }: Head & { id: string; teamId: string; onDone: () => void }) {
  const w = useStore((s) => s.world)
  const act = useStore((s) => s.act)
  const [to, setTo] = useState('')
  const bp = w.blueprints[id]
  if (!bp) return <Gone {...h} />
  const users = blueprintUsers(w, id)
  const go = (e: React.FormEvent) => {
    e.preventDefault()
    if (!to) return
    onDone()
    act((x) => void deleteBlueprint(x, id, to))
  }
  return (
    <form className="fx-d-form" onSubmit={go}>
      <header className="fx-d-head fx-d-who">
        <BlueprintIcon look={bp.look} name={bp.name} size={52} />
        <Heading {...h}>{tr('刪除 {name}', { name: bp.name })}</Heading>
      </header>
      <Section name={tr('使用中的員工')}>
        {users.length === 0 ? <p className="fx-d-muted">{tr('沒有人')}</p> : (
          <ul className="fx-d-people">
            {users.map((r) => (
              <li key={r.id}>
                <PixelFace look={r.look} name={r.name} size={26} /><b>{r.name}</b>
                {r.teamId !== teamId && <span>{w.teams[r.teamId]?.name}</span>}
              </li>
            ))}
          </ul>
        )}
      </Section>
      <div className="fx-fields">
        <BlueprintSelect label={tr('轉移到')} value={to} exclude={id} onChange={setTo} />
      </div>
      <button type="submit" className="fx-save" disabled={!to}>{tr('轉移並刪除')}</button>
    </form>
  )
}

/**
 * Close the company, after saying what goes with it. Its own employees ticked here move to the staffing agency with
 * their own memory; the rest go with it, as do its company memory and chats. Its project folder stays unless the box
 * is ticked. Waited on: the sheet stays open, with what went wrong, until it is done.
 */
function Disband({ teamId, onDone, ...h }: Head & { teamId: string; onDone: () => void }) {
  const w = useStore((s) => s.world)
  const act = useStore((s) => s.act)
  const [removeFiles, setRemoveFiles] = useState(false)
  const [keep, setKeep] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState('')
  const team = w.teams[teamId]
  if (!team) return <Gone {...h} />
  const own = teamReplicas(w, teamId)
  const order = crewOrder(w, own)
  const toggle = (id: string) => setKeep((k) => (k.includes(id) ? k.filter((x) => x !== id) : [...k, id]))
  const go = (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setFailed('')
    // in the order shown, and only those still here
    deleteTeam(act, teamId, order.filter((id) => keep.includes(id)), { removeFiles })
      .then(onDone, (err: Error) => { setBusy(false); setFailed(err.message) })
  }
  return (
    <form className="fx-d-form" onSubmit={go} aria-busy={busy}>
      <header className="fx-d-head">
        <Heading {...h}>{tr('解散 {name}', { name: team.name })}</Heading>
        <p className="fx-d-meta"><span>{tr('{people} 位員工', { people: own.length })}</span></p>
      </header>
      {own.length > 0 && (
        <Section name={tr('移到人力資源署')}>
          <ul className="fx-list fx-d-crew-pick">
            {order.map((id) => (
              <li key={id}>
                <button type="button" role="checkbox" aria-checked={keep.includes(id)} className="fx-row fx-hit" disabled={busy}
                  onClick={() => toggle(id)}>
                  <CrewRow r={w.replicas[id]} on={keep.includes(id)} />
                </button>
              </li>
            ))}
          </ul>
          <p className="fx-d-muted">{tr('勾選的員工帶著個人記憶移到人力資源署，其餘員工隨公司刪除；公司記憶和對話一併刪除。')}</p>
        </Section>
      )}
      {MOCK && (
        <button type="button" role="checkbox" aria-checked={removeFiles} className="fx-row fx-row-plain fx-hit fx-d-toggle" disabled={busy}
          onClick={() => setRemoveFiles(!removeFiles)}>
          <span className="fx-row-main"><b>{tr('同時刪除本地檔案')}</b><span><code>{team.folder}</code></span></span>
          <span className="fx-box" aria-hidden="true">{removeFiles ? '✓' : ''}</span>
        </button>
      )}
      {failed && <p className="fx-room-warn" role="alert">{failed}</p>}
      <button type="submit" className="fx-save fx-danger" disabled={busy}>{busy ? tr('解散中…') : tr('解散公司')}</button>
    </form>
  )
}

/**
 * A text file read from wherever `read` takes it, read again when `at` changes: Markdown rendered, with its HTML and its
 * own pictures (from `imageUrl`), anything else as it is.
 */
function ReadText({ path, read, at, imageUrl }: {
  path: string; read: (signal: AbortSignal) => Promise<string>; at: string; imageUrl: (path: string) => string
}) {
  const [state, setState] = useState<{ text?: string; error?: string }>({})
  useEffect(() => {
    const stop = new AbortController()
    setState({})
    read(stop.signal).then(
      (text) => setState({ text }),
      (e: Error) => { if (e.name !== 'AbortError') setState({ error: e.message }) },
    )
    return () => stop.abort()
  }, [at])
  if (state.error) return <p className="fx-d-text" role="alert">{state.error}</p>
  if (state.text === undefined) return <p className="fx-d-text">{tr('讀取中…')}</p>
  if (/\.mdx?$/i.test(path)) {
    const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
    return <Markdown text={state.text} project={{ dir, imageUrl }} />
  }
  return <CodeFile path={path} text={state.text} />
}

/** A file in the company's folder that a message mentions, as it is on disk now. */
function ProjectFileDetail({ teamId, path, ...h }: Head & { teamId: string; path: string }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [teamId, path])
  const name = path.split('/').pop() ?? path
  return (
    <>
      <header className="fx-d-head">
        <Heading {...h}>{name}</Heading>
        <p className="fx-d-meta"><code>{path}</code></p>
      </header>
      <div className="fx-doc-note">
        {!MOCK && /\.(png|jpe?g|gif|webp)$/i.test(path)
          ? (failed
            ? <p className="fx-d-text" role="alert">{teamId ? tr('{name} 讀不到，請到專案資料夾打開', { name }) : tr('{name} 讀不到，請到 Finder 打開', { name })}</p>
            : <ImagePreview key={`${teamId}:${path}`} src={projectImageUrl(teamId, path)} alt={path} onError={() => setFailed(true)} />)
          : <ReadText path={path} read={(signal) => readProjectFile(teamId, path, signal)} at={`${teamId}:${path}`}
              imageUrl={(p) => projectImageUrl(teamId, p)} />}
      </div>
    </>
  )
}

/**
 * A skill, as a message names it or a source has it: what it is for, where it is, and its instructions. It is read
 * again whenever at, what it is read by, changes.
 */
function SkillDetail({ name, at, read, ...h }: Head & { name: string; at: string; read: (signal: AbortSignal) => Promise<SkillText> }) {
  const [skill, setSkill] = useState<{ found?: SkillText; error?: string }>({})
  useEffect(() => {
    const stop = new AbortController()
    setSkill({})
    read(stop.signal).then(
      (found) => setSkill({ found }),
      (e: Error) => { if (e.name !== 'AbortError') setSkill({ error: e.message }) },
    )
    return () => stop.abort()
  }, [at]) // eslint-disable-line react-hooks/exhaustive-deps
  const found = skill.found
  return (
    <>
      <header className="fx-d-head">
        <Heading {...h}>{name}</Heading>
        {found && <p className="fx-d-meta"><code>{found.path}</code></p>}
        {found?.description && <p className="fx-d-text">{found.description}</p>}
      </header>
      <div className="fx-doc-note">
        {skill.error ? <p className="fx-d-text" role="alert">{skill.error}</p>
          : found ? <Markdown text={found.text.replace(/^---\n[^]*?\n---\n?/, '')} file />
          : <p className="fx-d-text">{tr('讀取中…')}</p>}
      </div>
    </>
  )
}

/** A picture from a chat or one about to be sent, at full width, under what it belongs to. */
function ImageDetail({ item, ...h }: Head & { item: Extract<Item, { kind: 'image' }> }) {
  const chat = useStore((s) => (item.chat ? s.world.chats[item.chat] : undefined))
  const im = item.image
  return (
    <>
      <header className="fx-d-head">
        <Heading {...h}>{im.name}</Heading>
        {chat && <p className="fx-d-meta"><span>{chat.title || chatPreview(chat)}</span></p>}
      </header>
      <ImagePreview key={im.url} src={shownUrl(im.url)} alt={im.name} />
    </>
  )
}

/** The round pencil in a sheet's upper right. */
export function EditTool({ onClick, open, pressed }: { onClick: () => void; open?: boolean; pressed?: boolean }) {
  return (
    <button type="button" className="fx-tool fx-hit" onClick={onClick} aria-expanded={open} aria-pressed={pressed} aria-label={tr('編輯')} title={tr('編輯')}>
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        <path d="M2.5 13.5l.6-3L10.6 3l2.4 2.4-7.5 7.5z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M9 4.6l2.4 2.4" stroke="currentColor" strokeWidth="1.5" />
      </svg>
    </button>
  )
}

/** Takes a blueprint or flow out of every list to pick from, or puts it back; what already uses it keeps it. */
export function HideTool({ hidden, onChange, className = '' }: { hidden: boolean; onChange: (hidden: boolean) => void; className?: string }) {
  const label = hidden ? tr('取消隱藏') : tr('隱藏')
  return (
    <button type="button" className={`fx-tool fx-hit fx-hide-tool ${className}`.trim()} onClick={() => onChange(!hidden)} aria-pressed={hidden} aria-label={tr('隱藏')} title={label}>
      {/* the eye as it is now: open while shown, struck through while hidden */}
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        <path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8s-2.4 4.5-6.5 4.5S1.5 8 1.5 8z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
        <circle cx="8" cy="8" r="2" fill="none" stroke="currentColor" strokeWidth="1.5" />
        {hidden && <path d="M2.5 13.5l11-11" stroke="currentColor" strokeWidth="1.5" />}
      </svg>
    </button>
  )
}

/** A speech bubble: a chat. */
function ChatIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d="M2.5 3.5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1H7l-3 2.5V11h-.5a1 1 0 0 1-1-1z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  )
}

export function CopyIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <rect x="5.5" y="5.5" width="8" height="8" rx="1" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10.5 3.2V2.5h-8v8h.7" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  )
}

export function BinIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d="M2.5 4.5h11M6 4.5V3h4v1.5M4 4.5l.8 9h6.4l.8-9" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  )
}

function PinIcon({ filled }: { filled: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d="M6 2.5h4v4l2.5 3h-9L6 6.5z" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M5 2.5h6M8 9.5V14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

/** Pins a chat to the top of its list, or unpins it; a filled pin is a pinned chat. */
export function PinTool({ chat, className = 'fx-tool fx-hit' }: { chat: Chat; className?: string }) {
  const act = useStore((s) => s.act)
  const pinned = chat.pinnedAt !== undefined
  const label = pinned ? tr('取消釘選') : tr('釘選')
  return (
    <button type="button" className={className} aria-label={label} title={label} onClick={() => act((x) => pinChat(x, chat.id, !pinned))}>
      <PinIcon filled={pinned} />
    </button>
  )
}

/**
 * A bin that asks first: the first press turns it into 確定刪除, the second deletes; looking away cancels. An
 * `onConfirm` that hands back a promise is waited on: until it settles the bin says 刪除中… and takes no more presses,
 * then it is a bin again, so one that failed (and whose thing is still there) can be tried again.
 *
 * One that cannot delete now stays focusable rather than disabled, so the keyboard and a touch reach it too: it says
 * `why` under itself while pointed at or pressed, and a screen reader hears it with the button.
 */
export function DeleteTool({ what, onConfirm, disabled, why, className = '' }: {
  what: string
  onConfirm: () => Promise<unknown> | void
  disabled?: boolean
  why?: string
  /** Added to the button's own, for a bin in a smaller place (a row of the file tree). */
  className?: string
}) {
  const cls = (x: string) => (className ? `${x} ${className}` : x)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [telling, setTelling] = useState(false)
  const whyId = useId()
  if (disabled) {
    return (
      <span className="fx-tool-why-at">
        <button type="button" className={cls('fx-tool fx-tool-off')} aria-disabled="true" aria-label={tr('刪除')}
          aria-describedby={why ? whyId : undefined} onClick={() => setTelling((x) => !x)} onBlur={() => setTelling(false)}>
          <BinIcon />
        </button>
        {why && <span id={whyId} className={telling ? 'fx-tool-why fx-tool-why-on' : 'fx-tool-why'}>{why}</span>}
      </span>
    )
  }
  const press = () => {
    if (busy) return
    if (!asking) return setAsking(true)
    const p = onConfirm()
    if (!(p instanceof Promise)) return
    setBusy(true)
    void p.finally(() => { setBusy(false); setAsking(false) })
  }
  if (busy) {
    // stays a focusable button rather than disabled, so the focus is not lost while it waits
    return <button type="button" className={cls('fx-tool fx-tool-ask')} aria-disabled="true" aria-busy="true">{tr('刪除中…')}</button>
  }
  return (
    <button type="button" className={cls(asking ? 'fx-tool fx-tool-ask fx-hit' : 'fx-tool fx-hit')}
      onClick={press} onBlur={() => setAsking(false)}
      aria-label={asking ? tr('確定刪除這個{what}', { what }) : tr('刪除')} title={asking ? undefined : tr('刪除')}>
      {asking ? tr('確定刪除') : (
        <BinIcon />
      )}
    </button>
  )
}

