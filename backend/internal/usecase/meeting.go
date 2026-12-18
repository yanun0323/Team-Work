package usecase

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strings"

	"github.com/yanun0323/Team-Work/internal/adapter"
	"github.com/yanun0323/Team-Work/internal/i18n"
	"github.com/yanun0323/Team-Work/internal/model"
	"github.com/yanun0323/Team-Work/internal/model/enum"
)

// maxChatPeople keeps a meeting's rounds within reason: each message can ask every model in it.
const maxChatPeople = 6

// chatHas says whether an employee is the chair or a guest of a chat, whether or not they have left since.
func chatHas(c *model.Chat, replicaID string) bool {
	return replicaID == c.ReplicaID || slices.ContainsFunc(c.Guests, func(g model.ChatGuest) bool { return g.ReplicaID == replicaID })
}

// checkInvite refuses to bring into a chat whoever cannot join it: someone of another company, or one too many.
func (e *Engine) checkInvite(c *model.Chat, ids []string) error {
	if len(ids) == 0 {
		return nil
	}
	if c.AtAirport() {
		return model.Errorf(model.CodeInvalid, "機場的對話不能邀請員工")
	}
	people := 1 + len(c.Guests)
	for i, id := range ids {
		if chatHas(c, id) || slices.Contains(ids[:i], id) {
			continue
		}
		if r := e.w.Replicas[id]; !model.WorksIn(r, c.TeamID) {
			return model.Errorf(model.CodeNotFound, "找不到公司或員工")
		}
		if people++; people > maxChatPeople {
			return model.Errorf(model.CodeInvalid, "一個對話最多 %d 位員工", maxChatPeople)
		}
	}
	return nil
}

// invite brings into a chat those not in it yet, after checkInvite. With before at 0 or more, the chat shows they
// joined there; those it starts with did not join.
func (e *Engine) invite(c *model.Chat, ids []string, before int) {
	for _, id := range ids {
		if r := e.w.Replicas[id]; r != nil && !chatHas(c, id) {
			if len(c.Guests) == 0 && before >= 0 {
				c.SoloSpeaker = c.ReplicaID
			}
			c.Guests = append(c.Guests, model.ChatGuest{ReplicaID: r.ID, Name: r.Name, Look: r.Look, Model: r.Model})
			if before >= 0 {
				c.Joins = append(c.Joins, model.ChatJoin{Before: before, ReplicaID: r.ID, Name: r.Name})
			}
		}
	}
}

// keepMarks has the lines between messages stay within the first n messages, after the rest are taken back.
func keepMarks(c *model.Chat, n int) {
	for i := range c.Handoffs {
		c.Handoffs[i].Before = min(c.Handoffs[i].Before, n)
	}
	for i := range c.Joins {
		c.Joins[i].Before = min(c.Joins[i].Before, n)
	}
}

// speakersFor are who reply to a message, in turn: those it mentions, in that order, or else the chair alone. "@All"
// comes as everyone mentioned, the chair last to sum up. Those who left are skipped. The airport staff are "".
func (e *Engine) speakersFor(c *model.Chat, mentions []string) []string {
	if c.AtAirport() {
		return []string{""}
	}
	var out []string
	add := func(id string) {
		if e.w.Replicas[id] != nil && chatHas(c, id) && !slices.Contains(out, id) {
			out = append(out, id)
		}
	}
	for _, id := range mentions {
		add(id)
	}
	if len(mentions) == 0 {
		add(c.ReplicaID)
	}
	return out
}

// actorOf is who may act outside the chat on a message: change blueprints, employees and providers, ask the user.
// Only one does each round: the one it mentions alone, or else the chair.
func actorOf(c *model.Chat, mentions []string) string {
	if len(mentions) == 1 {
		return mentions[0]
	}
	return c.ReplicaID
}

