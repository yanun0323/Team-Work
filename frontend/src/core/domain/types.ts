import type { Prefs } from '../../prefs'
import type { BuildingLook, Spot } from '../../layout'
import type { Style } from '../../figureStyle'
// Domain types. Names follow CONTEXT.md at the repo root.

/** zh is Traditional Chinese, the language the interface's words are keyed by; zh-Hans is Simplified Chinese. */
export type Locale = 'zh' | 'en' | 'zh-Hans' | 'ja' | 'ko'

export interface Look {
  skin: string
  hair: string
  shirt: string
  pants: string
  extra: 'none' | 'glasses' | 'cap' | 'headset' | 'sunglasses' | 'beanie' | 'bow'
    | 'strawhat' | 'beret' | 'bandana' | 'headband' | 'hairclip' | 'flower'
  /** Seeds what the 3D figure wears beyond these colours (hair cut, top); without it the id does. */
  style?: number
  /**
   * Which wardrobe `style` picks from: none (or 1) is the first, which everyone hired before it grew keeps, so their
   * looks never change; 2 adds skirts, dresses and more cuts and clothes.
   */
  wardrobe?: number
  /** What the person wears picked one by one, in place of what `style` picks; only the user's own look has it so far. */
  parts?: Style
}

/** How hard an employee thinks before answering. */
/** A thinking level, as its provider names it, or `default` to leave it to the provider. */
export type Effort = string

/** A Git repo something is read from, pinned to a commit, and what is known about its upstream. */
export interface GitSource {
  kind: 'git'
  repo: string
  /** Version asked for: a branch, tag or commit; empty for the default branch. */
  ref: string
  /** The folder in the repo skills are read from (skill packs only); none for the whole repo. */
  path?: string
  /** Commit in use. */
  commit: string
  /** Newest version upstream, as last seen. Equal to `ref` / `commit` when up to date. */
  latestRef: string
  latest: string
  private: boolean
  /** The repo was reached at the last check; false when it is gone, renamed or can no longer be read. */
  upstream: boolean
  /** The last attempt to move to the newest version: when (world seconds), and whether it worked. */
  update?: { at: number; ok: boolean; error?: string }
}

/** A blueprint made here rather than read from a repo; `text` is its YAML, see `src/blueprintYaml.ts`. */
export interface YamlSource {
  kind: 'yaml'
  text: string
}

/** Built into the app: it cannot be changed, only copied. */
export interface PresetSource {
  kind: 'preset'
}

export type BlueprintSource = GitSource | YamlSource | PresetSource

/**
 * A folder of skills on this computer: an agents folder (`~/.agents/`, whose `skills/` is read) or the
 * skills folder itself (`~/.agents/skills/`).
 */
export interface LocalSkills {
  kind: 'local'
  path: string
}

/**
 * A place items are read from, kept once for everything that uses it: a Git repo at a branch, or a folder on this
 * computer. Everyone using it reads `commit`; `latest` is the newest found upstream, put in use by the user, or by
 * the source itself when `autoApply` is on.
 */
export interface Source {
  id: string
  kind: 'git' | 'local'
  repo?: string
  /** The branch; empty for the default one. */
  ref?: string
  /** A folder's path. */
  path?: string
  commit?: string
  latest?: string
  upstream: boolean
  update?: { at: number; ok: boolean; error?: string }
  autoApply: boolean
  /** An update was applied by itself, and the user has not opened the source since. */
  unseen?: boolean
}

/** A skill a source has: its folder in the source, and the folder holding it, its category ('' the top). */
export interface SourceItem {
  name: string
  description: string
  path: string
  category: string
}

/** What a source would bring before it is kept: the version read, and its skills there. */
export interface SourcePreview {
  commit: string
  items: SourceItem[]
  /** The names of the blueprints there, and the files of those that could not be read. */
  blueprints: string[]
  problems: string[]
}

/** What putting a source's newest version in use would change, and whom. */
export interface SourceChanges {
  from: string
  to: string
  added: SourceItem[]
  removed: SourceItem[]
  blueprints: string[]
  replicas: string[]
  /** The names of the blueprints the source brings that come and go. */
  addedBlueprints: string[]
  removedBlueprints: string[]
  /** The employees working by a blueprint that goes, who keep it as their own settings. */
  kept: string[]
}

