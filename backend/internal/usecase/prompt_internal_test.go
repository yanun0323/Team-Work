package usecase

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/yanun0323/Team-Work/internal/model"
)

// Findings left in the model's thinking never reach the user, so every employee must be told to write them out.
func TestEveryEmployeeIsToldTheUserCannotSeeTheirThinking(t *testing.T) {
	t.Parallel()
	for name, rules := range map[string]string{"chat": chatRules, "airport chat": airportChatRules} {
		if !strings.Contains(rules, unseenThinkingRule) {
			t.Errorf("%s rules lack unseenThinkingRule", name)
		}
	}
}

// This checks the instructions sent to the model, not whether a model follows them.
func TestChatAskUserDescriptionRequiresAnAnswerBeforeChoices(t *testing.T) {
	t.Parallel()
	e := &Engine{}
	spec := e.chatAskUser(chatRun{}).Spec()
	var schema struct {
		Properties map[string]struct {
			Description string `json:"description"`
		} `json:"properties"`
		Required []string `json:"required"`
	}
	if err := json.Unmarshal(spec.Parameters, &schema); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(schema.Required, []string{"reply", "options"}) {
		t.Fatalf("required = %v", schema.Required)
	}
	description := spec.Description + " " + schema.Properties["reply"].Description
	for _, want := range []string{
		"answer what you can of the user's current question",
		"Put the complete reply in reply instead of repeating it as a separate message",
		"The user should be able to understand and choose from this reply and the options alone",
		"the information needed to choose, your recommendation, and what the user must decide",
		"Asking only 'Should I do that?' is not an explanation",
		"If the user only asks for your opinion, answer without requiring a choice",
		"Call it alone, once other tools' results are in",
		"type an answer, such as a name or an API key, ask in your reply",
		askUserHow,
	} {
		if !strings.Contains(description, want) {
			t.Errorf("ask_user description lacks %q", want)
		}
	}
}

// The notes a model writes between tool calls are shown in the chat, so the language rule must cover them too.
func TestLanguageRuleCoversNotesBetweenToolCalls(t *testing.T) {
	t.Parallel()
	rule := languageRule(model.LanguageZh)
	for _, want := range []string{"Traditional Chinese", "between tool calls"} {
		if !strings.Contains(rule, want) {
			t.Errorf("languageRule(zh) = %q, want it to mention %q", rule, want)
		}
	}
}

// Long English tool output made a chat drift into English (chat-766), so the rule names that case.
func TestLanguageRuleHoldsAfterEnglishToolOutput(t *testing.T) {
	t.Parallel()
	rule := languageRule(model.LanguageZh)
	if !strings.Contains(rule, "Long English tool output, code diffs, test logs and skill files do not change it either: after them, go on writing in Traditional Chinese.") {
		t.Errorf("languageRule(zh) = %q", rule)
	}
}

// The reminder comes in every chat turn, before a meeting's round note so that note still ends the message.
func TestChatNoteRemindsOfLanguage(t *testing.T) {
	t.Parallel()
	want := "[Language] Write your reply, and every note while you work, in Japanese; keep code, identifiers, paths and commands unchanged."
	if got := chatNote(model.LanguageJa, ""); got != want {
		t.Errorf("chatNote without a meeting = %q", got)
	}
	if got := chatNote(model.LanguageJa, "[Meeting] In it: Ada."); got != want+"\n[Meeting] In it: Ada." {
		t.Errorf("chatNote in a meeting = %q", got)
	}
}

// Employees are told by name which language the user reads, in each language the app can be set to.
func TestLanguageRuleNamesEveryLanguage(t *testing.T) {
	t.Parallel()
	for code, name := range map[string]string{
		model.LanguageZh: "Traditional Chinese", model.LanguageEn: "English", model.LanguageZhHans: "Simplified Chinese",
		model.LanguageJa: "Japanese", model.LanguageKo: "Korean",
	} {
		if rule := languageRule(code); !strings.Contains(rule, "Write everything the user reads in "+name+":") {
			t.Errorf("languageRule(%s) = %q", code, rule)
		}
	}
}

func TestNewMemoryLeavesThePromptBeforeItUnchanged(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 12, 18, 5, 11, 0, 0, time.Local)
	parts := func(notes ...string) promptParts {
		r := &model.Replica{}
		for i, n := range notes {
			r.Memory = append(r.Memory, model.MemoryEntry{ID: fmt.Sprint("m", i), Text: n, Source: "work", At: 86400})
		}
		return promptParts{rules: "fixed rules\n", shared: "\n# Company rules\nshared\n", role: "\n# Your role\nrole\n", memory: (&Engine{w: model.NewWorld()}).memorySection(&model.Team{}, r), date: dateRule(now)}
	}
	skills := []skill{{name: "tdd", description: "tests first", path: "/s/tdd/SKILL.md"}}
	before, after := parts("old note"), parts("old note", "new note")
	a, b := before.compose("\n# Repo role\n", skills), after.compose("\n# Repo role\n", skills)
	date := dateRule(now)
	head := strings.TrimSuffix(strings.TrimSuffix(a, date), before.memory)
	if head == a || !strings.HasPrefix(b, head) || b != head+after.memory+date {
		t.Fatalf("memory must come last but for the date, after an unchanged start:\n%s\n---\n%s", a, b)
	}
	// Only the order changed: the employee is told the same sections as before.
	for _, part := range []string{before.rules, before.shared, before.role, "\n# Repo role\n", skillsPrompt(skills), before.memory, date} {
		if strings.Count(a, part) != 1 {
			t.Fatalf("%q should appear once in:\n%s", part, a)
		}
	}
	if len(a) != len(before.rules+before.shared+before.role+"\n# Repo role\n"+skillsPrompt(skills)+before.memory+date) {
		t.Fatal("compose added or dropped text")
	}
}

// A model with no date in its prompt guesses a year from its training data and searches for "latest" news a year
// out of date (chat-2575), so the prompt must name the day and the date must change least of all, at the very end.
func TestDateRuleNamesToday(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 12, 18, 5, 11, 0, 0, time.Local)
	rule := dateRule(now)
	for _, want := range []string{"# Today's date", "Today is 2026-12-18 (Friday, local time)", "not the year your training data assumes"} {
		if !strings.Contains(rule, want) {
			t.Errorf("dateRule = %q, want it to mention %q", rule, want)
		}
	}
	if !strings.HasSuffix(rule, "\n") {
		t.Errorf("dateRule must end in a newline, like the other rule blocks: %q", rule)
	}
}