// roundActor is the actor of the round under way, from the user's last message.
func roundActor(c *model.Chat) string {
	for i := len(c.Messages) - 1; i >= 0; i-- {
		if c.Messages[i].From == "user" {
			return actorOf(c, c.Messages[i].Mentions)
		}
	}
	return c.ReplicaID
}

// chatNames are the names of everyone who has replied in a chat or is in it.
func (e *Engine) chatNames(c *model.Chat) map[string]string {
	names := map[string]string{}
	if len(c.Handoffs) > 0 {
		for _, m := range c.Messages {
			if m.By != "" && names[m.By] == "" {
				names[m.By] = e.chatSpeaker(c, m.By)
			}
		}
	}
	for _, h := range c.Handoffs {
		names[h.ReplicaID] = h.Name
	}
	for _, g := range c.Guests {
		names[g.ReplicaID] = e.chatSpeaker(c, g.ReplicaID)
	}
	names[c.ReplicaID] = e.chatSpeaker(c, c.ReplicaID)
	return names
}

// beginRound has the user's message heard and the first of those it is for reply; the rest follow in turn.
func (e *Engine) beginRound(c *model.Chat, text string, images, files []model.Attachment, mentions []string) error {
	if err := e.loadConversation(c.ID); err != nil {
		return err
	}
	if err := e.checkInvite(c, mentions); err != nil {
		return err
	}
	// after the message that mentions them; those the first message mentions start the chat, so did not join
	before := len(c.Messages) + 1
	if len(c.Messages) == 0 {
		before = -1
	}
	e.invite(c, mentions, before)
	speakers := e.speakersFor(c, mentions)
	if len(speakers) == 0 {
		return model.Errorf(model.CodeInvalid, "對話裡沒有人可以回覆")
	}
	spec, err := e.chatSpec(c, speakers[0])
	if err != nil {
		return err
	}
	if err := e.saveAttachments(c.ID, files); err != nil {
		return err
	}
	images, err = e.storeImages(images)
	if err != nil {
		return err
	}
	e.chatHears(c, text, images, files, mentions)
	if len(speakers) > 1 && !sequentialWork(text, e.chatNames(c)) {
		conv := e.w.Conversations[c.ID]
		conv[len(conv)-1].Poll = len(c.Messages)
	}
	c.Next = speakers[1:]
	e.launchChat(c, speakers[0], spec)
	return nil
}

// nextSpeaker has the next one in the round reply, after the one before ended or failed. It stops while the chat
// waits on the user, who answers with a message of their own or goes on from the card.
func (e *Engine) nextSpeaker(c *model.Chat) bool {
	if c.Question != nil || c.Change != nil {
		return false
	}
	if len(c.Next) > 0 {
		if err := e.loadConversation(c.ID); err != nil {
			e.chatSays(c, i18n.T("（回覆失敗：%s）", safeText(err)))
			c.Messages[len(c.Messages)-1].Failed = true
			return false
		}
	}
	for len(c.Next) > 0 {
		id := c.Next[0]
		c.Next = slices.Clone(c.Next[1:])
		if e.w.Replicas[id] == nil {
			continue
		}
		spec, err := e.chatSpec(c, id)
		if err != nil {
			e.log.Warn().Err(err).Str("chat", c.ID).Msg("next speaker")
			continue
		}
		// what the one before left unfinished is closed, as the model refuses a call without a result
		conv := e.w.Conversations[c.ID]
		closed := answerPending(conv, "", "")
		if len(closed) > len(conv) {
			closed[len(closed)-1].By = c.Speaker
		}
		e.w.Conversations[c.ID] = closed
		e.dirty[c.ID] = true
		e.launchChat(c, id, spec)
		return true
	}
	return false
}

// InviteToChat brings an employee of the chat's company into it, as mentioning them would, while nobody is replying.
// They see the whole chat so far.
func (e *Engine) InviteToChat(id, replicaID string) error {
	return e.do(func() error {
		c := e.w.Chats[id]
		if c == nil {
			return model.Errorf(model.CodeNotFound, "找不到對話")
		}
		if c.ReplyAt != nil || c.Change != nil {
			return model.Errorf(model.CodeInvalid, "員工還在回覆")
		}
		ids := []string{replicaID}
		if err := e.checkInvite(c, ids); err != nil {
			return err
		}
		e.invite(c, ids, len(c.Messages))
		return nil
	})
}

