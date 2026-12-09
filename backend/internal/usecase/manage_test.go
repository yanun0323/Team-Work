package usecase_test

import (
	"encoding/json"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/yanun0323/Team-Work/internal/model"
	"github.com/yanun0323/Team-Work/internal/model/enum"
	"github.com/yanun0323/Team-Work/internal/usecase"
)

// moves is a model that follows lists, one for chats and one for tasks: each call takes the next reply. A chat with
// nothing left to do says so and a task's step hands off.
type moves struct {
	mu   sync.Mutex
	chat []func(model.ModelRequest) model.ModelReply
}

func (m *moves) reply(req model.ModelRequest) (model.ModelReply, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if len(m.chat) == 0 {
		return say("好"), nil
	}
	next := m.chat[0]
	m.chat = m.chat[1:]
	return next(req), nil
}

func (m *moves) add(fn ...func(model.ModelRequest) model.ModelReply) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.chat = append(m.chat, fn...)
}

func doing(name string, args any) func(model.ModelRequest) model.ModelReply {
	return func(model.ModelRequest) model.ModelReply { return call(name, args) }
}

// together is one reply calling several tools.
func together(calls ...model.ModelReply) model.ModelReply {
	out := model.ModelReply{}
	for i, c := range calls {
		b := c.Content[0]
		b.ID = b.ID + "-" + string(rune('a'+i))
		out.Content = append(out.Content, b)
	}
	return out
}

func manageRig(t *testing.T) (*rig, *moves) {
	t.Helper()
	m := &moves{}
	return newRig(t, m.reply), m
}

// lastResults is what the model was last told its tools did, by tool name.
func lastResults(r *rig) []model.Block {
	seen := slices.DeleteFunc(r.fake.requests(), func(req model.ModelRequest) bool { return !strings.HasPrefix(req.Session, "chat") })
	if len(seen) == 0 {
		return nil
	}
	msgs := seen[len(seen)-1].Messages
	for i := len(msgs) - 1; i >= 0; i-- {
		if len(msgs[i].Content) > 0 && msgs[i].Content[0].Type == enum.BlockToolResult {
			return msgs[i].Content
		}
	}
	return nil
}

func lastResult(t *testing.T, r *rig) model.Block {
	t.Helper()
	got := lastResults(r)
	if len(got) == 0 {
		t.Fatal("the model was told nothing")
	}
	return got[len(got)-1]
}

func toolsOf(req model.ModelRequest) []string {
	names := []string{}
	for _, s := range req.Tools {
		names = append(names, s.Name)
	}
	return names
}

func startChat(t *testing.T, r *rig) *model.Chat {
	t.Helper()
	c, err := r.e.CreateChat(usecase.NewChat{TeamID: r.team.ID, ReplicaID: r.owner.ID, Text: "幫忙"})
	if err != nil {
		t.Fatal(err)
	}
	return c
}

// versionFrom runs read_* in a chat and finds the version of one item.
func versionFrom(t *testing.T, r *rig, m *moves, tool, id string) string {
	t.Helper()
	inChat(t, r, m, doing(tool, map[string]any{"id": id}))
	res := lastResult(t, r)
	var row struct {
		ID      string `json:"id"`
		Version string `json:"version"`
	}
	if res.IsError {
		t.Fatalf("%s %s: %s", tool, id, res.Text)
	}
	if err := json.Unmarshal([]byte(res.Text), &row); err != nil {
		t.Fatal(err)
	}
	if row.ID != id || row.Version == "" {
		t.Fatalf("%s %s: %s", tool, id, res.Text)
	}
	return row.Version
}

// inChat has the employee of a new chat make these moves, and waits for it to stop.
func inChat(t *testing.T, r *rig, m *moves, fn ...func(model.ModelRequest) model.ModelReply) *model.Chat {
	t.Helper()
	m.add(fn...)
	c := startChat(t, r)
	r.wait("reply", chatDone(c.ID))
	return c
}

