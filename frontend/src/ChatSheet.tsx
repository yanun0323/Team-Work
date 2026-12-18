// A chat with an employee, on a detail sheet: who it is with on top, the notes in the middle, the message box below.
// Until the first message it is only a choice of one employee, on their own model; others are invited after that.
// With more than one it is a meeting: "@" picks who replies, or asks someone in, and each reply is headed by who wrote it.
// With no company it is the airport's: always the airport staff, and the model and level can change between replies.

import { shownUrl } from './core/island'
import { colon, listOf, tr } from './core/i18n'
import { Markdown } from './Markdown'
import { useChatHistory } from './chatHistory'
import { type ReactNode, useContext, useEffect, useRef, useState } from 'react'
import { blocked } from './prereqs'
import { Prereqs, usePrereqs } from './PrereqStamps'
import { CrewPicks, CrewRow, CrewSelect } from './Pickers'
import { blueprintLabel, chatMindOf, chatOrder, chatPeople, chatPreview, chatWindow, DEFAULT_EFFORT, effortsOf, lastAirportMind, lastChatReplica, chatModels, modelGroups, modelsOf, namedNotes, noteColors, personMindOf } from './crew'
import { ChatFaces } from './ChatFaces'
import { ALL, answerMentions, mentionedPeople, sendTo, withAll, type Person } from './mentions'
import { Gone, Heading, DeleteTool, PinTool, type Head } from './DrawerDetail'
import { composing } from './ime'
import { crewOf, fmtClock, fmtTokens, useAtBottom, useNearEdge, useStickToBottom } from './core/model'
import type { Attachment, Chat, ChatHandoff, ChatMessage, Look, Made, QueuedMessage, Replica } from './core/domain/types'
import { attempt, deleteChat, handOffChat, hasUncommitted, openFolder, readChat, refreshStaleModels, renameChat, resolveChatChange, retryChat, rewindChat, sayInChat, setChatChair, setChatMind, skipChatQuestion, startAirportChat, startChat, steerChat, stopChat, unqueueChat } from './core/ops'
import { AIRPORT_STAFF_LOOK, canHandOff, MAX_CHAT_PEOPLE } from './core/domain/sim'
import { FloatMenu, HandOffIcon, HandOffMenu, type MenuItem } from './HandOffMenu'
import { useLiveOutput, useLiveText } from './core/live'
import { useStore } from './core/store'
import { PixelFace } from './core/voxel/PixelFace'
import { MentionBox } from './MentionBox'
import { SaidContext, type SaidActions } from './Said'
import { changeAsk, ChangeLines } from './ChangeCard'
import { attachable, FileAttachment, isImage, MAX_ATTACHMENTS, readAttachments, splitAttachments } from './attachments'
import { draftKey, useChatDraft } from './chatDraft'
import { watchChat } from './sound'
import { MadeCard } from './MadeCard'
import { CopyButton } from './CopyButton'

/** The chat's name, written in place: saved on leaving the field or Enter, put back on Escape; empty shows the first message again. */
/** 送給, then the face and name of each one a message is for. */
export function SentTo({ people, className, live }: { people: { id: string; name: string; look: Look }[]; className?: string; live?: boolean }) {
  // each one still in the company opens their sheet, as a mention of them does
  const said = useContext(SaidContext)
  return (
    <p className={['fx-room-to', className].filter(Boolean).join(' ')} aria-live={live ? 'polite' : undefined}>
      {tr('送給')}
      {people.map((r, i) => {
        const who = <><span aria-hidden="true"><PixelFace look={r.look} name={r.name} size={18} /></span>{r.name}</>
        const open = said.person && (said.canPerson?.(r.id) ?? true) ? said.person : undefined
        return (
          <span key={r.id} className="fx-room-to-each">
            {i > 0 && listOf(['', ''])}
            {open
              ? <button type="button" className="fx-room-to-one fx-hit" onClick={() => open(r.id)}>{who}</button>
              : <span className="fx-room-to-one">{who}</span>}
          </span>
        )
      })}
    </p>
  )
}

/** Whom an employee's message shows as a mention: only the colleague it passes the floor to, as a name said in passing calls nobody. */
export const passedTo = (m: ChatMessage, people: Person[]) => people.filter((x) => m.mentions?.includes(x.id))

/** How much the chat's next call sends, of the least anyone in it can read. */
/** The tool line the backend adds where it summed up the earlier conversation. */
export const COMPACT_MARK = 'auto_compact'

/** Where the earlier conversation was summed up, drawn like the line where a chat was handed on. */
export function CompactLine({ index }: { index?: number }) {
  return <li className="fx-room-handoff" data-message-index={index}>{tr('已整理較早的對話')}</li>
}

/** What the one replying has written so far, or dots before any; while the earlier chat is summed up, that instead. */
export function WritingBubble({ compacting, live }: { compacting?: boolean; live?: ReactNode }) {
  if (compacting) return <p className="fx-chat-bubble">{tr('正在整理較早的對話…')}</p>
  // read out when it is done, not piece by piece
  if (live) return <div className="fx-chat-bubble" aria-hidden="true">{live}</div>
  return <p className="fx-chat-bubble"><span className="fx-chat-dots" aria-hidden="true"><span /><span /><span /></span></p>
}

/** A tool call in the log. A picture image_gen saved shows on its own, without the path it was saved to. */
export function ToolLine({ text, images, index }: { text: string; images?: ReactNode[]; index?: number }) {
  return (
    <li className="fx-room-tool" data-message-index={index}>
      {images?.length ? <div className="fx-chat-images fx-room-tool-images">{images}</div> : <code>{text}</code>}
    </li>
  )
}

/** A question's options under who asked. The heading folds them away to read the log above;
    the message box below still answers by typing while they are folded. Skip sets the question aside unanswered. */
export function AskBox({ to, options, folded, onFold, onPick, onSkip }: {
  to?: { name: string; look: Look }
  options: string[]
  folded: boolean
  onFold: () => void
  onPick: (option: string) => void
  onSkip: () => void
}) {
  return (
    <div className="fx-room-answer" role="group" aria-label={tr('選項')}>
      <div className="fx-room-ask-head">
      <button type="button" className="fx-room-to fx-room-fold" aria-expanded={!folded} onClick={onFold}>
        {to
          ? <>{tr('直接回答')}<span className="fx-room-to-one"><span aria-hidden="true"><PixelFace look={to.look} name={to.name} size={18} /></span>{to.name}</span></>
          : tr('選項')}
        <svg className="fx-room-fold-mark" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <path d="M4 6.5L8 10l4-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <button type="button" className="fx-room-skip" onClick={onSkip}>{tr('略過#ask')}</button>
      </div>
      {!folded && (
        <div className="fx-d-choices">
          {options.map((o) => <button key={o} type="button" className="fx-choice" onClick={() => onPick(o)}>{o}</button>)}
        </div>
      )}
    </div>
  )
}