// SetChatChair has a guest chair the meeting: they act for it when nobody is mentioned alone, and sum up last.
func (e *Engine) SetChatChair(id, replicaID string) error {
	return e.do(func() error {
		c := e.w.Chats[id]
		if c == nil {
			return model.Errorf(model.CodeNotFound, "找不到對話")
		}
		at := slices.IndexFunc(c.Guests, func(g model.ChatGuest) bool { return g.ReplicaID == replicaID })
		if at < 0 || e.w.Replicas[replicaID] == nil {
			return model.Errorf(model.CodeNotFound, "找不到公司或員工")
		}
		if c.ReplyAt != nil || c.Change != nil {
			return model.Errorf(model.CodeInvalid, "員工還在回覆")
		}
		g := c.Guests[at]
		c.Guests[at] = model.ChatGuest{ReplicaID: c.ReplicaID, Name: c.Name, Look: c.Look, Model: c.Model}
		c.ReplicaID, c.Name, c.Look, c.Model, c.Effort = g.ReplicaID, g.Name, g.Look, g.Model, ""
		return nil
	})
}

const toolChatPass = "pass_to_colleague"

// A pass belongs to this reply only. Stopping the run discards it; queued user words take precedence.
type chatPass struct {
	to      string
	steered bool
}

// A pass is the whole reply only when it is the sole tool call.
func solePass(content []model.Block) *model.Block {
	var pass *model.Block
	for i := range content {
		if content[i].Type != enum.BlockToolCall {
			continue
		}
		if pass != nil || content[i].Name != toolChatPass {
			return nil
		}
		pass = &content[i]
	}
	return pass
}

func (e *Engine) chatPassTool(in chatRun, pass *chatPass) adapter.Tool {
	return funcTool{model.ToolSpec{Name: toolChatPass, Description: "End your reply and give one other participant the floor. Call alone. The chat shows @their name followed by message; do not repeat it. Use a participant ID from the latest meeting note.",
		Parameters: json.RawMessage(`{"type":"object","properties":{"replica_id":{"type":"string","description":"One other participant's ID"},"message":{"type":"string","minLength":1,"description":"Your public reply, ending with what you need from them, without their name"}},"required":["replica_id","message"]}`)},
		func(_ context.Context, _ string, raw json.RawMessage) model.ToolResult {
			var a struct {
				ID      string `json:"replica_id"`
				Message string `json:"message"`
			}
			if json.Unmarshal(raw, &a) != nil || strings.TrimSpace(a.Message) == "" {
				return toolError("provide one participant ID and a concrete message")
			}
			result := model.ToolResult{Stop: true}
			if !e.applyChat(in, func(c *model.Chat) {
				switch {
				case len(c.Next) > 0:
					result = toolError("the remaining speakers reply after you and read your reply: write to them there and finish normally")
				case pass.steered:
					result = toolError("the user has intervened; answer their message directly")
				case len(c.Queue) > 0: // End this reply so the user's message goes next.
				case a.ID == "" || a.ID == in.speaker || !chatHas(c, a.ID) || !model.WorksIn(e.w.Replicas[a.ID], c.TeamID):
					result = toolError("choose one other current participant by ID")
				default:
					conv := e.w.Conversations[c.ID]
					call := solePass(conv[len(conv)-1].Content)
					if call == nil {
						result = toolError("call pass_to_colleague alone, after other tools finish")
						return
					}
					e.chatToolSays(c, "@"+e.chatSpeaker(c, a.ID)+" "+strings.TrimSpace(a.Message))
					// the chat draws a name in a reply as a mention only where it calls someone, as a pass does
					c.Messages[len(c.Messages)-1].Mentions = []string{a.ID}
					// Unlike ask_user this call is complete; revisiting the speaker must not ask them to retry it.
					e.w.Conversations[c.ID] = append(conv, model.Message{Role: enum.RoleUser, By: in.speaker, Content: []model.Block{{Type: enum.BlockToolResult, ID: call.ID, Name: toolChatPass, Text: "Passed to the requested colleague."}}})
					pass.to = a.ID
				}
			}) {
				return toolError("this reply is no longer active")
			}
			return result
		}}
}

