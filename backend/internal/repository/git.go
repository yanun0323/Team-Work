package repository

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/yanun0323/Team-Work/internal/model"
)

const (
	remoteTimeout = 2 * time.Minute
	maxReadFile   = 1 << 20
	maxReadImage  = 25 << 20
	// maxWalkedFiles bounds how much of a folder that is not a repo gets walked.
	maxWalkedFiles = 20_000
	// worktreeTimeout bounds making a tree, which a cancelled run does not stop: a hook may hang.
	worktreeTimeout = 10 * time.Minute
)

var conflictMarks = regexp.MustCompile(`(?m)^(<<<<<<<|>>>>>>>) `)

// identityMissing is how git says it has no name or email of the user's to commit with.
var identityMissing = regexp.MustCompile(`identity unknown|empty ident name|unable to auto-detect email|no (email|name) was given`)

// orNoIdentity turns a commit that failed for want of the user's identity into an error saying so. The app never
// fills one in: commits carry the user's own name, so only the user can give it.
func orNoIdentity(err error) error {
	if err != nil && identityMissing.MatchString(err.Error()) {
		return model.Errorf(model.CodeNoGitIdentity, "git 還不知道你是誰，請在專案資料夾設定 user.name 與 user.email：commit 會用你自己的名義")
	}
	return err
}

// AppIgnores is what the app keeps inside a project folder, kept out of git there: a company's notes and a file saved
// partway. On a repo the app made itself they go in with its first commit; on one the user already had, the app only
// adds the rule and leaves it for the user to commit or drop.
var AppIgnores = []string{".team-work/", ".team-work-save-*"}

// Git runs the git command. Commands on one repo run one at a time, as git locks its own index and refs.
type Git struct {
	cacheDir string
	mu       sync.Mutex
	locks    map[string]*sync.Mutex
}

func NewGit(dataDir string) *Git {
	// cache/sources held a clone checked out in place, before each version had a folder of its own
	return &Git{cacheDir: filepath.Join(dataDir, "cache", "repos"), locks: map[string]*sync.Mutex{}}
}

func (g *Git) lock(key string) func() {
	g.mu.Lock()
	l := g.locks[key]
	if l == nil {
		l = &sync.Mutex{}
		g.locks[key] = l
	}
	g.mu.Unlock()
	l.Lock()
	return l.Unlock
}

func git(ctx context.Context, dir string, args ...string) (string, error) {
	out, err := gitRaw(ctx, dir, args...)
	return strings.TrimSpace(out), err
}

// gitRaw is git's output as it is, for output whose spaces count.
func gitRaw(ctx context.Context, dir string, args ...string) (string, error) {
	path, err := tool.path(ctx)
	if err != nil {
		return "", err
	}
	cmd := exec.CommandContext(ctx, path, args...)
	cmd.Dir = dir
	// never stop to ask for a password, and only over transports that cannot run commands
	cmd.Env = append(os.Environ(), "GIT_TERMINAL_PROMPT=0", "GIT_ALLOW_PROTOCOL=https:ssh:file")
	var out, errOut bytes.Buffer
	cmd.Stdout, cmd.Stderr = &out, &errOut
	if err := cmd.Run(); err != nil {
		if ctx.Err() != nil {
			return "", fmt.Errorf("git %s: %w", args[0], ctx.Err())
		}
		return "", fmt.Errorf("git %s: %w: %s", args[0], err, strings.TrimSpace(errOut.String()))
	}
	return out.String(), nil
}

