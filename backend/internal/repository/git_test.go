package repository

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/yanun0323/Team-Work/internal/model"
)

func run(t *testing.T, dir string, args ...string) string {
	t.Helper()
	cmd := exec.Command("git", args...)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), "GIT_AUTHOR_NAME=t", "GIT_AUTHOR_EMAIL=t@t", "GIT_COMMITTER_NAME=t", "GIT_COMMITTER_EMAIL=t@t")
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("git %v: %v\n%s", args, err, out)
	}
	return strings.TrimSpace(string(out))
}

// A repo is cloned once; each version read has a folder of its own that a later version leaves as it was, and a
// version already here is read with the repo gone.
func TestFetchClonesOnceAndKeepsEachVersion(t *testing.T) {
	upstream := t.TempDir()
	run(t, upstream, "init", "-q", "-b", "main")
	if err := os.WriteFile(filepath.Join(upstream, "a.md"), []byte("one"), 0o644); err != nil {
		t.Fatal(err)
	}
	run(t, upstream, "add", ".")
	run(t, upstream, "commit", "-qm", "one")
	first := run(t, upstream, "rev-parse", "HEAD")
	if err := os.WriteFile(filepath.Join(upstream, "a.md"), []byte("two"), 0o644); err != nil {
		t.Fatal(err)
	}
	run(t, upstream, "commit", "-qam", "two")
	second := run(t, upstream, "rev-parse", "HEAD")

	g := NewGit(t.TempDir())
	ctx := context.Background()
	dirOne, err := g.Fetch(ctx, upstream, first)
	if err != nil {
		t.Fatal(err)
	}
	dirTwo, err := g.Fetch(ctx, upstream, second)
	if err != nil {
		t.Fatal(err)
	}
	if dirOne == dirTwo {
		t.Fatal("two versions share a folder")
	}
	for dir, want := range map[string]string{dirOne: "one", dirTwo: "two"} {
		if raw, err := os.ReadFile(filepath.Join(dir, "a.md")); err != nil || string(raw) != want {
			t.Errorf("%s has %q, want %q", dir, raw, want)
		}
	}
	clones, _ := filepath.Glob(filepath.Join(g.cacheDir, "*", "repo.git"))
	if len(clones) != 1 {
		t.Errorf("clones = %v, want one", clones)
	}
	if err := os.RemoveAll(upstream); err != nil {
		t.Fatal(err)
	}
	if again, err := g.Fetch(ctx, upstream, first); err != nil || again != dirOne {
		t.Errorf("offline fetch = %q, %v; want %q", again, err, dirOne)
	}
}

// A ref names one branch or tag exactly: another branch ending in the same name, like changeset-release/main next to
// main, is not it, whichever ls-remote lists first.
func TestLatestReadsTheRefNamedExactly(t *testing.T) {
	upstream := t.TempDir()
	run(t, upstream, "init", "-q", "-b", "main")
	run(t, upstream, "commit", "-q", "--allow-empty", "-m", "one")
	release := run(t, upstream, "rev-parse", "HEAD")
	run(t, upstream, "branch", "changeset-release/main")
	run(t, upstream, "tag", "-a", "v1", "-m", "v1")
	run(t, upstream, "commit", "-q", "--allow-empty", "-m", "two")
	main := run(t, upstream, "rev-parse", "HEAD")

	g := NewGit(t.TempDir())
	for ref, want := range map[string]string{"main": main, "": main, "refs/heads/main": main, "changeset-release/main": release, "v1": release} {
		if got, err := g.Latest(context.Background(), upstream, ref); err != nil || got != want {
			t.Errorf("Latest(%q) = %q, %v; want %q", ref, got, err, want)
		}
	}
	if _, err := g.Latest(context.Background(), upstream, "release/main"); err == nil {
		t.Error("Latest found a branch that is not there")
	}
}