// meetingRule tells an employee in a meeting how the replies go round. It stays the same from round to round, so
// their provider's cache of the request's start holds; what changes comes in roundNote.
func meetingRule(name string) string {
	return "In this chat you are " + name + ". When a [Meeting] note is present, the following rules apply. " +
		"Use the latest meeting note: independent answers are collected before discussion. In an independent round work alone and finish normally without passing. " +
		"What another employee said comes to you as a user message starting with their name in brackets, like \"[Ada] ...\": " +
		"it is theirs, not the user's. " + othersRule +
		"In a sequential round colleagues after you will read your reply. Newly shared independent answers are peers' original views, not reactions to yours. " +
		"When you reply last, pass the floor to one colleague with pass_to_colleague whenever that moves the user's request forward: a colleague is better placed for part of it, your work needs their check, you question or disagree with what they said, or the user asked you to discuss or go back and forth. " +
		"Whoever gets the floor replies last in turn, and passes it back or on the same way. " +
		"Stop when the request is met or no further evidence is available. Keep material disagreements; ask the user when a decision is theirs. Do not pursue unanimity. " +
		"A mention in ordinary text does not pass the floor. Do not pass for thanks, agreement or status alone. A pass grants no additional authority. " +
		"Only one employee a round may create or change blueprints, employees and providers, or use ask_user. Anyone else asks the user in their reply, and leaves such changes to that employee: pass them the floor if you reply last, or else say what is needed. " +
		"Only the latest [Meeting] note applies. Independent answers have no speaking order or action authority.\n"
}

// roundNote is what an employee in a meeting needs to know about the round under way: who is there, who replies
// before and after them, and who may act outside the chat. It goes at the end of the user's latest message.
func (e *Engine) roundNote(c *model.Chat, speaker string) string {
	if len(c.Guests) == 0 {
		return ""
	}
	names := e.chatNames(c)
	who := func(id string) string {
		switch {
		case id == speaker && id == c.ReplicaID:
			return names[id] + " (you, chair)"
		case id == speaker:
			return names[id] + " (you)"
		case id == c.ReplicaID:
			return names[id] + " (chair)"
		}
		return names[id]
	}
	var here, roster []string
	for _, id := range append([]string{c.ReplicaID}, guestIDs(c)...) {
		if r := e.w.Replicas[id]; model.WorksIn(r, c.TeamID) {
			here = append(here, who(id))
			info := id
			if bp := e.w.Blueprints[r.BlueprintID]; bp != nil {
				info += ", " + bp.Name
			}
			roster = append(roster, fmt.Sprintf("%s (%s)", r.Name, info))
		}
	}
	// A pass starts another round within the same user turn. Its previous speakers
	// are history, not participants waiting for another reply.
	var round []string
	for i := len(c.Messages) - 1; i >= 0 && c.Messages[i].From != "user"; i-- {
		if len(c.Messages[i].Mentions) != 0 {
			break
		}
		if by := c.Messages[i].By; by != "" && by != speaker && !slices.Contains(round, by) {
			round = append([]string{by}, round...)
		}
	}
	round = append(round, speaker)
	round = append(round, c.Next...)
	order := make([]string, len(round))
	for i, id := range round {
		order[i] = who(id)
	}
	actor := "you"
	if a := roundActor(c); a != speaker {
		actor = names[a]
	}
	return fmt.Sprintf("Participants (ID, blueprint): %s.\n[Meeting] In it: %s. This round replies, in order: %s. This round %s may act outside the chat.",
		strings.Join(roster, ", "), strings.Join(here, ", "), strings.Join(order, ", "), actor)
}