func TestManageToolsFollowTheBlueprint(t *testing.T) {
	t.Parallel()
	reading := []string{"list_blueprints", "read_blueprint", "list_employees", "read_employee", "list_companies", "read_company", "list_providers", "read_provider", "read_chat"}
	writing := []string{"save_setting"}
	for _, tc := range []struct {
		name         string
		tools        []enum.Tool
		read, change bool
	}{
		{"read_file", []enum.Tool{enum.ToolReadFile}, true, false},
		{"write_file", []enum.Tool{enum.ToolWriteFile}, true, true},
		{"run_command", []enum.Tool{enum.ToolRunCommand}, true, true},
		{"web_search", []enum.Tool{enum.ToolWebSearch}, false, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			r, _ := manageRig(t)
			bp, err := r.e.CreateBlueprint(model.Blueprint{Name: tc.name, Tools: tc.tools})
			if err != nil {
				t.Fatal(err)
			}
			hired, err := r.e.Hire(usecase.NewReplica{TeamID: r.team.ID, BlueprintID: bp.ID, Name: "X", Model: "fake"})
			if err != nil {
				t.Fatal(err)
			}
			c, err := r.e.CreateChat(usecase.NewChat{TeamID: r.team.ID, ReplicaID: hired.ID, Text: "嗨"})
			if err != nil {
				t.Fatal(err)
			}
			r.wait("reply", chatDone(c.ID))
			got := toolsOf(r.fake.requests()[0])
			for _, name := range reading {
				if slices.Contains(got, name) != tc.read {
					t.Errorf("%s: %v", name, got)
				}
			}
			for _, name := range writing {
				if slices.Contains(got, name) != tc.change {
					t.Errorf("%s: %v", name, got)
				}
			}
			// save_setting stands for the four it replaced, and tasks and their flows are gone: none is offered
			for _, name := range []string{"save_blueprint", "save_workflow", "save_provider", "save_employees", "create_task", "update_task", "list_tasks", "read_task", "list_workflows", "read_workflow"} {
				if slices.Contains(got, name) {
					t.Errorf("%s still offered: %v", name, got)
				}
			}
		})
	}
}

func TestAirportStaffHaveEveryManageTool(t *testing.T) {
	t.Parallel()
	r, _ := manageRig(t)
	c, err := r.e.CreateAirportChat(usecase.NewAirportChat{Model: "fake", Text: "嗨"})
	if err != nil {
		t.Fatal(err)
	}
	r.wait("reply", chatDone(c.ID))
	got := toolsOf(r.fake.requests()[0])
	for _, name := range []string{"list_companies", "list_providers", "save_setting"} {
		if !slices.Contains(got, name) {
			t.Errorf("%s: %v", name, got)
		}
	}
	for _, name := range []string{"list_tasks", "create_task", "update_task"} {
		if slices.Contains(got, name) {
			t.Errorf("%s still offered: %v", name, got)
		}
	}
}

func TestWhatIsMadeShowsUnderTheSaveNotTheSchemaLookup(t *testing.T) {
	t.Parallel()
	r, m := manageRig(t)
	c := inChat(t, r, m,
		doing("save_setting", map[string]any{"target": "blueprint", "action": "schema"}),
		doing("save_blueprint", map[string]any{"name": "查過規格的藍圖", "prompt": "你是誰", "tools": []string{"readFile"}}))
	w := r.world()
	var id string
	for _, b := range w.Blueprints {
		if b.Name == "查過規格的藍圖" {
			id = b.ID
		}
	}
	msgs := w.Chats[c.ID].Messages
	pinned := slices.IndexFunc(msgs, func(x model.ChatMessage) bool { return len(x.Made) > 0 })
	if id == "" || pinned < 0 || !strings.Contains(msgs[pinned].Text, `"action":"save"`) || !slices.Equal(msgs[pinned].Made, []model.Made{{Kind: "blueprint", ID: id}}) {
		t.Fatalf("%+v", msgs)
	}
}

