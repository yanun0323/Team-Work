import type { Prefs } from '../../prefs'
import type { BuildingLook, Spot } from '../../layout'
import type { Style } from '../../figureStyle'
// Domain types. Names follow CONTEXT.md at the repo root.

/** zh is Traditional Chinese, the language the interface's words are keyed by; zh-Hans is Simplified Chinese. */
export type Locale = 'zh' | 'en' | 'zh-Hans' | 'ja' | 'ko'

export type Status = 'todo' | 'progressing' | 'review' | 'complete'
export type HandoffMode = 'pickOne' | 'all'
export type JoinMode = 'any' | 'all'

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
  /** The names of the employee and task blueprints there, and the files of those that could not be read. */
  blueprints: string[]
  workflows: string[]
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
  /** The names of the blueprints and flows the source brings that come and go. */
  addedBlueprints: string[]
  removedBlueprints: string[]
  addedWorkflows: string[]
  removedWorkflows: string[]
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
  taskId?: string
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
 * The island's staffing agency (移民署) as an employee's `teamId`: its employees are shared, and every company
 * can pick them, working in that company. It is no company of its own: no folder, no tasks.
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

/**
 * `work` is a step an employee works on their own; `talk` (使用者討論) is one the employee and the user talk
 * through together until the user ends it. `task` is only read from flows saved before a flow could start
 * anywhere, where it marked the 整理需求 start; it works as `work`.
 */
export type NodeKind = 'task' | 'work' | 'talk'

export interface WorkflowNode {
  id: string
  kind: NodeKind
  name: string
  prompt: string
  replicaIds: string[]
  handoff: HandoffMode
  join: JoinMode
  pos: { x: number; y: number }
}

export interface WorkflowEdge {
  id: string
  from: string
  to: string
  condition: string
}

/** A way of working, shared by every company; staff comes from each task. */
export interface Workflow {
  id: string
  name: string
  nodes: WorkflowNode[]
  edges: WorkflowEdge[]
  /** Where its source's file asks it to be listed among that source's flows, as a blueprint's `order`. */
  order?: number
}

export interface TeamSettings {
  timeoutMin: number
  costLimitUsd: number
  retries: number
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

export interface AgentHandoff {
  goal: string
  done: string[]
  outputs: string[]
  decisions: string[]
  open: string[]
  next?: { nodeId: string; reason: string }
}

export interface HumanSummary {
  headline: string
  did: string[]
  outputs: string[]
  ask?: string
}

export interface Handoff {
  agent: AgentHandoff
  human: HumanSummary
  commit: string
}

export type ReviewKind = 'question' | 'pickRoute' | 'failed' | 'budget' | 'talk' | 'change'
export type FailReason = 'timeout' | 'error' | 'environment'

/** One difference in a change waiting for the user. A `node` or `edge` line with only `after` was added, with only `before` removed. */
export interface ChangeLine {
  field: string
  /** The step, connection or employee the line is about. */
  node?: string
  before?: string
  after?: string
}

/** A change an employee wants to make to a blueprint, flow, provider or employees; written only once the user agrees. */
export interface PendingChange {
  kind: 'blueprint' | 'workflow' | 'provider' | 'employees'
  targetId: string
  name: string
  lines: ChangeLine[]
}

export interface ReviewOption {
  id: string
  /** Content label. System options leave it empty and the UI translates `id`. */
  label?: string
  detail?: string
}

export interface Review {
  kind: ReviewKind
  /** Sub-task status before the review, restored when it is resolved. */
  from: Status
  prompt?: string
  reason?: FailReason
  options: ReviewOption[]
  at: number
  change?: PendingChange
}

export type LogKind = 'think' | 'tool' | 'say' | 'system' | 'human'

export interface LogLine {
  at: number
  kind: LogKind
  text: string
  /** System lines carry an i18n key so the UI can show them in either language. */
  key?: string
  args?: Record<string, string | number>
}

/** One message in a 使用者討論 step, from the user or from the employee working it. */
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
  /** The tasks made in the chat at this message, by the user or with create_task, oldest first. */
  tasks?: string[]
  /** The blueprints, flows and providers an employee created with this tool line, oldest first. */
  made?: Made[]
}

