package usecase_test

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"

	"github.com/yanun0323/Team-Work/internal/model"
	"github.com/yanun0323/Team-Work/internal/model/enum"
	"github.com/yanun0323/Team-Work/internal/usecase"
)

// listKeys runs a list tool in a chat and gives the fields of its rows.
func listKeys(t *testing.T, r *rig, m *moves, tool string) (rows []map[string]any, keys []string) {
	t.Helper()
	inChat(t, r, m, doing(tool, map[string]any{}))
	if err := json.Unmarshal([]byte(lastResult(t, r).Text), &rows); err != nil {
		t.Fatal(err)
	}
	if len(rows) == 0 {
		t.Fatalf("%s listed nothing", tool)
	}
	for _, row := range rows {
		for k := range row {
			if !slices.Contains(keys, k) {
				keys = append(keys, k)
			}
		}
	}
	slices.Sort(keys)
	return rows, keys
}

func TestListsGiveOnlyWhatTellsItemsApart(t *testing.T) {
	t.Parallel()
	r, m := manageRig(t)
	for tool, want := range map[string][]string{
		"list_blueprints": {"id", "name"},
		"list_employees":  {"id", "name"},
		"list_companies":  {"id", "name"},
		"list_providers":  {"id", "name"},
	} {
		if _, keys := listKeys(t, r, m, tool); !slices.Equal(keys, want) {
			t.Errorf("%s gives %v, want %v", tool, keys, want)
		}
	}

	// the airport's staff reach every company, so are told whose
	m.add(doing("list_employees", map[string]any{}))
	a, err := r.e.CreateAirportChat(usecase.NewAirportChat{Model: "fake", Text: "看"})
	if err != nil {
		t.Fatal(err)
	}
	r.wait("airport", chatDone(a.ID))
	for _, res := range lastResults(r) {
		var rows []map[string]any
		if err := json.Unmarshal([]byte(res.Text), &rows); err != nil {
			t.Fatal(err)
		}
		if len(rows) == 0 || rows[0]["teamId"] != r.team.ID {
			t.Errorf("%s: %s", res.Name, res.Text)
		}
	}
}

func TestReadToolsGiveItemsInFull(t *testing.T) {
	t.Parallel()
	r, m := manageRig(t)
	p := providerNamed(r.world(), "p")
	for _, tc := range []struct {
		tool, id string
		want     []string
	}{
		{"read_blueprint", r.owner.BlueprintID, []string{`"version":"`, `"prompt":"你是開發者"`, `"tools":["readFile"`, `"editable":true`}},
		{"read_employee", r.owner.ID, []string{`"version":"`, `"teamId":"` + r.team.ID, `"model":"fake"`, `"blueprint":"Dev"`}},
		{"read_company", r.team.ID, []string{`"name":"公司"`, `"folder":"` + r.folder, `"targetBranch":`}},
		{"read_provider", p.ID, []string{`"version":"`, `"models":[`, `"keyHint":"1234"`, `"prices":`}},
	} {
		res := toolText(t, r, m, tc.tool, map[string]any{"id": tc.id})
		if res.IsError {
			t.Fatalf("%s: %s", tc.tool, res.Text)
		}
		for _, want := range tc.want {
			if !strings.Contains(res.Text, want) {
				t.Errorf("%s has no %s: %s", tc.tool, want, res.Text)
			}
		}
		if strings.Contains(res.Text, "sk-secret-1234") {
			t.Fatalf("%s shows a key", tc.tool)
		}
	}
}

func TestReadToolsTellUnknownAndUnreachableAlike(t *testing.T) {
	t.Parallel()
	r, m := manageRig(t)
	other, err := r.e.CreateTeam(t.Context(), usecase.NewTeam{Name: "別家", Folder: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	stranger, err := r.e.Hire(usecase.NewReplica{TeamID: other.ID, BlueprintID: r.owner.BlueprintID, Name: "Zed", Model: "fake"})
	if err != nil {
		t.Fatal(err)
	}
	hidden, err := r.e.CreateBlueprint(model.Blueprint{Name: "藏起來", Tools: []enum.Tool{enum.ToolReadFile}})
	if err != nil {
		t.Fatal(err)
	}
	if err := r.e.HideBlueprint(hidden.ID, true); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ tool, kind, id string }{
		{"read_employee", "employee", stranger.ID},
		{"read_employee", "employee", "rep-999"},
		{"read_company", "company", other.ID},
		{"read_company", "company", "team-999"},
		{"read_blueprint", "blueprint", hidden.ID},
		{"read_blueprint", "blueprint", model.PresetPrefix + "airport"},
		{"read_blueprint", "blueprint", "bp-999"},
		{"read_provider", "provider", "prov-999"},
	} {
		res := toolText(t, r, m, tc.tool, map[string]any{"id": tc.id})
		if want := "no " + tc.kind + " " + tc.id; !res.IsError || res.Text != want {
			t.Errorf("%s %s: %+v, want the error %q", tc.tool, tc.id, res, want)
		}
	}

	// the airport's staff reach the other company
	m.add(doing("read_company", map[string]any{"id": other.ID}))
	a, err := r.e.CreateAirportChat(usecase.NewAirportChat{Model: "fake", Text: "看"})
	if err != nil {
		t.Fatal(err)
	}
	r.wait("airport", chatDone(a.ID))
	if res := lastResult(t, r); res.IsError || !strings.Contains(res.Text, "別家") {
		t.Fatalf("%+v", res)
	}
}
