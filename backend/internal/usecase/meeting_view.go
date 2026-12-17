package usecase

import (
	_ "embed"
	"errors"
	"io"
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"github.com/yanun0323/Team-Work/internal/model"
	"github.com/yanun0323/Team-Work/internal/model/enum"
)

// Input patterns, not translated UI strings. Accept all supported languages
// regardless of the interface language. An unrecognized request stays isolated.
//
//go:embed meeting_directives.txt
var meetingDirectives string

var sequentialDirective = regexp.MustCompile("(?i)^(?:" + strings.ReplaceAll(strings.TrimSpace(meetingDirectives), "\n", "|") + ")")
var mentionsAll = regexp.MustCompile(`(?:^|[^\w])@All\b`)

// Only match an explicit opening directive after the addressees. Employee
// names can contain spaces and one name can be a prefix of another.
func sequentialWork(text string, names map[string]string) bool {
	line := strings.TrimSpace(text)
	for strings.HasPrefix(line, "@") {
		sign := ""
		if strings.HasPrefix(line, "@All") {
			sign = "@All"
		}
		for _, name := range names {
			if len(name)+1 > len(sign) && strings.HasPrefix(line, "@"+name) {
				sign = "@" + name
			}
		}
		if sign == "" {
			return false
		}
		line = strings.TrimLeft(line[len(sign):], " \t\r\n,，、:：")
	}
	return sequentialDirective.MatchString(line)
}

// meetingView projects the single chronological log into each reader's append order.
// A poll starts with a user question, followed by contiguous exchanges tagged with
// that question's public position. Replay own exchanges first, then peer answers
// only for closed polls. No model metadata or mutations escape into the log.
func meetingView(conv []model.Message, speaker string, active int) []model.Message {
	first := slices.IndexFunc(conv, func(m model.Message) bool { return m.Poll != 0 || m.Review })
	if first < 0 {
		return conv
	}
	out := make([]model.Message, first, len(conv))
	copy(out, conv)
	for i := first; i < len(conv); {
		p := conv[i].Poll
		if p == 0 {
			m := conv[i]
			if m.By != speaker && privateDecision(m) {
				i++
				continue
			}
			m.Review = false
			out = append(out, m)
			i++
			continue
		}
		start := i
		for ; i < len(conv) && conv[i].Poll == p; i++ {
			m := conv[i]
			if m.By == "" || m.By == speaker {
				m.Poll = 0
				out = append(out, m)
			}
		}
		if p != active {
			for _, m := range conv[start:i] {
				if m.By != "" && m.By != speaker && m.Role == enum.RoleAssistant {
					m.Poll = 0
					out = append(out, m)
				}
			}
		}
	}
	return out
}

const independentNote = "[Meeting] Independent round. Answer the user's request yourself, using only read-only investigation. Do not coordinate, pass, ask the user, change anything, or assume anyone else's findings. Finish with your own answer, evidence and uncertainties. The other independent answers will be shared afterwards."

// publishedHistory is shared by meeting summaries and handoffs. A new solo
// chat may also keep its recipient's own tool exchanges. Never copy private
// meeting instructions, provider-specific raw responses or other members' tools.
func publishedHistory(conv []model.Message, recipient string) []model.Message {
	out := make([]model.Message, 0, len(conv))
	for _, m := range conv {
		if noteOnly(m) || privateDecision(m) {
			continue
		}
		m.Poll, m.Review, m.Notes = 0, false, nil
		if recipient != "" && m.By == recipient {
			out = append(out, m)
			continue
		}
		if m.Role == enum.RoleUser {
			if m.By == "" && !isJobsMessage(m) && len(m.Content) > 0 && m.Content[0].Type != enum.BlockToolResult {
				out = append(out, m)
			}
			continue
		}
		var words []model.Block
		for _, b := range m.Content {
			if b.Type == enum.BlockText && b.Text != "" {
				words = append(words, model.Block{Type: enum.BlockText, Text: b.Text})
			}
		}
		if len(words) > 0 {
			m.Content = words
			out = append(out, m)
		}
	}
	return out
}