/**
 * Skills taken from one place: the folder `path` ('' all of it) of the source `sourceId`. `source` is a place
 * written into the pack itself, as built-in blueprints have; null with no `sourceId` means the blueprint's own repo.
 */
export interface SkillPack {
  sourceId?: string
  path?: string
  source?: GitSource | LocalSkills | null
  /** The skills taken from it; null takes every one it has, those added later too. */
  include: string[] | null
  /** Skills it has that are left out. */
  exclude: string[]
}

/** The only tools an employee can be allowed: read files, write files, search the web, run commands. */
export const TOOLS = ['readFile', 'writeFile', 'webSearch', 'runCommand'] as const
export type Tool = (typeof TOOLS)[number]

export interface Blueprint {
  id: string
  name: string
  source: BlueprintSource
  /** The system prompt every employee made from it starts with; may be empty. */
  prompt: string
  /** The author's note on it, such as which model suits it; may be empty. */
  comment: string
  /** Its skills, grouped by where they come from; a blueprint may draw them from several repos and folders. */
  skills: SkillPack[]
  /** Which of the `TOOLS` it is allowed. */
  tools: Tool[]
  look: Look
  /** The employee whose own settings these are, made on their sheet; none for a blueprint anyone is hired from. */
  owner?: string
  /** The blueprint these settings were copied from, if any. */
  from?: string
  /** Where its source's file asks it to be listed among that source's blueprints, smaller first; none lists it after. */
  order?: number
}

export type MemorySource = 'work' | 'chat' | 'retro' | 'review' | 'user'

export interface MemoryEntry {
  id: string
  text: string
  source: MemorySource
  at: number
  createdAt?: number
  chatId?: string
  /** On a company's note, the employee who wrote it; none when the user wrote or last changed it. */
  by?: string
}

/** A skill "$" can name. */
export interface SkillInfo {
  name: string
  description: string
}

/** A skill as it reads: where it is, and its instructions. */
export interface SkillText extends SkillInfo {
  path: string
  text: string
}

/** A file or folder "#" can name, relative to the company's folder. */
export interface FileInfo {
  path: string
  dir: boolean
  /** The company's git ignore rules leave it out of the repo. */
  ignored?: boolean
}

/**
 * The island's staffing agency (人力資源署) as an employee's `teamId`: its employees are shared, and every company
 * can pick them, working in that company. It is no company of its own: no folder, no chats.
 */
export const STAFFING_ID = 'staffing'

/** Whether `r` can be picked to work in company `teamId`: one of its own, or one of the staffing agency's. */
export const worksIn = (r: Pick<Replica, 'teamId'> | undefined, teamId: string) =>
  !!r && !!teamId && teamId !== STAFFING_ID && (r.teamId === teamId || r.teamId === STAFFING_ID)

export interface Replica {
  id: string
  teamId: string
  blueprintId: string
  name: string
  look: Look
  /** Starts as the blueprint's model. */
  model: string
  effort: Effort
  memory: MemoryEntry[]
  hiredAt: number
}

export interface TeamSettings {
  timeoutMin: number
}

export interface Team {
  plot?: BuildingLook & { at: Spot }
  id: string
  name: string
  folder: string
  targetBranch: string
  branches: string[]
  initializedGit: boolean
  /** 公司規章: the project prompt every employee here works under, on top of their blueprint's own. */
  prompt: string
  settings: TeamSettings
  /** 公司記憶: notes everyone who works here reads and writes, kept with the company. */
  memory: MemoryEntry[]
  createdAt: number
}

/**
 * A paired computer's company shown on this island: its building stands here, but the company and its work stay on
 * that computer, reached through the power tower. Only where it stands here belongs to this island.
 */
export interface Ghost {
  id: string
  /** The paired computer the company is on, and its id there. */
  peerId: string
  teamId: string
  /** Its name as last read from that computer, for while it can't be reached. */
  name: string
  /** Where it stands here, in the look it has there. */
  plot: BuildingLook & { at: Spot }
  createdAt: number
}