// ignore adds AppIgnores to the repo's own .gitignore, each pattern only when git does not already leave it out. It
// commits nothing: whether the rule belongs to the project is the user's.
func (g *Git) ignore(ctx context.Context, folder string) error {
	if _, err := git(ctx, folder, "rev-parse", "--git-dir"); err != nil { // no repo: nothing to write rules into
		return nil
	}
	var missing []string
	for _, p := range AppIgnores {
		if _, err := git(ctx, folder, "check-ignore", "-q", "--no-index", p); err != nil {
			missing = append(missing, p)
		}
	}
	if len(missing) == 0 {
		return nil
	}
	raw, err := os.ReadFile(filepath.Join(folder, ".gitignore"))
	if err != nil && !os.IsNotExist(err) {
		return err
	}
	text := string(raw)
	for _, p := range missing {
		if text != "" && !strings.HasSuffix(text, "\n") {
			text += "\n"
		}
		text += p + "\n"
	}
	mode := os.FileMode(0o644)
	if info, err := os.Stat(filepath.Join(folder, ".gitignore")); err == nil {
		mode = info.Mode().Perm()
	}
	return os.WriteFile(filepath.Join(folder, ".gitignore"), []byte(text), mode)
}

// Prepare makes folder a repo when it is not one yet (with branch `master`), keeps what the app stores there out of
// git, and lists its branches. On a repo it made itself the rule goes in with the first commit; on one the user
// already had it is left uncommitted for them to decide.
func (g *Git) Prepare(ctx context.Context, folder string) ([]string, bool, error) {
	defer g.lock(folder)()
	initialized := false
	if _, err := git(ctx, folder, "rev-parse", "--git-dir"); err != nil {
		if _, err := git(ctx, folder, "init", "--initial-branch=master"); err != nil {
			return nil, false, err
		}
		if err := g.ignore(ctx, folder); err != nil {
			return nil, false, err
		}
		if _, err := git(ctx, folder, "add", ".gitignore"); err != nil {
			return nil, false, err
		}
		if _, err := git(ctx, folder, "commit", "--allow-empty", "-m", "chore: start repository"); err != nil {
			return nil, false, orNoIdentity(err)
		}
		initialized = true
	} else if err := g.ignore(ctx, folder); err != nil {
		return nil, false, err
	}
	branches, err := listBranches(ctx, folder)
	return branches, initialized, err
}

func listBranches(ctx context.Context, folder string) ([]string, error) {
	out, err := git(ctx, folder, "for-each-ref", "--format=%(refname:short)", "refs/heads")
	if err != nil {
		return nil, err
	}
	if out == "" {
		return []string{}, nil
	}
	return strings.Split(out, "\n"), nil
}

func (g *Git) Branches(ctx context.Context, folder string) ([]string, bool, error) {
	// without git no folder can be told to be a repo, and saying it is not one would be wrong
	if _, err := tool.path(ctx); err != nil {
		return []string{}, false, err
	}
	if _, err := git(ctx, folder, "rev-parse", "--git-dir"); err != nil {
		return []string{}, false, nil
	}
	branches, err := listBranches(ctx, folder)
	return branches, err == nil, err
}

func (g *Git) Uncommitted(ctx context.Context, folder string) (bool, error) {
	if _, err := git(ctx, folder, "rev-parse", "--git-dir"); err != nil {
		return false, nil
	}
	out, err := git(ctx, folder, "status", "--porcelain")
	return out != "", err
}

// Tip is the commit branch points at, or HEAD's when branch is "". It is "" when folder is no repo or has no such commit
// yet.
func (g *Git) Tip(ctx context.Context, folder, branch string) (string, error) {
	if _, err := tool.path(ctx); err != nil {
		return "", err
	}
	if _, err := git(ctx, folder, "rev-parse", "--git-dir"); err != nil {
		return "", nil
	}
	ref := "HEAD"
	if branch != "" {
		ref = "refs/heads/" + branch
	}
	sha, err := git(ctx, folder, "rev-parse", "-q", "--verify", "--end-of-options", ref+"^{commit}")
	if err != nil {
		return "", nil
	}
	return sha, nil
}

