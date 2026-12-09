package usecase

import (
	"context"
	"encoding/json"
	"slices"
	"sync/atomic"
	"time"

	"github.com/yanun0323/Team-Work/internal/model"
	"github.com/yanun0323/Team-Work/internal/model/enum"
	"github.com/yanun0323/Team-Work/internal/semantic"
)

// FailJobLookups has no background command's process group be looked up while failing is set, and End and Close
// wait endWait for what they stop, for a test. Call it before any command starts.
func (e *Engine) FailJobLookups(failing *atomic.Bool, endWait time.Duration) {
	e.jobs.FailLookups(failing, endWait)
}

// JobsRunning is the ids of the background commands still known to run, in every scope starting with prefix.
func (e *Engine) JobsRunning(prefix string) []string { return e.jobs.RunningUnder(prefix) }

// OutputRoot is where the command output of a chat is kept.
func (e *Engine) OutputRoot(id string) string { return e.outputRoot(id) }

// ForgetModelsAsked has every provider be taken as asked for its models long ago, for a test.
func (e *Engine) ForgetModelsAsked() {
	e.mu.Lock()
	defer e.mu.Unlock()
	clear(e.modelsAt)
}

// SetRetryDelay shortens the wait before a passing model failure is tried again, for all the tests at once: call it
// from TestMain, before any test runs.
func SetRetryDelay(d time.Duration) { retryDelay = d }

// Remember gives an employee a note of their own from outside any run, for a test.
func (e *Engine) Remember(replicaID, text string) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.remember("", &replicaID, scopeMine, text, "test", "")
	e.settle()
}

// RememberFor gives company teamID a note written by replicaID from outside any run, for a test.
func (e *Engine) RememberFor(teamID, replicaID, text string) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.remember(teamID, &replicaID, scopeCompany, text, "test", "")
	e.settle()
}

// Conversation is what the model was told and said in a chat, for a test.
func (e *Engine) Conversation(id string) []model.Message {
	e.mu.Lock()
	defer e.mu.Unlock()
	if err := e.loadConversation(id); err != nil {
		return nil
	}
	return slices.Clone(e.w.Conversations[id])
}

// SetRankNotes puts a stand-in for the model's ranking of memory notes, for a test.
func (e *Engine) SetRankNotes(f func(ctx context.Context, query string, notes []semantic.Note) ([]string, bool)) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.rankNotes = f
}

// SearchMemory is search_memory as replicaID calls it in company teamID, for a test.
func (e *Engine) SearchMemory(teamID, replicaID, query string) model.ToolResult {
	raw, _ := json.Marshal(map[string]string{"query": query})
	return e.searchMemoryTool(func() (string, *string) { return teamID, &replicaID }).Run(context.Background(), "", raw)
}

// AddReplies saves a chat in a company where an employee replied n times, without growing what replies grow, as a
// version from before the park grew by replies left it.
func (e *Engine) AddReplies(teamID, replicaID string, n int) error {
	return e.do(func() error {
		id := e.uid("chat")
		c := &model.Chat{ID: id, TeamID: teamID, ReplicaID: replicaID, Title: id, CreatedAt: e.w.Now}
		for range n {
			c.Messages = append(c.Messages, model.ChatMessage{From: "user", Text: "嗨", At: e.w.Now},
				model.ChatMessage{From: "agent", By: replicaID, Text: "好", At: e.w.Now})
		}
		e.w.Chats[id] = c
		return nil
	})
}

// RenameWaitingCall renames the tool call a chat's conversation last made, as a conversation saved before the tool
// was renamed has it.
func (e *Engine) RenameWaitingCall(chatID, name string) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.loadConversation(chatID) != nil {
		return
	}
	conv := e.w.Conversations[chatID]
	for i := len(conv) - 1; i >= 0; i-- {
		for j, b := range conv[i].Content {
			if b.Type == enum.BlockToolCall {
				conv[i].Content[j].Name = name
				e.dirty[chatID] = true
				return
			}
		}
	}
}

// FreeSpot is the corner of the first plot a new company would be handed now, for a test.
func (e *Engine) FreeSpot() []int {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.firstFreePlot()
}
