package usecase_test

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/yanun0323/Team-Work/internal/model"
	"github.com/yanun0323/Team-Work/internal/usecase"
)

// These tests stop a step's or chat's background command while its process group cannot be looked up: it is killed,
// but nothing can say it is over. Until it can, it stays known as running, the work tree it writes to takes no other
// writer, and nothing is said stopped or ended; once the group can be looked up, it ends, told once.

// faultyEndWait is how long ending a scope waits for its commands while their groups cannot be looked up.
const faultyEndWait = 300 * time.Millisecond

// settleTime is how long a test watches for something that must not happen: well past faultyEndWait.
const settleTime = time.Second

const (
	leftLine    = "尚未確認結束"
	drainedLine = "背景指令已確認結束"
)

// faultyRig is a rig whose background commands' process groups cannot be looked up while the flag is set.
func faultyRig(t *testing.T) (*rig, *atomic.Bool) {
	t.Helper()
	r := newRig(t, nil)
	failing := new(atomic.Bool)
	r.e.FailJobLookups(failing, faultyEndWait)
	return r, failing
}

// grandCommand runs a sleeping grandchild in the background, its pid written to path.
func grandCommand(path string) string {
	return "sh -c 'sleep 60 & echo $! > " + path + "; wait'"
}

// pidSoon waits, from a fake model's reply, for a pid written to path; 0 when none comes.
func pidSoon(path string) int {
	for deadline := time.Now().Add(patience); time.Now().Before(deadline); time.Sleep(10 * time.Millisecond) {
		b, _ := os.ReadFile(path)
		if pid, err := strconv.Atoi(strings.TrimSpace(string(b))); err == nil && pid > 0 {
			return pid
		}
	}
	return 0
}

// chatWithCommand starts a chat whose reply leaves a background command running, and returns it with the
// command's grandchild.
func chatWithCommand(t *testing.T, r *rig) (*model.Chat, int) {
	t.Helper()
	pid := filepath.Join(t.TempDir(), "grand.pid")
	r.setReply(func(req model.ModelRequest) (model.ModelReply, error) {
		if lastIsResult(req) {
			return say("在跑"), nil
		}
		return background(grandCommand(pid)), nil
	})
	c, err := r.e.CreateChat(usecase.NewChat{TeamID: r.team.ID, ReplicaID: r.owner.ID, Text: "跑一下"})
	if err != nil {
		t.Fatal(err)
	}
	grand := pidIn(t, pid)
	r.wait("reply", chatDone(c.ID))
	return c, grand
}

// Deleting a chat whose command cannot be known to be over keeps it known as running, and its output, until it is.
func TestDeletingAChatKeepsCommandsNotKnownOver(t *testing.T) {
	t.Parallel()
	r, failing := faultyRig(t)
	c, grand := chatWithCommand(t, r)
	out := r.e.OutputRoot(c.ID)
	if _, err := os.Stat(out); err != nil {
		t.Fatalf("no output kept: %v", err)
	}
	asked := len(r.fake.requests())
	failing.Store(true)
	if err := r.e.DeleteChat(c.ID); err != nil {
		t.Fatal(err)
	}
	waitDead(t, grand)
	time.Sleep(settleTime)
	if got := r.e.JobsRunning("chat:"); len(got) != 1 {
		t.Fatalf("forgotten while not known to be over: %v", got)
	}
	if _, err := os.Stat(out); err != nil {
		t.Fatal("its output went while the command was not known to be over")
	}
	failing.Store(false)
	for deadline := time.Now().Add(patience); ; time.Sleep(10 * time.Millisecond) {
		_, err := os.Stat(out)
		if len(r.e.JobsRunning("chat:")) == 0 && os.IsNotExist(err) {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("never over once its group could be looked up")
		}
	}
	if n := len(r.fake.requests()); n != asked {
		t.Fatalf("a deleted chat was woken: %d calls, %d before", n, asked)
	}
	if r.world().Chats[c.ID] != nil {
		t.Fatal("the chat came back")
	}
}

// Closing the engine while a chat's command cannot be known to be over keeps it known as running until it is.
func TestClosingKeepsCommandsNotKnownOver(t *testing.T) {
	t.Parallel()
	r, failing := faultyRig(t)
	_, grand := chatWithCommand(t, r)
	failing.Store(true)
	r.e.Close()
	waitDead(t, grand)
	if got := r.e.JobsRunning("chat:"); len(got) != 1 {
		t.Fatalf("forgotten at close while not known to be over: %v", got)
	}
	failing.Store(false)
	for deadline := time.Now().Add(patience); len(r.e.JobsRunning("chat:")) > 0; time.Sleep(10 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatal("never over once its group could be looked up")
		}
	}
}
