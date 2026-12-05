// Package model holds the domain types. Names follow CONTEXT.md; JSON matches the frontend's types.ts.
package model

import (
	"encoding/json"
	"slices"
	"strings"

	"github.com/yanun0323/Team-Work/internal/model/enum"
)

type Look struct {
	Skin  string `json:"skin"`
	Hair  string `json:"hair"`
	Shirt string `json:"shirt"`
	Pants string `json:"pants"`
	Extra string `json:"extra"`
	Style *int   `json:"style,omitempty"`
	// Wardrobe is which set of clothes and cuts Style picks from; 0 is the first, which everyone hired before the
	// second keeps, so their looks never change.
	Wardrobe int `json:"wardrobe,omitempty"`
	// Parts is what the person wears picked one by one, in place of what Style would pick; nil leaves it all to Style.
	Parts *LookParts `json:"parts,omitempty"`
}

// LookParts names a hair cut, a top, what is worn below, facial hair, the colour of a jacket, tie or stripe, and
// the shoes and their colour. The names are the frontend's (figureStyle.ts); one it does not know falls back to what
// Style picks. Parts picked before shoes could be have none.
type LookParts struct {
	Hair      string `json:"hair"`
	Top       string `json:"top"`
	Bottom    string `json:"bottom"`
	Facial    string `json:"facial"`
	Accent    string `json:"accent"`
	Shoes     string `json:"shoes,omitempty"`
	ShoeColor string `json:"shoeColor,omitempty"`
}

// BlueprintSource is a Git repo pinned to a commit, or a blueprint written by hand as YAML.
type BlueprintSource struct {
	Kind      string        `json:"kind"` // git, yaml, or local (skill packs only)
	Repo      string        `json:"repo,omitempty"`
	Ref       string        `json:"ref,omitempty"`
	Commit    string        `json:"commit,omitempty"`
	LatestRef string        `json:"latestRef,omitempty"`
	Latest    string        `json:"latest,omitempty"`
	Private   bool          `json:"private,omitempty"`
	Upstream  bool          `json:"upstream,omitempty"`
	Update    *SourceUpdate `json:"update,omitempty"`
	Text      string        `json:"text,omitempty"`
	Path      string        `json:"path,omitempty"`
}

type SourceUpdate struct {
	At    float64 `json:"at"`
	OK    bool    `json:"ok"`
	Error string  `json:"error,omitempty"`
}

// Source is a place items are read from, kept once for everything that uses it: a Git repo at a branch, or a folder
// on this computer. All of its users read the version in Commit; Latest is the newest one found upstream, and moving
// Commit to it is the user's call, or the source's own when AutoApply is set.
type Source struct {
	ID        string        `json:"id"`
	Kind      string        `json:"kind"` // git or local
	Repo      string        `json:"repo,omitempty"`
	Ref       string        `json:"ref,omitempty"`
	Path      string        `json:"path,omitempty"` // local: the folder
	Commit    string        `json:"commit,omitempty"`
	Latest    string        `json:"latest,omitempty"`
	Upstream  bool          `json:"upstream"`
	Update    *SourceUpdate `json:"update,omitempty"`
	AutoApply bool          `json:"autoApply"`
	// Unseen is set when an update was applied by itself, until the user opens the source.
	Unseen bool `json:"unseen,omitempty"`
}

// SkillPack is skills a blueprint takes from one place: the folder Path of the source SourceID ("" the whole source), a
// nil Include every skill there, so ones added later come too. Source is a place written into the pack itself, as
// built-in blueprints and those from before sources were kept apart have; with neither, it is the blueprint's own repo.
type SkillPack struct {
	SourceID string           `json:"sourceId,omitempty"`
	Path     string           `json:"path,omitempty"`
	Source   *BlueprintSource `json:"source,omitempty"`
	Include  []string         `json:"include"`
	Exclude  []string         `json:"exclude"`
}

type Blueprint struct {
	ID      string          `json:"id"`
	Name    string          `json:"name"`
	Source  BlueprintSource `json:"source"`
	Prompt  string          `json:"prompt"`
	Comment string          `json:"comment"`
	Skills  []SkillPack     `json:"skills"`
	Tools   []enum.Tool     `json:"tools"`
	Look    Look            `json:"look"`
	// Owner is the employee whose own settings these are, made on their sheet rather than picked from the list;
	// empty for a blueprint anyone can be hired from. From is the blueprint they were copied from, if any.
	Owner string `json:"owner,omitempty"`
	From  string `json:"from,omitempty"`
	// Order is where a source's file asks to be listed among that source's blueprints, smaller first; nil for
	// one that does not say, listed after those that do.
	Order *float64 `json:"order,omitempty"`
}

type MemoryEntry struct {
	ID        string  `json:"id"`
	Text      string  `json:"text"`
	Source    string  `json:"source"` // work, chat, retro, review or user
	At        float64 `json:"at"`
	CreatedAt float64 `json:"createdAt,omitempty"`
	TaskID    string  `json:"taskId,omitempty"`
	ChatID    string  `json:"chatId,omitempty"`
	// By is who wrote a company's note: an employee's id, or empty when the user wrote or last changed it.
	By string `json:"by,omitempty"`
}

