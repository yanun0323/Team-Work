package usecase_test

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/yanun0323/Team-Work/internal/model"
	"github.com/yanun0323/Team-Work/internal/model/enum"
	"github.com/yanun0323/Team-Work/internal/usecase"
)

func TestCodeModeSettingCanBeDisabledAndReenabled(t *testing.T) {
	t.Parallel()
	r := newRig(t, func(model.ModelRequest) (model.ModelReply, error) { return say("ok"), nil })
	if !r.world().Preferences.CodeMode {
		t.Fatal("off by default")
	}
	for _, bad := range []string{`null`, `"yes"`, `1`} {
		err := r.e.UpdatePreferences(map[string]json.RawMessage{"codeMode": json.RawMessage(bad)})
		var known *model.Error
		if !errors.As(err, &known) || known.Code != model.CodeInvalid {
			t.Fatalf("%s: %v", bad, err)
		}
	}
	if err := r.e.UpdatePreferences(map[string]json.RawMessage{"codeMode": json.RawMessage(`false`)}); err != nil {
		t.Fatal(err)
	}
	if r.world().Preferences.CodeMode {
		t.Fatal("not turned off")
	}
	raw, err := os.ReadFile(filepath.Join(r.data, "preferences.yaml"))
	if err != nil || !strings.Contains(string(raw), "codeMode: false") {
		t.Fatalf("%s %v", raw, err)
	}
	r.e.Close()
	newEngine(t, r)
	if r.world().Preferences.CodeMode {
		t.Fatal("lost on restart")
	}
	if err := r.e.UpdatePreferences(map[string]json.RawMessage{"codeMode": json.RawMessage(`true`)}); err != nil || !r.world().Preferences.CodeMode {
		t.Fatal(err)
	}
}

// scriptTools are the tools a request says scripts may call, sorted; nil without exec.
func scriptTools(req model.ModelRequest) []string {
	if !hasExec(req) {
		return nil
	}
	out := []string{}
	for _, s := range req.Tools {
		if s.Name != "exec" {
			continue
		}
		for _, line := range strings.Split(s.Description, "\n") {
			if rest, ok := strings.CutPrefix(line, "Tools scripts may call, resolving to "); ok {
				_, names, _ := strings.Cut(strings.TrimSuffix(rest, "."), ": ")
				out = append(out, strings.Split(names, ", ")...)
			}
		}
	}
	slices.Sort(out)
	return out
}

func hasExec(req model.ModelRequest) bool {
	return slices.ContainsFunc(req.Tools, func(s model.ToolSpec) bool { return s.Name == "exec" })
}

func execResultOf(req model.ModelRequest) model.Block {
	m := req.Messages[len(req.Messages)-1]
	for _, b := range m.Content {
		if b.Type == enum.BlockToolResult {
			return b
		}
	}
	return model.Block{}
}

// lastLine is the last line of an exec result: what its script wrote last.
func lastLine(text string) string { return text[strings.LastIndex(text, "\n")+1:] }

var tookIn = regexp.MustCompile(`in \d+\.\d\ds`)

func plain(text string) string { return tookIn.ReplaceAllString(text, "in Ns") }

// readingTools are what an employee with read_file reads blueprints, employees and the like with.
var readingTools = []string{"list_blueprints", "list_companies", "list_employees", "list_providers",
	"read_blueprint", "read_chat", "read_company", "read_employee", "read_file", "read_provider"}