/** Something an employee created in a chat. */
export interface Made {
  kind: 'blueprint' | 'workflow' | 'provider'
  id: string
}

/** Someone in a meeting besides the chair; `name` and `look` keep who it was, for when they have left. */
export interface ChatGuest {
  replicaId: string
  name: string
  look: Look
  model: string
}

/** The user talking with an employee outside any task; with guests it is a meeting, which the employee chairs. Each one's model never changes. */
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

/** How the user ended a discussion: hand on (to `to`, when the step picks one of several), send back, or stop the task. */
export type TalkEnd = { kind: 'continue'; to?: string } | { kind: 'back'; reason: string } | { kind: 'stop' }

/** A 使用者討論 step's conversation. */
export interface Talk {
  messages: ChatMessage[]
  /** The employee is writing a reply, which comes in at this time. */
  replyAt?: number
  /** Who replies, or last replied; `next` reply after them, in a discussion held by several. */
  speaker?: string
  next?: string[]
  ended?: TalkEnd['kind']
}

/** Fake events decided when a sub-task is created, keyed by progress (0..1). */
export interface Script {
  lines: { p: number; kind: LogKind; text: string }[]
  ask?: { p: number; prompt: string; options: string[] }
  fail?: { p: number; reason: 'timeout' | 'error'; times: number }
  route?: number | 'unsure'
  memory?: { p: number; text: string }
  retro?: string
  duration?: number
  /** USD per simulated second. */
  costRate?: number
  /**
   * Whether this run, if it is the flow's last step or a step sent back, sends the work back to the steps
   * before it: it does when `roll` is under that step's odds (see sim.ts `sendsBack`), giving `reason`.
   */
  sendBack?: { roll: number; reason: string }
  /** A 使用者討論 step: what the employee opens with once ready, and what they say back, in turn. */
  talk?: { opening: string; replies: string[] }
}

export interface SubTask {
  id: string
  taskId: string
  nodeId: string
  parentId: string | null
  upstreamIds: string[]
  replicaId: string | null
  status: Status
  cancelled: boolean
  progress: number
  duration: number
  createdAt: number
  startedAt?: number
  endedAt?: number
  attempts: number
  costUsd: number
  tokens: number
  routedTo: string[]
  /** Finished and already handed off downstream (or nothing downstream). */
  routed: boolean
  /** Last time an upstream handoff arrived. Work starts after the box reaches the node. */
  arrivedAt: number
  skipped?: boolean
  /** Join sub-task still collecting upstream handoffs. */
  waiting: boolean
  /** Shared by the sub-tasks of one node in Everyone mode; equals the lead sub-task id. */
  group?: string
  asked?: boolean
  /** How many send-backs led to this run; a sub-task's round is the highest of the ones it came from. */
  round?: number
  /** This run sent the work back to the steps before it (by node id) instead of handing it on. */
  sentBack?: { to: string[]; reason: string }
  /** This run redoes a step another one sent back (`from`, a sub-task id). */
  rework?: { from: string; reason: string }
  review?: Review
  /** A 使用者討論 step's conversation, once the employee has opened it. */
  talk?: Talk
  /** A meeting held in an owner-led task's conversation; older meetings have none and use `talk` or meeting lines. */
  meeting?: Meeting
  handoff?: Handoff
  /** The work tree's commit when this sub-task first ran: what its handed files are compared against. */
  baseCommit?: string
  /** Only the newest lines: the backend sends at most 40 (logShown). */
  log: LogLine[]
  script: Script
  // ----- a task its owner runs (`orchestration: 'owner'`); none of these on older tasks -----
  /** The plan version the owner dispatched this run on. */
  planVersion?: number
  /** Which run of the step this is; a stop or return makes a new one. */
  runGeneration?: number
  /** What the owner told the employee when dispatching it. */
  instruction?: string
  /** Whether the owner has taken in what it handed on; only accepted work feeds later steps. */
  ownerReview?: 'pending' | 'accepted' | 'rejected'
  /** Work a return made stale: superseded by a redo, or to be checked again because what it read changed. */
  validity?: 'current' | 'needsRevalidation' | 'superseded'
  /** Where the run itself stands; `uncertain` is a run the system cannot confirm stopped or finished. */
  executionState?: 'queued' | 'running' | 'stopping' | 'stopped' | 'uncertain'
}

