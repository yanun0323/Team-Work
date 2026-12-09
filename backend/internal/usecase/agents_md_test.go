package usecase_test

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/yanun0323/Team-Work/internal/model"
	"github.com/yanun0323/Team-Work/internal/usecase"
)

func writeAgents(t *testing.T, folder, text string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(folder, "AGENTS.md"), []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestPromptFollowsAgentsFile(t *testing.T) {
	t.Parallel()
	r := newRig(t, func(model.ModelRequest) (model.ModelReply, error) { return say("好"), nil })
	file := filepath.Join(r.folder, "AGENTS.md")
	prompt := func() string { return r.world().Teams[r.team.ID].Prompt }

	// a company starts with the file its project already has
	folder := t.TempDir()
	writeAgents(t, folder, "專案規則")
	team, err := r.e.CreateTeam(context.Background(), usecase.NewTeam{Name: "有檔案", Folder: folder})
	if err != nil {
		t.Fatal(err)
	}
	if team.Prompt != "專案規則" {
		t.Fatalf("%q", team.Prompt)
	}

	// no prompt, no file
	if _, err := os.Stat(file); !os.IsNotExist(err) {
		t.Fatalf("a file appeared: %v", err)
	}
	// typing in the app writes the file
	text := "第一行\n第二行\n"
	if err := r.e.UpdateTeam(r.team.ID, usecase.TeamPatch{Prompt: &text}); err != nil {
		t.Fatal(err)
	}
	if raw, _ := os.ReadFile(file); string(raw) != text {
		t.Fatalf("%q", raw)
	}
	// changes made outside the app come back
	writeAgents(t, r.folder, "外面改的")
	if err := r.e.RefreshPrompt(r.team.ID); err != nil {
		t.Fatal(err)
	}
	if prompt() != "外面改的" {
		t.Fatalf("%q", prompt())
	}
	// emptying keeps the file; deleting the file empties the prompt
	empty := ""
	if err := r.e.UpdateTeam(r.team.ID, usecase.TeamPatch{Prompt: &empty}); err != nil {
		t.Fatal(err)
	}
	if info, err := os.Stat(file); err != nil || info.Size() != 0 {
		t.Fatalf("%v %v", info, err)
	}
	writeAgents(t, r.folder, "還在")
	if err := r.e.RefreshPrompt(r.team.ID); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(file); err != nil {
		t.Fatal(err)
	}
	if err := r.e.RefreshPrompt(r.team.ID); err != nil {
		t.Fatal(err)
	}
	if prompt() != "" {
		t.Fatalf("%q", prompt())
	}
}

func TestFailedPromptWriteChangesNothing(t *testing.T) {
	t.Parallel()
	r := newRig(t, func(model.ModelRequest) (model.ModelReply, error) { return say("好"), nil })
	// a folder in the file's place can't be written
	if err := os.Mkdir(filepath.Join(r.folder, "AGENTS.md"), 0o755); err != nil {
		t.Fatal(err)
	}
	text := "寫不進去"
	if err := r.e.UpdateTeam(r.team.ID, usecase.TeamPatch{Prompt: &text}); err == nil {
		t.Fatal("no error")
	}
	if got := r.world().Teams[r.team.ID].Prompt; got != "" {
		t.Fatalf("%q", got)
	}
}

func TestCompanyFilesStayInsideTheProject(t *testing.T) {
	t.Parallel()
	r := newRig(t, func(model.ModelRequest) (model.ModelReply, error) { return say("好"), nil })
	outside := t.TempDir()
	secret := filepath.Join(outside, "secret.txt")
	if err := os.WriteFile(secret, []byte("外面的檔案"), 0o644); err != nil {
		t.Fatal(err)
	}
	// a project brought in with links to files outside it
	folder := t.TempDir()
	os.Symlink(secret, filepath.Join(folder, "AGENTS.md"))
	os.Symlink(outside, filepath.Join(folder, ".team-work"))
	team, err := r.e.CreateTeam(context.Background(), usecase.NewTeam{Name: "連結", Folder: folder})
	if err != nil {
		t.Fatal(err)
	}
	if team.Prompt != "" {
		t.Fatalf("read through the link: %q", team.Prompt)
	}
	text := "蓋掉"
	if err := r.e.UpdateTeam(team.ID, usecase.TeamPatch{Prompt: &text}); err == nil {
		t.Fatal("wrote through the link")
	}
	if _, err := r.e.Notes(team.ID); err == nil {
		t.Fatal("read notes through the link")
	}
	if err := r.e.SetNotes(team.ID, text); err == nil {
		t.Fatal("wrote notes through the link")
	}
	if raw, _ := os.ReadFile(secret); string(raw) != "外面的檔案" {
		t.Fatalf("the file outside changed: %q", raw)
	}
	if _, err := os.Stat(filepath.Join(outside, "NOTES.md")); !os.IsNotExist(err) {
		t.Fatalf("notes were made outside: %v", err)
	}

	// a link that stays inside still works
	os.Mkdir(filepath.Join(r.folder, "docs"), 0o755)
	os.WriteFile(filepath.Join(r.folder, "docs", "rules.md"), []byte("裡面"), 0o644)
	os.Symlink("docs/rules.md", filepath.Join(r.folder, "AGENTS.md"))
	if err := r.e.RefreshPrompt(r.team.ID); err != nil {
		t.Fatal(err)
	}
	if got := r.world().Teams[r.team.ID].Prompt; got != "裡面" {
		t.Fatalf("%q", got)
	}
}

func TestEmployeeGetsTheLatestAgentsFile(t *testing.T) {
	t.Parallel()
	var mu sync.Mutex
	var system string
	r := newRig(t, func(req model.ModelRequest) (model.ModelReply, error) {
		mu.Lock()
		defer mu.Unlock()
		system = req.System
		return say("好"), nil
	})
	writeAgents(t, r.folder, "剛剛才改的規則")
	r.chat(r.owner.ID, "嗨")
	mu.Lock()
	defer mu.Unlock()
	if !strings.Contains(system, "剛剛才改的規則") {
		t.Fatal(system)
	}
}

func TestGlobalPromptReachesEveryEmployee(t *testing.T) {
	t.Parallel()
	var mu sync.Mutex
	systems := map[string]string{}
	r := newRig(t, func(req model.ModelRequest) (model.ModelReply, error) {
		mu.Lock()
		defer mu.Unlock()
		systems[req.Session] = req.System
		return say("好"), nil
	})
	file := filepath.Join(r.data, "AGENTS.md")
	if got, err := r.e.GlobalPrompt(); err != nil || got != "" {
		t.Fatalf("%q %v", got, err)
	}
	// nothing to save, no file
	if err := r.e.SetGlobalPrompt(""); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(file); !os.IsNotExist(err) {
		t.Fatalf("a file appeared: %v", err)
	}
	if err := r.e.SetGlobalPrompt("全域規則"); err != nil {
		t.Fatal(err)
	}
	if raw, _ := os.ReadFile(file); string(raw) != "全域規則" {
		t.Fatalf("%q", raw)
	}
	writeAgents(t, r.folder, "公司規則")

	cy, err := r.e.Hire(usecase.NewReplica{TeamID: r.team.ID, BlueprintID: r.owner.BlueprintID, Name: "Cy", Model: "fake"})
	if err != nil {
		t.Fatal(err)
	}
	r.chat(r.owner.ID, "嗨")
	r.chat(cy.ID, "嗨")
	mu.Lock()
	defer mu.Unlock()
	if len(systems) != 2 {
		t.Fatalf("%d sessions", len(systems))
	}
	for session, system := range systems {
		g, co := strings.Index(system, "全域規則"), strings.Index(system, "公司規則")
		if g < 0 || co < g {
			t.Fatalf("%s: %s", session, system)
		}
	}
}

func TestGlobalPromptFollowsItsFile(t *testing.T) {
	t.Parallel()
	r := newRig(t, func(model.ModelRequest) (model.ModelReply, error) { return say("好"), nil })
	if err := os.WriteFile(filepath.Join(r.data, "AGENTS.md"), []byte("外面改的"), 0o644); err != nil {
		t.Fatal(err)
	}
	if got, err := r.e.GlobalPrompt(); err != nil || got != "外面改的" {
		t.Fatalf("%q %v", got, err)
	}
	// emptying keeps the file, and an empty prompt adds no heading
	if err := r.e.SetGlobalPrompt(""); err != nil {
		t.Fatal(err)
	}
	if info, err := os.Stat(filepath.Join(r.data, "AGENTS.md")); err != nil || info.Size() != 0 {
		t.Fatalf("%v %v", info, err)
	}
}

func inOrder(t *testing.T, system string, parts ...string) {
	t.Helper()
	at := 0
	for _, part := range parts {
		i := strings.Index(system[at:], part)
		if i < 0 {
			t.Fatalf("%q missing or out of order in:\n%s", part, system)
		}
		at += i + len(part)
	}
}

func TestPromptSectionsKeepTheirOrder(t *testing.T) {
	t.Parallel()
	r := newRig(t, func(req model.ModelRequest) (model.ModelReply, error) { return say("好"), nil })
	if err := os.WriteFile(filepath.Join(r.data, "AGENTS.md"), []byte("全域內容"), 0o644); err != nil {
		t.Fatal(err)
	}
	writeAgents(t, r.folder, "公司內容")
	memory := []model.MemoryEntry{{ID: "m", Text: "記憶內容", Source: "work", At: 86400}}
	if err := r.e.UpdateReplica(r.owner.ID, usecase.ReplicaPatch{Memory: &memory}); err != nil {
		t.Fatal(err)
	}
	shared := []string{"# Global rules\n全域內容", "# Company rules\n公司內容", "# Your role\n你是開發者"}

	r.chat(r.owner.ID, "嗨")
	system := r.fake.requests()[0].System
	inOrder(t, system, append(append([]string{"#path", "user reads in", "When instructions in this prompt conflict"}, shared...), "# Your memory")...)
	for _, gone := range []string{"This step", "submit_handoff", "# Handoff", "create_task"} {
		if strings.Contains(system, gone) {
			t.Fatalf("%q is left from tasks:\n%s", gone, system)
		}
	}
}