// exec comes with the setting, over the tools the employee has, in their own company. A script chains reads and only
// its summary is kept; each call it makes shows in the chat on its own line.
func TestExecReachesTheEmployeesToolsWithinTheirCompany(t *testing.T) {
	t.Parallel()
	var mu sync.Mutex
	var stranger string
	results := []model.Block{}
	const script = `
const all = await tools.list_blueprints();
const todo = all.filter(b => b.name.startsWith("待辦"));
let matched = 0;
for (const b of todo) if ((await tools.read_blueprint({id: b.id})).prompt.includes("UNIQUE" + "_A")) matched++;
let other; try { await tools.read_employee({id: OTHER}) } catch (e) { other = e.message }
let wrote; try { await tools.write_file({path: "pwned.txt", content: "x"}) } catch (e) { wrote = e.name }
const file = (await tools.read_file({path: "x.txt"})).content.trim();
text(JSON.stringify({todo: todo.length, matched, other, wrote, file}));`
	r := newRig(t, func(req model.ModelRequest) (model.ModelReply, error) {
		if lastIsResult(req) {
			if res := execResultOf(req); res.Name == "exec" {
				mu.Lock()
				results = append(results, res)
				mu.Unlock()
			}
			return say("好"), nil
		}
		if hasExec(req) {
			mu.Lock()
			code := strings.ReplaceAll(script, "OTHER", `"`+stranger+`"`)
			mu.Unlock()
			return call("exec", map[string]string{"code": code}), nil
		}
		return say("好"), nil
	})
	ctx := context.Background()
	if err := os.WriteFile(filepath.Join(r.folder, "x.txt"), []byte("hello\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	readOnly, err := r.e.CreateBlueprint(model.Blueprint{Name: "Researcher", Prompt: "你是研究員", Tools: []enum.Tool{enum.ToolReadFile}})
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"待辦一", "待辦二"} {
		if _, err := r.e.CreateBlueprint(model.Blueprint{Name: name, Prompt: "UNIQUE_A " + name}); err != nil {
			t.Fatal(err)
		}
	}
	reader, err := r.e.Hire(usecase.NewReplica{TeamID: r.team.ID, BlueprintID: readOnly.ID, Name: "Reader", Model: "fake"})
	if err != nil {
		t.Fatal(err)
	}
	other, err := r.e.CreateTeam(ctx, usecase.NewTeam{Name: "別家", Folder: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	theirs, err := r.e.Hire(usecase.NewReplica{TeamID: other.ID, BlueprintID: readOnly.ID, Name: "Stranger", Model: "fake"})
	if err != nil {
		t.Fatal(err)
	}
	mu.Lock()
	stranger = theirs.ID
	mu.Unlock()

	// once with the setting off, and once with it on
	if err := r.e.UpdatePreferences(map[string]json.RawMessage{"codeMode": json.RawMessage(`false`)}); err != nil {
		t.Fatal(err)
	}
	r.chat(reader.ID, "看看")
	for _, req := range r.fake.requests() {
		if hasExec(req) || strings.Contains(string(mustJSON(req.Tools)), "In exec scripts") {
			t.Fatal("exec offered while off")
		}
	}
	before := len(r.fake.requests())
	if err := r.e.UpdatePreferences(map[string]json.RawMessage{"codeMode": json.RawMessage(`true`)}); err != nil {
		t.Fatal(err)
	}
	c := r.chat(reader.ID, "看看")

	// a chat reads the company's terminal and keeps notes too
	want := append(slices.Clone(readingTools), "read_terminal", "forget", "remember", "search_memory")
	slices.Sort(want)
	if got := scriptTools(r.fake.requests()[before]); !slices.Equal(got, want) {
		t.Fatalf("scripts may call %v, want %v", got, want)
	}

	mu.Lock()
	res := results[len(results)-1]
	mu.Unlock()
	var summary struct {
		Todo, Matched      int
		Other, Wrote, File string
	}
	if err := json.Unmarshal([]byte(lastLine(res.Text)), &summary); err != nil || res.IsError {
		t.Fatalf("%+v %v", res, err)
	}
	// a read-only employee's script has no write_file: calling it is a TypeError, and nothing is written
	if summary.Todo != 2 || summary.Matched != 2 || summary.Other != "no employee "+theirs.ID || summary.Wrote != "TypeError" || summary.File != "hello" {
		t.Fatalf("%+v", summary)
	}

	// what the tools returned stayed in the script: the chat kept the summary alone
	conv, _ := json.Marshal(r.e.Conversation(c.ID))
	if strings.Contains(string(conv), "UNIQUE_A") || !strings.Contains(string(conv), `\"matched\":2`) {
		t.Fatalf("%s", conv)
	}
	// and the chat shows the exec call by its size, never its code, then each call its script made
	var lines []string
	for _, m := range c.Messages {
		if m.From == "tool" {
			lines = append(lines, strings.SplitN(m.Text, " ", 2)[0])
		}
	}
	if !slices.Equal(lines, []string{"exec", "list_blueprints", "read_blueprint", "read_blueprint", "read_employee", "read_file"}) {
		t.Fatalf("chat lines %q", lines)
	}
	if !regexp.MustCompile(`^exec \(\d+ chars\)$`).MatchString(c.Messages[slices.IndexFunc(c.Messages, func(m model.ChatMessage) bool { return m.From == "tool" })].Text) {
		t.Fatal("exec shown with its code")
	}
	if _, err := os.Stat(filepath.Join(r.folder, "pwned.txt")); err == nil {
		t.Fatal("exec wrote a file")
	}
}

func mustJSON(v any) []byte {
	raw, _ := json.Marshal(v)
	return raw
}

// An employee who may write and run commands does so from a script too: the files change on disk, the command runs
// in the company's folder, and the chat shows every call in the order made.
func TestExecWritesFilesAndRunsCommands(t *testing.T) {
	t.Parallel()
	const script = `await tools.write_file({path: "made.txt", content: "one\n"});
const out = await tools.run_command({command: "echo two >> made.txt && cat made.txt"});
await tools.edit_file({path: "made.txt", edits: [{old: "one", new: "uno"}]});
return out`
	r := newRig(t, func(req model.ModelRequest) (model.ModelReply, error) {
		switch {
		case lastIsResult(req):
			return say("好"), nil
		case hasExec(req):
			return call("exec", map[string]string{"code": script}), nil
		}
		return say("沒有 exec"), nil
	})
	if err := r.e.UpdatePreferences(map[string]json.RawMessage{"codeMode": json.RawMessage(`true`)}); err != nil {
		t.Fatal(err)
	}
	c, err := r.e.CreateChat(usecase.NewChat{TeamID: r.team.ID, ReplicaID: r.owner.ID, Text: "做吧"})
	if err != nil {
		t.Fatal(err)
	}
	w := r.wait("reply", func(w *model.World) bool { return chatDone(c.ID)(w) && chatHasLine(w.Chats[c.ID], "agent", "好") >= 0 })
	got, err := os.ReadFile(filepath.Join(r.folder, "made.txt"))
	if err != nil || string(got) != "uno\ntwo\n" {
		t.Fatalf("%q %v", got, err)
	}
	var names []string
	for _, m := range w.Chats[c.ID].Messages {
		if m.From == "tool" {
			names = append(names, strings.SplitN(m.Text, " ", 2)[0])
		}
	}
	if !slices.Equal(names, []string{"exec", "write_file", "run_command", "edit_file"}) {
		t.Fatalf("%q", names)
	}
	var res model.Block
	for _, req := range r.fake.requests() {
		if lastIsResult(req) {
			res = execResultOf(req)
		}
	}
	if res.IsError || !strings.Contains(res.Text, "one\ntwo") {
		t.Fatalf("%+v", res)
	}
}

var ownerSeq atomic.Int64