export function ContextUse({ chat }: { chat: Chat }) {
  const window = useStore((s) => chatWindow(s.world, chat))
  const used = (chat.context ?? 0).toLocaleString('en-US')
  return <p className="fx-room-context">{used} / {window.toLocaleString('en-US')}</p>
}

/** The chat's id, copied on a click, saying so for a moment after. */
/** Whose a note is: read out only, or shown on it when others in the chat share its colour. */
export function NoteName({ name, shown }: { name: string; shown: boolean }) {
  return shown
    ? <span className="fx-chat-name">{name}<span className="fx-sr">{colon()}</span></span>
    : <span className="fx-sr">{name}{colon()}</span>
}

export function ChatId({ id }: { id: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    <button type="button" className="fx-room-id fx-hit" title={tr('複製對話 ID')} aria-label={copied ? tr('已複製') : tr('複製對話 ID')}
      onClick={() => navigator.clipboard.writeText(id).then(() => setCopied(true), () => {})}>
      {copied ? tr('已複製') : id}
    </button>
  )
}

/** Under the box: the chat's id on the left, its context use on the right. */
export function ChatFoot({ chat }: { chat: Chat }) {
  return (
    <div className="fx-room-foot fx-room-say-wide">
      <ChatId id={chat.id} />
      <ContextUse chat={chat} />
    </div>
  )
}

function ChatTitle({ chat }: { chat: Chat }) {
  const act = useStore((s) => s.act)
  const saved = chat.title ?? ''
  const [draft, setDraft] = useState(saved)
  useEffect(() => setDraft(saved), [saved])
  const save = () => {
    const next = draft.trim().split(/\s+/).filter(Boolean).join(' ')
    setDraft(next)
    if (next !== saved) act((x) => renameChat(x, chat.id, next))
  }
  return (
    <input className="fx-control fx-room-title" aria-label={tr('對話名稱')} value={draft} placeholder={chatPreview(chat)} maxLength={80}
      spellCheck={false} autoComplete="off" onChange={(e) => setDraft(e.target.value)} onBlur={save}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !composing(e.nativeEvent)) e.currentTarget.blur()
        if (e.key === 'Escape') { setDraft(saved); e.currentTarget.blur() }
      }} />
  )
}

/** A line where a chat was handed to the next: from the chat it was copied from, which it opens unless deleted; one kept before that was recorded says who had it. */
export type AlbumPicture = { key: string; image: Attachment }

/** Every picture in a chat's messages, in order, keyed as the chat opens them; `start` is the first message's index. */
export function chatAlbum(chatId: string, messages: { images?: Attachment[] }[], start: number): AlbumPicture[] {
  return messages.flatMap((m, i) => (m.images ?? []).map((image, j) => ({ key: `chat:${chatId}:${start + i}:${j}`, image })))
}

/** The picture before (-1) or after (1) the open one; none at either end, or when the open one is not in the album. */
export function nextInAlbum(album: AlbumPicture[], open: string, step: -1 | 1): AlbumPicture | undefined {
  const at = album.findIndex((x) => x.key === open)
  return at < 0 ? undefined : album[at + step]
}

/** A chevron after what a button in the box's bar holds, for the menu it opens. */
const MENU_MARK = (
  <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="m4.5 6.5 3.5 3.5 3.5-3.5" />
  </svg>
)

/**
 * What an airport chat runs on, in the bar of its box: the model under the provider it comes from, then its thinking
 * level. Neither changes while a reply is being written. A model no provider offers any more stays as the value it holds.
 */
export function MindPicks({ model, effort, levels, disabled, onChange }: {
  model: string
  effort: string
  levels: string[]
  disabled: boolean
  onChange: (model: string, effort: string) => void
}) {
  const w = useStore((s) => s.world)
  const groups = modelGroups(w)
  const row = (x: string) => <span className="fx-slip-title">{x}</span>
  const models: MenuItem[] = groups.flatMap((g) => g.models.map((m) => ({ id: m, text: `${m} ${g.label}`, row: row(m), group: g.label, current: m === model })))
  if (model && !models.some((x) => x.id === model)) models.push({ id: model, text: model, row: row(model), current: true })
  return (
    <>
      <FloatMenu items={models} label={`${tr('模型')}${colon()}${model}`} buttonClass="fx-room-mind fx-hit" rowClass="fx-slip-row fx-slip-plain"
        disabled={disabled || !models.length} onOpen={refreshStaleModels} onPick={(m) => onChange(m, effort)}
        content={<><span className="fx-room-mind-text">{model || tr('模型')}</span>{MENU_MARK}</>} />
      <FloatMenu items={levels.map((l) => ({ id: l, text: l, row: row(l), current: l === effort }))} label={`${tr('思考等級')}${colon()}${effort}`}
        buttonClass="fx-room-mind fx-hit" rowClass="fx-slip-row fx-slip-plain" disabled={disabled || levels.length < 2}
        onPick={(e) => onChange(model, e)} content={<><span className="fx-room-mind-text">{effort}</span>{MENU_MARK}</>} />
    </>
  )
}

/** Who chairs a meeting, in the bar of its box, stamped as such: it floats everyone in the meeting, to pick another to chair. */
function ChairPick({ chat, people, disabled }: { chat: Chat; people: Replica[]; disabled: boolean }) {
  const w = useStore((s) => s.world)
  const act = useStore((s) => s.act)
  const chair = people[0]
  const items: MenuItem[] = people.map((r) => ({ id: r.id, text: `${r.name} ${blueprintLabel(w, r)}`, row: <CrewRow r={r} chair={r.id === chair.id} />, current: r.id === chair.id }))
  return (
    <FloatMenu items={items} label={`${tr('更換主持人')}${colon()}${chair.name}`} buttonClass="fx-room-mind fx-hit" disabled={disabled || people.length < 2}
      onPick={(to) => to !== chair.id && act((y) => setChatChair(y, chat.id, to))}
      content={<><PixelFace look={chair.look} name={chair.name} size={16} /><span className="fx-room-mind-text">{chair.name}</span><span className="fx-pill fx-chair">{tr('主持人')}</span>{MENU_MARK}</>} />
  )
}

