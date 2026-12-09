package usecase_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"image"
	"image/color"
	"image/png"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/rs/zerolog"

	"github.com/yanun0323/Team-Work/internal/adapter"
	"github.com/yanun0323/Team-Work/internal/model"
	"github.com/yanun0323/Team-Work/internal/model/enum"
	"github.com/yanun0323/Team-Work/internal/repository"
	"github.com/yanun0323/Team-Work/internal/semantic"
	"github.com/yanun0323/Team-Work/internal/usecase"
)

// TestMain runs the tests in an empty home folder: the engine reads the agents' folders there (~/.team-work/ among
// them) as sources, and what the user keeps in theirs must not change what a test sees.
//
// Tests call t.Parallel(), each on a rig of its own. A test that changes what the whole process shares stays
// sequential: the environment (t.Setenv), files in this home folder, the language (SetLanguage, i18n.Set), the waits
// export_test.go sets, or testing.AllocsPerRun.
//
// At most parallelTests of them run at once unless -parallel says otherwise: see parallelTests.
func TestMain(m *testing.M) {
	flag.Parse()
	set := false
	flag.Visit(func(f *flag.Flag) { set = set || f.Name == "test.parallel" })
	if !set {
		flag.Set("test.parallel", strconv.Itoa(parallelTests))
	}
	home, err := os.MkdirTemp("", "usecase-home-")
	if err != nil {
		panic(err)
	}
	os.Setenv("HOME", home)
	repository.SkipSyncForTests()
	blank = filepath.Join(home, "blank")
	if err := makeBlank(blank); err != nil {
		panic(err)
	}
	// a fake model that keeps failing would otherwise hold a test for the minute a real provider is waited out
	usecase.SetRetryDelay(5 * time.Millisecond)
	code := m.Run()
	os.RemoveAll(home)
	os.Exit(code)
}

// parallelTests is how many tests run at once by default, instead of one per CPU. The tests start git thousands of
// times, and on macOS Go starts a process by forking this whole one: after each fork the kernel copies every page a
// test then writes to. The more tests run at once, the more there is to copy, for every one of them, so with 18 CPUs
// the kernel took 20 times the CPU the tests did. Measured on an 18-CPU Mac (2026-11): 18 at once took 117s and about
// 1600 CPU seconds, 8 took 86s and 730, 4 took 50s and 220, 2 took 65s and 120.
const parallelTests = 4

// script is a fake model: each call takes the next reply, given what the model was just told.
type script struct {
	mu        sync.Mutex
	reply     func(req model.ModelRequest) (model.ModelReply, error)
	seen      []model.ModelRequest
	login     *adapter.LoginFlow
	loggedOut bool
	models    []model.ModelSpec
	modelsErr error // what asking for the models fails with, when set
	// listed is how many times the models were asked for.
	listed int
	// asked is each address a provider was made for, with the key it was given.
	asked   []string
	askedMu sync.Mutex // apart from mu, which tests hold to keep a reply waiting
	// midway runs after a reply's text went out, before the reply is done.
	midway func()
	// replyContext lets lifecycle tests wait for the real cancellation signal.
	replyContext func(context.Context, model.ModelRequest) (model.ModelReply, error)
}

func (s *script) Complete(ctx context.Context, req model.ModelRequest, onText func(string)) (model.ModelReply, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.seen = append(s.seen, req)
	var r model.ModelReply
	var err error
	if s.replyContext != nil {
		r, err = s.replyContext(ctx, req)
	} else {
		r, err = s.reply(req)
	}
	for _, b := range r.Content {
		if b.Type == enum.BlockText {
			onText(b.Text)
		}
	}
	if s.midway != nil {
		s.midway()
	}
	return r, err
}

func (s *script) Models(context.Context) ([]model.ModelSpec, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.listed++
	if s.modelsErr != nil {
		return nil, s.modelsErr
	}
	if s.models != nil {
		return s.models, nil
	}
	return []model.ModelSpec{{ID: "fake", Thinking: []string{"low", "high"}}}, nil
}
func (s *script) For(p model.ModelProvider, key string) (adapter.Provider, error) {
	s.askedMu.Lock()
	defer s.askedMu.Unlock()
	s.asked = append(s.asked, p.BaseURL+" "+key)
	return s, nil
}