func TestCreatingABlueprintTakesEffectAtOnce(t *testing.T) {
	t.Parallel()
	r, m := manageRig(t)
	c := inChat(t, r, m, doing("save_blueprint", map[string]any{"name": "新藍圖", "prompt": "你是誰", "tools": []string{"readFile"}}))
	w := r.world()
	if w.Chats[c.ID].Change != nil {
		t.Fatal("creating asked for a confirmation")
	}
	var bp *model.Blueprint
	for _, b := range w.Blueprints {
		if b.Name == "新藍圖" {
			bp = b
		}
	}
	if bp == nil || bp.Source.Kind != "yaml" || !strings.Contains(bp.Source.Text, "read_file") || bp.Look.Skin == "" {
		t.Fatalf("%+v", bp)
	}
	// it shows under the line of the tool that made it
	pinned := slices.IndexFunc(w.Chats[c.ID].Messages, func(x model.ChatMessage) bool {
		return slices.Equal(x.Made, []model.Made{{Kind: "blueprint", ID: bp.ID}})
	})
	if pinned < 0 || !strings.HasPrefix(w.Chats[c.ID].Messages[pinned].Text, "save_setting ") || !strings.Contains(w.Chats[c.ID].Messages[pinned].Text, `"target":"blueprint"`) {
		t.Fatalf("%+v", w.Chats[c.ID].Messages)
	}
}

func TestListBlueprintsLeavesOutTheAirportStaff(t *testing.T) {
	t.Parallel()
	r, m := manageRig(t)
	versionFrom(t, r, m, "read_blueprint", "team-work--assistant")
	if strings.Contains(lastResult(t, r).Text, `"preset-airport"`) {
		t.Fatal("the airport staff's blueprint is listed")
	}
}

func TestChangingABlueprintWaitsForTheUserInAChat(t *testing.T) {
	t.Parallel()
	r, m := manageRig(t)
	id := r.owner.BlueprintID
	version := versionFrom(t, r, m, "read_blueprint", id)
	// an employee adding to their own blueprint is no exception
	args := map[string]any{"id": id, "version": version, "prompt": "新角色", "tools": []string{"readFile", "writeFile", "runCommand", "webSearch"}}
	c := inChat(t, r, m, doing("save_blueprint", args))
	w := r.wait("card", func(w *model.World) bool { return w.Chats[c.ID].Change != nil })
	if got := w.Blueprints[id]; got.Prompt != "你是開發者" || len(got.Tools) != 3 {
		t.Fatalf("written before agreeing: %+v", got)
	}
	card := w.Chats[c.ID].Change
	fields := []string{}
	for _, l := range card.Lines {
		fields = append(fields, l.Field)
	}
	if !slices.Equal(fields, []string{"prompt", "tools"}) || card.Lines[0].Before != "你是開發者" || card.Lines[0].After != "新角色" {
		t.Fatalf("%+v", card.Lines)
	}

	// no: nothing changes, and the model goes on knowing
	if err := r.e.ResolveChatChange(c.ID, false, "不要"); err != nil {
		t.Fatal(err)
	}
	r.wait("reply after no", func(w *model.World) bool { return w.Chats[c.ID].ReplyAt == nil && w.Chats[c.ID].Change == nil })
	if res := lastResult(t, r); !res.IsError || !strings.Contains(res.Text, "refused") || !strings.Contains(res.Text, "不要") {
		t.Fatalf("%+v", res)
	}
	if got := r.world().Blueprints[id]; got.Prompt != "你是開發者" {
		t.Fatalf("%+v", got)
	}
	if err := r.e.ResolveChatChange(c.ID, true, ""); err == nil {
		t.Fatal("answered a card that is gone")
	}

	// yes: written
	c = inChat(t, r, m, doing("save_blueprint", args))
	r.wait("card", func(w *model.World) bool { return w.Chats[c.ID].Change != nil })
	if err := r.e.ResolveChatChange(c.ID, true, ""); err != nil {
		t.Fatal(err)
	}
	r.wait("reply after yes", func(w *model.World) bool { return w.Chats[c.ID].ReplyAt == nil && w.Chats[c.ID].Change == nil })
	if got := r.world().Blueprints[id]; got.Prompt != "新角色" || len(got.Tools) != 4 {
		t.Fatalf("%+v", got)
	}
	if res := lastResult(t, r); res.IsError || !strings.Contains(res.Text, "agreed") {
		t.Fatalf("%+v", res)
	}
}