// StaffingID is the team id of the island's staffing agency (移民署): employees kept there are shared, and any
// company on the island can pick them to work. It is no company of its own: no Team, no folder and no tasks. Their work
// runs in the company that asked for it, with that company's folder, rules and permissions.
const StaffingID = "staffing"

// WorksIn says whether r can be picked to work in company teamID: one of its own, or one kept by the staffing agency.
func WorksIn(r *Replica, teamID string) bool {
	return r != nil && teamID != "" && teamID != StaffingID && (r.TeamID == teamID || r.TeamID == StaffingID)
}

type Replica struct {
	ID          string        `json:"id"`
	TeamID      string        `json:"teamId"`
	BlueprintID string        `json:"blueprintId"`
	Name        string        `json:"name"`
	Look        Look          `json:"look"`
	Model       string        `json:"model"`
	Effort      string        `json:"effort"`
	Memory      []MemoryEntry `json:"memory"`
	HiredAt     float64       `json:"hiredAt"`
}

type Point struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

type WorkflowNode struct {
	ID     string        `json:"id"`
	Kind   enum.NodeKind `json:"kind"`
	Name   string        `json:"name"`
	Prompt string        `json:"prompt"`
	// ReplicaIDs are who work the step: one on a work step; on a discussion one, or several who hold it as a meeting,
	// the first chairing.
	ReplicaIDs []string `json:"replicaIds"`
	// Assignment is from before a work step had one employee, read so older settings still load; settleStaff drops it.
	Assignment string           `json:"assignment,omitempty"`
	Handoff    enum.HandoffMode `json:"handoff"`
	Join       enum.JoinMode    `json:"join"`
	// SendBack is from before every step that can send work back could, read so older settings and sources still
	// load; settleStaff drops it.
	SendBack *bool `json:"sendBack,omitempty"`
	Pos      Point `json:"pos"`
}

type WorkflowEdge struct {
	ID        string `json:"id"`
	From      string `json:"from"`
	To        string `json:"to"`
	Condition string `json:"condition"`
}

type Workflow struct {
	ID    string         `json:"id"`
	Name  string         `json:"name"`
	Nodes []WorkflowNode `json:"nodes"`
	Edges []WorkflowEdge `json:"edges"`
	// Order is where a source's file asks to be listed among that source's flows, as a blueprint's Order.
	Order *float64 `json:"order,omitempty"`
}

type TeamSettings struct {
	TimeoutMin   float64 `json:"timeoutMin"`
	CostLimitUSD float64 `json:"costLimitUsd"`
	Retries      int     `json:"retries"`
}

type Team struct {
	Plot           *Plot        `json:"plot,omitempty"`
	ID             string       `json:"id"`
	Name           string       `json:"name"`
	Folder         string       `json:"folder"`
	TargetBranch   string       `json:"targetBranch"`
	Branches       []string     `json:"branches"`
	InitializedGit bool         `json:"initializedGit"`
	Prompt         string       `json:"prompt"`
	Settings       TeamSettings `json:"settings"`
	CreatedAt      float64      `json:"createdAt"`
	// Memory is the company's notes, newest first: everyone working in it reads and writes them, and they stay here.
	Memory []MemoryEntry `json:"memory"`
}

// Ghost is a company of a paired computer shown on this island: its building stands here, but the company, its work
// and everything in it stay on that computer, reached through the tower. Only where it stands here is this island's.
type Ghost struct {
	ID string `json:"id"`
	// PeerID is the paired computer the company is on; TeamID is the company's id there.
	PeerID string `json:"peerId"`
	TeamID string `json:"teamId"`
	// Name is the company's name as last read from that computer, shown while it cannot be reached.
	Name string `json:"name"`
	// Plot is where it stands here, in the look it has there.
	Plot      *Plot   `json:"plot"`
	CreatedAt float64 `json:"createdAt"`
}

// The landmarks the island grows by itself, each by a milestone of its own.
const (
	// LandmarkPark is the park, grown by finished tasks.
	LandmarkPark = "park"
	// LandmarkHill is the hill, with a lookout on it later, grown by days in use.
	LandmarkHill = "hill"
	// LandmarkPond is the fountain, a lake with a wooden bridge later, grown by chats.
	LandmarkPond = "pond"
	// LandmarkDock is the pier, with boats moored at it later, grown by companies.
	LandmarkDock = "dock"
	// LandmarkClock is the clock tower, grown by a year in use.
	LandmarkClock = "clock"
)

// Landmark is a public place the island grows by itself as the user reaches milestones. It appears on ground as
// large as a company's plot, the most it will ever need, and grows there; it never shrinks back. The user may move it
// as a company is moved.
type Landmark struct {
	// Kind is which landmark it is (LandmarkPark); there is one of each.
	Kind string `json:"kind"`
	// Stage is how far it has grown, from 1.
	Stage int `json:"stage"`
	// At is the corner cell of its ground, in town cells like a plot's.
	At []int `json:"at"`
	// Face is the pier's: quarter turns that face its harbour, at the back (-z) of its ground, out to open sea, the
	// back facing -z, +x, +z, then -x. Always 0 for the others.
	Face      int     `json:"face,omitempty"`
	CreatedAt float64 `json:"createdAt"`
}