// TreeBytes adds up the sizes of the files in a commit, as git records them, without reading any file.
func (g *Git) TreeBytes(ctx context.Context, folder, commit string) (int64, error) {
	out, err := git(ctx, folder, "ls-tree", "-r", "-l", "-z", "--end-of-options", commit)
	if err != nil {
		return 0, err
	}
	var total int64
	for entry := range strings.SplitSeq(out, "\x00") {
		// <mode> <type> <object> <size>\t<path>; the size is "-" for a submodule
		meta, _, ok := strings.Cut(entry, "\t")
		if !ok {
			continue
		}
		fields := strings.Fields(meta)
		if len(fields) < 4 {
			continue
		}
		if n, err := strconv.ParseInt(fields[3], 10, 64); err == nil {
			total += n
		}
	}
	return total, nil
}

// Files lists every file under folder for "#" mentions, ignored ones too: someone may well want to point at a .env
// or a build output. Only .git is left out. Nothing else lists files this way, so git's ignore rules hold elsewhere.
func (g *Git) Files(ctx context.Context, folder string) []string {
	if path, err := tool.path(ctx); err == nil {
		if out, err := exec.CommandContext(ctx, path, "-C", folder, "ls-files", "--cached", "--others", "-z").Output(); err == nil {
			return strings.FieldsFunc(string(out), func(r rune) bool { return r == 0 })
		}
	}
	var files []string
	_ = filepath.WalkDir(folder, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		if d.IsDir() {
			if d.Name() == ".git" {
				return fs.SkipDir
			}
			return nil
		}
		if rel, err := filepath.Rel(folder, p); err == nil {
			files = append(files, filepath.ToSlash(rel))
		}
		if len(files) >= maxWalkedFiles {
			return fs.SkipAll
		}
		return ctx.Err()
	})
	return files
}

// Ignored says which of paths, relative to folder with "/" separators, git's ignore rules leave out; a folder ends in
// "/" so rules for folders only apply. None are when folder is no repo or git cannot run, except that .git and
// everything in it always is: git's own data is never part of the repo, though check-ignore does not say so.
func (g *Git) Ignored(ctx context.Context, folder string, paths []string) map[string]bool {
	ignored := map[string]bool{}
	for _, p := range paths {
		if slices.Contains(strings.Split(strings.TrimSuffix(p, "/"), "/"), ".git") {
			ignored[p] = true
		}
	}
	path, err := tool.path(ctx)
	if err != nil || len(paths) == 0 {
		return ignored
	}
	cmd := exec.CommandContext(ctx, path, "-C", folder, "check-ignore", "--stdin", "-z")
	cmd.Stdin = strings.NewReader(strings.Join(paths, "\x00") + "\x00")
	// exits 1 when none is ignored, and 128 outside a repo: either way what it printed is the answer
	out, _ := cmd.Output()
	for _, p := range strings.FieldsFunc(string(out), func(r rune) bool { return r == 0 }) {
		ignored[p] = true
	}
	return ignored
}

// DropWorktree takes away a work tree the app made for a task before tasks were removed, when it holds no change
// left uncommitted (files git ignores, such as installed packages, do not count). Its branch stays, with every commit
// on it. removed is false when dir is no work tree or has such changes, which are left for the user.
func (g *Git) DropWorktree(ctx context.Context, dir string) (removed bool, err error) {
	if _, err := os.Stat(filepath.Join(dir, ".git")); err != nil {
		return false, nil
	}
	common, err := git(ctx, dir, "rev-parse", "--path-format=absolute", "--git-common-dir")
	if err != nil {
		return false, err
	}
	if status, err := git(ctx, dir, "status", "--porcelain", "--untracked-files=all"); err != nil || status != "" {
		return false, err
	}
	defer g.lock(common)()
	// without --force git itself refuses a tree that changed since
	if _, err := git(ctx, common, "worktree", "remove", dir); err != nil {
		return false, err
	}
	return true, nil
}

func checkRepo(repo string) error {
	if repo == "" || strings.HasPrefix(repo, "-") {
		return model.Errorf(model.CodeInvalid, "Git 位址不正確")
	}
	return nil
}