func (s *script) askedWith(key string) []string {
	s.askedMu.Lock()
	defer s.askedMu.Unlock()
	var out []string
	for _, a := range s.asked {
		if strings.HasSuffix(a, " "+key) {
			out = append(out, a)
		}
	}
	return out
}
func (s *script) Images(p model.ModelProvider, key, imageModel string) (adapter.ImageMaker, error) {
	if !model.IsImageSubscription(p) || !p.Auth.SignedIn {
		return nil, model.Errorf(model.CodeInvalid, "no images")
	}
	return s, nil
}

// MakeImage draws one white pixel.
func (s *script) MakeImage(context.Context, string, []string, bool, *adapter.Gif, string) ([]byte, error) {
	var out bytes.Buffer
	pic := image.NewNRGBA(image.Rect(0, 0, 1, 1))
	pic.Set(0, 0, color.White)
	err := png.Encode(&out, pic)
	return out.Bytes(), err
}
func (s *script) Login(context.Context, model.ModelProvider, string) (*adapter.LoginFlow, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.login, nil
}
func (s *script) Logout(context.Context, model.ModelProvider) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.loggedOut = true
	return nil
}

func call(name string, args any) model.ModelReply {
	// the tools save_setting replaced are called through it, so their tests keep checking the same behavior
	if target, ok := settingTargets[name]; ok {
		name, args = "save_setting", map[string]any{"target": target, "action": "save", "data": args}
	}
	raw, _ := json.Marshal(args)
	return model.ModelReply{Content: []model.Block{{Type: enum.BlockToolCall, ID: name + "-1", Name: name, Args: raw}}, Usage: model.ModelUsage{Input: 1000, Output: 1000}}
}

// settingTargets are the tools save_setting replaced, by the target each is now.
var settingTargets = map[string]string{"save_blueprint": "blueprint", "save_provider": "provider", "save_employees": "employees"}

func say(text string) model.ModelReply {
	return model.ModelReply{Content: []model.Block{{Type: enum.BlockText, Text: text}}}
}

func lastIsResult(req model.ModelRequest) bool {
	last := req.Messages[len(req.Messages)-1]
	return len(last.Content) > 0 && last.Content[0].Type == enum.BlockToolResult
}

func gitOut(t *testing.T, dir string, args ...string) string {
	t.Helper()
	cmd := exec.Command("git", args...)
	cmd.Dir = dir
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("git %v: %v\n%s", args, err, out)
	}
	return strings.TrimSpace(string(out))
}

type rig struct {
	t      *testing.T
	e      *usecase.Engine
	fake   *script
	store  *repository.Store
	data   string
	folder string
	team   *model.Team
	owner  *model.Replica
	// semantic is the semantic search the engine gets, nil for none
	semantic *semantic.Service
	// log, when set, gets the engine's log; nothing does otherwise
	log io.Writer
}

// officialRepo is where the official source lives; a test reads the copy in testdata/official in its place.
const officialRepo = "https://github.com/yanun0323/Team-Work-Source"

// offline is git as a test has it: the official source is the copy in testdata/official, at the version written
// there, and no other repo on GitHub can be reached. Repos in folders are git's own.
type offline struct{ adapter.Git }

func officialCopy() (dir, commit string) {
	dir, _ = filepath.Abs(filepath.Join("testdata", "official"))
	raw, _ := os.ReadFile(filepath.Join(dir, "commit"))
	return dir, strings.TrimSpace(string(raw))
}

func (g offline) Latest(ctx context.Context, repo, ref string) (string, error) {
	if repo == officialRepo {
		_, commit := officialCopy()
		return commit, nil
	}
	if strings.HasPrefix(repo, "https://github.com/") {
		return "", errors.New("no network in tests")
	}
	return g.Git.Latest(ctx, repo, ref)
}