/**
 * Where a task stands: its flow `running`; every step done and `awaitMerge`, until the user merges it or
 * sends it back; `merging` while the owner merges the task's work tree into the target branch; then `done`.
 */
export type TaskStage = 'running' | 'awaitMerge' | 'merging' | 'done' | 'cancelled'

/** The owner merging a task's work tree into the company's target branch, once the user says so. */
export interface Merge {
  /** Who merges: the task's owner. */
  replicaId: string | null
  /** The target branch moved on in a way that clashes with the task's; the owner resolves it first. */
  conflict: boolean
  /** Set once the owner is free and starts; until then the merge waits for them. */
  startedAt?: number
  endsAt?: number
  log: LogLine[]
  /** Why the last try failed, while the task waits to be merged again. */
  failure?: MergeFailure
}

/** Why a merge failed, as the backend tells it apart. */
export type MergeFailureKind = 'uncommitted' | 'moved' | 'unresolved' | 'noTarget' | 'worktreeDirty' | 'resolveFailed' | 'unknown'

export interface MergeFailure {
  kind: MergeFailureKind
  target: string
  /** The first few files in the way, and how many more there are. */
  files?: string[]
  more?: number
  /** resolveFailed: what the model call said, in short. */
  reason?: string
  /** Git's own words, without paths of this computer. */
  detail?: string
}

/** An attachment URL, or a legacy inline data URL. */
export interface Attachment {
  name: string
  url: string
  mimeType?: string
}

/** Who made a task with `create_task`; a task the user made has none. */
export interface TaskOrigin {
  kind: 'employee' | 'chat' | 'airport'
  id: string
  /** Who it was, for when they are gone. */
  name: string
  depth: number
}

/** Who is in a meeting, as they were when it opened: the chair first. */
export interface MeetingParticipant {
  replicaId: string
  name: string
  look: Look
  model: string
  effort?: string
}

export type MeetingState = 'open' | 'paused' | 'closing' | 'summaryFailed' | 'ended' | 'cancelled'

/**
 * A meeting held in an owner-led task's conversation, chaired by its owner (version 2). Its model calls are counted in
 * batches of 36 the user allows one at a time; `revision` goes up with every saved change.
 */
export interface Meeting {
  version: 2
  id: string
  topic: string
  chairId: string
  participants: MeetingParticipant[]
  state: MeetingState
  revision: number
  batch: number
  callsInBatch: number
  callsTotal: number
  startedAt: number
  endedAt?: number
  /** Who is speaking now. */
  speakerId?: string
  pauseReason?: 'limit' | 'budget' | 'taskPaused' | 'recovery' | 'speakerFailed' | 'participantUnavailable' | 'context'
  closingRequested?: boolean
  summary?: string
  summaryActivityId?: string
  error?: { code: string; message: string }
}

/** Something said or done in a task its owner runs, as its conversation shows it; `seq` counts from 1 per task. */
export interface TaskActivity {
  id: string
  seq: number
  at: number
  kind: 'message' | 'handoff' | 'question' | 'event' | 'meeting'
  from: 'user' | 'agent' | 'system'
  /** A readable fallback; an event with a `key` is shown in the user's language from it and `args`. */
  text: string
  /** Who said it, and their name and look then, for when they have left. */
  by?: string
  name?: string
  look?: Look
  /** The step run and meeting it came from. */
  subId?: string
  nodeId?: string
  meetingId?: string
  operationId?: string
  questionId?: string
  planVersion: number
  key?: string
  args?: Record<string, unknown>
  images?: Attachment[]
  files?: Attachment[]
  /** 2 for words of a meeting held in the conversation: a speech, or the chair's conclusion. */
  meetingVersion?: 2
  meetingPart?: 'speech' | 'summary'
  /** Who the user asked to answer, in order. */
  mentions?: string[]
}

export type TaskOperationStatus = 'received' | 'processing' | 'applied' | 'failed' | 'uncertain'