var fullCommit = regexp.MustCompile(`^[0-9a-f]{40}([0-9a-f]{24})?$`)

// versionDir is where repo at commit, a full commit id, is kept.
func (g *Git) versionDir(repo, commit string) string {
	sum := sha256.Sum256([]byte(repo))
	return filepath.Join(g.cacheDir, hex.EncodeToString(sum[:8]), commit)
}

func (g *Git) Cached(repo, commit string) bool {
	if checkRepo(repo) != nil || !fullCommit.MatchString(commit) {
		return false
	}
	_, err := os.Stat(filepath.Join(g.versionDir(repo, commit), ".git"))
	return err == nil
}

// Fetch gives a folder holding repo at commit, or at its default branch's newest when commit is empty. Each repo is
// cloned once, and each version read gets a folder of its own that never changes afterwards, so work under way keeps
// the version it started with when a newer one is put in place. A version already here is read without the network.
func (g *Git) Fetch(ctx context.Context, repo, commit string) (string, error) {
	if err := checkRepo(repo); err != nil {
		return "", err
	}
	if g.Cached(repo, commit) {
		return g.versionDir(repo, commit), nil
	}
	base := filepath.Dir(g.versionDir(repo, "x"))
	ctx, cancel := context.WithTimeout(ctx, remoteTimeout)
	defer cancel()
	defer g.lock(base)()
	clone := filepath.Join(base, "repo.git")
	if _, err := os.Stat(filepath.Join(clone, "HEAD")); err != nil {
		if err := os.MkdirAll(base, 0o700); err != nil {
			return "", err
		}
		_ = os.RemoveAll(clone) // what a clone cut short left
		if _, err := git(ctx, base, "clone", "--mirror", "--", repo, clone); err != nil {
			return "", err
		}
	} else if _, err := git(ctx, clone, "cat-file", "-e", "--end-of-options", commit+"^{commit}"); commit == "" || err != nil {
		if _, err := git(ctx, clone, "fetch", "--prune", "origin"); err != nil {
			return "", err
		}
	}
	if commit == "" {
		commit = "HEAD"
	}
	sha, err := git(ctx, clone, "rev-parse", "--verify", "--end-of-options", commit+"^{commit}")
	if err != nil {
		return "", model.Errorf(model.CodeNotFound, "找不到版本 %s", commit)
	}
	dir := filepath.Join(base, sha)
	if _, err := os.Stat(filepath.Join(dir, ".git")); err == nil {
		return dir, nil
	}
	_ = os.RemoveAll(dir)
	_, _ = git(ctx, clone, "worktree", "prune")
	if _, err := git(ctx, clone, "worktree", "add", "--detach", dir, sha); err != nil {
		return "", err
	}
	return dir, nil
}

func (g *Git) Latest(ctx context.Context, repo, ref string) (string, error) {
	if err := checkRepo(repo); err != nil {
		return "", err
	}
	ctx, cancel := context.WithTimeout(ctx, remoteTimeout)
	defer cancel()
	if ref == "" {
		ref = "HEAD"
	}
	out, err := git(ctx, "", "ls-remote", "--", repo, ref, ref+"^{}")
	if err != nil {
		return "", err
	}
	// ls-remote matches the pattern against the tail of every ref, so "main" also lists changeset-release/main;
	// take the ref named exactly, a branch before a tag, and a tag's commit rather than the tag itself.
	found := map[string]string{}
	for _, line := range strings.Split(out, "\n") {
		if f := strings.Fields(line); len(f) == 2 {
			found[f[1]] = f[0]
		}
	}
	for _, name := range []string{ref, "refs/heads/" + ref, "refs/tags/" + ref + "^{}", "refs/tags/" + ref} {
		if sha := found[name]; sha != "" {
			return sha, nil
		}
	}
	return "", model.Errorf(model.CodeNotFound, "找不到版本 %s", ref)
}
