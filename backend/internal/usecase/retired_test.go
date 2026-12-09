package usecase_test

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/yanun0323/Team-Work/internal/model"
)

// What a version from before tasks were removed left goes at the first start: the records of tasks, their steps,
// flows and owners' logs, the command output tasks kept, and every work tree with nothing uncommitted. A work tree
// with changes stays for the user, and every task's branch stays in the project.
func TestTasksLeftByAnOlderVersionGoAtStart(t *testing.T) {
	t.Parallel()
	r := newRig(t, func(model.ModelRequest) (model.ModelReply, error) { return say("好"), nil })
	gitOut(t, r.folder, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "start")
	trees := filepath.Join(r.data, "cache", "worktrees", r.team.ID)
	clean, dirty := filepath.Join(trees, "task-1"), filepath.Join(trees, "task-2")
	gitOut(t, r.folder, "worktree", "add", "-q", "-b", "task/1", clean)
	gitOut(t, r.folder, "worktree", "add", "-q", "-b", "task/2", dirty)
	if err := os.WriteFile(filepath.Join(dirty, "half-done.txt"), []byte("還沒提交"), 0o644); err != nil {
		t.Fatal(err)
	}
	output := filepath.Join(r.data, "cache", "outputs", "task-1")
	if err := os.MkdirAll(output, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(output, "command-1.log"), []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	r.e.Close()
	var old []model.Doc
	for _, kind := range []string{"task", "subTask", "workflow", "taskLog", "taskActs"} {
		old = append(old, model.Doc{Kind: kind, ID: "task-1", Data: []byte(`{"id":"task-1"}`)})
	}
	old = append(old, model.Doc{Kind: "conv", ID: "sub-1", Data: []byte(`[]`)})
	if err := r.store.Apply(context.Background(), old, nil, nil); err != nil {
		t.Fatal(err)
	}

	newEngine(t, r)
	r.wait("the clean work tree to go", func(*model.World) bool {
		_, err := os.Stat(clean)
		return os.IsNotExist(err)
	})
	if raw, err := os.ReadFile(filepath.Join(dirty, "half-done.txt")); err != nil || string(raw) != "還沒提交" {
		t.Fatalf("the work tree with changes did not stay: %q %v", raw, err)
	}
	if branches := gitOut(t, r.folder, "branch", "--list", "task/*"); !strings.Contains(branches, "task/1") || !strings.Contains(branches, "task/2") {
		t.Fatalf("branches: %q", branches)
	}
	r.wait("the task's output to go", func(*model.World) bool {
		_, err := os.Stat(output)
		return os.IsNotExist(err)
	})

	// the records go with the first save, and do not come back after a restart
	r.chat(r.owner.ID, "嗨")
	docs, err := r.store.LoadDocs(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	for _, d := range docs {
		if d.ID == "task-1" || d.ID == "sub-1" {
			t.Fatalf("%s %s is still kept", d.Kind, d.ID)
		}
	}
	r.e.Close()
	newEngine(t, r)
	if _, err := os.Stat(dirty); err != nil {
		t.Fatal("the work tree with changes went at the next start")
	}
}