// chatNote is what goes at the end of the user's latest words in a chat: the language reminder, then the round's note in a meeting.
func chatNote(language, round string) string {
	if round == "" {
		return languageNote(language)
	}
	return languageNote(language) + "\n" + round
}

// pinNote keeps a note with the latest words the one replying hears, the user's or another's in a meeting, so every
// later request shows it where it was first sent: moving it to the newest words each round would change what came
// before, and the provider's cache of the conversation would be lost. It changes conv in place and returns the index
// it changed, or -1.
func pinNote(conv []model.Message, speaker, note string) int {
	if note == "" {
		return -1
	}
	for i := len(conv) - 1; i >= 0; i-- {
		m := conv[i]
		if !heard(m, speaker) {
			continue
		}
		if m.Notes[speaker] == note {
			return -1
		}
		notes := make(map[string]string, len(m.Notes)+1)
		for k, v := range m.Notes {
			notes[k] = v
		}
		notes[speaker] = note
		m.Notes = notes
		conv[i] = m
		return i
	}
	return -1
}

// pinMeetingNote only adds context at the tail. A retry or continuation may have no new words
// to pin it to; keep a private note-only message rather than changing an earlier request.
func pinMeetingNote(conv []model.Message, speaker, note string) ([]model.Message, int) {
	if note == "" || len(conv) == 0 {
		return conv, -1
	}
	at := len(conv) - 1
	last := conv[at]
	if last.Notes[speaker] == note {
		return conv, -1
	}
	if heard(last, speaker) && last.Notes[speaker] == "" {
		return conv, pinNote(conv, speaker, note)
	}
	// No need to repeat an unchanged note when continuing after tools.
	for i := at; i >= 0; i-- {
		if old := conv[i].Notes[speaker]; old != "" {
			if old == note {
				return conv, -1
			}
			break
		}
	}
	return append(conv, model.Message{Role: enum.RoleUser, Notes: map[string]string{speaker: note}}), len(conv)
}

func noteOnly(m model.Message) bool {
	return m.Role == enum.RoleUser && len(m.Content) == 0 && len(m.Notes) > 0
}

// heard says whether a message is words the speaker hears from someone: the user's, or what another said in a meeting.
func heard(m model.Message, speaker string) bool {
	switch m.Role {
	case enum.RoleUser:
		return slices.ContainsFunc(m.Content, func(b model.Block) bool { return b.Type == enum.BlockText })
	case enum.RoleAssistant:
		return m.By != "" && m.By != speaker && slices.ContainsFunc(m.Content, func(b model.Block) bool {
			return b.Type == enum.BlockText && strings.TrimSpace(b.Text) != ""
		})
	}
	return false
}

// seesNoted is what the one replying reads with the note they were given: pinned where it was first sent, or at the
// end of the user's latest words when a summary has taken the words it was pinned to.
func seesNoted(conv []model.Message, speaker, note string, names map[string]string) []model.Message {
	if note != "" && !slices.ContainsFunc(conv, func(m model.Message) bool { return m.Notes[speaker] == note }) {
		return withNote(chatSees(conv, speaker, names), note)
	}
	return chatSees(conv, speaker, names)
}

// withNote puts a note at the end of the user's latest words, on a copy, leaving what came before as it was sent.
func withNote(conv []model.Message, note string) []model.Message {
	if note == "" {
		return conv
	}
	for i := len(conv) - 1; i >= 0; i-- {
		m := conv[i]
		if m.Role != enum.RoleUser || !slices.ContainsFunc(m.Content, func(b model.Block) bool { return b.Type == enum.BlockText }) {
			continue
		}
		out := slices.Clone(conv)
		m.Content = append(slices.Clone(m.Content), model.Block{Type: enum.BlockText, Text: note})
		out[i] = m
		return out
	}
	return conv
}