/**
 * The public places the island grows by itself as milestones are reached: a park, a hill with a lookout, a fountain then
 * a lake, a pier with boats on the coast, and a clock tower.
 */
export type LandmarkKind = 'park' | 'hill' | 'pond' | 'dock' | 'clock'

/** Every kind of landmark, in the order the island grows and lists them (landmarkSteps in the backend). */
export const LANDMARK_KINDS: readonly LandmarkKind[] = ['park', 'hill', 'pond', 'dock', 'clock']

/**
 * A public place the island grew by itself. It appeared on ground as large as a company's plot, the most it will ever
 * need, and grows there; it never moves, and never shrinks back.
 */
export interface Landmark {
  kind: LandmarkKind
  /** How far it has grown, from 1. */
  stage: number
  /** The corner cell of its ground, in town cells like a plot's. */
  at: Spot
  /** The pier's: quarter turns that face its harbour out to open sea (`turnCell` in sites.ts); absent for the others. */
  face?: number
  createdAt: number
}

/** Where one of the island's own buildings stands once the user has moved it: so far the staffing agency's. */
export interface Place {
  id: string
  /** The corner cell of a company-sized plot round it, in town cells like a plot's. */
  at: Spot
}

/** One difference in a change waiting for the user. */
export interface ChangeLine {
  field: string
  /** The employee the line is about. */
  node?: string
  before?: string
  after?: string
}

/** A change an employee wants to make to a blueprint, provider or employees; written only once the user agrees. */
export interface PendingChange {
  kind: 'blueprint' | 'provider' | 'employees'
  targetId: string
  name: string
  lines: ChangeLine[]
}

/** One message in a chat. */
export interface ChatMessage {
  at: number
  /** `tool` is something the employee ran, in a chat. */
  from: 'user' | 'agent' | 'tool'
  text: string
  /** What the user attached, in a chat. */
  images?: Attachment[]
  files?: Attachment[]
  /** Who said or ran it, in a chat; none in older chats, where it is the one the chat was with. */
  by?: string
  /** Who the user's message is for, in a meeting, none being the chair alone; on an employee's, the colleague it passes the floor to. */
  mentions?: string[]
  /** A reply that did not come, in a chat; signedOut is the provider to sign in to again, when that is why. */
  failed?: boolean
  signedOut?: string
  /** The blueprints and providers an employee created with this tool line, oldest first. */
  made?: Made[]
}

/** Something an employee created in a chat. */
export interface Made {
  kind: 'blueprint' | 'provider'
  id: string
}

/** Someone in a meeting besides the chair; `name` and `look` keep who it was, for when they have left. */
export interface ChatGuest {
  replicaId: string
  name: string
  look: Look
  model: string
}

/** The user talking with an employee; with guests it is a meeting, which the employee chairs. Each one's model never changes. */
/** A chat with no `teamId` is the airport's, with the airport staff; only its `model` and `effort` can change. */
export interface Chat {
  id: string
  teamId: string
  replicaId: string
  /** Who it was, for when the employee has left. */
  name: string
  /** What the user or a model named it; none shows the first message. */
  title?: string
  /** When the user pinned it to the top of its list. */
  pinnedAt?: number
  look: Look
  model: string
  effort?: Effort
  messages: ChatMessage[]
  /** Present only in the opt-in paged wire format; bodies belong to an open sheet. */
  history?: {
    version: string; previous?: string; changedFrom: number; count: number
    preview: string; previewKind?: 'image' | 'file'; sortAt: number
    lastAgent?: ChatMessage; mentions?: string[]
    /** How many replies employees wrote in it, the failed ones aside: what grows its company's building. */
    replies?: number
  }
  tokens: number
  /** About how many tokens the next call sends, which the chat is summed up to keep under the model's context window. */
  context?: number
  /** The employee is writing a reply. */
  replyAt?: number
  /** The reply waits for the earlier chat to be summed up. */
  compacting?: boolean
  /** The employee waits for an answer to what they just asked; the next message is it. */
  question?: { options: string[] }
  /** The employee waits for the user to agree to this. Saying something else in the chat refuses it. */
  change?: PendingChange
  /** The employee said something the user has not opened the chat to see. */
  unread?: boolean
  /** What the user said while a reply was being written, in the order it goes: the steered first. */
  queue?: QueuedMessage[]
  /** Where other employees handed the chat on, oldest first. */
  handoffs?: ChatHandoff[]
  /** Where guests joined once the chat was under way, oldest first; shown to the user alone. */
  joins?: ChatJoin[]
  /** The others in a meeting, in the order they joined. */
  guests?: ChatGuest[]
  /** Who replies, or last replied, to the user's last message; `next` are who reply after them. */
  speaker?: string
  next?: string[]
  createdAt: number
}