// A meeting's output folder also holds other people's private results and
// possibly results from after the fork. Only carry files the retained tools used.
func copyMeetingOutputs(from, to string, copied []model.Message) error {
	files, err := os.ReadDir(from)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	for _, file := range files {
		if !file.Type().IsRegular() {
			continue
		}
		path := filepath.Join(from, file.Name())
		if !slices.ContainsFunc(copied, func(m model.Message) bool {
			return slices.ContainsFunc(m.Content, func(b model.Block) bool { return b.Type == enum.BlockToolResult && strings.Contains(b.Text, path) })
		}) {
			continue
		}
		if err := os.MkdirAll(to, 0700); err != nil {
			return err
		}
		if err := copyMeetingOutput(path, filepath.Join(to, file.Name())); err != nil {
			return err
		}
	}
	return nil
}

func copyMeetingOutput(from, to string) error {
	src, err := os.Open(from)
	if err != nil {
		return err
	}
	defer src.Close()
	dst, err := os.OpenFile(to, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	_, err = io.Copy(dst, src)
	return errors.Join(err, dst.Close())
}

// Pin every participant's instructions on the same question, not on the preceding
// employee's answer. A retry keeps its original instructions.
func pinPollNote(conv []model.Message, speaker, note string) int {
	i := len(conv) - 1
	for i > 0 && conv[i-1].Poll == conv[i].Poll {
		i--
	}
	if conv[i].Notes[speaker] != "" {
		return -1
	}
	notes := maps.Clone(conv[i].Notes)
	if notes == nil {
		notes = make(map[string]string)
	}
	notes[speaker] = note
	conv[i].Notes = notes
	return i
}

// A private note starts a fresh visibility window. It is not another user message,
// and the reviewer keeps their own Session and their original independent answer.
func (e *Engine) reviewPoll(c *model.Chat, in chatRun) {
	if in.poll <= 0 || in.poll > len(c.Messages) || len(c.Next) != 0 || len(c.Queue) != 0 {
		return
	}
	q := c.Messages[in.poll-1]
	speakers := e.speakersFor(c, q.Mentions)
	if len(speakers) < 2 || speakers[len(speakers)-1] != in.speaker {
		return
	}
	instruction := "[Meeting] Review the now shared independent answers. You already answered. If nothing else is needed, return exactly MEETING_DONE and nothing else (not shown). Otherwise pass to one participant for a concrete check, unresolved disagreement or unfinished work. Do not repeat an answer."
	if maySynthesize(c, in.speaker) {
		instruction += " As chair you may instead write a concise synthesis when useful or requested. Resolve by evidence and preserve material disagreements."
	} else {
		instruction += " Do not write a synthesis. Either pass or return MEETING_DONE."
	}
	note := chatNote(e.w.Language, e.roundNote(c, in.speaker)+"\n"+instruction)
	e.w.Conversations[c.ID] = append(e.w.Conversations[c.ID], model.Message{Role: enum.RoleUser, Review: true, By: in.speaker, Notes: map[string]string{in.speaker: note}})
	e.dirty[c.ID] = true
	c.Next = []string{in.speaker}
}

func maySynthesize(c *model.Chat, speaker string) bool {
	for i := len(c.Messages) - 1; i >= 0; i-- {
		if c.Messages[i].From == "user" {
			return speaker == c.ReplicaID && mentionsAll.MatchString(c.Messages[i].Text)
		}
	}
	return false
}

// Only the chair's @All synthesis is a public final reply. Keep silent
// decisions in the reviewer's own history so the user's next message cannot
// merge into (and invalidate) the previous request's last turn.
func privateDecision(m model.Message) bool {
	return m.Review && m.Role == enum.RoleAssistant && !slices.ContainsFunc(m.Content, func(b model.Block) bool { return b.Type == enum.BlockToolCall })
}

func reviewDone(content []model.Block) bool {
	var text strings.Builder
	for _, b := range content {
		if b.Type == enum.BlockText {
			text.WriteString(b.Text)
		}
	}
	return strings.EqualFold(strings.TrimSpace(text.String()), "MEETING_DONE")
}