func TestCardsAreKeptOverARestart(t *testing.T) {
	t.Parallel()
	r, m := manageRig(t)
	id := r.owner.BlueprintID
	version := versionFrom(t, r, m, "read_blueprint", id)
	c := inChat(t, r, m, doing("save_blueprint", map[string]any{"id": id, "version": version, "prompt": "改"}))
	r.wait("card", func(w *model.World) bool { return w.Chats[c.ID].Change != nil })
	r.e.Close()
	r.store.Close()
	newEngine(t, r)
	if r.world().Chats[c.ID].Change == nil {
		t.Fatal("the card did not survive")
	}
	if err := r.e.ResolveChatChange(c.ID, true, ""); err != nil {
		t.Fatal(err)
	}
	r.wait("written", func(w *model.World) bool { return w.Blueprints[id].Prompt == "改" })
}

func TestWhatCannotBeChangedIsRefused(t *testing.T) {
	t.Parallel()
	r, m := manageRig(t)
	preset := model.PresetPrefix + "nothing"
	for id, b := range r.world().Blueprints {
		if model.IsPresetID(id) {
			preset = b.ID
		}
	}
	git, err := r.e.CreateBlueprint(model.Blueprint{Name: "Git", Source: model.BlueprintSource{Kind: "git", Repo: "https://example.com/x.git"}})
	if err != nil {
		t.Fatal(err)
	}
	for name, step := range map[string]func(model.ModelRequest) model.ModelReply{
		"built-in blueprint": doing("save_blueprint", map[string]any{"id": preset, "version": "x", "prompt": "改"}),
		"blueprint from Git": doing("save_blueprint", map[string]any{"id": git.ID, "version": "x", "prompt": "改"}),
		"stale blueprint":    doing("save_blueprint", map[string]any{"id": r.owner.BlueprintID, "version": "stale", "prompt": "改"}),
		"missing version":    doing("save_blueprint", map[string]any{"id": r.owner.BlueprintID, "prompt": "改"}),
		"a flow":             doing("save_workflow", map[string]any{"name": "新流程"}),
	} {
		c := inChat(t, r, m, step)
		if res := lastResult(t, r); !res.IsError {
			t.Errorf("%s went through: %+v", name, res)
		}
		if r.world().Chats[c.ID].Change != nil {
			t.Errorf("%s asked for a confirmation", name)
		}
	}
}

func TestEditWhileTheCardIsOpenIsNotOverwritten(t *testing.T) {
	t.Parallel()
	r, m := manageRig(t)
	id := r.owner.BlueprintID
	version := versionFrom(t, r, m, "read_blueprint", id)
	c := inChat(t, r, m, doing("save_blueprint", map[string]any{"id": id, "version": version, "prompt": "員工改的"}))
	r.wait("card", func(w *model.World) bool { return w.Chats[c.ID].Change != nil })
	mine := *r.world().Blueprints[id]
	mine.Prompt = "使用者改的"
	if err := r.e.SaveBlueprint(id, mine); err != nil {
		t.Fatal(err)
	}
	if err := r.e.ResolveChatChange(c.ID, true, ""); err != nil {
		t.Fatal(err)
	}
	r.wait("reply", func(w *model.World) bool { return w.Chats[c.ID].ReplyAt == nil && w.Chats[c.ID].Change == nil })
	if got := r.world().Blueprints[id].Prompt; got != "使用者改的" {
		t.Fatal(got)
	}
	if res := lastResult(t, r); !res.IsError || !strings.Contains(res.Text, "nothing was written") {
		t.Fatalf("%+v", res)
	}
}