// PlaceStaffing is the staffing agency's Place.
const PlaceStaffing = "staffing"

// Place is where one of the island's own buildings stands once the user has moved it: so far only the staffing
// agency (PlaceStaffing). Until then it stands where it always has.
type Place struct {
	ID string `json:"id"`
	// At is the corner cell of a company-sized plot round it, in town cells like a plot's.
	At []int `json:"at"`
}

type NextStep struct {
	NodeID string `json:"nodeId"`
	Reason string `json:"reason"`
}

type AgentHandoff struct {
	Goal      string    `json:"goal"`
	Done      []string  `json:"done"`
	Outputs   []string  `json:"outputs"`
	Decisions []string  `json:"decisions"`
	Open      []string  `json:"open"`
	Next      *NextStep `json:"next,omitempty"`
}

type HumanSummary struct {
	Headline string   `json:"headline"`
	Did      []string `json:"did"`
	Outputs  []string `json:"outputs"`
	Ask      string   `json:"ask,omitempty"`
}

type Handoff struct {
	Agent  AgentHandoff `json:"agent"`
	Human  HumanSummary `json:"human"`
	Commit string       `json:"commit"`
}

type ReviewOption struct {
	ID     string `json:"id"`
	Label  string `json:"label,omitempty"`
	Detail string `json:"detail,omitempty"`
}

type Review struct {
	Kind    enum.ReviewKind `json:"kind"`
	From    enum.Status     `json:"from"`
	Prompt  string          `json:"prompt,omitempty"`
	Reason  string          `json:"reason,omitempty"` // timeout, error or environment
	Options []ReviewOption  `json:"options"`
	At      float64         `json:"at"`
	// Change is what a ReviewChange would write.
	Change *PendingChange `json:"change,omitempty"`
}

// PendingChange is a change to a blueprint, flow, model provider or employees that an employee asked for, written only
// once the user agrees. Version is what the target's version was when asked; a target that has moved on since is not
// overwritten. A change to employees has no target of its own: each in Employees carries its own version.
type PendingChange struct {
	Kind      string         `json:"kind"` // blueprint, workflow, provider or employees
	TargetID  string         `json:"targetId"`
	Name      string         `json:"name"`
	Version   string         `json:"version"`
	Lines     []ChangeLine   `json:"lines"`
	Blueprint *Blueprint     `json:"blueprint,omitempty"`
	Workflow  *Workflow      `json:"workflow,omitempty"`
	Provider  *ModelProvider `json:"provider,omitempty"`
	// KeyRef names a new API key for Provider. The key is held in memory only, never saved or sent to clients.
	KeyRef    string           `json:"keyRef,omitempty"`
	Employees []EmployeeChange `json:"employees,omitempty"`
	// Hired says who the same call already hired, for the model to be told with the user's answer.
	Hired string `json:"hired,omitempty"`
}

// EmployeeChange is what an employee asked to change about one employee; a nil field stays.
type EmployeeChange struct {
	ID          string  `json:"id"`
	Version     string  `json:"version"`
	Name        *string `json:"name,omitempty"`
	BlueprintID *string `json:"blueprintId,omitempty"`
	Model       *string `json:"model,omitempty"`
	Effort      *string `json:"effort,omitempty"`
}

// ChangeLine is one difference, for the user to read. Field says what changed: name, prompt, comment, tools, skills,
// source (a repo a blueprint brings, kept as a new source at the version in After),
// or for a flow's step (named by Node) also kind, staff, assignment, handoff, join; node and edge are a whole step or
// connection added or removed, and condition a connection's. A provider's are name, baseUrl, apiKey, prices and models.
// An employee's (named by Node) are name, blueprint, model and effort.
type ChangeLine struct {
	Field  string `json:"field"`
	Node   string `json:"node,omitempty"`
	Before string `json:"before,omitempty"`
	After  string `json:"after,omitempty"`
}

// DiffLine is one line of a file compared with an earlier version of it.
type DiffLine struct {
	Op   string `json:"op"`
	Text string `json:"text"`
}

const (
	DiffSame = "same"
	DiffAdd  = "add"
	DiffDel  = "del"
)

type LogLine struct {
	At   float64        `json:"at"`
	Kind enum.LogKind   `json:"kind"`
	Text string         `json:"text"`
	Key  string         `json:"key,omitempty"`
	Args map[string]any `json:"args,omitempty"`
}