func (g offline) Fetch(ctx context.Context, repo, commit string) (string, error) {
	if repo == officialRepo {
		dir, _ := officialCopy()
		return dir, nil
	}
	if strings.HasPrefix(repo, "https://github.com/") {
		return "", errors.New("no network in tests")
	}
	return g.Git.Fetch(ctx, repo, commit)
}

func (g offline) Cached(repo, commit string) bool {
	if repo == officialRepo {
		_, at := officialCopy()
		return commit == at
	}
	return g.Git.Cached(repo, commit)
}

// blank is a data folder an engine started on once, with the official source checked: an engine starting on an empty
// folder starts on a copy of it, which saves each test reading and saving the official source. Made by TestMain.
var blank string

func makeBlank(dir string) error {
	store, err := repository.NewStore(dir)
	if err != nil {
		return err
	}
	defer store.Close()
	e, err := usecase.NewEngine(context.Background(), usecase.Options{
		Store: store, Git: offline{repository.NewGit(dir)}, Providers: &script{}, DataDir: dir, Log: zerolog.Nop(),
	})
	if err != nil {
		return err
	}
	defer e.Close()
	return e.CheckSource(context.Background(), usecase.OfficialSourceID)
}

// copyDir copies the files in from into to, keeping their permissions.
func copyDir(from, to string) error {
	return filepath.WalkDir(from, func(path string, d os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(from, path)
		dst := filepath.Join(to, rel)
		info, err := d.Info()
		if err != nil {
			return err
		}
		if d.IsDir() {
			return os.MkdirAll(dst, info.Mode().Perm())
		}
		raw, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		return os.WriteFile(dst, raw, info.Mode().Perm())
	})
}

// newEngine starts an engine on r's data, the official source checked as the app does on start.
func newEngine(t *testing.T, r *rig) {
	t.Helper()
	if empty, _ := os.ReadDir(r.data); len(empty) == 0 && blank != "" {
		if err := copyDir(blank, r.data); err != nil {
			t.Fatal(err)
		}
	}
	store, err := repository.NewStore(r.data)
	if err != nil {
		t.Fatal(err)
	}
	e, err := usecase.NewEngine(context.Background(), usecase.Options{
		Store: store, Git: offline{repository.NewGit(r.data)}, Providers: r.fake, DataDir: r.data, Log: r.logger(), Semantic: r.semantic,
	})
	if err != nil {
		t.Fatal(err)
	}
	r.e, r.store = e, store
	t.Cleanup(func() { e.Close(); store.Close() })
	if err := e.CheckSource(context.Background(), usecase.OfficialSourceID); err != nil {
		t.Fatal(err)
	}
}

func (r *rig) logger() zerolog.Logger {
	if r.log == nil {
		return zerolog.Nop()
	}
	return zerolog.New(r.log)
}

func newRig(t *testing.T, reply func(model.ModelRequest) (model.ModelReply, error)) *rig {
	t.Helper()
	return newRigWith(t, reply, nil)
}

// newRigWith is newRig with semantic search given to the engine.
func newRigWith(t *testing.T, reply func(model.ModelRequest) (model.ModelReply, error), sem *semantic.Service) *rig {
	t.Helper()
	r := &rig{t: t, fake: &script{reply: reply}, data: t.TempDir(), folder: t.TempDir(), semantic: sem}
	newEngine(t, r)
	ctx := context.Background()
	team, err := r.e.CreateTeam(ctx, usecase.NewTeam{Name: "公司", Folder: r.folder})
	if err != nil {
		t.Fatal(err)
	}
	r.team = team
	if _, err := r.e.AddProvider(ctx, usecase.NewProvider{Name: "p", Kind: enum.ProviderCompatible, Login: usecase.ProviderLogin{Kind: "apiKey", APIKey: "sk-secret-1234"},
		Prices: map[string]model.ModelPrice{"fake": {Input: 1, Output: 1}}}); err != nil {
		t.Fatal(err)
	}
	bp, err := r.e.CreateBlueprint(model.Blueprint{Name: "Dev", Prompt: "你是開發者", Tools: []enum.Tool{enum.ToolReadFile, enum.ToolWriteFile, enum.ToolRunCommand}})
	if err != nil {
		t.Fatal(err)
	}
	owner, err := r.e.Hire(usecase.NewReplica{TeamID: team.ID, BlueprintID: bp.ID, Name: "Ada", Model: "fake"})
	if err != nil {
		t.Fatal(err)
	}
	r.owner = owner
	return r
}