func TestSayingSomethingElseRefusesAndCopiesAndRewindsDropTheCard(t *testing.T) {
	t.Parallel()
	r, m := manageRig(t)
	id := r.owner.BlueprintID
	version := versionFrom(t, r, m, "read_blueprint", id)
	args := map[string]any{"id": id, "version": version, "prompt": "改"}

	c := inChat(t, r, m, doing("save_blueprint", args))
	r.wait("card", func(w *model.World) bool { return w.Chats[c.ID].Change != nil })
	// a copy cannot agree for the original
	fork, err := r.e.HandOffChat(c.ID, 0, c.ReplicaID)
	if err != nil {
		t.Fatal(err)
	}
	if fork.Change != nil {
		t.Fatal("the copy has the card")
	}
	if err := r.e.ResolveChatChange(fork.ID, true, ""); err == nil {
		t.Fatal("the copy agreed")
	}
	if err := r.e.SayInChat(c.ID, "先別改", nil); err != nil {
		t.Fatal(err)
	}
	r.wait("reply", func(w *model.World) bool { return w.Chats[c.ID].ReplyAt == nil && w.Chats[c.ID].Change == nil })
	if got := r.world().Blueprints[id].Prompt; got != "你是開發者" {
		t.Fatal(got)
	}
	if res := lastResult(t, r); !res.IsError || !strings.Contains(res.Text, "did not agree") {
		t.Fatalf("%+v", res)
	}

	c = inChat(t, r, m, doing("save_blueprint", args))
	r.wait("card", func(w *model.World) bool { return w.Chats[c.ID].Change != nil })
	if err := r.e.RewindChat(c.ID, 0); err != nil {
		t.Fatal(err)
	}
	if r.world().Chats[c.ID].Change != nil {
		t.Fatal("taking the message back left the card")
	}
}

// A reply can make a blueprint and then stop to ask about a change: on going on, the model must not be told to make it
// again.
func TestWhatRanBeforeAStopIsNotDoneAgain(t *testing.T) {
	t.Parallel()
	r, m := manageRig(t)
	id := r.owner.BlueprintID
	version := versionFrom(t, r, m, "read_blueprint", id)
	before := len(r.world().Blueprints)
	c := inChat(t, r, m, func(model.ModelRequest) model.ModelReply {
		return together(
			call("save_blueprint", map[string]any{"name": "一起做", "prompt": "你是誰"}),
			call("save_blueprint", map[string]any{"id": id, "version": version, "prompt": "新角色"}),
			call("save_blueprint", map[string]any{"id": id, "version": version, "prompt": "另一個"}),
		)
	})
	r.wait("card", func(w *model.World) bool { return w.Chats[c.ID].Change != nil })
	if got := len(r.world().Blueprints); got != before+1 {
		t.Fatalf("%d blueprints, was %d", got, before)
	}
	if err := r.e.ResolveChatChange(c.ID, true, ""); err != nil {
		t.Fatal(err)
	}
	r.wait("reply", func(w *model.World) bool { return w.Chats[c.ID].ReplyAt == nil && w.Chats[c.ID].Change == nil })
	got := lastResults(r)
	if len(got) != 3 {
		t.Fatalf("%+v", got)
	}
	if !strings.Contains(got[0].Text, "created blueprint") || got[0].IsError {
		t.Fatalf("%+v", got[0])
	}
	if !strings.Contains(got[1].Text, "agreed") || got[1].IsError {
		t.Fatalf("%+v", got[1])
	}
	if !strings.Contains(got[2].Text, "interrupted") || !got[2].IsError {
		t.Fatalf("%+v", got[2])
	}
	if p := r.world().Blueprints[id].Prompt; p != "新角色" {
		t.Fatal(p)
	}
	if got := len(r.world().Blueprints); got != before+1 {
		t.Fatalf("made again: %d blueprints, was %d", got, before)
	}
}

