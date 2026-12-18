package usecase_test

import (
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/yanun0323/Team-Work/internal/model"
	"github.com/yanun0323/Team-Work/internal/usecase"
)

func TestMeetingIndependentThenReview(t *testing.T) {
	t.Parallel()
	answers := []string{"甲獨有", "乙獨有", "丙獨有", "MEETING_DONE", "下一輪"}
	n := 0
	r := newRig(t, func(req model.ModelRequest) (model.ModelReply, error) {
		n++
		return say(answers[min(n, len(answers))-1]), nil
	})
	hire := func(name string) string {
		b, err := r.e.Hire(usecase.NewReplica{TeamID: r.team.ID, BlueprintID: r.owner.BlueprintID, Name: name, Model: "fake"})
		if err != nil {
			t.Fatal(err)
		}
		return b.ID
	}
	bea, cy := hire("Bea"), hire("Cy")
	c, err := r.e.CreateChat(usecase.NewChat{TeamID: r.team.ID, ReplicaID: r.owner.ID, Text: "@All 大家怎麼看", Mentions: []string{bea, cy, r.owner.ID}})
	if err != nil {
		t.Fatal(err)
	}
	r.wait("review", chatDone(c.ID))
	calls := r.fake.requests()
	for _, req := range calls[:min(3, len(calls))] {
		words := wordsOf(req.Messages)
		if strings.Contains(words, "獨有") || strings.Contains(words, "in order:") || !strings.Contains(words, "大家怎麼看") {
			t.Fatalf("initial input: %s", words)
		}
		for _, name := range []string{"run_command", "read_terminal", "write_file", "remember", "exec"} {
			if slices.Contains(toolNames(req), name) {
				t.Errorf("unexpected tool: %s", name)
			}
		}
	}
	if len(calls) != 4 || calls[3].Session != calls[2].Session || len(r.world().Chats[c.ID].Messages) != 4 {
		t.Fatalf("review calls=%d, messages=%+v", len(calls), r.world().Chats[c.ID].Messages)
	}
	check := func(first, next model.ModelRequest, own string) {
		t.Helper()
		n := len(first.Messages)
		words := wordsOf(next.Messages)
		if len(next.Messages) <= n || !reflect.DeepEqual(first.Messages, next.Messages[:n]) || !strings.Contains(wordsOf(next.Messages[n:n+1]), "assistant:text:"+own) {
			t.Fatalf("prefix changed: %s", words)
		}
		for _, answer := range answers[:3] {
			if strings.Count(words, answer) != 1 {
				t.Fatalf("lost or repeated answer: %s", words)
			}
		}
	}
	check(calls[2], calls[3], answers[2])
	if err := r.e.SayInChatTo(c.ID, "@Cy 再評估", nil, nil, []string{cy}); err != nil {
		t.Fatal(err)
	}
	r.wait("next", chatDone(c.ID))
	calls = r.fake.requests()
	if len(calls) != 5 {
		t.Fatal(len(calls))
	}
	check(calls[1], calls[4], answers[1])
}

func TestMeetingLastMentionPassesAfterReading(t *testing.T) {
	t.Parallel()
	var ada string
	n := 0
	r := newRig(t, func(req model.ModelRequest) (model.ModelReply, error) {
		n++
		switch n {
		case 1:
			return say("第一份"), nil
		case 2:
			return say("第二份"), nil
		case 3:
			pass := call("pass_to_colleague", map[string]string{"replica_id": ada, "message": "核對兩份"})
			pass.Content = append(say("準備交棒請 Ada 核對兩份").Content, pass.Content...)
			return pass, nil
		}
		return say("確認完成"), nil
	})
	ada = r.owner.ID
	b, err := r.e.Hire(usecase.NewReplica{TeamID: r.team.ID, BlueprintID: r.owner.BlueprintID, Name: "Bea", Model: "fake"})
	if err != nil {
		t.Fatal(err)
	}
	c, err := r.e.CreateChat(usecase.NewChat{TeamID: r.team.ID, ReplicaID: ada, Text: "@Ada @Bea 請評估", Mentions: []string{ada, b.ID}})
	if err != nil {
		t.Fatal(err)
	}
	r.wait("relay", chatDone(c.ID))
	calls := r.fake.requests()
	if len(calls) != 4 || calls[1].Session != calls[2].Session || calls[0].Session != calls[3].Session {
		t.Fatalf("unexpected calls: %d", len(calls))
	}
	msgs := r.world().Chats[c.ID].Messages
	if len(msgs) != 5 || msgs[3].Text != "@Ada 核對兩份" || !slices.Equal(msgs[3].Mentions, []string{ada}) {
		t.Errorf("expected one public pass: %+v", msgs)
	}
	if strings.Contains(wordsOf(calls[3].Messages), "準備交棒") || strings.Contains(wordsOf(calls[1].Messages), "第一份") || !strings.Contains(wordsOf(calls[2].Messages), "[Ada] 第一份") || !strings.Contains(wordsOf(calls[3].Messages), "[Bea] @Ada 核對兩份") {
		t.Fatal(wordsOf(calls[3].Messages))
	}
}

