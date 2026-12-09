package usecase

import (
	"os"
	"path/filepath"
)

// dropRetired clears what tasks left in the cache before they were removed: the command output and attachments of
// the tasks and steps in ids, and each task's work tree that holds no change left uncommitted. A work tree with such
// changes stays for the user, and every task's branch stays in the project, with all that was committed on it. It
// runs once at start, outside the lock, and goes again at the next start for whatever it could not finish.
func (e *Engine) dropRetired(ids []string) {
	defer e.wg.Done()
	for _, id := range ids {
		for _, dir := range []string{e.outputRoot(id), e.attachmentRoot(id)} {
			if err := os.RemoveAll(dir); err != nil {
				e.log.Warn().Err(err).Str("dir", dir).Msg("remove a task's cache")
			}
		}
	}
	root := filepath.Join(e.dataDir, "cache", "worktrees")
	teams, _ := os.ReadDir(root)
	for _, team := range teams {
		if !team.IsDir() {
			continue
		}
		trees, _ := os.ReadDir(filepath.Join(root, team.Name()))
		for _, tree := range trees {
			if e.ctx.Err() != nil {
				return
			}
			dir := filepath.Join(root, team.Name(), tree.Name())
			removed, err := e.git.DropWorktree(e.ctx, dir)
			if err != nil {
				e.log.Warn().Err(err).Str("dir", dir).Msg("remove a task's work tree")
			}
			if removed {
				e.semantic.Forget(dir) // its search index goes with it
			}
		}
		_ = os.Remove(filepath.Join(root, team.Name())) // only once empty
	}
	_ = os.Remove(root)
}