type ChatMessage struct {
	At   float64 `json:"at"`
	From string  `json:"from"` // user, agent, or tool (in a chat: what the employee ran)
	Text string  `json:"text"`
	// Images are what the user attached, in a chat.
	Images []Attachment `json:"images,omitempty"`
	Files  []Attachment `json:"files,omitempty"`
	// By is the employee who said or ran it, in a chat; empty in older chats, where it is the one the chat was with.
	By string `json:"by,omitempty"`
	// Mentions are the employees the user's message is for, in a meeting, none being the chair alone; on an
	// employee's message, the colleague it passes the floor to.
	Mentions []string `json:"mentions,omitempty"`
	// Failed marks a reply that did not come, in a chat; SignedOut is the provider to sign in to again, when that is why.
	Failed    bool   `json:"failed,omitempty"`
	SignedOut string `json:"signedOut,omitempty"`
	// Tasks are the ones made in the chat at this message, by the user or with create_task, oldest first.
	Tasks []string `json:"tasks,omitempty"`
	// Made are the blueprints, flows and providers an employee created in the chat with this tool line, oldest first.
	Made []Made `json:"made,omitempty"`
}

// Made is something an employee created in a chat: Kind is blueprint, workflow or provider.
type Made struct {
	Kind string `json:"kind"`
	ID   string `json:"id"`
}

// ChatGuest is someone in a meeting besides the chair. Name and Look keep who it was, for when they have left.
type ChatGuest struct {
	ReplicaID string `json:"replicaId"`
	Name      string `json:"name"`
	Look      Look   `json:"look"`
	Model     string `json:"model"`
}

// ChatHandoff is where an employee handed the chat to whoever comes next: the messages before Before were theirs
// to answer, back to the handoff before it. ChatID is the chat it was copied from there; handoffs from before it was
// kept have none. Handed to the same employee, ReplicaID is also whoever comes next.
type ChatHandoff struct {
	Before    int    `json:"before"`
	ReplicaID string `json:"replicaId"`
	Name      string `json:"name"`
	ChatID    string `json:"chatId,omitempty"`
}

// ChatJoin is where an employee joined the chat, invited or mentioned: before the message at Before. It is only
// shown to the user and never reaches a model.
type ChatJoin struct {
	Before    int    `json:"before"`
	ReplicaID string `json:"replicaId"`
	Name      string `json:"name"`
}

type Talk struct {
	Messages []ChatMessage `json:"messages"`
	// ReplyAt is set while the employee writes a reply: when they started.
	ReplyAt *float64 `json:"replyAt,omitempty"`
	// Speaker is who replies, or last replied; Next are who reply after them, in a discussion held by several.
	Speaker string   `json:"speaker,omitempty"`
	Next    []string `json:"next,omitempty"`
	Ended   string   `json:"ended,omitempty"`
}

// Chat is the user talking with an employee outside any task. With guests it is a meeting, which the employee chairs.
// Each one's model never changes. Name and Look keep who it was, for when the employee has left.
// A chat with no TeamID is the airport's: it is with the airport staff, and its model and Effort can change between replies.
type Chat struct {
	ID        string `json:"id"`
	TeamID    string `json:"teamId"`
	ReplicaID string `json:"replicaId"`
	Name      string `json:"name"`
	// Title names the chat in lists; empty shows its first message. The user can rename it, or a model names it from the first message.
	Title string `json:"title,omitempty"`
	// PinnedAt is when the user pinned the chat to the top of its list; nil when it is not pinned.
	PinnedAt *float64      `json:"pinnedAt,omitempty"`
	Look     Look          `json:"look"`
	Model    string        `json:"model"`
	Effort   string        `json:"effort,omitempty"`
	Messages []ChatMessage `json:"messages"`
	Tokens   int           `json:"tokens"`
	// ReplyAt is set while the employee writes a reply: when they started.
	ReplyAt *float64 `json:"replyAt,omitempty"`
	// Question is set while the employee waits for the answer to what they asked with ask_user.
	Question *ChatQuestion `json:"question,omitempty"`
	// Change is set while the employee waits for the user to agree to a change to a blueprint or flow.
	Change *PendingChange `json:"change,omitempty"`
	// Unread is set when the employee said something the user has not opened the chat to see.
	Unread bool `json:"unread,omitempty"`
	// Compact stands in for the start of the conversation when asking the model. The conversation itself stays whole.
	Compact *ChatCompact `json:"compact,omitempty"`
	// Compacting is set while the reply being written waits for the earlier conversation to be summed up.
	Compacting bool `json:"compacting,omitempty"`
	// Handoffs are where other employees handed the chat on, oldest first.
	Handoffs []ChatHandoff `json:"handoffs,omitempty"`
	// SoloSpeaker keeps the original solo speaker on the bare chat session after guests join, even if the chair changes.
	SoloSpeaker string `json:"soloSpeaker,omitempty"`
	// Guests are the others in a meeting, in the order they joined.
	Guests []ChatGuest `json:"guests,omitempty"`
	// Joins are where guests joined once the chat was under way, oldest first.
	Joins []ChatJoin `json:"joins,omitempty"`
	// Speaker is who replies, or last replied, to the user's last message; Next are who reply after them.
	Speaker string   `json:"speaker,omitempty"`
	Next    []string `json:"next,omitempty"`
	// Context is about how many tokens the next call sends: what the model last read and wrote, and what came since.
	// It tells when to compact and shows how full the chat is.
	Context int `json:"context,omitempty"`
	// Queue is what the user said while a reply was being written, in the order it goes: the steered first.
	Queue     []QueuedMessage `json:"queue,omitempty"`
	CreatedAt float64         `json:"createdAt"`
}

