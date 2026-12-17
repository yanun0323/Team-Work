package usecase

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/yanun0323/Team-Work/internal/model"
	"github.com/yanun0323/Team-Work/internal/model/enum"
)

func TestMeetingExplicitWork(t *testing.T) {
	names := map[string]string{"a": "Ada", "ab": "Ada Lovelace", "b": "Bea"}
	for _, text := range []string{"@Ada Lovelace @Bea 請分工實作登入頁", "@All\n請接續工作", "@All请依次回答", "@All Please take turns", "@All 順番に回答", "@All 분담해서"} {
		if !sequentialWork(text, names) {
			t.Errorf("not recognized: %q", text)
		}
	}
	for _, text := range []string{"@All 討論後給結論", "@All 請不要依序回答", "@All 合作方式有什麼問題？", "@Bea @Ada Lovelace compare these:\n分工實作", "@All `take turns`"} {
		if sequentialWork(text, names) {
			t.Errorf("unsafe switch: %q", text)
		}
	}
}

func TestMeetingHandoffCopiesOnlyRetainedOutputs(t *testing.T) {
	from, to := t.TempDir(), t.TempDir()
	var conv []model.Message
	for _, speaker := range []string{"a", "b"} {
		path := filepath.Join(from, speaker+".log")
		if err := os.WriteFile(path, []byte(speaker), 0600); err != nil {
			t.Fatal(err)
		}
		conv = append(conv, model.Message{Role: enum.RoleUser, By: speaker, Content: []model.Block{{Type: enum.BlockToolResult, Text: path}}})
	}
	if err := copyMeetingOutputs(from, to, publishedHistory(conv, "a")); err != nil {
		t.Fatal(err)
	}
	if files, err := os.ReadDir(to); err != nil || len(files) != 1 || files[0].Name() != "a.log" {
		t.Fatalf("%v %v", files, err)
	}
}