func TestMeetingReadChatAndHandoff(t *testing.T) {
	t.Parallel()
	var owner string
	n := 0
	r := newRig(t, func(req model.ModelRequest) (model.ModelReply, error) {
		n++
		switch n {
		case 1:
			return say("Bea的主張"), nil
		case 2:
			return call("read_chat", map[string]string{"id": strings.TrimSuffix(req.Session, "-"+owner)}), nil
		case 3:
			return call("remember", map[string]string{"text": "不可寫入"}), nil
		case 4:
			return say("Ada的主張"), nil
		case 5:
			return say("整理兩份主張"), nil
		}
		return say("收到"), nil
	})
	owner = r.owner.ID
	b, err := r.e.Hire(usecase.NewReplica{TeamID: r.team.ID, BlueprintID: r.owner.BlueprintID, Name: "Bea", Model: "fake"})
	if err != nil {
		t.Fatal(err)
	}
	c, err := r.e.CreateChat(usecase.NewChat{TeamID: r.team.ID, ReplicaID: owner, Text: "@All 討論後給結論", Mentions: []string{b.ID, owner}})
	if err != nil {
		t.Fatal(err)
	}
	r.wait("synthesis", chatDone(c.ID))
	calls := r.fake.requests()
	if len(calls) != 5 {
		t.Fatal(len(calls))
	}
	if words := wordsOf(calls[3].Messages); !strings.Contains(words, "Messages 1-1 of 1") || strings.Contains(words, "Bea的主張") || !strings.Contains(words, "read-only") {
		t.Fatal(words)
	}
	if words := wordsOf(calls[4].Messages); !strings.Contains(words, "[Bea] Bea的主張") || !strings.Contains(words, "concise synthesis") {
		t.Fatal(words)
	}
	for _, index := range []int{0, 1} {
		fork, err := r.e.HandOffChat(c.ID, index, b.ID)
		if err != nil {
			t.Fatal(err)
		}
		if len(fork.Guests) != 0 || fork.ReplyAt != nil || (index == 0 && len(fork.Messages) != 1) {
			t.Fatal(fork)
		}
		if err := r.e.SayInChat(fork.ID, "繼續", nil); err != nil {
			t.Fatal(err)
		}
		r.wait("copied", chatDone(fork.ID))
		req := r.fake.requests()[5+index]
		words := wordsOf(req.Messages)
		if req.Session != fork.ID || strings.Contains(words, "[Meeting]") || strings.Contains(words, "Messages 1-1 of 1") || strings.Contains(req.System, "message 1 came from Ada") {
			t.Fatalf("copied wrong context: %s", words)
		}
		if index == 0 && strings.Contains(words, "主張") || index == 1 && (!strings.Contains(words, "assistant:text:Bea的主張") || !strings.Contains(words, "[Ada] 整理兩份主張")) {
			t.Fatal(words)
		}
	}
}

func TestMeetingRetryKeepsSnapshot(t *testing.T) {
	t.Parallel()
	n := 0
	r := newRig(t, func(req model.ModelRequest) (model.ModelReply, error) {
		n++
		switch n {
		case 1:
			return say("不可提前看到"), nil
		case 2:
			return model.ModelReply{}, model.Errorf(model.CodeInvalid, "測試失敗")
		case 3:
			return say("再試一次"), nil
		}
		return say("MEETING_DONE"), nil
	})
	b, err := r.e.Hire(usecase.NewReplica{TeamID: r.team.ID, BlueprintID: r.owner.BlueprintID, Name: "Bea", Model: "fake"})
	if err != nil {
		t.Fatal(err)
	}
	c, err := r.e.CreateChat(usecase.NewChat{TeamID: r.team.ID, ReplicaID: r.owner.ID, Text: "@All 評估", Mentions: []string{b.ID, r.owner.ID}})
	if err != nil {
		t.Fatal(err)
	}
	r.wait("failure", chatDone(c.ID))
	if err := r.e.RetryChat(c.ID); err != nil {
		t.Fatal(err)
	}
	r.wait("retry", chatDone(c.ID))
	calls := r.fake.requests()
	if len(calls) != 4 || !reflect.DeepEqual(calls[1].Messages, calls[2].Messages) || strings.Contains(wordsOf(calls[2].Messages), "不可提前看到") || !strings.Contains(wordsOf(calls[3].Messages), "不可提前看到") {
		t.Fatalf("retry: %d calls", len(calls))
	}
}