func guestIDs(c *model.Chat) []string {
	out := make([]string, len(c.Guests))
	for i, g := range c.Guests {
		out[i] = g.ReplicaID
	}
	return out
}

// chatSees is the conversation as one employee reads it: what others said comes as said to them, marked with who
// said it, and the tools they ran are left out. Untagged messages, from before chats said who wrote what, are theirs.
func chatSees(conv []model.Message, speaker string, names map[string]string) []model.Message {
	theirs := func(m model.Message) bool { return m.By == "" || m.By == speaker }
	noted := func(m model.Message) model.Message {
		if note := m.Notes[speaker]; note != "" {
			m.Content = append(slices.Clip(m.Content), model.Block{Type: enum.BlockText, Text: note})
		}
		m.Notes = nil // the provider gets the words, not who was told what
		return m
	}
	if !slices.ContainsFunc(conv, func(m model.Message) bool { return m.Role == enum.RoleAssistant && !theirs(m) }) {
		if !slices.ContainsFunc(conv, func(m model.Message) bool { return m.Notes != nil }) {
			return conv
		}
		out := slices.Clone(conv)
		for i := range out {
			out[i] = noted(out[i])
		}
		return slices.DeleteFunc(out, func(m model.Message) bool { return len(m.Content) == 0 })
	}
	calls := map[string]bool{}
	var out []model.Message
	add := func(m model.Message) {
		if len(m.Content) == 0 {
			return
		}
		if n := len(out); n > 0 && out[n-1].Role == m.Role { // the turns have to alternate
			out[n-1].Content = append(slices.Clip(out[n-1].Content), m.Content...)
			return
		}
		out = append(out, m)
	}
	for _, m := range conv {
		switch {
		case m.Role == enum.RoleAssistant && theirs(m):
			for _, b := range m.Content {
				if b.Type == enum.BlockToolCall {
					calls[b.ID] = true
				}
			}
			add(m)
		case m.Role == enum.RoleAssistant:
			var words []string
			for _, b := range m.Content {
				if b.Type == enum.BlockText && strings.TrimSpace(b.Text) != "" {
					words = append(words, b.Text)
				}
			}
			if len(words) > 0 {
				name := names[m.By]
				if name == "" {
					name = "a former colleague"
				}
				add(noted(model.Message{Role: enum.RoleUser, Content: userText("[" + name + "] " + strings.Join(words, "\n\n")).Content, Notes: m.Notes}))
			}
		default:
			kept := model.Message{Role: m.Role, By: m.By}
			for _, b := range m.Content {
				if b.Type != enum.BlockToolResult || (theirs(m) && calls[b.ID]) {
					kept.Content = append(kept.Content, b)
				}
			}
			if len(kept.Content) > 0 || noteOnly(m) {
				kept.Notes = m.Notes
				kept = noted(kept)
			}
			add(kept)
		}
	}
	return out
}

// actsOutside says whether a tool reaches outside the chat, which only the round's actor may do.
func actsOutside(name string) bool {
	switch name {
	case toolAskUser, toolSaveSetting, toolSaveBlueprint, toolSaveWorkflow, toolSaveProvider, toolSaveEmployees:
		return true
	}
	return false
}

// refusedTool is a tool offered to someone in a meeting who may not use it this round.
type refusedTool struct {
	spec  model.ToolSpec
	actor string
}

func (t refusedTool) Spec() model.ToolSpec { return t.spec }
func (t refusedTool) Run(context.Context, string, json.RawMessage) model.ToolResult {
	return toolError("only %s may do this in this round: ask the user in your reply; for a change, pass them the floor if you reply last, or else say what is needed", t.actor)
}

// sees is the conversation as the one replying reads it, with the round's note.
func (in chatRun) sees(conv []model.Message) []model.Message {
	return seesNoted(meetingView(conv, in.speaker, in.poll), in.speaker, in.note, in.names)
}
