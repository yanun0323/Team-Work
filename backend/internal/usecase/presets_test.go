package usecase_test

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/yanun0323/Team-Work/internal/model"
	"github.com/yanun0323/Team-Work/internal/model/enum"
	"github.com/yanun0323/Team-Work/internal/usecase"
)

// The blueprints the app comes with are the official source's, there from the first start without the
// network: the built-in copy is read.
func TestPresets(t *testing.T) {
	t.Parallel()
	r := newRig(t, func(model.ModelRequest) (model.ModelReply, error) { return say("好"), nil })
	w := r.world()
	if s := w.Sources[usecase.OfficialSourceID]; s == nil || s.Kind != "git" || s.Repo != "https://github.com/yanun0323/Team-Work-Source" || !s.AutoApply || s.Commit == "" {
		t.Fatalf("official source %+v", s)
	}
	names := map[string]string{}
	for id, b := range w.Blueprints {
		if model.SourceOfID(id) == usecase.OfficialSourceID {
			names[b.Name] = id
			if b.Source.Kind != "yaml" || !model.IsLockedID(id) {
				t.Fatalf("%s: %+v", b.Name, b.Source)
			}
		}
	}
	for _, want := range []string{"功能規劃", "介面設計工程師", "媒體設計師", "後端工程師", "前端工程師", "研究員", "審查與測試", "SRE 工程師", "寫手", "通才", "通用工程師", "Poteto"} {
		if names[want] == "" {
			t.Fatalf("no blueprint %s: %v", want, names)
		}
	}
	if len(names) != 12 || w.Blueprints["preset-airport"] == nil {
		t.Fatalf("%v", names)
	}
	if !slices.Contains(w.Blueprints[names["介面設計工程師"]].Tools, enum.ToolRunCommand) {
		t.Fatal("the designer can't run commands")
	}
	if slices.Contains(w.Blueprints[names["審查與測試"]].Tools, enum.ToolWriteFile) {
		t.Fatal("review and QA can write files")
	}
	for _, tool := range []enum.Tool{enum.ToolReadFile, enum.ToolWriteFile, enum.ToolWebSearch, enum.ToolRunCommand} {
		for _, name := range []string{"通才"} {
			if !slices.Contains(w.Blueprints[names[name]].Tools, tool) {
				t.Fatalf("%s lacks %s", name, tool)
			}
		}
	}
}

// A built-in blueprint cannot be changed, follows the language picked, and is not kept in the user's files: a restart
// or a reload brings it back.
func TestPresetsCannotChange(t *testing.T) {
	r := newRig(t, func(model.ModelRequest) (model.ModelReply, error) { return say("ok"), nil })
	w := r.world()
	bp := *w.Blueprints["team-work--product"]
	for what, err := range map[string]error{
		"save blueprint":   r.e.SaveBlueprint(bp.ID, bp),
		"delete blueprint": r.e.DeleteBlueprint(bp.ID, ""),
	} {
		if err == nil {
			t.Errorf("%s went through", what)
		}
	}
	if _, err := r.e.CreateBlueprint(*w.Blueprints["preset-airport"]); err == nil {
		t.Error("made a blueprint that says it is built in")
	}
	if err := r.e.SetLanguage(model.LanguageEn); err != nil {
		t.Fatal(err)
	}
	if got := r.world().Blueprints[bp.ID]; got.Name != "Feature Planner" || strings.Contains(got.Prompt, "你在") {
		t.Fatalf("%+v", got)
	}
	r.e.Close()
	newEngine(t, r)
	if r.world().Blueprints[bp.ID].Name != "Feature Planner" {
		t.Fatal("restart lost the presets")
	}
	if err := r.e.ReloadSettings(context.Background()); err != nil {
		t.Fatal(err)
	}
	if r.world().Blueprints[bp.ID] == nil {
		t.Fatal("reload lost the presets")
	}
}