func TestMeetingCompactionVisibility(t *testing.T) {
	t.Parallel()
	n := 0
	r := newRig(t, func(req model.ModelRequest) (model.ModelReply, error) {
		if strings.Contains(req.System, "Summarize the earlier part") {
			if strings.Contains(req.Session, "-rep-") {
				return say("私有摘要"), nil
			}
			return say("共用摘要"), nil
		}
		n++
		switch n {
		case 1:
			return say("甲未公開"), nil
		case 2:
			// Force compaction after this speaker's tool. Only their request may be summarized.
			answer := call("read_file", map[string]string{"path": "only-my-tool"})
			answer.Usage.Input = 900000
			return answer, nil
		case 3:
			return say("乙的回答"), nil
		case 4:
			answer := say("MEETING_DONE")
			answer.Usage.Input = 900000
			return answer, nil
		}
		return say("完成"), nil
	})
	b, err := r.e.Hire(usecase.NewReplica{TeamID: r.team.ID, BlueprintID: r.owner.BlueprintID, Name: "Bea", Model: "fake"})
	if err != nil {
		t.Fatal(err)
	}
	c, err := r.e.CreateChat(usecase.NewChat{TeamID: r.team.ID, ReplicaID: r.owner.ID, Text: "@All " + strings.Repeat("題", 20000), Mentions: []string{b.ID, r.owner.ID}})
	if err != nil {
		t.Fatal(err)
	}
	r.wait("review", chatDone(c.ID))
	calls := r.fake.requests()
	if len(calls) != 5 {
		t.Fatalf("got %d requests", len(calls))
	}
	if strings.Contains(wordsOf(calls[2].Messages), "甲未公開") || !strings.Contains(wordsOf(calls[3].Messages), "私有摘要") || !strings.Contains(wordsOf(calls[3].Messages), "only-my-tool") || r.world().Chats[c.ID].Compact != nil {
		t.Fatal("private compaction lost the exchange or crossed the snapshot")
	}
	if err := r.e.SayInChat(c.ID, "新問題", nil); err != nil {
		t.Fatal(err)
	}
	r.wait("shared", chatDone(c.ID))
	calls = r.fake.requests()
	if len(calls) != 7 {
		t.Fatalf("%d requests", len(calls))
	}
	shared := wordsOf(calls[5].Messages)
	if strings.Contains(shared, "MEETING_DONE") || strings.Contains(shared, "only-my-tool") || strings.Contains(shared, "私有摘要") || strings.Contains(shared, "新問題") || !strings.Contains(shared, "甲未公開") || !strings.Contains(shared, "乙的回答") || !strings.Contains(wordsOf(calls[6].Messages), "共用摘要") {
		t.Fatalf("wrong shared history: %s", shared)
	}
}

func TestMeetingUserInterruptsPoll(t *testing.T) {
	for _, action := range []string{"queue", "steer", "stop"} {
		t.Run(action, func(t *testing.T) {
			t.Parallel()
			started := make(chan struct{})
			release := make(chan struct{})
			unblock := sync.OnceFunc(func() { close(release) })
			defer unblock()
			n := 0
			r := newRig(t, func(req model.ModelRequest) (model.ModelReply, error) {
				n++
				if n == 1 {
					close(started)
					<-release
					return say("第一個回答"), nil
				}
				return say("後來的回答"), nil
			})
			b, err := r.e.Hire(usecase.NewReplica{TeamID: r.team.ID, BlueprintID: r.owner.BlueprintID, Name: "Bea", Model: "fake"})
			if err != nil {
				t.Fatal(err)
			}
			c, err := r.e.CreateChat(usecase.NewChat{TeamID: r.team.ID, ReplicaID: r.owner.ID, Text: "@All 評估", Mentions: []string{b.ID, r.owner.ID}})
			if err != nil {
				t.Fatal(err)
			}
			<-started
			if action == "stop" {
				err = r.e.StopChat(c.ID)
			} else {
				err = r.e.SayInChat(c.ID, "新指示", nil)
				if action == "steer" && err == nil {
					err = r.e.SteerChat(c.ID, r.world().Chats[c.ID].Queue[0].ID)
				}
			}
			unblock()
			if err != nil {
				t.Fatal(err)
			}
			r.wait("interrupted", chatDone(c.ID))
			calls := r.fake.requests()
			want := map[string]int{"queue": 3, "stop": 1, "steer": 2}[action]
			if len(calls) != want {
				t.Fatalf("%d calls, want %d", len(calls), want)
			}
			if action != "stop" && !strings.Contains(wordsOf(calls[want-1].Messages), "新指示") {
				t.Fatal("lost intervention")
			}
			if action == "steer" && strings.Contains(wordsOf(calls[1].Messages), "第一個回答") {
				t.Fatal("published an interrupted reply")
			}
		})
	}
}