// QueuedMessage waits for the reply being written to end. A steered one goes as soon as a tool call ends instead.
type QueuedMessage struct {
	ID     string       `json:"id"`
	At     float64      `json:"at"`
	Text   string       `json:"text"`
	Images []Attachment `json:"images,omitempty"`
	Files  []Attachment `json:"files,omitempty"`
	Steer  bool         `json:"steer,omitempty"`
	// Mentions are who it is for, as with a message.
	Mentions []string `json:"mentions,omitempty"`
}

// AtAirport says whether the chat is the airport's rather than a company's.
func (c *Chat) AtAirport() bool { return c.TeamID == "" }

// ChatCompact is a summary of a conversation's messages before Upto.
type ChatCompact struct {
	Upto    int    `json:"upto"`
	Summary string `json:"summary"`
}

// ChatQuestion is what an open question offers to answer with; the words of the question are a message in the chat.
type ChatQuestion struct {
	Options []string `json:"options"`
}

// TalkEnd is how the user ended a discussion: continue (to To), back (with Reason), or stop.
type TalkEnd struct {
	Kind   string `json:"kind"`
	To     string `json:"to,omitempty"`
	Reason string `json:"reason,omitempty"`
}

type SentBack struct {
	To     []string `json:"to"`
	Reason string   `json:"reason"`
}

type Rework struct {
	From   string `json:"from"`
	Reason string `json:"reason"`
}

type SubTask struct {
	ID          string      `json:"id"`
	TaskID      string      `json:"taskId"`
	NodeID      string      `json:"nodeId"`
	ParentID    *string     `json:"parentId"`
	UpstreamIDs []string    `json:"upstreamIds"`
	ReplicaID   *string     `json:"replicaId"`
	Status      enum.Status `json:"status"`
	Cancelled   bool        `json:"cancelled"`
	Progress    float64     `json:"progress"`
	CreatedAt   float64     `json:"createdAt"`
	StartedAt   *float64    `json:"startedAt,omitempty"`
	EndedAt     *float64    `json:"endedAt,omitempty"`
	Attempts    int         `json:"attempts"`
	CostUSD     float64     `json:"costUsd"`
	Tokens      int         `json:"tokens"`
	RoutedTo    []string    `json:"routedTo"`
	Routed      bool        `json:"routed"`
	ArrivedAt   float64     `json:"arrivedAt"`
	Skipped     bool        `json:"skipped,omitempty"`
	Waiting     bool        `json:"waiting"`
	Group       string      `json:"group,omitempty"`
	Round       int         `json:"round,omitempty"`
	SentBack    *SentBack   `json:"sentBack,omitempty"`
	Rework      *Rework     `json:"rework,omitempty"`
	Review      *Review     `json:"review,omitempty"`
	Talk        *Talk       `json:"talk,omitempty"`
	Meeting     *Meeting    `json:"meeting,omitempty"`
	Handoff     *Handoff    `json:"handoff,omitempty"`
	// BaseCommit is the work tree's commit when this sub-task first ran: what its handed files are compared against.
	BaseCommit string    `json:"baseCommit,omitempty"`
	Log        []LogLine `json:"log"`
	// SendBackReason is set when this run asks to send the work back; routing acts on it.
	SendBackReason string `json:"sendBackReason,omitempty"`
	// Unpriced records that the cost limit was found not to apply to this run's model.
	Unpriced bool `json:"unpriced,omitempty"`
	// In an owner-led task: the plan this run was dispatched on, which run of it this is, what the owner told it,
	// whether the owner accepted its handoff, whether its result still counts, and what its run is doing.
	PlanVersion    int    `json:"planVersion,omitempty"`
	RunGeneration  int    `json:"runGeneration,omitempty"`
	Instruction    string `json:"instruction,omitempty"`
	OwnerReview    string `json:"ownerReview,omitempty"`
	Validity       string `json:"validity,omitempty"`
	ExecutionState string `json:"executionState,omitempty"`
}

type Merge struct {
	ReplicaID *string   `json:"replicaId"`
	Conflict  bool      `json:"conflict"`
	StartedAt *float64  `json:"startedAt,omitempty"`
	EndsAt    *float64  `json:"endsAt,omitempty"`
	Log       []LogLine `json:"log"`
	// Failure is why the last try failed, while the task waits to be merged again; a new try or a new completion
	// clears it.
	Failure *MergeFailure `json:"failure,omitempty"`
}

// Why a merge failed.
const (
	// MergeUncommitted: the project folder has changes not committed to files the merge would overwrite.
	MergeUncommitted = "uncommitted"
	// MergeMoved: the target branch moved on while merging.
	MergeMoved = "moved"
	// MergeUnresolved: the target branch moved on in a way that clashes, and the clash was not resolved.
	MergeUnresolved = "unresolved"
	// MergeNoTarget: the target branch does not exist.
	MergeNoTarget = "noTarget"
	// MergeWorktreeDirty: the task's work tree has changes not committed to files the merge would overwrite.
	MergeWorktreeDirty = "worktreeDirty"
	// MergeResolveFailed: the model call resolving a clash failed.
	MergeResolveFailed = "resolveFailed"
	// MergeUnknown: none of these; Detail is all there is.
	MergeUnknown = "unknown"
)