/** Something the user asked of a task its owner runs, followed until it took effect or failed. */
export interface TaskOperation {
  id: string
  requestId?: string
  kind: 'message' | 'pause' | 'resume' | 'return' | 'answer' | 'retry' | 'dispatch' | 'stop' | 'plan' | 'complete'
    | 'meetingContinue' | 'meetingEnd' | 'meetingRetrySummary'
  status: TaskOperationStatus
  at: number
  updatedAt: number
  messageId?: string
  subId?: string
  affectedSubIds?: string[]
  error?: { code: string; message: string }
}

/** A question still open in a task its owner runs; only those for the user wait in its panel. */
export interface TaskQuestion {
  id: string
  /** The message it was asked in. */
  activityId: string
  prompt: string
  options: ReviewOption[]
  kind: 'question' | 'approval' | 'budget' | 'recovery' | 'merge'
  audience: 'owner' | 'user'
  subId?: string
  planVersion: number
  createdAt: number
  change?: PendingChange
  /** Employees the user is asked to let work on the task. */
  replicaIds?: string[]
}

/** A limit the user set, or a decision made, kept apart from anything a model sums up. */
export interface TaskFact {
  id: string
  kind: 'constraint' | 'decision'
  text: string
  sourceActivityIds: string[]
  supersedes?: string
}

/** How a task its owner runs stands. */
export interface TaskCoordination {
  planVersion: number
  controlVersion: number
  /** Set the first time the user starts it. */
  startedAt?: number
  ownerState: 'idle' | 'queued' | 'responding' | 'blocked' | 'failed'
  ownerCostUsd: number
  ownerTokens: number
  /** The conversation's version (opaque) and length; read in pages when the panel is open. */
  history: { version: string; count: number }
  authorization: { replicaIds: string[]; planChanges: boolean }
  facts: TaskFact[]
  questions: TaskQuestion[]
  /** Every one still open, and the last few closed. */
  operations: TaskOperation[]
  blockedReason?: string
  /** The meeting under way in the conversation (its run's id), when there is one. */
  activeMeetingId?: string
}

export interface Task {
  id: string
  teamId: string
  number: number
  title: string
  description: string
  /** Pictures added with the description. */
  images: Attachment[]
  files?: Attachment[]
  workflowId: string
  /** The employee who owns the task and answers for it; who works each step is up to the task's staff. */
  ownerId: string | null
  origin?: TaskOrigin
  /** Copy of the workflow taken when the task starts. Later edits only affect new tasks. */
  workflow: Workflow
  createdAt: number
  doneAt?: number
  stage: TaskStage
  merge?: Merge
  paused: boolean
  pausedAt?: number
  pausedStatus?: Status
  /** The task's work tree branch: made when the task's first step starts, every step commits to it. */
  branch: string
  budgetBonus: number
  /** Cost spent on discarded runs before a workflow change. */
  costCarry: number
  /** Tokens spent on discarded runs before a workflow change, and on resolving merge conflicts. */
  tokensCarry: number
  /** Merging will clash with the target branch (decided up front, as the rest of the fake run is). */
  mergeConflict: boolean
  overrides?: Record<string, Partial<Script>>
  /** `owner`: the owner runs the task, dispatching every step and answering in its conversation. None is the older way, where the flow runs itself. */
  orchestration?: 'owner'
  coordination?: TaskCoordination
}

export type WorldEvent =
  | { kind: 'review'; taskId: string; subId: string }
  | { kind: 'awaitMerge'; taskId: string }
  | { kind: 'mergeFailed'; taskId: string }
  | { kind: 'blueprintUpdated'; blueprintId: string; commit: string }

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
  workflows: Record<string, Workflow>
  tasks: Record<string, Task>
  subTasks: Record<string, SubTask>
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
  /** The simulator's record of each owner-run task's conversation; the backend keeps its own and never sends this. */
  mockActivity?: Record<string, TaskActivity[]>
  /** The simulator's meetings: who answer next, in order, and when the next one speaks; by the meeting's run. */
  mockMeetingQueue?: Record<string, { ids: string[]; at: number }>
}