func (r *rig) world() *model.World {
	r.t.Helper()
	raw, err := r.e.Snapshot()
	if err != nil {
		r.t.Fatal(err)
	}
	w := model.NewWorld()
	if err := json.Unmarshal(raw, w); err != nil {
		r.t.Fatal(err)
	}
	return w
}

// patience is how long a test waits for what the engine does by itself. It only catches a test that would hang: the
// tests run in parallel, under -race too, and a busy machine makes a long meeting take many seconds.
const patience = time.Minute

// recheck is how often wait looks again with no change sent: some waits are for what the engine sends nothing about,
// such as what the fake model was told.
const recheck = 20 * time.Millisecond

// wait looks at the world each time the engine sends a change, which costs far less than looking every few
// milliseconds while many tests run at once.
func (r *rig) wait(what string, ok func(*model.World) bool) *model.World {
	r.t.Helper()
	var changes <-chan usecase.Event
	if _, ch, cancel, err := r.e.Subscribe(); err == nil {
		defer cancel()
		changes = ch
	}
	deadline := time.NewTimer(patience)
	defer deadline.Stop()
	tick := time.NewTicker(recheck)
	defer tick.Stop()
	for {
		if w := r.world(); ok(w) {
			return w
		}
		select {
		case _, open := <-changes:
			if !open { // dropped for falling behind: the ticks go on
				changes = nil
			}
			for drained := false; !drained && changes != nil; { // a burst of changes is looked at once
				select {
				case _, open := <-changes:
					if !open {
						changes = nil
					}
				default:
					drained = true
				}
			}
		case <-tick.C:
		case <-deadline.C:
			raw, _ := r.e.Snapshot()
			r.t.Fatalf("timed out waiting for %s\n%s", what, raw)
			return nil
		}
	}
}