// MergeFailure is why a merge failed, for the user to read and clear, and for the task's owner to explain.
type MergeFailure struct {
	Kind   string   `json:"kind"`
	Target string   `json:"target"`
	Files  []string `json:"files,omitempty"`  // the first few in the way
	More   int      `json:"more,omitempty"`   // how many more there are
	Reason string   `json:"reason,omitempty"` // MergeResolveFailed: what the model call said, in short
	Detail string   `json:"detail,omitempty"` // git's own words, without paths of this computer
}

// MergeBlocked is git refusing a step of a merge for a reason it was checked for: one of the Merge kinds, and the
// files in the way.
type MergeBlocked struct {
	Kind  string
	Files []string
	Err   error
}

func (b *MergeBlocked) Error() string { return b.Err.Error() }
func (b *MergeBlocked) Unwrap() error { return b.Err }

type Attachment struct {
	Name     string `json:"name"`
	URL      string `json:"url"`
	MimeType string `json:"mimeType,omitempty"`
}

type Task struct {
	ID            string         `json:"id"`
	TeamID        string         `json:"teamId"`
	Number        int            `json:"number"`
	Title         string         `json:"title"`
	Description   string         `json:"description"`
	Images        []Attachment   `json:"images"`
	Files         []Attachment   `json:"files,omitempty"`
	WorkflowID    string         `json:"workflowId"`
	OwnerID       *string        `json:"ownerId"`
	Workflow      Workflow       `json:"workflow"`
	CreatedAt     float64        `json:"createdAt"`
	DoneAt        *float64       `json:"doneAt,omitempty"`
	Stage         enum.TaskStage `json:"stage"`
	Merge         *Merge         `json:"merge,omitempty"`
	Paused        bool           `json:"paused"`
	PausedAt      *float64       `json:"pausedAt,omitempty"`
	PausedStatus  enum.Status    `json:"pausedStatus,omitempty"`
	Branch        string         `json:"branch"`
	BudgetBonus   float64        `json:"budgetBonus"`
	CostCarry     float64        `json:"costCarry"`
	TokensCarry   int            `json:"tokensCarry"`
	MergeConflict bool           `json:"mergeConflict"`
	// Origin is who made the task, when it was not the user. Older tasks have none.
	Origin *TaskOrigin `json:"origin,omitempty"`
	// Orchestration is owner when the task's owner leads it; older tasks have none and run by their flow alone.
	Orchestration string        `json:"orchestration,omitempty"`
	Coordination  *Coordination `json:"coordination,omitempty"`
}

// TaskOrigin says who made a task with create_task. Name keeps who it was, for when they are gone.
// Depth counts how many tasks led here through employees working on tasks: a chat's task is 0.
type TaskOrigin struct {
	Kind  string `json:"kind"` // employee (working on a task), chat (a company's) or airport (an airport chat)
	ID    string `json:"id"`   // the employee's or the chat's
	Name  string `json:"name"`
	Depth int    `json:"depth"`
}

// ModelPrice is USD per million tokens.
type ModelPrice struct {
	Input     float64 `json:"input"`
	Output    float64 `json:"output"`
	CacheRead float64 `json:"cacheRead"`
}

type ProviderAuth struct {
	Kind    string `json:"kind"` // apiKey or subscription
	KeyHint string `json:"keyHint,omitempty"`
	// SignedIn: a subscription is signed in and can be used.
	SignedIn bool `json:"signedIn,omitempty"`
	// Login is a sign-in under way, or the Error of the last one.
	Login *LoginPrompt `json:"login,omitempty"`
}

// LoginPrompt is what the user has to do to sign in.
type LoginPrompt struct {
	Method   string `json:"method"` // browser, device or terminal
	URL      string `json:"url,omitempty"`
	UserCode string `json:"userCode,omitempty"`
	Command  string `json:"command,omitempty"`
	Error    string `json:"error,omitempty"`
}

// ModelProvider never holds the API key itself; that is a secret kept apart, by provider id.
type ModelProvider struct {
	ID          string            `json:"id"`
	Name        string            `json:"name"`
	Kind        enum.ProviderKind `json:"kind"`
	Auth        ProviderAuth      `json:"auth"`
	BaseURL     string            `json:"baseUrl"`
	Models      []string          `json:"models"`
	ImageModels []string          `json:"imageModels,omitempty"`
	// Hidden are models the user turned off: whoever is on one still runs on it, but no list offers it. Kept when the
	// provider lists its models again, so one it drops and brings back stays off.
	Hidden []string `json:"hidden,omitempty"`
	// Thinking lists the levels each model reports it accepts, weakest first. Nil until the provider was asked.
	Thinking map[string][]string   `json:"thinking"`
	Prices   map[string]ModelPrice `json:"prices,omitempty"`
	// ContextWindow is how many tokens its models can read, as the user set it. Only kinds with no fixed size keep one;
	// 0 when it was never set.
	ContextWindow int `json:"contextWindow,omitempty"`
	// Windows is how many tokens the provider reports it runs each model at; a model it says nothing of is not in it.
	Windows map[string]int `json:"windows,omitempty"`
}