// Whatever the user sees, employees are told a built-in blueprint in English, with the language to reply in.
func TestEmployeesAreToldPresetsInEnglish(t *testing.T) {
	r := newRig(t, func(req model.ModelRequest) (model.ModelReply, error) { return say("好"), nil })
	pm, err := r.e.Hire(usecase.NewReplica{TeamID: r.team.ID, BlueprintID: "team-work--product", Name: "Pam", Model: "fake"})
	if err != nil {
		t.Fatal(err)
	}
	r.chat(pm.ID, "加功能")
	got := r.fake.requests()[0]
	for _, want := range []string{"company's feature planner", "user reads in Traditional Chinese"} {
		if !strings.Contains(got.System, want) {
			t.Errorf("no %q in:\n%s", want, got.System)
		}
	}
	if strings.Contains(got.System, "功能規劃") {
		t.Errorf("Chinese in:\n%s", got.System)
	}
}

func TestThinkingLevelsComeFromTheProvider(t *testing.T) {
	t.Parallel()
	var mu sync.Mutex
	var sent []string
	r := newRig(t, func(req model.ModelRequest) (model.ModelReply, error) {
		mu.Lock()
		defer mu.Unlock()
		sent = append(sent, req.Effort)
		return say("好"), nil
	})
	if got := r.owner.Effort; got != model.ThinkingDefault {
		t.Fatalf("a new employee starts on %q", got)
	}
	bad, good := "max", "high"
	if err := r.e.UpdateReplica(r.owner.ID, usecase.ReplicaPatch{Effort: &bad}); err == nil {
		t.Fatal("took a level the model does not report")
	}
	// the default sends no level
	r.chat(r.owner.ID, "嗨")
	mu.Lock()
	if sent[0] != "" {
		t.Fatalf("%q", sent[0])
	}
	mu.Unlock()
	if err := r.e.UpdateReplica(r.owner.ID, usecase.ReplicaPatch{Effort: &good}); err != nil {
		t.Fatal(err)
	}
	// a level that goes away falls back on the default
	r.fake.mu.Lock()
	r.fake.models = []model.ModelSpec{{ID: "fake", Thinking: []string{"low"}}}
	r.fake.mu.Unlock()
	var provider string
	for id := range r.world().Providers {
		provider = id
	}
	if err := r.e.RefreshModels(context.Background(), provider); err != nil {
		t.Fatal(err)
	}
	if got := r.world().Replicas[r.owner.ID].Effort; got != model.ThinkingDefault {
		t.Fatalf("%q", got)
	}
}

// The official source's blueprints read the agent folders and the source's own skills folder, never the Codex or
// Claude ones, then skills from GitHub repos: picked ones, but all of a repo for Matt Pocock's and Poteto's.
func TestPresetsUseTheAgentFolders(t *testing.T) {
	t.Parallel()
	r := newRig(t, func(model.ModelRequest) (model.ModelReply, error) { return say("好"), nil })
	w := r.world()
	found := 0
	for id, b := range w.Blueprints {
		if model.SourceOfID(id) != usecase.OfficialSourceID {
			continue
		}
		found++
		whole := id == "team-work--matt-pocock" || id == "team-work--poteto"
		var folders []string
		repos := 0
		for _, p := range b.Skills {
			s := w.Sources[p.SourceID]
			switch {
			case s == nil:
				t.Fatalf("%s: %+v", b.Name, p)
			case s.Kind == "local":
				folders = append(folders, s.Path)
			case s.ID == usecase.OfficialSourceID:
				folders = append(folders, p.Path)
			case s.Kind != "git" || s.Ref != "main" || (p.Include == nil) != whole:
				t.Fatalf("%s: %+v %+v", b.Name, p, s)
			default:
				repos++
			}
		}
		want := []string{"~/.agents/", "~/.team-work/", "skills"}
		if whole {
			want = want[:2]
		}
		if !slices.Equal(folders, want) || repos == 0 {
			t.Fatalf("%s: %v, %d repos", b.Name, folders, repos)
		}
	}
	if found != 12 {
		t.Fatalf("%d presets", found)
	}
}