func TestSaveEmployeesHiresAtOnceAndWaitsForTheUserToChange(t *testing.T) {
	t.Parallel()
	r, m := manageRig(t)
	bo, err := r.e.Hire(usecase.NewReplica{TeamID: r.team.ID, BlueprintID: r.owner.BlueprintID, Name: "Bo", Model: "fake"})
	if err != nil {
		t.Fatal(err)
	}
	named := func(w *model.World, name string) *model.Replica {
		for _, x := range w.Replicas {
			if x.Name == name {
				return x
			}
		}
		return nil
	}

	// hiring needs no agreement
	c := inChat(t, r, m, doing("save_employees", map[string]any{"employees": []map[string]any{{"name": "Cy", "blueprint_id": r.owner.BlueprintID, "model": "fake"}}}))
	w := r.world()
	if w.Chats[c.ID].Change != nil {
		t.Fatal("it asked for a confirmation")
	}
	if cy := named(w, "Cy"); cy == nil || cy.TeamID != r.team.ID || cy.BlueprintID != r.owner.BlueprintID || cy.Model != "fake" || cy.Effort != model.ThinkingDefault {
		t.Fatalf("%+v", cy)
	}
	if res := lastResult(t, r); res.IsError || !strings.Contains(res.Text, "hired Cy") {
		t.Fatalf("%+v", res)
	}

	// changing waits, and a hire in the same call is made at once
	version := versionFrom(t, r, m, "read_employee", bo.ID)
	args := map[string]any{"employees": []map[string]any{{"id": bo.ID, "version": version, "name": "Bob"}, {"name": "Di", "blueprint_id": r.owner.BlueprintID, "model": "fake"}}}
	c = inChat(t, r, m, doing("save_employees", args))
	w = r.wait("card", func(w *model.World) bool { return w.Chats[c.ID].Change != nil })
	if w.Replicas[bo.ID].Name != "Bo" {
		t.Fatal("written before agreeing")
	}
	if named(w, "Di") == nil {
		t.Fatal("the hire waited too")
	}
	card := w.Chats[c.ID].Change
	if card.Kind != "employees" || card.Name != "Bo" || len(card.Lines) != 1 {
		t.Fatalf("%+v", card)
	}
	if l := card.Lines[0]; l.Field != "name" || l.Node != "Bo" || l.Before != "Bo" || l.After != "Bob" {
		t.Fatalf("%+v", l)
	}
	if err := r.e.ResolveChatChange(c.ID, false, ""); err != nil {
		t.Fatal(err)
	}
	r.wait("reply after no", func(w *model.World) bool { return w.Chats[c.ID].ReplyAt == nil && w.Chats[c.ID].Change == nil })
	if res := lastResult(t, r); !res.IsError || !strings.Contains(res.Text, "refused") || !strings.Contains(res.Text, "Hired at once: Di") {
		t.Fatalf("%+v", res)
	}
	if r.world().Replicas[bo.ID].Name != "Bo" {
		t.Fatal("written after no")
	}

	args = map[string]any{"employees": []map[string]any{{"id": bo.ID, "version": version, "name": "Bob"}}}
	c = inChat(t, r, m, doing("save_employees", args))
	r.wait("card", func(w *model.World) bool { return w.Chats[c.ID].Change != nil })
	if err := r.e.ResolveChatChange(c.ID, true, ""); err != nil {
		t.Fatal(err)
	}
	r.wait("reply after yes", func(w *model.World) bool { return w.Chats[c.ID].ReplyAt == nil && w.Chats[c.ID].Change == nil })
	if got := r.world().Replicas[bo.ID]; got.Name != "Bob" {
		t.Fatalf("%+v", got)
	}
	if res := lastResult(t, r); res.IsError || !strings.Contains(res.Text, "agreed") {
		t.Fatalf("%+v", res)
	}

	// the same again is nothing to change
	inChat(t, r, m, doing("save_employees", map[string]any{"employees": []map[string]any{{"id": bo.ID, "version": versionFrom(t, r, m, "read_employee", bo.ID), "name": "Bob"}}}))
	if res := lastResult(t, r); res.IsError || !strings.Contains(res.Text, "nothing to change") {
		t.Fatalf("%+v", res)
	}
}