func TestMeetingReviewPrefixAndRelease(t *testing.T) {
	t.Parallel()
	n := 0
	r := newRig(t, func(req model.ModelRequest) (model.ModelReply, error) {
		n++
		if n%3 == 0 {
			return say("MEETING_DONE"), nil
		}
		return say([]string{"", "來賓", "主持人"}[n%3]), nil
	})
	b, err := r.e.Hire(usecase.NewReplica{TeamID: r.team.ID, BlueprintID: r.owner.BlueprintID, Name: "Bea", Model: "fake"})
	if err != nil {
		t.Fatal(err)
	}
	members := []string{b.ID, r.owner.ID}
	c, err := r.e.CreateChat(usecase.NewChat{TeamID: r.team.ID, ReplicaID: r.owner.ID, Text: "@All 先想", Mentions: members})
	if err != nil {
		t.Fatal(err)
	}
	r.wait("first", chatDone(c.ID))
	if err := r.e.SayInChatTo(c.ID, "@All 再想", nil, nil, members); err != nil {
		t.Fatal(err)
	}
	r.wait("second", chatDone(c.ID))
	calls := r.fake.requests()
	if len(calls) != 6 {
		t.Fatal(len(calls))
	}
	for _, pair := range [][2]int{{0, 3}, {1, 2}, {2, 4}, {4, 5}} {
		old, next := calls[pair[0]], calls[pair[1]]
		if old.Session != next.Session || !reflect.DeepEqual(old.Tools, next.Tools) || old.System != next.System || len(next.Messages) <= len(old.Messages) || !reflect.DeepEqual(old.Messages, next.Messages[:len(old.Messages)]) {
			t.Fatalf("changed prefix %v: %s => %s", pair, wordsOf(old.Messages), wordsOf(next.Messages))
		}
	}
	if words := wordsOf(calls[3].Messages); strings.Contains(words, "MEETING_DONE") || strings.Count(words, "主持人") != 1 {
		t.Fatal(words)
	}
	if words := wordsOf(calls[4].Messages); strings.Count(words, "來賓") != 1 {
		t.Fatal(words)
	}
	if got := len(r.world().Chats[c.ID].Messages); got != 6 {
		t.Fatal(got)
	}
}

func TestMeetingNamedReviewerDoesNotPublishExtraAnswer(t *testing.T) {
	t.Parallel()
	n := 0
	r := newRig(t, func(req model.ModelRequest) (model.ModelReply, error) {
		n++
		if n == 3 {
			return say("不應公開的第二份回答"), nil
		}
		return say("獨立回答"), nil
	})
	b, err := r.e.Hire(usecase.NewReplica{TeamID: r.team.ID, BlueprintID: r.owner.BlueprintID, Name: "Bea", Model: "fake"})
	if err != nil {
		t.Fatal(err)
	}
	c, err := r.e.CreateChat(usecase.NewChat{TeamID: r.team.ID, ReplicaID: r.owner.ID, Text: "@Ada @Bea 你們的意見？", Mentions: []string{r.owner.ID, b.ID}})
	if err != nil {
		t.Fatal(err)
	}
	r.wait("review", chatDone(c.ID))
	if got := len(r.world().Chats[c.ID].Messages); got != 3 {
		t.Fatal(got)
	}
	if err := r.e.SayInChat(c.ID, "下一題", nil); err != nil {
		t.Fatal(err)
	}
	r.wait("next", chatDone(c.ID))
	calls := r.fake.requests()
	if len(calls) != 4 || strings.Contains(wordsOf(calls[3].Messages), "不應公開") {
		t.Fatal("private decision leaked")
	}
}