/** A place's chats by name, latest first as in its list, floated from a clock; the one on screen is marked. */
export function ChatHistoryMenu({ teamId, current, onPick }: { teamId: string; current?: string; onPick: (id: string) => void }) {
  const chats = useStore((s) => s.world.chats)
  const items = Object.values(chats).filter((c) => c.teamId === teamId).sort(chatOrder).map((c) => {
    const name = c.title || chatPreview(c)
    return { id: c.id, text: name, row: <span className="fx-slip-title">{name}</span>, current: c.id === current }
  })
  return (
    <FloatMenu items={items} label={tr('對話紀錄')} buttonClass="fx-tool fx-hit" rowClass="fx-slip-row fx-slip-plain" end
      disabled={!items.length} onPick={(id) => id !== current && onPick(id)}
      content={(
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2.6 8.6A5.5 5.5 0 1 0 4.2 4.1L2.5 5.8" />
          <path d="M2.5 2.8v3h3" />
          <path d="M8 5.2V8l2 1.4" />
        </svg>
      )} />
  )
}

export function HandoffLine({ handoff: h, to, gone, open, onOpen }: { handoff: ChatHandoff; to: string; gone: boolean; open: boolean; onOpen: (id: string) => void }) {
  if (!h.chatId) return <li className="fx-room-handoff">{tr('{from} 交給 {to}', { from: h.name, to })}</li>
  const text = tr('從 {chat} 交給 {to}', { chat: h.chatId, to })
  return (
    <li className="fx-room-handoff">
      {gone ? text : <button type="button" className="fx-hit" aria-expanded={open} onClick={() => onOpen(h.chatId!)}>{text}</button>}
    </li>
  )
}