// A company made in a folder that is not a repo yet leaves the app's own files ignored from its first commit; in a
// repo the user already had, the rule is added but left for the user to commit.
func TestPrepareKeepsTheAppsFolderOutOfGit(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("GIT_CONFIG_GLOBAL", filepath.Join(home, ".gitconfig"))
	g := NewGit(t.TempDir())
	ctx := context.Background()

	fresh := t.TempDir()
	if _, initialized, err := g.Prepare(ctx, fresh); err != nil || !initialized {
		t.Fatalf("%v %v", initialized, err)
	}
	raw, err := os.ReadFile(filepath.Join(fresh, ".gitignore"))
	if err != nil || !strings.Contains(string(raw), ".team-work/") {
		t.Fatalf(".gitignore = %q, %v", raw, err)
	}
	if out := run(t, fresh, "status", "--porcelain"); out != "" {
		t.Fatalf("a new company's folder is dirty: %q", out)
	}
	if !strings.Contains(run(t, fresh, "ls-tree", "--name-only", "HEAD"), ".gitignore") {
		t.Fatal("the rule is not in the first commit")
	}
	// asking again writes nothing new
	if _, _, err := g.Prepare(ctx, fresh); err != nil {
		t.Fatal(err)
	}
	raw2, _ := os.ReadFile(filepath.Join(fresh, ".gitignore"))
	if strings.Count(string(raw2), ".team-work/") != 1 {
		t.Fatalf("the rule was added twice: %q", raw2)
	}
	// and the folder really is ignored
	if err := os.MkdirAll(filepath.Join(fresh, ".team-work"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(fresh, ".team-work", "NOTES.md"), []byte("x\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if out := run(t, fresh, "status", "--porcelain", "--untracked-files=all"); out != "" {
		t.Fatalf("the app's folder shows up: %q", out)
	}

	// a repo of the user's: the rule goes in uncommitted, and their own rules are kept
	mine := t.TempDir()
	run(t, mine, "init", "-q", "-b", "main")
	if err := os.WriteFile(filepath.Join(mine, ".gitignore"), []byte("build/"), 0o644); err != nil {
		t.Fatal(err)
	}
	run(t, mine, "add", ".gitignore")
	run(t, mine, "-c", "user.name=u", "-c", "user.email=u@u", "commit", "-qm", "rules")
	if _, initialized, err := g.Prepare(ctx, mine); err != nil || initialized {
		t.Fatalf("%v %v", initialized, err)
	}
	raw3, _ := os.ReadFile(filepath.Join(mine, ".gitignore"))
	if !strings.HasPrefix(string(raw3), "build/") || !strings.Contains(string(raw3), ".team-work/") {
		t.Fatalf("the user's rules changed: %q", raw3)
	}
	if out := run(t, mine, "status", "--porcelain"); !strings.Contains(out, ".gitignore") {
		t.Fatalf("the rule was committed by the app: %q", out)
	}
	// a folder where the user committed the rule themselves is left alone entirely
	run(t, mine, "add", ".gitignore")
	run(t, mine, "-c", "user.name=u", "-c", "user.email=u@u", "commit", "-qm", "ignore the app")
	if _, _, err := g.Prepare(ctx, mine); err != nil {
		t.Fatal(err)
	}
	if out := run(t, mine, "status", "--porcelain"); out != "" {
		t.Fatalf("Prepare touched a folder it had nothing to add: %q", out)
	}
}

// Where git has no identity of the user's to commit with, the first commit of a repo the app makes says so with its
// own code, so the user is told to set one instead of the app making one up.
func TestCommitWithoutAnIdentityAsksForTheUsers(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	global := filepath.Join(home, ".gitconfig")
	if err := os.WriteFile(global, []byte("[user]\n\tuseConfigOnly = true\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	t.Setenv("GIT_CONFIG_GLOBAL", global)
	g := NewGit(t.TempDir())
	ctx := context.Background()
	noIdentity := func(what string, err error) {
		t.Helper()
		var known *model.Error
		if !errors.As(err, &known) || known.Code != model.CodeNoGitIdentity {
			t.Fatalf("%s: %v, want %s", what, err, model.CodeNoGitIdentity)
		}
	}

	_, _, err := g.Prepare(ctx, t.TempDir())
	noIdentity("a new repo", err)
}

// A work tree a task left behind goes when nothing in it is left uncommitted, files git ignores aside; its branch stays
// with its commits. One with changes, and a folder that is no work tree, stay as they are.
func TestDropWorktreeKeepsBranchesAndChanges(t *testing.T) {
	folder := t.TempDir()
	run(t, folder, "init", "-q", "-b", "main")
	write(t, folder, ".gitignore", "node_modules/\n")
	run(t, folder, "add", "-A")
	run(t, folder, "commit", "-q", "-m", "one")
	trees := t.TempDir()
	clean, dirty := filepath.Join(trees, "task-1"), filepath.Join(trees, "task-2")
	run(t, folder, "worktree", "add", "-q", "-b", "task/1", clean, "main")
	run(t, folder, "worktree", "add", "-q", "-b", "task/2", dirty, "main")
	write(t, clean, "done.txt", "work\n")
	run(t, clean, "add", "-A")
	run(t, clean, "commit", "-q", "-m", "work")
	write(t, filepath.Join(clean, "node_modules"), "x.js", "ignored\n")
	write(t, dirty, "half.txt", "not committed\n")
	g := NewGit(t.TempDir())
	ctx := context.Background()

	if removed, err := g.DropWorktree(ctx, clean); err != nil || !removed {
		t.Fatalf("clean tree: %v %v", removed, err)
	}
	if _, err := os.Stat(clean); !os.IsNotExist(err) {
		t.Fatalf("the clean tree is still there: %v", err)
	}
	if got := run(t, folder, "log", "--format=%s", "-1", "task/1"); got != "work" {
		t.Fatalf("task/1 is at %q, want its own commit", got)
	}
	if removed, err := g.DropWorktree(ctx, dirty); err != nil || removed {
		t.Fatalf("dirty tree: %v %v", removed, err)
	}
	if _, err := os.Stat(filepath.Join(dirty, "half.txt")); err != nil {
		t.Fatalf("the change was lost: %v", err)
	}
	if removed, err := g.DropWorktree(ctx, t.TempDir()); err != nil || removed {
		t.Fatalf("a plain folder: %v %v", removed, err)
	}
}

func write(t *testing.T, dir, name, text string) {
	t.Helper()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}