func TestSubscriptionLogin(t *testing.T) {
	t.Parallel()
	r := newRig(t, func(model.ModelRequest) (model.ModelReply, error) { return say(""), nil })
	ctx := context.Background()
	p, err := r.e.AddProvider(ctx, usecase.NewProvider{Name: "訂閱", Kind: enum.ProviderOpenAI, Login: usecase.ProviderLogin{Kind: "subscription"}})
	if err != nil {
		t.Fatal(err)
	}
	if p.Auth.SignedIn || len(p.Models) != 0 {
		t.Fatalf("%+v", p)
	}
	if _, err := r.e.AddProvider(ctx, usecase.NewProvider{Name: "x", Kind: enum.ProviderGoogle, Login: usecase.ProviderLogin{Kind: "subscription"}}); err == nil {
		t.Fatal("Google subscription accepted")
	}

	// fails, with the reason shown on the provider
	r.fake.mu.Lock()
	r.fake.login = &adapter.LoginFlow{Prompt: model.LoginPrompt{Method: "browser", URL: "https://login"},
		Wait:  func(context.Context) error { return model.Errorf(model.CodeInvalid, "不接受") },
		Paste: func(string) error { return nil }}
	r.fake.mu.Unlock()
	if _, err := r.e.StartLogin(ctx, p.ID, "browser"); err != nil {
		t.Fatal(err)
	}
	w := r.wait("failure", func(w *model.World) bool {
		l := w.Providers[p.ID].Auth.Login
		return l != nil && l.Error == "不接受"
	})
	if w.Providers[p.ID].Auth.SignedIn {
		t.Fatal("signed in after failing")
	}

	// waits, can be pasted into, and ends signed in with the models
	pasted := make(chan string, 1)
	r.fake.mu.Lock()
	r.fake.login = &adapter.LoginFlow{Prompt: model.LoginPrompt{Method: "browser", URL: "https://login"},
		Wait: func(ctx context.Context) error {
			select {
			case <-pasted:
				return nil
			case <-ctx.Done():
				return ctx.Err()
			}
		},
		Paste: func(v string) error { pasted <- v; return nil }}
	r.fake.mu.Unlock()
	prompt, err := r.e.StartLogin(ctx, p.ID, "")
	if err != nil || prompt.URL != "https://login" {
		t.Fatalf("%+v %v", prompt, err)
	}
	if err := r.e.PasteLogin(p.ID, "code"); err != nil {
		t.Fatal(err)
	}
	w = r.wait("signed in", func(w *model.World) bool { return w.Providers[p.ID].Auth.SignedIn })
	if a := w.Providers[p.ID]; a.Auth.Login != nil || len(a.Models) == 0 {
		t.Fatalf("%+v", a)
	}

	// renaming stays signed in
	name := "新名字"
	if err := r.e.UpdateProvider(ctx, p.ID, usecase.ProviderPatch{Name: &name}); err != nil {
		t.Fatal(err)
	}
	if w := r.world(); !w.Providers[p.ID].Auth.SignedIn || w.Providers[p.ID].Name != name {
		t.Fatalf("%+v", w.Providers[p.ID])
	}
	if err := r.e.Logout(ctx, p.ID); err != nil {
		t.Fatal(err)
	}
	if w := r.world(); w.Providers[p.ID].Auth.SignedIn || !r.fake.loggedOut {
		t.Fatal("still signed in")
	}
	// cancelling a sign-in under way ends its wait
	if _, err := r.e.StartLogin(ctx, p.ID, ""); err != nil {
		t.Fatal(err)
	}
	if err := r.e.CancelLogin(p.ID); err != nil {
		t.Fatal(err)
	}
	if err := r.e.PasteLogin(p.ID, "x"); err == nil {
		t.Fatal("a cancelled login took a paste")
	}
	// a key provider has no sign-in
	for id, q := range r.world().Providers {
		if q.Auth.Kind == "apiKey" {
			if _, err := r.e.StartLogin(ctx, id, ""); err == nil {
				t.Fatal("signed in to an API key")
			}
		}
	}
}

func TestKeyNeverReachesClients(t *testing.T) {
	t.Parallel()
	r := newRig(t, func(model.ModelRequest) (model.ModelReply, error) { return say(""), nil })
	raw, err := r.e.Snapshot()
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(raw), "sk-secret-1234") {
		t.Fatal("the API key is in the world")
	}
	if !strings.Contains(string(raw), `"keyHint":"1234"`) {
		t.Fatal("no key hint")
	}
}

func TestCannotDeleteWhatIsInUse(t *testing.T) {
	t.Parallel()
	r := newRig(t, func(model.ModelRequest) (model.ModelReply, error) { return say(""), nil })
	w := r.world()
	for id := range w.Providers {
		if err := r.e.DeleteProvider(context.Background(), id); err == nil {
			t.Fatal("a provider in use was deleted")
		}
	}
	if err := r.e.DeleteBlueprint(r.owner.BlueprintID, ""); err == nil {
		t.Fatal("a blueprint in use was deleted")
	}
}