func TestRestartKeepsTheUsersOwn(t *testing.T) {
	t.Parallel()
	r := newRig(t, func(model.ModelRequest) (model.ModelReply, error) { return say("ok"), nil })
	bp := r.world().Blueprints[r.owner.BlueprintID]
	bp.Name, bp.Prompt = "PM", "my instructions"
	if err := r.e.SaveBlueprint(bp.ID, *bp); err != nil {
		t.Fatal(err)
	}
	r.e.Close()
	newEngine(t, r)
	if got := r.world().Blueprints[bp.ID]; got.Name != "PM" || got.Prompt != "my instructions" {
		t.Fatal("restart rewrote blueprint")
	}
}

// OpenAI's /v1/models reports no levels, so a key-paid OpenAI provider offers OpenAI's own set.
func TestOpenAIKeyFallbackLevels(t *testing.T) {
	t.Parallel()
	r := newRig(t, func(model.ModelRequest) (model.ModelReply, error) { return say("好"), nil })
	r.fake.mu.Lock()
	r.fake.models = []model.ModelSpec{{ID: "gpt-x"}}
	r.fake.mu.Unlock()
	ctx := context.Background()
	if _, err := r.e.AddProvider(ctx, usecase.NewProvider{Name: "o", Kind: enum.ProviderOpenAI, Login: usecase.ProviderLogin{Kind: "apiKey", APIKey: "sk-secret-5678"}}); err != nil {
		t.Fatal(err)
	}
	bp := r.world().Replicas[r.owner.ID].BlueprintID
	gpt, err := r.e.Hire(usecase.NewReplica{TeamID: r.team.ID, BlueprintID: bp, Name: "Gil", Model: "gpt-x"})
	if err != nil {
		t.Fatal(err)
	}
	for _, level := range []string{"none", "minimal", "low", "medium", "high", "xhigh", "default"} {
		if err := r.e.UpdateReplica(gpt.ID, usecase.ReplicaPatch{Effort: &level}); err != nil {
			t.Fatalf("%s: %v", level, err)
		}
	}
	max := "max"
	if err := r.e.UpdateReplica(gpt.ID, usecase.ReplicaPatch{Effort: &max}); err == nil {
		t.Fatal("accepted max, which OpenAI has no such level")
	}
}

// Gemini's OpenAI-compatible /models reports no levels either, so a key-paid Google provider offers the set its
// reasoning_effort takes.
func TestGoogleKeyFallbackLevels(t *testing.T) {
	t.Parallel()
	r := newRig(t, func(model.ModelRequest) (model.ModelReply, error) { return say("好"), nil })
	r.fake.mu.Lock()
	r.fake.models = []model.ModelSpec{{ID: "gemini-x"}}
	r.fake.mu.Unlock()
	ctx := context.Background()
	if _, err := r.e.AddProvider(ctx, usecase.NewProvider{Name: "g", Kind: enum.ProviderGoogle, Login: usecase.ProviderLogin{Kind: "apiKey", APIKey: "AIza-secret-5678"}}); err != nil {
		t.Fatal(err)
	}
	bp := r.world().Replicas[r.owner.ID].BlueprintID
	gem, err := r.e.Hire(usecase.NewReplica{TeamID: r.team.ID, BlueprintID: bp, Name: "Gem", Model: "gemini-x"})
	if err != nil {
		t.Fatal(err)
	}
	for _, level := range []string{"none", "minimal", "low", "medium", "high", "xhigh", "default"} {
		if err := r.e.UpdateReplica(gem.ID, usecase.ReplicaPatch{Effort: &level}); err != nil {
			t.Fatalf("%s: %v", level, err)
		}
	}
	max := "max"
	if err := r.e.UpdateReplica(gem.ID, usecase.ReplicaPatch{Effort: &max}); err == nil {
		t.Fatal("accepted max, which Gemini has no such level")
	}
}