// Offered are the models a list may offer: those it lists, less the ones turned off.
func (p ModelProvider) Offered() []string {
	out := make([]string, 0, len(p.Models))
	for _, m := range p.Models {
		if !slices.Contains(p.Hidden, m) {
			out = append(out, m)
		}
	}
	return out
}

const (
	// Fixed context sizes when the provider does not report one for the model.
	ContextAnthropic = 1_000_000
	ContextOpenAI    = 1_000_000
	// ContextUnknown is assumed for a provider whose size was never set.
	ContextUnknown = 128_000
	// ContextLeast and ContextMost bound what the user may set.
	ContextLeast = 8_000
	ContextMost  = 10_000_000
)

// ContextWindow is how many tokens one of a provider's models can read: what the provider reports first, then its
// kind's fixed size, then the size the user set. An empty model asks for the provider's own size.
func ContextWindow(p ModelProvider, modelID string) int {
	switch {
	case p.Windows[modelID] > 0:
		return p.Windows[modelID]
	case p.Kind == enum.ProviderAnthropic:
		return ContextAnthropic
	case p.Kind == enum.ProviderOpenAI:
		return ContextOpenAI
	case p.ContextWindow > 0:
		return p.ContextWindow
	}
	return ContextUnknown
}

// FixedContext says whether a provider's kind decides its size, so there is none to set.
func FixedContext(kind enum.ProviderKind) bool {
	return kind == enum.ProviderAnthropic || kind == enum.ProviderOpenAI
}

// IsImageSubscription identifies the built-in subscription image service.
func IsImageSubscription(p ModelProvider) bool {
	return p.Kind == enum.ProviderOpenAI && p.Auth.Kind == "subscription"
}

// ThinkingDefault leaves how hard a model thinks to its provider. Every model takes it.
const ThinkingDefault = "default"

// SupportsImage accepts an empty model for the built-in subscription image service.
func (p ModelProvider) SupportsImage(id string) bool {
	return (IsImageSubscription(p) && id == "") || (id != "" && p.Kind == enum.ProviderCompatible && p.Auth.Kind == "apiKey" && slices.Contains(p.ImageModels, id))
}

// ModelSpec is a model as its provider describes it.
type ModelSpec struct {
	ImageGeneration bool
	ImageOnly       bool
	ID              string
	// Thinking lists the levels the model accepts, weakest first; empty when the provider doesn't say.
	Thinking []string
	// ContextWindow is how many tokens the server runs the model at; 0 when it doesn't say. Never the length the
	// model was trained to, which a server may run it well short of.
	ContextWindow int
}

// Quota is what a provider reports of its allowance. A field it doesn't report stays nil.
type Quota struct {
	// FiveHour and Weekly are how much of a subscription's 5-hour and weekly limits is used, 0 to 100.
	FiveHour *float64 `json:"fiveHour,omitempty"`
	Weekly   *float64 `json:"weekly,omitempty"`
	// FiveHourResetAt and WeeklyResetAt are when those limits start over, in Unix seconds; 0 when not reported.
	FiveHourResetAt int64 `json:"fiveHourResetAt,omitempty"`
	WeeklyResetAt   int64 `json:"weeklyResetAt,omitempty"`
	// Balance is the money left on an API key's account, in Currency (USD, CNY, ...).
	Balance  *float64 `json:"balance,omitempty"`
	Currency string   `json:"currency,omitempty"`
}

// World is everything the backend knows. Conversations stay inside the backend, so clients never get them.
type World struct {
	Preferences Preferences               `json:"preferences"`
	Now         float64                   `json:"now"`
	Seq         int                       `json:"seq"`
	Language    string                    `json:"language"`
	Teams       map[string]*Team          `json:"teams"`
	Providers   map[string]*ModelProvider `json:"providers"`
	Blueprints  map[string]*Blueprint     `json:"blueprints"`
	Sources     map[string]*Source        `json:"sources"`
	Replicas    map[string]*Replica       `json:"replicas"`
	Workflows   map[string]*Workflow      `json:"workflows"`
	Tasks       map[string]*Task          `json:"tasks"`
	SubTasks    map[string]*SubTask       `json:"subTasks"`
	Chats       map[string]*Chat          `json:"chats"`
	Ghosts      map[string]*Ghost         `json:"ghosts"`
	// Landmarks are the public places the island has grown, by kind.
	Landmarks map[string]*Landmark `json:"landmarks"`
	// Places are where the island's own buildings stand once moved, by ID (PlaceStaffing).
	Places        map[string]*Place    `json:"places"`
	Conversations map[string][]Message `json:"-"`
	// Copies are the copies from other islands made here: the hash of each request to the employee it hired, who
	// may have moved or been let go since. Kept apart from the employees, so the same request sent again never hires
	// anyone, whatever became of them.
	Copies map[string]string `json:"-"`
}