export function ChatSheet({ id: given, pick, teamId, crewOpen, onCrew, onFile, onSkill, image, onImage, onHandOff, chat: chatOpen, onOpenChat, made: madeOpen, onOpenMade, onProvider, onGoneChat, onBack, onPickChat, onNewChat, onStarted, inactive, ...h }: Head & {
  /** A sheet covered by another or on its way out cannot acknowledge a reply. */
  inactive?: boolean
  /** The chat to open; none starts a new one. */
  id?: string
  /** Who a new one starts with, picked in its bar, when they can work here; else whoever the last chat here was with. */
  pick?: string
  teamId: string
  /** Whether the sheet above is the employee's, opened from their name in the box's bar. */
  crewOpen: boolean
  onCrew: (id: string) => void
  /** Open a file in the company's folder, or a skill of someone in the chat, that a message mentions. */
  onFile: (path: string) => void
  onSkill: (chat: string, name: string) => void
  /** The picture open on the sheet above, by its key, and how to open one. */
  image: string | null
  onImage: (key: string, image: Attachment, chat?: string) => void
  /** Opens the copy just made of this chat: in a company, on a sheet over this one, which stays; at the airport desk, in its place. */
  onHandOff: (id: string) => void
  /** The chat this one was handed off from that is open on the sheet above, and how to open one. */
  chat: string | null
  onOpenChat: (id: string) => void
  /** The blueprint or provider an employee created in this chat that is open on the sheet above, and how to open one. */
  made: Made | null
  onOpenMade: (made: Made) => void
  /** Opens a provider to sign in to it again. */
  onProvider: (id: string) => void
  onGoneChat: () => void
  /** Where the chat is open in place of the list it was picked from (AirportDesk.tsx): the way back to the list, before its name. */
  onBack?: () => void
  /** With it, a clock among the tools floats the place's chats by name, to go to one in place of this. */
  onPickChat?: (id: string) => void
  /** With it, a plus before the clock starts a new chat in place of this one. */
  onNewChat?: () => void
  /** A new chat begun here, once it is made: it stays on screen in place of the empty one. */
  onStarted?: (id: string) => void
}) {
  const w = useStore((s) => s.world)
  const act = useStore((s) => s.act)
  const [started, setStarted] = useState<Chat | null>(null)
  const id = given ?? started?.id
  // the answer to starting it can arrive ahead of the change to the world
  const pages = useChatHistory(id ? w.chats[id] ?? started ?? undefined : undefined)
  const chat = pages.chat
  const airport = !teamId
  const crew = crewOf(w, teamId)
  // what a new airport chat will run on; one under way keeps its own
  const [pickedModel, setPickedModel] = useState(() => [lastAirportMind(w)?.model, ...modelsOf(w)].find((m) => m && modelsOf(w).includes(m)) ?? '')
  const [pickedEffort, setPickedEffort] = useState(() => lastAirportMind(w)?.effort ?? DEFAULT_EFFORT)
  // who a new chat is with: one, or with 多人對話 on, several, the first chairing
  const [picks, setPicks] = useState(() => [crew.find((r) => r.id === pick)?.id ?? lastChatReplica(w, teamId) ?? crew[0]?.id].filter((x): x is string => !!x))
  const [several, setSeveral] = useState(false)
  const composer = useChatDraft(draftKey(id, teamId))
  const { text, setText, images, setImages, busy } = composer
  // a new company chat with "@" in it is with those it mentions, the first chairing, in place of the picks in the bar
  const tagged = chat || airport ? [] : mentionedPeople(text, crew.map((r) => ({ id: r.id, name: r.name }))).slice(0, MAX_CHAT_PEOPLE)
  const chosen = tagged.length ? tagged : picks
  const replicaId = chosen[0] ?? ''
  // what a new chat needs may go while this is open; one under way says so when it fails
  const needs = usePrereqs(teamId, airport ? 'airportChats' : 'chats').filter((x) => !chat && x.blocks)
  const replica = w.replicas[chat?.replicaId ?? replicaId]
  const [confirmEdit, setConfirmEdit] = useState<ChatMessage | null>(null)
  const [readFailed, setReadFailed] = useState(false)
  const [refused, setRefused] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const [handingOff, setHandingOff] = useState(false)
  const [uncommitted, setUncommitted] = useState(false)
  // the question whose options are folded away; a new one, or another chat, opens again
  const [foldedAsk, setFoldedAsk] = useState('')
  const writing = chat?.replyAt !== undefined
  const live = useLiveText(chat?.id)
  const output = useLiveOutput(chat?.id)
  const [log, pin] = useStickToBottom<HTMLOListElement>(`${chat?.messages.length}:${writing}:${live.length}:${output}`)
  const atBottom = useAtBottom(log)
  // a long queue scrolls in its own box; what was just queued, at its end, comes into view
  const queueList = useRef<HTMLOListElement>(null)
  const queued = chat?.queue?.length ?? 0
  useEffect(() => {
    const q = queueList.current
    if (q) q.scrollTop = q.scrollHeight
  }, [queued])
  // Keep the first visible index fixed as replies arrive; expanding history never hides it again.
  const length = chat?.messages.length ?? 0
  const [history, setHistory] = useState({ id, length, first: Math.max(0, length - 100) })
  const first = chat?.history ? 0 : history.id !== id ? Math.max(0, length - 100)
    : length < history.length ? Math.min(history.first, Math.max(0, length - 100)) : history.first
  if (history.id !== id || history.length !== length) setHistory({ id, length, first })
  // the messages coming in above stay out of sight: useStickToBottom holds the rows on screen in place
  const earlier = async () => {
    if (chat?.history) await pages.more()
    else setHistory({ id, length, first: Math.max(0, first - 100) })
  }
  // scrolled near the top, the 100 before come in; not while a page is read, nor after one failed, which has its own retry
  const hasEarlier = first > 0 || (!!chat?.history && pages.ready && pages.start > 0)
  const earlierEdge = useNearEdge(() => void earlier(), hasEarlier && !pages.busy && !pages.error, `${id}:${first}:${pages.start}`)
  // What was just written stays as it was until it is read back as a message, so the list never gets shorter under
  // the reader and the words never blink out: the turn ends, and its live words go, before the page with them is in.
  const shown = (chat?.history ? pages.start : 0) + length
  const told = chat?.history?.count ?? length
  const written = useRef({ id, text: '', by: undefined as string | undefined, told: 0 })
  if (written.current.id !== id || (!live && shown >= told)) written.current = { id, text: '', by: undefined, told }
  else if (live) written.current = { id, text: live, by: chat?.speaker, told }
  const ending = !live && written.current.text && told > written.current.told ? written.current : null
  const readId = chat?.unread && pages.ready && length && atBottom && !inactive ? chat.id : undefined
  const readVersion = chat?.history?.version
  const openId = chat?.id
  useEffect(() => (openId ? watchChat(openId) : undefined), [openId])
  // a fresh sheet: straight to the box, to write (the sheet leaves the title alone then)
  useEffect(() => box.current?.focus({ preventScroll: true }), [])
  useEffect(() => {
    if (!readId) return
    const acknowledge = () => {
      const el = log.current
      if (document.hidden || !document.hasFocus() || !el?.clientHeight || el.scrollHeight - el.scrollTop - el.clientHeight >= 24) return
      act((x) => {
        if (x.chats[readId]?.unread && x.chats[readId].history?.version === readVersion) readChat(x, readId)
      })
    }
    acknowledge()
    window.addEventListener('focus', acknowledge)
    document.addEventListener('visibilitychange', acknowledge)
    return () => {
      window.removeEventListener('focus', acknowledge)
      document.removeEventListener('visibilitychange', acknowledge)
    }
  }, [act, readId, readVersion, length, log])

  useEffect(() => {
    if (given || airport) return
    let live = true
    void attempt(() => hasUncommitted(teamId)).then((dirty) => { if (live) setUncommitted(!!dirty) })
    return () => { live = false }
  }, [given, airport, teamId])

  // with one of its pictures open, ← and → open the one before or after, among those read so far
  const albumOf = useRef<AlbumPicture[]>([])
  albumOf.current = chat ? chatAlbum(chat.id, chat.messages, chat.history ? pages.start : 0) : []
  const albumChat = chat?.id
  useEffect(() => {
    if (!image?.startsWith('chat:') || !albumChat) return
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return
      if ((e.target as Element | null)?.closest?.('input, textarea, select, [contenteditable="true"], .fx-terminal')) return
      const next = nextInAlbum(albumOf.current, image, e.key === 'ArrowLeft' ? -1 : 1)
      if (!next) return
      e.preventDefault()
      onImage(next.key, next.image, albumChat)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [image, albumChat, onImage])
  if (given && !chat) return <Gone {...h} />
  const left = !!chat && !airport && !replica
  const name = airport ? tr('機場服務人員') : replica?.name ?? chat?.name ?? ''
  const look = airport ? AIRPORT_STAFF_LOOK : replica?.look ?? chat?.look
  const people = airport ? [] : chat ? chatPeople(w, chat) : chosen.flatMap((x) => (w.replicas[x] ? [{ id: x, name: w.replicas[x].name, look: w.replicas[x].look }] : []))
  const meeting = people.length > 1
  // in a meeting, an answer to a question goes to the one who asked unless the user mentions someone
  const asker = meeting && chat?.question ? chat.speaker : undefined
  const nameOf = (id?: string) => people.find((x) => x.id === (id || chat?.replicaId))?.name ?? name
  // who the question waiting on the user is from, to answer them by typing
  const askerFace = chat?.question ? people.find((x) => x.id === (chat.speaker || chat.replicaId)) ?? (look ? { name, look } : undefined) : undefined
  // which question that is: the chat, and how far it had come when it was asked
  const askKey = chat?.question ? `${chat.id}:${chat.messages.length}` : ''
  const speaking = nameOf(chat?.speaker)
  // "@" offers those in the chat first, then the company, who join when mentioned, while there is room
  const full = people.length >= MAX_CHAT_PEOPLE
  const inChat = (id: string) => people.some((x) => x.id === id)
  const candidates = airport ? [] : [...meeting ? [ALL] : [], ...crew.filter((r) => inChat(r.id)), ...crew.filter((r) => !inChat(r.id))]
  const mentionable = full ? candidates.filter((r) => r.id === ALL.id || inChat(r.id)) : candidates
  const present = people.filter((x) => w.replicas[x.id])
  const mentionRow = (id: string) => id === ALL.id ? (
    <>
      <ChatFaces people={present} size={26} />
      <span className="fx-row-main">
        <b className="fx-crew-head"><span className="fx-crew-name">{ALL.name}</span></b>
        <span>{listOf(present.map((x) => x.name))}</span>
      </span>
    </>
  ) : w.replicas[id] && (
    <CrewRow r={w.replicas[id]} on={inChat(id)} chair={meeting && id === people[0]?.id} mind={chat && inChat(id) ? personMindOf(w, chat, id) : undefined} />
  )
  // who "@" names in the user's notes, and whom a pass calls: anyone in the chat, with those who have left, and the company
  const named = [...meeting ? [ALL] : [], ...[...people, ...crew.filter((r) => !inChat(r.id))].map((x) => ({ id: x.id, name: x.name }))]
  const chair = people[0]?.id ?? replicaId
  // Even when the menu is full, pasted or typed invitations must not be silently dropped.
  const mentions = answerMentions(withAll(mentionedPeople(text.trim(), candidates), people.slice(1).map((x) => x.id), chair), asker)
  const tooMany = people.length + mentions.filter((x) => !inChat(x)).length > MAX_CHAT_PEOPLE
  // who the message goes to as it is typed: those it mentions, or else the chair
  // who a sent message was for: those it mentions, or else who took it up, the chair of the time
  const sentTo = (i: number) => {
    const m = chat!.messages[i].mentions ?? []
    const took = chat!.messages.slice(i + 1).find((x) => x.from !== 'tool')
    const ids = m.length ? m : [took?.from === 'agent' && took.by ? took.by : chat!.replicaId]
    return ids.flatMap((id) => people.filter((x) => x.id === id))
  }
  const sendingTo = airport ? [] : sendTo(mentions, people.map((x) => x.id), chair).flatMap((id) => (w.replicas[id] ? [w.replicas[id]] : []))
  const guests = chat ? people.slice(1).flatMap((x) => (w.replicas[x.id] ? [w.replicas[x.id]] : [])) : []
  // each employee writes on their provider's colour; the airport staff on the plain note
  const colors = chat && !airport ? noteColors(w, chatModels(w, chat)) : {}
  // when colours come round again in a group, its notes say whose they are
  const shownNames = chat && !airport ? namedNotes(w, chatModels(w, chat)) : new Set<string>()
  // Copied replies belong to the people in the source chat, not the new roster.
  const noteName = (i: number, by?: string) => {
    const from = !airport && chat?.handoffs?.find((h) => i < h.before)
    if (!from) return <NoteName name={nameOf(by)} shown={shownNames.has(by || chat?.replicaId || '')} />
    const id = by || from.replicaId
    const source = from.chatId && w.chats[from.chatId]
    const author = w.replicas[id]?.name ?? (id === from.replicaId ? from.name : undefined)
      ?? (source && source.guests?.find((g) => g.replicaId === id)?.name)
      ?? chat?.joins?.find((j) => j.replicaId === id)?.name ?? id
    return <NoteName name={author} shown />
  }
  const noteOf = (id?: string) => {
    const color = colors[id || chat?.replicaId || '']
    return color ? { ['--note' as string]: color } : undefined
  }
  const mindModel = chat?.model ?? pickedModel
  const levels = effortsOf(w, mindModel)
  const wantedEffort = chat ? chat.effort ?? DEFAULT_EFFORT : pickedEffort
  const mindEffort = levels.includes(wantedEffort) ? wantedEffort : DEFAULT_EFFORT
  const drafted = !!text.trim() || images.length > 0
  // said while a reply is being written, it waits in the queue
  const ready = drafted && !busy && !tooMany && !left && !!(chat || (airport ? pickedModel : replica)) && !blocked(needs)
  const changeMind = (model: string, effort: string) => {
    const level = effortsOf(w, model).includes(effort) ? effort : DEFAULT_EFFORT
    if (chat) act((x) => setChatMind(x, chat.id, model, level))
    else {
      setPickedModel(model)
      setPickedEffort(level)
    }
  }

  const send = async () => {
    if (!ready) return
    const words = text.trim()
    const attachments = splitAttachments(images)
    pin()
    const made = await composer.send(() => {
      if (chat) return sayInChat(act, chat.id, words, attachments.images, attachments.files, mentions)
      if (airport) return startAirportChat(act, { model: pickedModel, effort: mindEffort, text: words, ...attachments })
      return startChat(act, { teamId, replicaId, ...(chosen.length > 1 ? { guests: chosen.slice(1) } : {}), ...(mentions.length ? { mentions } : {}), text: words, ...attachments })
    })
    if (made && box.current) {
      setStarted(made)
      onStarted?.(made.id)
    }
  }
  const attach = (files: File[]) => composer.attach(async () => {
    const { fit, refused } = attachable(files, MAX_ATTACHMENTS - images.length)
    setRefused(refused)
    setReadFailed(false)
    try {
      const { added, refused: tooLarge } = await readAttachments(fit)
      if (tooLarge) setRefused(true)
      setImages((now) => [...now, ...added].slice(0, MAX_ATTACHMENTS))
    } catch { setReadFailed(true) }
  })

  // back to the box, after whatever is being written there, and out of the queue
  const unqueue = async (q: QueuedMessage) => {
    if (!chat) return
    const merged = [...images, ...(q.images ?? []), ...(q.files ?? [])]
    if (merged.length > MAX_ATTACHMENTS) return setRefused(true)
    const next = { text: [text, q.text].filter(Boolean).join('\n'), images: merged }
    if (await composer.take(next, () => unqueueChat(act, chat.id, q.id))) {
      setRefused(false)
      box.current?.focus()
    }
  }

  const edit = async (index: number) => {
    if (!chat) return
    const m = chat.messages[index]
    if ((text || images.length) && confirmEdit !== m) return setConfirmEdit(m)
    setConfirmEdit(null)
    const next = { text: m.text, images: [...(m.images ?? []), ...(m.files ?? [])] }
    const at = index + (chat.history ? pages.start : 0)
    if (await composer.take(next, () => rewindChat(act, chat.id, at, chat.history?.version))) {
      setRefused(false)
      box.current?.focus()
    }
  }
  const handOff = async (index: number, to: string) => {
    if (!chat) return
    setHandingOff(true)
    const made = await handOffChat(act, chat.id, index + (chat.history ? pages.start : 0), to, chat.history?.version)
    setHandingOff(false)
    if (made) onHandOff(made.id)
  }
  // a picture in message i, opened at full size on a sheet of its own
  const imageButton = (i: number, j: number, im: Attachment) => {
    const key = `chat:${chat?.id}:${i + (chat?.history ? pages.start : 0)}:${j}`
    return (
      <button key={j} type="button" className="fx-chat-image fx-hit" aria-expanded={image === key} onClick={() => chat && onImage(key, im, chat.id)}>
        <img src={shownUrl(im.url)} alt={im.name} />
      </button>
    )
  }
  // the airport staff are the only ones an airport chat can go to; a company's, its employee first, then the rest
  const takers = chat && !airport ? [...(replica ? [replica] : []), ...crew.filter((r) => r.id !== chat.replicaId)] : []
  const handOffButton = (i: number, end?: boolean) => {
    if (!chat || !canHandOff(chat.messages, i, writing)) return null
    if (airport) {
      return (
        <button type="button" className="fx-chat-edit fx-hit" aria-label={tr('從這則訊息複製出新對話')} title={tr('從這則訊息複製出新對話')} disabled={handingOff || !pages.ready} onClick={() => void handOff(i, '')}>
          <HandOffIcon />
        </button>
      )
    }
    return takers.length > 0 && <HandOffMenu crew={takers} chairId={meeting ? chat.replicaId : undefined} end={end} disabled={handingOff || !pages.ready} onPick={(to) => void handOff(i, to)} />
  }
  // what can be done about the failed reply that ends the chat: sign in again first when that is why, then reply again
  const failedActions = (i: number) => {
    const m = chat?.messages[i]
    if (!chat || !m?.failed || i !== chat.messages.length - 1 || writing || left) return null
    const auth = m.signedOut ? w.providers[m.signedOut]?.auth : undefined
    if (auth?.kind === 'subscription' && !auth.signedIn) {
      return <button type="button" className="fx-chat-act fx-hit" onClick={() => onProvider(m.signedOut!)}>{tr('重新登入')}</button>
    }
    return <button type="button" className="fx-chat-act fx-hit" onClick={() => act((x) => retryChat(x, chat.id))}>{tr('重新回覆')}</button>
  }
  // a line where the chat was handed to the next
  const handoffLines = (i: number) => (chat?.handoffs ?? []).flatMap((h, k, all) => {
    if (h.before !== i && !(i === chat?.messages.length && h.before > i)) return []
    return [<HandoffLine key={`handoff-${k}`} handoff={h} to={h.to ?? all[k + 1]?.name ?? chat?.name ?? ''} gone={!!h.chatId && !w.chats[h.chatId]}
      open={!!h.chatId && chatOpen === h.chatId} onOpen={onOpenChat} />]
  })
  // a line where an employee joined the chat
  const joinLines = (i: number) => (chat?.joins ?? []).flatMap((j, k) => (j.before === i || (i === chat?.messages.length && j.before > i))
    ? [<li key={`join-${k}`} className="fx-room-handoff">{tr('{name} 加入對話', { name: j.name })}</li>]
    : [])
  // in a meeting, who wrote what comes next: their face opens their sheet
  const speakerLine = (id: string, key: string) => {
    const who = people.find((x) => x.id === id)
    if (!chat || !who) return null
    return (
      <li key={key} className="fx-room-speaker" aria-hidden="true">
        {w.replicas[id]
          ? <button type="button" className="fx-room-face fx-hit" tabIndex={-1} onClick={() => onCrew(id)}><PixelFace look={who.look} name={who.name} size={20} /></button>
          : <PixelFace look={who.look} name={who.name} size={20} />}
        <b>{who.name}</b>
        <span>{personMindOf(w, chat, id)}</span>
      </li>
    )
  }
  const turnAt = (i: number) => {
    const m = chat?.messages[i]
    if (!chat || !meeting || !m || m.from === 'user') return []
    const prev = i === first ? undefined : chat.messages[i - 1]
    const by = m.by || chat.replicaId
    return prev && prev.from !== 'user' && (prev.by || chat.replicaId) === by ? [] : [speakerLine(by, `speaker-${i}`)]
  }
  const last = chat?.messages[chat.messages.length - 1]
  const writerLine = writing && meeting && chat?.speaker && (!last || last.from === 'user' || (last.by || chat.replicaId) !== chat.speaker)
    ? speakerLine(chat.speaker, 'speaker-writing') : null
  // the blueprints and providers made at a message, under it; one deleted since is gone from here too
  const madeAt = (i: number) => {
    const m = chat?.messages[i]
    const made = (m?.made ?? []).filter((x) => (x.kind === 'blueprint' ? w.blueprints : w.providers)[x.id])
    return made.length ? [(
      <li key={`tasks-${i}`} className={`fx-chat-tasks${m?.from === 'user' ? ' fx-chat-tasks-user' : ''}`}>
        {made.map((x) => (
          <MadeCard key={`${x.kind}-${x.id}`} made={x} aria-expanded={madeOpen?.kind === x.kind && madeOpen.id === x.id} onClick={() => onOpenMade(x)} />
        ))}
      </li>
    )] : []
  }

  // what a mention in the chat opens: in the airport's, files and folders are at home, as there is no company
  const opens: SaidActions = {
    person: onCrew,
    canPerson: (x) => !!w.replicas[x],
    ...(chat && {
      file: onFile,
      folder: (path: string) => openFolder(teamId, path),
      skill: (name: string) => onSkill(chat.id, name),
    }),
  }

  return (
    <SaidContext.Provider value={opens}>
    <div className="fx-room">
      {(chat || onPickChat) && (
        <div className="fx-tools">
          {chat && onNewChat && (
            <button type="button" className="fx-tool fx-hit" aria-label={tr('新對話')} title={tr('新對話')} onClick={onNewChat}>
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                <path d="M8 3v10M3 8h10" />
              </svg>
            </button>
          )}
          {onPickChat && <ChatHistoryMenu teamId={teamId} current={chat?.id} onPick={onPickChat} />}
          {chat && <PinTool chat={chat} />}
          {chat && <DeleteTool what={tr('對話')} onConfirm={() => { act((x) => deleteChat(x, chat.id)); onGoneChat() }} />}
        </div>
      )}
      {/* the chat's name heads it, level with the tools; who it is with is picked, or shown, in the box's bar */}
        <div className="fx-room-top">
          {onBack && (
            <button type="button" className="fx-tool fx-hit fx-room-back" aria-label={tr('返回對話列表')} title={tr('返回對話列表')} onClick={onBack}>
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10 3 5 8l5 5" />
              </svg>
            </button>
          )}
          <span className="fx-sr"><Heading {...h}>{chat ? tr('和 {name} 的對話', { name: meeting ? listOf(people.map((x) => x.name)) : name }) : tr('新對話')}</Heading></span>
          {chat ? <ChatTitle chat={chat} /> : <span className="fx-room-new" aria-hidden="true">{tr('新對話')}</span>}
          {!!chat?.tokens && <span className="fx-room-tokens">{fmtTokens(chat.tokens)} Token</span>}
        </div>
      <Prereqs list={needs} />
      <div className="fx-room-scroll">
      <ol ref={log} className="fx-room-log" aria-live="polite" aria-label={tr('和 {name} 的對話', { name: meeting ? listOf(people.map((x) => x.name)) : name })}>
        {pages.busy && <li data-scroll-skip role="status">{tr('載入中…')}</li>}
        {pages.error && <li data-scroll-skip role="alert">{tr('讀取歷史失敗，請重試')} <button type="button" onClick={pages.retry}>{tr('重試')}</button></li>}
        {hasEarlier && <li ref={earlierEdge} className="fx-room-earlier" data-scroll-skip aria-hidden="true" />}
        {chat?.messages.slice(first).flatMap((m, offset) => {
          const i = first + offset
          return [...handoffLines(i), ...joinLines(i), ...turnAt(i), m.from === 'tool' && m.text === COMPACT_MARK
          ? <CompactLine key={i + (chat.history ? pages.start : 0)} index={i + (chat.history ? pages.start : 0)} />
          : m.from === 'tool'
          ? <ToolLine key={i + (chat.history ? pages.start : 0)} index={i + (chat.history ? pages.start : 0)} text={m.text} images={m.images?.map((im, j) => imageButton(i, j, im))} />
          : (
            <li key={i + (chat.history ? pages.start : 0)} data-message-index={i + (chat.history ? pages.start : 0)} className={`fx-chat-msg fx-chat-${m.from}`} style={m.from === 'agent' ? noteOf(m.by) : undefined}>
              {m.from === 'agent'
                ? (
                  <div className="fx-chat-said fx-chat-said-agent">
                    <div className="fx-chat-bubble">{noteName(i, m.by)}<Markdown text={m.text} people={passedTo(m, named)} /></div>
                    <div className="fx-chat-foot">
                      <time>{fmtClock(m.at)}</time>
                      {m.text && <CopyButton text={m.text} />}
                      {handOffButton(i)}
                      {failedActions(i)}
                    </div>
                  </div>
                )
                : (
                  <div className="fx-chat-said">
                    {m.images && m.images.length > 0 && <div className="fx-chat-images">{m.images.map((im, j) => imageButton(i, j, im))}</div>}
                    {!!m.files?.length && <div className="fx-chat-images">{m.files.map((file, j) => <FileAttachment key={j} file={file} />)}</div>}
                    {m.text && <div className="fx-chat-bubble"><span className="fx-sr">{tr('你：')}</span><Markdown text={m.text} people={named} signs="@#$" /></div>}
                    {meeting && sentTo(i).length > 0 && <SentTo people={sentTo(i)} className="fx-chat-to" />}
                    <div className="fx-chat-foot">
                    <time>{fmtClock(m.at)}</time>
                    {m.text && <CopyButton text={m.text} />}
                    {!left && (
                      <button type="button" className={confirmEdit === m ? 'fx-chat-act fx-hit' : 'fx-chat-edit fx-hit'}
                        aria-label={confirmEdit === m ? tr('確定取代草稿') : tr('編輯這則訊息')} title={tr('編輯')} disabled={!!busy || !pages.ready}
                        onBlur={() => setConfirmEdit(null)} onClick={(e) => { e.currentTarget.focus(); void edit(i) }}>
                        {confirmEdit === m ? tr('確定取代草稿') : <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                          <path d="M2.5 13.5l.6-3L10.6 3l2.4 2.4-7.5 7.5z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                          <path d="M9 4.6l2.4 2.4" stroke="currentColor" strokeWidth="1.5" />
                        </svg>}
                      </button>
                    )}
                    {handOffButton(i, true)}
                    </div>
                  </div>
                )}
            </li>
          ), ...madeAt(i)]
        })}
        {chat && handoffLines(chat.messages.length)}
        {chat && joinLines(chat.messages.length)}
        {ending && meeting && ending.by && (!last || last.from === 'user' || (last.by || chat?.replicaId) !== ending.by) && speakerLine(ending.by, 'speaker-ending')}
        {ending && (
          <li className="fx-chat-msg fx-chat-agent" style={noteOf(ending.by)} aria-hidden="true">
            <div className="fx-chat-said fx-chat-said-agent">
              <div className="fx-chat-bubble"><Markdown text={ending.text} /></div>
              <div className="fx-chat-foot" />
            </div>
          </li>
        )}
        {/* the running command's last lines; the tool line above has already been read out */}
        {writerLine}
        {writing && output && <li className="fx-room-output" aria-hidden="true"><pre>{output}</pre></li>}
        {writing && (
          <li className="fx-chat-msg fx-chat-agent fx-chat-writing" style={noteOf(chat?.speaker)}>
            <span className="fx-sr">{tr('{name} 正在回覆', { name: speaking })}</span>
            <WritingBubble compacting={chat?.compacting} live={live && <Markdown text={live} />} />
          </li>
        )}
      </ol>
      {!atBottom && (
        <button type="button" className="fx-room-latest" aria-label={tr('捲到最新的訊息')} title={tr('捲到最新的訊息')} onClick={() => pin(true)}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <path d="M8 3v9M3.5 7.5L8 12l4.5-4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      )}
      </div>
      {!left && !writing && !!chat?.question?.options.length && (
        <AskBox to={askerFace} options={chat.question.options} folded={foldedAsk === askKey}
          onFold={() => setFoldedAsk(foldedAsk === askKey ? '' : askKey)}
          onPick={(o) => void sayInChat(act, chat.id, o, [], [], answerMentions([], asker))}
          onSkip={() => act((x) => skipChatQuestion(x, chat.id))} />
      )}
      {!left && !writing && chat?.change && (
        <section className="fx-d-change-card" aria-label={changeAsk(chat.change)}>
          <p>{changeAsk(chat.change)}</p>
          <ChangeLines change={chat.change} />
          <div className="fx-d-choices">
            <button type="button" className="fx-choice" onClick={() => act((x) => resolveChatChange(x, chat.id, true))}>{tr('同意')}</button>
            <button type="button" className="fx-choice" onClick={() => act((x) => resolveChatChange(x, chat.id, false))}>{tr('拒絕')}</button>
          </div>
        </section>
      )}
      {!chat && !airport && !crew.length && <p className="fx-d-muted">{tr('這間公司還沒有員工')}</p>}
      {!chat && uncommitted && <p className="fx-room-warn" role="status">{tr('專案資料夾有未提交的改動，員工可能會改到同一份檔案')}</p>}
      {!left && !!chat?.queue?.length && (
        <ol ref={queueList} className="fx-room-queue" aria-label={tr('排隊的訊息')}>
          {chat.queue.map((q) => (
            <li key={q.id}>
              <span className="fx-room-queue-kind">{tr(q.steer ? '插話' : '排隊')}</span>
              <span className="fx-room-queue-text">{q.text || [...(q.images ?? []), ...(q.files ?? [])].map((f) => f.name).join(', ')}</span>
              {!q.steer && (
                <button type="button" className="fx-tool fx-tool-text fx-hit" disabled={busy === 'take'} onClick={() => act((x) => steerChat(x, chat.id, q.id))}>{tr('插話')}</button>
              )}
              <button type="button" className="fx-chat-edit fx-hit" aria-label={tr('編輯排隊的訊息')} title={tr('編輯')} disabled={!!busy} onClick={() => void unqueue(q)}>
                <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                  <path d="M2.5 13.5l.6-3L10.6 3l2.4 2.4-7.5 7.5z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                  <path d="M9 4.6l2.4 2.4" stroke="currentColor" strokeWidth="1.5" />
                </svg>
              </button>
              <button type="button" className="fx-chat-edit fx-hit" aria-label={tr('刪除排隊的訊息')} title={tr('刪除')} disabled={busy === 'take'} onClick={() => void unqueueChat(act, chat.id, q.id)}>
                <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                  <path d="M2.5 4.5h11M6 4.5V3h4v1.5M4 4.5l.8 9h6.4l.8-9" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                </svg>
              </button>
            </li>
          ))}
        </ol>
      )}
      {composer.saved.length > 0 && (
        <ul className="fx-room-queue">
          {composer.saved.map((draft, i) => (
            <li key={i}>
              <span className="fx-room-queue-text">{draft.text || draft.images.map((f) => f.name).join(', ')}</span>
              <button type="button" className="fx-chat-act fx-hit" disabled={!!busy} onClick={() => { composer.restore(i); box.current?.focus() }}>{tr('取回草稿')}</button>
            </li>
          ))}
        </ul>
      )}
      {left
        ? <p className="fx-d-muted">{tr('{name} 已經離開公司', { name })}</p>
        : (
          <form className="fx-room-say" inert={busy === 'take' || undefined} onSubmit={(e) => { e.preventDefault(); void send() }}
            onPaste={(e) => {
              // a screenshot comes in as a picture; text pastes as usual
              const files = [...e.clipboardData.files]
              if (!files.length) return
              e.preventDefault()
              void attach(files)
            }}>
            {tooMany && <p className="fx-room-warn fx-room-say-wide" role="alert">{tr('一個對話最多 6 位員工')}</p>}
            {busy === 'send' && <span role="status" className="fx-room-queue-text">{tr('送出中…')}</span>}
            {refused && <p className="fx-room-warn fx-room-say-wide" role="status">{tr('附件每個最大 25MB，最多 6 個')}</p>}
            {readFailed && <p className="fx-room-warn fx-room-say-wide" role="alert">{tr('讀取附件失敗，請重試')}</p>}
            {/* one card: what goes with the message, the text, then a bar with the attach button, what an airport chat runs on and the send button */}
            <div className="fx-room-card fx-room-say-wide">
            {images.length > 0 && (
              <div className="fx-thumbs fx-room-say-wide">
                {images.map((im, i) => (
                  <figure key={i} className={isImage(im) ? "fx-thumb" : "fx-file-wrap"}>
                    {isImage(im)
                      ? (
                        <button type="button" className="fx-thumb-open" aria-expanded={image === `chatDraft:${i}`} onClick={() => onImage(`chatDraft:${i}`, im, chat?.id)}>
                          <img src={shownUrl(im.url)} alt={im.name} />
                        </button>
                      )
                      : <FileAttachment file={im} />}
                    <button type="button" className="fx-thumb-x" aria-label={tr('移除 {name}', { name: im.name })}
                      onClick={() => setImages((now) => now.filter((_, j) => j !== i))}>×</button>
                  </figure>
                ))}
              </div>
            )}
            {drafted && sendingTo.length > 0 && <SentTo people={sendingTo} className="fx-room-say-wide" live />}
            <MentionBox box={box} grow value={text} teamId={teamId} airport={airport} replicaIds={people.filter((x) => w.replicas[x.id]).map((x) => x.id)} people={mentionable} personRow={mentionRow} label={tr('訊息')} placeholder={airport ? tr('輸入訊息，$ 選技能，# 選檔案，可直接貼上截圖') : meeting ? tr('輸入訊息，@ 找員工，@All 所有人，$ 選技能，# 選檔案') : tr('輸入訊息，@ 找員工，$ 選技能，# 選檔案，可直接貼上截圖')} onChange={setText} onSend={() => void send()} />
            <div className="fx-room-bar">
            <label className="fx-room-attach fx-hit" title={tr('加入附件')}>
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                <path d="M13 7.5 8 12.5a3 3 0 0 1-4.3-4.2l5.4-5.4a2 2 0 0 1 2.9 2.8l-5.4 5.4a1 1 0 0 1-1.4-1.4L10 5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <input type="file" disabled={composer.uploading} multiple className="fx-sr" aria-label={tr('加入附件')}
                onChange={(e) => { void attach([...(e.target.files ?? [])]); e.target.value = '' }} />
            </label>
            {airport && <MindPicks model={mindModel} effort={mindEffort} levels={levels} disabled={writing} onChange={changeMind} />}
            {/* a company's: who a new chat is with; then the one it is with, whose sheet it opens, or who chairs the meeting */}
            {!airport && !chat && (
              <>
                {/* with "@" in the message, greyed and showing who it mentions; the picks come back once the "@" goes */}
                <span className="fx-room-who">
                  {(tagged.length ? tagged.length > 1 : several)
                    ? <CrewPicks label={tr('員工')} value={chosen} crew={crew} max={MAX_CHAT_PEOPLE} disabled={tagged.length > 0} onChange={setPicks} />
                    : <CrewSelect label={tr('員工')} value={replicaId} crew={crew} disabled={tagged.length > 0} onChange={(id) => setPicks([id])} />}
                </span>
                <label className="fx-room-several">
                  <input type="checkbox" className="fx-tick" checked={tagged.length ? tagged.length > 1 : several} disabled={tagged.length > 0} onChange={(e) => { setSeveral(e.target.checked); if (!e.target.checked) setPicks(picks.slice(0, 1)) }} />
                  {tr('多人對話')}
                </label>
              </>
            )}
            {chat && !airport && replica && (meeting
              ? <ChairPick chat={chat} people={[replica, ...guests]} disabled={writing || !!chat.change} />
              : (
                <>
                  <button type="button" className="fx-room-mind fx-hit" aria-expanded={crewOpen} onClick={() => onCrew(replica.id)}>
                    <PixelFace look={replica.look} name={replica.name} size={16} />
                    <span className="fx-room-mind-text">{replica.name}</span>
                  </button>
                  {/* what they run on, set on their sheet, not here */}
                  <span className="fx-room-mind-note">{chatMindOf(w, chat)}</span>
                </>
              ))}
            {writing && !drafted
              ? (
                <button type="button" className="fx-room-send" aria-label={tr('暫停')} title={tr('暫停')} onClick={() => act((x) => stopChat(x, chat!.id))}>
                  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M5 3v10M11 3v10" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>
                </button>
              ) : (
                <button type="submit" className="fx-room-send" disabled={!ready} aria-label={tr('發送')} title={tr('發送')}>
                  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </button>
              )}
            </div>
            </div>
            {chat && <ChatFoot chat={chat} />}
          </form>
        )}
    </div>
    </SaidContext.Provider>
  )
}