func TestCompatibleFallbackLevelsValidateReloadAndRun(t *testing.T) {
	t.Parallel()
	var mu sync.Mutex
	var sent []string
	r := newRig(t, func(req model.ModelRequest) (model.ModelReply, error) {
		mu.Lock()
		sent = append(sent, req.Effort)
		mu.Unlock()
		return say("好"), nil
	})
	r.fake.mu.Lock()
	r.fake.models = []model.ModelSpec{{ID: "fake"}}
	r.fake.mu.Unlock()
	var provider string
	for id := range r.world().Providers {
		provider = id
	}
	if err := r.e.RefreshModels(context.Background(), provider); err != nil {
		t.Fatal(err)
	}
	for _, level := range []string{"none", "low", "medium", "high", "xhigh", "max", "default"} {
		if err := r.e.UpdateReplica(r.owner.ID, usecase.ReplicaPatch{Effort: &level}); err != nil {
			t.Fatalf("%s: %v", level, err)
		}
	}
	bad := "imaginary"
	if err := r.e.UpdateReplica(r.owner.ID, usecase.ReplicaPatch{Effort: &bad}); err == nil {
		t.Fatal("accepted unknown level")
	}
	for _, level := range []string{"none", "max", "default"} {
		if err := r.e.UpdateReplica(r.owner.ID, usecase.ReplicaPatch{Effort: &level}); err != nil {
			t.Fatal(err)
		}
		if err := r.e.ReloadSettings(context.Background()); err != nil {
			t.Fatal(err)
		}
		mu.Lock()
		start := len(sent)
		mu.Unlock()
		r.chat(r.owner.ID, "嗨")
		mu.Lock()
		want := level
		if level == "default" {
			want = ""
		}
		if len(sent) <= start {
			t.Error("no model request")
		}
		for _, got := range sent[start:] {
			if got != want {
				t.Errorf("%s sent %q", level, got)
			}
		}
		mu.Unlock()
	}
	// Metadata overrides the fallback, and refresh resets a now unsupported selection.
	max := "max"
	if err := r.e.UpdateReplica(r.owner.ID, usecase.ReplicaPatch{Effort: &max}); err != nil {
		t.Fatal(err)
	}
	r.fake.mu.Lock()
	r.fake.models = []model.ModelSpec{{ID: "fake", Thinking: []string{"low"}}}
	r.fake.mu.Unlock()
	if err := r.e.RefreshModels(context.Background(), provider); err != nil {
		t.Fatal(err)
	}
	if r.world().Replicas[r.owner.ID].Effort != "default" {
		t.Fatal("unsupported level was retained")
	}
	if err := r.e.UpdateReplica(r.owner.ID, usecase.ReplicaPatch{Effort: &max}); err == nil {
		t.Fatal("fallback overrode reported levels")
	}
}