// The languages of the app and of what employees write to the user.
const (
	LanguageZh     = "zh"
	LanguageEn     = "en"
	LanguageZhHans = "zh-Hans"
	LanguageJa     = "ja"
	LanguageKo     = "ko"
)

// SourcePreset marks a blueprint built into the app. Built-in blueprints and flows have ids starting with PresetPrefix:
// they cannot be changed or deleted and are not kept in the settings files, and copies of them get ids of their own.
const (
	SourcePreset = "preset"
	PresetPrefix = "preset-"
)

func IsPresetID(id string) bool { return strings.HasPrefix(id, PresetPrefix) }

// SourcedSep joins a source's id and a file's name into the id of a blueprint or flow read from that source, as in
// src-3--reviewer for blueprints/reviewer.yaml. The app never makes such an id for anything else.
const SourcedSep = "--"

func SourcedID(sourceID, name string) string { return sourceID + SourcedSep + name }

// SourceOfID is the source a blueprint or flow was read from, by its id; "" for one that was not.
func SourceOfID(id string) string {
	src, _, found := strings.Cut(id, SourcedSep)
	if !found || IsPresetID(id) {
		return ""
	}
	return src
}

// IsLockedID says whether a blueprint or flow is kept by something other than the user: built into the app or read
// from a source. Those cannot be changed or deleted and are not kept in the settings files; copies get ids of their own.
func IsLockedID(id string) bool { return IsPresetID(id) || SourceOfID(id) != "" }

func NewWorld() *World {
	return &World{
		Language: LanguageZh, Preferences: DefaultPreferences(),
		Teams: map[string]*Team{}, Providers: map[string]*ModelProvider{}, Blueprints: map[string]*Blueprint{}, Sources: map[string]*Source{},
		Replicas: map[string]*Replica{}, Workflows: map[string]*Workflow{}, Tasks: map[string]*Task{},
		SubTasks: map[string]*SubTask{}, Chats: map[string]*Chat{}, Ghosts: map[string]*Ghost{}, Landmarks: map[string]*Landmark{}, Places: map[string]*Place{}, Conversations: map[string][]Message{},
		Copies: map[string]string{},
	}
}

// Block is one piece of a model message.
type Block struct {
	Type     enum.BlockType  `json:"type"`
	Text     string          `json:"text,omitempty"`
	ID       string          `json:"id,omitempty"` // tool call id, on calls and their results
	Name     string          `json:"name,omitempty"`
	Args     json.RawMessage `json:"args,omitempty"`
	MimeType string          `json:"mimeType,omitempty"`
	Data     string          `json:"data,omitempty"`     // base64 image, only while calling a provider
	ImageRef string          `json:"imageRef,omitempty"` // content hash in attachment storage
	IsError  bool            `json:"isError,omitempty"`
	// Raw is a block as its provider sent it (reasoning, or ChatGPT's words and calls), and Origin the provider and
	// model that wrote it. Only that provider reads Raw back, and only for the same model; every other one uses the
	// block's other fields, or skips it when it is reasoning.
	Raw    json.RawMessage `json:"raw,omitempty"`
	Origin string          `json:"origin,omitempty"`
}

type Message struct {
	Role    enum.Role `json:"role"`
	Content []Block   `json:"content"`
	// By is the employee who wrote it, in a chat, so a meeting shows each one the others' words as said to them.
	By string `json:"by,omitempty"`
	// Notes are the notes each employee was given with these words, by who was given them, shown again where they
	// were first sent so what came before stays the same for the provider's cache.
	Notes map[string]string `json:"notes,omitempty"`
}

type ToolSpec struct {
	Name        string          `json:"name"`
	Description string          `json:"description"`
	Parameters  json.RawMessage `json:"parameters"`
}

type ModelRequest struct {
	// Cwd is the working directory, and Session names the conversation; providers may reuse what they
	// keep for it between calls.
	Cwd      string
	Session  string
	Model    string
	Effort   string
	System   string
	Messages []Message
	Tools    []ToolSpec
}

type ModelUsage struct {
	Input     int
	Output    int
	CacheRead int // part of Input; meaningful only when CacheReadKnown
	// CacheReadKnown says the provider reported its cache reads, so a CacheRead of 0 is a miss rather than unknown.
	CacheReadKnown bool
	// CacheWrite is the part of Input written to the cache; meaningful only when CacheWriteKnown.
	CacheWrite      int
	CacheWriteKnown bool
}

// ModelReply is a finished model call. Tool calls and text are in Content.
type ModelReply struct {
	Content []Block
	Usage   ModelUsage
	// Truncated means the model ran out of output tokens; its tool calls were dropped.
	Truncated bool
}

// ToolResult is what a tool tells the model. Stop ends the run once the result is recorded.
type ToolResult struct {
	Text    string
	IsError bool
	Stop    bool
	// After runs once the results of the tools before it are recorded, when Stop is set. What the user can answer
	// opens here, so that the answer cannot come ahead of those results.
	After func()
	// MimeType and Data carry an image for the model to see, as base64, alongside Text.
	MimeType string
	Data     string
}

// Doc is one stored entity, as JSON.
type Doc struct {
	Kind string
	ID   string
	Data []byte
}