/** Where an employee handed a chat to whoever comes next: the messages before `before` were theirs, back to the handoff before it. */
/** Where an employee joined a chat, invited or mentioned: before the message at `before`. */
export interface ChatJoin {
  before: number
  replicaId: string
  name: string
}

export interface ChatHandoff {
  /** Paged responses name the recipient without loading later handoff records. */
  to?: string
  before: number
  replicaId: string
  name: string
  /** The chat it was copied from there; handoffs kept before this was recorded have none. Handed to the same employee, `replicaId` is also whoever comes next. */
  chatId?: string
}

/** Waits for the reply being written to end; a steered one goes as soon as a tool call ends instead. */
export interface QueuedMessage {
  id: string
  at: number
  text: string
  images?: Attachment[]
  files?: Attachment[]
  steer?: boolean
  mentions?: string[]
}

/** An attachment URL, or a legacy inline data URL. */
export interface Attachment {
  name: string
  url: string
  mimeType?: string
}

export type WorldEvent = { kind: 'blueprintUpdated'; blueprintId: string; commit: string }

/** The kind of API a model provider speaks. */
export type ProviderKind = 'anthropic' | 'openai' | 'google' | 'compatible'

/**
 * How a provider is signed in to: an API key, of which only the last four characters are kept here (to
 * tell keys apart), or the sign-in of a Claude or ChatGPT subscription (Anthropic and OpenAI only).
 */
export type ProviderAuth = { kind: 'apiKey'; keyHint: string } | { kind: 'subscription'; signedIn?: boolean; login?: LoginPrompt }

/** What the user has to do to sign in to a subscription, as the backend reports it. */
export interface LoginPrompt {
  method: 'browser' | 'device' | 'terminal'
  url?: string
  userCode?: string
  command?: string
  error?: string
}

/** Where models come from: an account with a provider, and the models it offers. */
export interface ModelProvider {
  id: string
  name: string
  kind: ProviderKind
  auth: ProviderAuth
  /** The API address; '' for the provider's own. Unused by a subscription. */
  baseUrl: string
  /** What the provider offers, as it lists them; not typed in. */
  models: string[]
  imageModels?: string[]
  /** Models the user turned off: whoever is on one still runs on it, but no list offers it. */
  hidden?: string[]
  /** The thinking levels each model reports, weakest first; a model not in it reports none. */
  thinking?: Record<string, string[]>
  /** How many tokens its models can read, as the user set it; only Google and compatible ones keep one. */
  contextWindow?: number
  /** How many tokens the provider reports it runs each model at, ahead of contextWindow; a model it says nothing of is not in it. */
  windows?: Record<string, number>
}

export interface World {
  preferences?: Prefs
  now: number
  seq: number
  /** The language of the app and of what employees write to the user. */
  language: Locale
  teams: Record<string, Team>
  providers: Record<string, ModelProvider>
  blueprints: Record<string, Blueprint>
  sources: Record<string, Source>
  replicas: Record<string, Replica>
  chats: Record<string, Chat>
  /** Paired computers' companies shown on this island; absent from an older backend. */
  ghosts?: Record<string, Ghost>
  /** The public places the island has grown, by kind; absent from an older backend. */
  landmarks?: Record<string, Landmark>
  /** Where the island's own buildings stand once moved, by id (`'staffing'`); absent from an older backend, or before. */
  places?: Record<string, Place>
  nextDriftAt: number
  rng: number
  events: WorldEvent[]
}

/** How many replies employees wrote in a chat, the failed ones aside, as the backend counts them: what grows its company's building. */
export const repliesIn = (c: Chat) => c.history?.replies ?? c.messages.filter((m) => m.from === 'agent' && !m.failed).length