// The Codex and Claude switches leave out the skills in those folders for every blueprint that reads them, and for what
// the airport staff can name with "$". The official source's read neither folder, and the airport staff's blueprint
// reads no skills at all.
func TestPresetSkillFoldersFollowPreferences(t *testing.T) {
	r := newRig(t, func(model.ModelRequest) (model.ModelReply, error) { return say("ok"), nil })
	home, _ := os.UserHomeDir()
	for _, dir := range []string{".agents", ".codex", ".claude"} {
		raw := []byte("---\nname: from-" + dir[1:] + "\ndescription: d\n---\n")
		if err := os.MkdirAll(filepath.Join(home, dir, "skills", "x"), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(home, dir, "skills", "x", "SKILL.md"), raw, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	t.Cleanup(func() {
		for _, dir := range []string{".agents", ".codex", ".claude"} {
			os.RemoveAll(filepath.Join(home, dir))
		}
	})
	var packs []model.SkillPack
	for _, path := range []string{"~/.agents/", "~/.codex/", "~/.claude/"} {
		packs = append(packs, model.SkillPack{Source: &model.BlueprintSource{Kind: "local", Path: path}})
	}
	mine, err := r.e.CreateBlueprint(model.Blueprint{Name: "Mine", Skills: packs})
	if err != nil {
		t.Fatal(err)
	}
	read := func(id string) []string {
		t.Helper()
		packs, err := r.e.BlueprintSkills(context.Background(), id)
		if err != nil {
			t.Fatal(err)
		}
		var out []string
		for _, names := range packs {
			out = append(out, names...)
		}
		return out
	}
	if got := read(mine.ID); !slices.Equal(got, []string{"from-agents", "from-codex", "from-claude"}) {
		t.Fatalf("default skills: %v", got)
	}
	if err := r.e.UpdatePreferences(map[string]json.RawMessage{"codexSkills": json.RawMessage(`false`)}); err != nil {
		t.Fatal(err)
	}
	if got := read(mine.ID); !slices.Equal(got, []string{"from-agents", "from-claude"}) {
		t.Fatalf("without Codex: %v", got)
	}
	if err := r.e.UpdatePreferences(map[string]json.RawMessage{"codexSkills": json.RawMessage(`true`), "claudeSkills": json.RawMessage(`false`)}); err != nil {
		t.Fatal(err)
	}
	if got := read(mine.ID); !slices.Equal(got, []string{"from-agents", "from-codex"}) {
		t.Fatalf("without Claude: %v", got)
	}
	if got := read("preset-airport"); len(got) != 0 {
		t.Fatalf("the airport staff's blueprint reads skills: %v", got)
	}
	var airport []string
	for _, s := range r.e.AirportSkills(context.Background()) {
		airport = append(airport, s.Name)
	}
	if slices.Contains(airport, "from-claude") || !slices.Contains(airport, "from-codex") || !slices.Contains(airport, "from-agents") {
		t.Fatalf("the airport staff without Claude: %v", airport)
	}
	// the packs stay listed in their places
	if n := len(r.world().Blueprints[mine.ID].Skills); n != 3 {
		t.Fatalf("%d packs", n)
	}
}

func TestPresetsFromGitHubKeepTheirReposAsSources(t *testing.T) {
	t.Parallel()
	r := newRig(t, func(model.ModelRequest) (model.ModelReply, error) { return say("好"), nil })
	want := map[string][2]string{
		"team-work--matt-pocock": {"https://github.com/mattpocock/skills", ""},
		"team-work--poteto":      {"https://github.com/cursor/plugins", "pstack"},
	}
	check := func() map[string]string {
		t.Helper()
		w := r.world()
		ids := map[string]string{}
		for id, repo := range want {
			b := w.Blueprints[id]
			if b == nil || len(b.Skills) != 3 {
				t.Fatalf("%s: %+v", id, b)
			}
			p := b.Skills[0]
			s := w.Sources[p.SourceID]
			if s == nil || s.Kind != "git" || s.Repo != repo[0] || s.Ref != "main" || p.Path != repo[1] || p.Include != nil {
				t.Fatalf("%s: %+v %+v", id, p, s)
			}
			ids[id] = s.ID
		}
		return ids
	}
	before := check()
	// the blueprint reads it, so it stays
	if err := r.e.DeleteSource(before["team-work--poteto"]); err == nil {
		t.Fatal("deleted a built-in blueprint's source")
	}
	// kept in the settings, so a restart finds the same one instead of adding another
	r.e.Close()
	newEngine(t, r)
	if after := check(); after["team-work--matt-pocock"] != before["team-work--matt-pocock"] || after["team-work--poteto"] != before["team-work--poteto"] {
		t.Fatalf("%v, then %v", before, after)
	}
}