func TestKeysStayOutOfTheDocuments(t *testing.T) {
	t.Parallel()
	r := newRig(t, func(model.ModelRequest) (model.ModelReply, error) { return say(""), nil })
	docs, err := r.store.LoadDocs(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(docs) == 0 {
		t.Fatal("nothing saved")
	}
	for _, d := range docs {
		if strings.Contains(string(d.Data), "sk-secret-1234") {
			t.Fatalf("key stored in document %s", d.Kind)
		}
	}
}

func TestCompanyFolderSkillsComeFirstForEveryBlueprint(t *testing.T) {
	t.Parallel()
	writeSkill := func(dir, name, description string) {
		t.Helper()
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "SKILL.md"), []byte("---\nname: "+name+"\ndescription: "+description+"\n---\n做法\n"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	r := newRig(t, func(model.ModelRequest) (model.ModelReply, error) { return say("好"), nil })
	writeSkill(filepath.Join(r.folder, ".claude", "skills", "shared"), "shared", "專案的")
	writeSkill(filepath.Join(r.folder, ".agents", "skills", "lint"), "lint", "專案檢查")
	writeSkill(filepath.Join(r.folder, ".team-work", "deploy"), "deploy", "專案部署")
	writeSkill(filepath.Join(r.folder, ".codex", "skills", "review"), "review", "專案審查")
	mine := t.TempDir()
	writeSkill(filepath.Join(mine, "skills", "shared"), "shared", "藍圖的")
	bp := *r.world().Blueprints[r.owner.BlueprintID]
	bp.Skills = []model.SkillPack{{Source: &model.BlueprintSource{Kind: "local", Path: mine}, Exclude: []string{}}}
	if err := r.e.SaveBlueprint(bp.ID, bp); err != nil {
		t.Fatal(err)
	}

	c, err := r.e.CreateChat(usecase.NewChat{TeamID: r.team.ID, ReplicaID: r.owner.ID, Text: "嗨"})
	if err != nil {
		t.Fatal(err)
	}
	r.wait("reply", func(w *model.World) bool { return w.Chats[c.ID].ReplyAt == nil && len(w.Chats[c.ID].Messages) == 2 })
	system := r.fake.requests()[0].System
	for _, want := range []string{"專案的", "專案檢查", "專案部署", "專案審查"} {
		if !strings.Contains(system, want) {
			t.Fatalf("%s missing from the chat's skills:\n%s", want, system)
		}
	}
	if strings.Contains(system, "藍圖的") {
		t.Fatalf("the company's skill should win over the blueprint's by the same name:\n%s", system)
	}

	skills, err := r.e.ReplicaSkills(context.Background(), r.owner.ID)
	if err != nil {
		t.Fatal(err)
	}
	if at := slices.IndexFunc(skills, func(s usecase.SkillInfo) bool { return s.Name == "shared" }); at < 0 || skills[at].Description != "專案的" {
		t.Fatalf("$ should offer the company's skill: %+v", skills)
	}
	for _, name := range []string{"lint", "deploy", "review"} {
		if !slices.ContainsFunc(skills, func(s usecase.SkillInfo) bool { return s.Name == name }) {
			t.Fatalf("$ should offer %s: %+v", name, skills)
		}
	}
}

// chat starts a chat with employee replicaID in the rig's company and waits for the reply.
func (r *rig) chat(replicaID, text string) *model.Chat {
	r.t.Helper()
	c, err := r.e.CreateChat(usecase.NewChat{TeamID: r.team.ID, ReplicaID: replicaID, Text: text})
	if err != nil {
		r.t.Fatal(err)
	}
	return r.wait("chat reply", chatDone(c.ID)).Chats[c.ID]
}

// codeOf is the code of a model.Error, or "" for any other error.
func codeOf(err error) string {
	var e *model.Error
	if errors.As(err, &e) {
		return e.Code
	}
	return ""
}

// setReply changes how the model answers from here on.
func (r *rig) setReply(fn func(model.ModelRequest) (model.ModelReply, error)) {
	r.fake.mu.Lock()
	r.fake.reply = fn
	r.fake.mu.Unlock()
}

// sentText is every text of a request's messages, one a line.
func sentText(req model.ModelRequest) string {
	var b strings.Builder
	for _, m := range req.Messages {
		for _, c := range m.Content {
			b.WriteString(c.Text + "\n")
		}
	}
	return b.String()
}

// requests is what the model was asked so far, safe while a run is under way.
func (s *script) requests() []model.ModelRequest {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Clone(s.seen)
}

func ptrTo[T any](v T) *T { return &v }

func copyOf[T any](v T) T {
	raw, _ := json.Marshal(v)
	var out T
	_ = json.Unmarshal(raw, &out)
	return out
}