func TestSaveEmployeesDoesNotOverwriteAnEmployeeChangedWhileWaiting(t *testing.T) {
	t.Parallel()
	r, m := manageRig(t)
	bo, err := r.e.Hire(usecase.NewReplica{TeamID: r.team.ID, BlueprintID: r.owner.BlueprintID, Name: "Bo", Model: "fake"})
	if err != nil {
		t.Fatal(err)
	}
	version := versionFrom(t, r, m, "read_employee", bo.ID)
	c := inChat(t, r, m, doing("save_employees", map[string]any{"employees": []map[string]any{{"id": bo.ID, "version": version, "name": "Bob"}}}))
	r.wait("card", func(w *model.World) bool { return w.Chats[c.ID].Change != nil })
	name := "Bee"
	if err := r.e.UpdateReplica(bo.ID, usecase.ReplicaPatch{Name: &name}); err != nil {
		t.Fatal(err)
	}
	if err := r.e.ResolveChatChange(c.ID, true, ""); err != nil {
		t.Fatal(err)
	}
	r.wait("reply", func(w *model.World) bool { return w.Chats[c.ID].ReplyAt == nil && w.Chats[c.ID].Change == nil })
	if got := r.world().Replicas[bo.ID].Name; got != "Bee" {
		t.Fatal(got)
	}
	if res := lastResult(t, r); !res.IsError || !strings.Contains(res.Text, "nothing was written") {
		t.Fatalf("%+v", res)
	}
}

func TestSaveEmployeesWritesNothingWhenAnyItemIsRefused(t *testing.T) {
	t.Parallel()
	r, m := manageRig(t)
	other, err := r.e.CreateTeam(t.Context(), usecase.NewTeam{Name: "別家", Folder: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	stranger, err := r.e.Hire(usecase.NewReplica{TeamID: other.ID, BlueprintID: r.owner.BlueprintID, Name: "Zed", Model: "fake"})
	if err != nil {
		t.Fatal(err)
	}
	version := versionFrom(t, r, m, "read_employee", r.owner.ID)
	before := len(r.world().Replicas)
	hire := map[string]any{"name": "Cy", "blueprint_id": r.owner.BlueprintID, "model": "fake"}
	for name, item := range map[string]map[string]any{
		"stale version":   {"id": r.owner.ID, "version": "old", "name": "X"},
		"unknown id":      {"id": "nope", "version": version, "name": "X"},
		"other company":   {"id": stranger.ID, "version": version, "name": "X"},
		"no model":        {"name": "Dee", "blueprint_id": r.owner.BlueprintID},
		"unknown model":   {"id": r.owner.ID, "version": version, "model": "nope"},
		"unknown effort":  {"id": r.owner.ID, "version": version, "effort": "nope"},
		"blank name":      {"id": r.owner.ID, "version": version, "name": " "},
		"no blueprint":    {"name": "Dee", "blueprint_id": "nope", "model": "fake"},
		"hire as version": {"name": "Dee", "version": version, "blueprint_id": r.owner.BlueprintID, "model": "fake"},
	} {
		c := inChat(t, r, m, doing("save_employees", map[string]any{"employees": []map[string]any{hire, item}}))
		if res := lastResult(t, r); !res.IsError {
			t.Errorf("%s: %+v", name, res)
		}
		w := r.world()
		if w.Chats[c.ID].Change != nil || len(w.Replicas) != before || w.Replicas[r.owner.ID].Name != r.owner.Name {
			t.Fatalf("%s: something was written: %+v %d/%d %q %+v", name, w.Chats[c.ID].Change, len(w.Replicas), before, w.Replicas[r.owner.ID].Name, lastResult(t, r))
		}
	}
	// the same employee twice in one call
	inChat(t, r, m, doing("save_employees", map[string]any{"employees": []map[string]any{
		{"id": r.owner.ID, "version": version, "name": "X"}, {"id": r.owner.ID, "version": version, "name": "Y"}}}))
	if res := lastResult(t, r); !res.IsError {
		t.Fatalf("%+v", res)
	}
}

func TestCompaniesAreKeptApart(t *testing.T) {
	t.Parallel()
	r, m := manageRig(t)
	other, err := r.e.CreateTeam(t.Context(), usecase.NewTeam{Name: "別家", Folder: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	stranger, err := r.e.Hire(usecase.NewReplica{TeamID: other.ID, BlueprintID: r.owner.BlueprintID, Name: "Zed", Model: "fake"})
	if err != nil {
		t.Fatal(err)
	}
	for tool, hidden := range map[string]string{"list_employees": "Zed", "list_companies": "別家"} {
		inChat(t, r, m, doing(tool, map[string]any{}))
		if res := lastResult(t, r); strings.Contains(res.Text, hidden) {
			t.Errorf("%s shows %s: %s", tool, hidden, res.Text)
		}
	}
	inChat(t, r, m, doing("save_employees", map[string]any{"employees": []map[string]any{{"id": stranger.ID, "version": "x", "name": "搶"}}}))
	if res := lastResult(t, r); !res.IsError {
		t.Fatalf("%+v", res)
	}
	if got := r.world().Replicas[stranger.ID].Name; got != "Zed" {
		t.Fatal(got)
	}

	// the airport's staff reach both
	m.add(doing("list_employees", map[string]any{}))
	a, err := r.e.CreateAirportChat(usecase.NewAirportChat{Model: "fake", Text: "看"})
	if err != nil {
		t.Fatal(err)
	}
	r.wait("airport", chatDone(a.ID))
	if res := lastResult(t, r); !strings.Contains(res.Text, "Zed") {
		t.Fatalf("%+v", res)
	}
}

// An employee's own settings are theirs alone: no one else is hired from them, and they go when the employee does.
func TestCustomEmployeeOwnsTheirSettings(t *testing.T) {
	t.Parallel()
	r := newRig(t, func(model.ModelRequest) (model.ModelReply, error) { return say("好"), nil })
	custom := &model.Blueprint{Name: "ignored", Prompt: "你是寫手", Tools: []enum.Tool{enum.ToolReadFile}, From: r.owner.BlueprintID}
	bo, err := r.e.Hire(usecase.NewReplica{TeamID: r.team.ID, Name: "Bo", Model: "fake", Custom: custom})
	if err != nil {
		t.Fatal(err)
	}
	own := r.world().Blueprints[bo.BlueprintID]
	if own == nil || own.Owner != bo.ID || own.Name != "Bo" || own.Prompt != "你是寫手" || own.From != r.owner.BlueprintID {
		t.Fatalf("%+v", own)
	}
	if _, err := r.e.Hire(usecase.NewReplica{TeamID: r.team.ID, BlueprintID: own.ID, Name: "Cy", Model: "fake"}); err == nil {
		t.Fatal("hired someone from another's own settings")
	}
	if err := r.e.UpdateReplica(r.owner.ID, usecase.ReplicaPatch{BlueprintID: &own.ID}); err == nil {
		t.Fatal("moved someone onto another's own settings")
	}
	// rewriting them keeps the same ones
	if err := r.e.UpdateReplica(bo.ID, usecase.ReplicaPatch{Custom: &model.Blueprint{Prompt: "改過"}}); err != nil {
		t.Fatal(err)
	}
	if got := r.world().Replicas[bo.ID].BlueprintID; got != own.ID || r.world().Blueprints[got].Prompt != "改過" {
		t.Fatalf("%s %+v", got, r.world().Blueprints[got])
	}
	// back to a blueprint: their own go
	if err := r.e.UpdateReplica(bo.ID, usecase.ReplicaPatch{BlueprintID: &r.owner.BlueprintID}); err != nil {
		t.Fatal(err)
	}
	if r.world().Blueprints[own.ID] != nil {
		t.Fatal("their own settings outlived them")
	}
	if err := r.e.UpdateReplica(bo.ID, usecase.ReplicaPatch{Custom: &model.Blueprint{Prompt: "再一次"}}); err != nil {
		t.Fatal(err)
	}
	again := r.world().Replicas[bo.ID].BlueprintID
	if err := r.e.Fire(bo.ID); err != nil {
		t.Fatal(err)
	}
	if r.world().Blueprints[again] != nil {
		t.Fatal("their own settings outlived them")
	}
}
