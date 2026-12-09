package usecase

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"slices"
	"strings"

	"github.com/yanun0323/Team-Work/internal/adapter"
	"github.com/yanun0323/Team-Work/internal/codemode"
	"github.com/yanun0323/Team-Work/internal/model"
	"github.com/yanun0323/Team-Work/internal/model/enum"
)

const (
	toolReadBlueprint = "read_blueprint"
	toolReadEmployee  = "read_employee"
	toolReadCompany   = "read_company"
	toolReadProvider  = "read_provider"
)

// readArgs are what the read_* tools take.
type readArgs struct {
	ID     string `json:"id"`
	Before int    `json:"before"`
	Limit  int    `json:"limit"`
}

func parseRead(raw json.RawMessage) (readArgs, error) {
	var a readArgs
	if err := json.Unmarshal(raw, &a); err != nil {
		return a, err
	}
	a.ID = strings.TrimPrefix(strings.TrimSpace(a.ID), "#")
	if a.Before < 0 || a.Limit < 0 {
		return a, fmt.Errorf("before and limit must be positive")
	}
	return a, nil
}

// readingTools are list_* and read_*: lists give what tells items apart, and read_* one item in full.
func (e *Engine) readingTools(m manager) []adapter.Tool {
	return []adapter.Tool{
		lister(e, toolListBlueprints, "List the blueprints by id and name. read_blueprint reads one in full, with the version to pass to save_setting.", e.listBlueprints),
		reader(e, toolReadBlueprint, "blueprint", "Read a blueprint in full by its id: its prompt, tools, skills, whether it can be changed, and the version to pass to save_setting. Built-in blueprints, ones from Git and ones a source provides cannot be changed.", e.readBlueprint),
		lister(e, toolListEmployees, "List the employees you can reach by id and name. read_employee reads one in full, with the version to pass to save_setting.", func() []item { return e.listEmployees(m) }),
		reader(e, toolReadEmployee, "employee", "Read an employee you can reach by their id: blueprint, model, thinking level, and the version to pass to save_setting.", func(id string) (employeeView, bool) { return e.readEmployee(m, id) }),
		lister(e, toolListCompanies, "List the companies you can reach by id and name. read_company reads one in full.", func() []item { return e.listCompanies(m) }),
		reader(e, toolReadCompany, "company", "Read a company you can reach by its id: its folder and target branch.", func(id string) (companyView, bool) { return e.readCompany(m, id) }),
		lister(e, toolListProviders, "List the model providers by id and name. read_provider reads one in full, with the version to pass to save_setting.", e.listProviders),
		reader(e, toolReadProvider, "provider", "Read a model provider in full by its id: its models, each model's thinking levels, prices, and the version to pass to save_setting. API keys are never shown, only their last 4 characters.", e.readProvider),
		e.readChatTool(),
	}
}

// dataTool is a read-only funcTool exec may call too: data is what it finds, of the TypeScript type returns. Its Run
// shows the same, so a direct call and a script read alike.
type dataTool struct {
	funcTool
	data    func(ctx context.Context, cwd string, args json.RawMessage) (any, error)
	returns string
}

func (d dataTool) Structured(ctx context.Context, cwd string, args json.RawMessage) (any, error) {
	return d.data(ctx, cwd, args)
}

func (d dataTool) Returns() string { return d.returns }

// jsonTool makes a dataTool from what it finds, of type T, and how a direct call shows it.
func jsonTool[T any](name, description, schema string, data func(context.Context, string, json.RawMessage) (T, error), show func(T) model.ToolResult) dataTool {
	return dataTool{
		funcTool: funcTool{model.ToolSpec{Name: name, Description: description, Parameters: json.RawMessage(schema)}, func(ctx context.Context, cwd string, raw json.RawMessage) model.ToolResult {
			v, err := data(ctx, cwd, raw)
			if err != nil {
				return toolError("%s", err)
			}
			return show(v)
		}},
		data:    func(ctx context.Context, cwd string, raw json.RawMessage) (any, error) { return data(ctx, cwd, raw) },
		returns: codemode.TypeOf(reflect.TypeFor[T]()),
	}
}

// lister is a list_* tool: its list as JSON.
func lister[T any](e *Engine, name, description string, list func() []T) dataTool {
	return jsonTool(name, description, `{"type":"object","properties":{}}`, func(context.Context, string, json.RawMessage) ([]T, error) {
		e.mu.Lock()
		defer e.mu.Unlock()
		return list(), nil
	}, jsonOf[[]T])
}

// reader is a read_* tool that reads one item by id as JSON; ok false is one that is not there or not theirs, told the
// same way.
func reader[T any](e *Engine, name, kind, description string, read func(id string) (T, bool)) dataTool {
	schema := `{"type":"object","properties":{"id":{"type":"string","description":"The ` + kind + `'s id, from list_` + kind + `s"}},"required":["id"]}`
	if kind == "company" {
		schema = `{"type":"object","properties":{"id":{"type":"string","description":"The company's id, from list_companies"}},"required":["id"]}`
	}
	return jsonTool(name, description, schema, func(_ context.Context, _ string, raw json.RawMessage) (T, error) {
		var none T
		a, err := parseRead(raw)
		if err != nil {
			return none, fmt.Errorf("bad arguments: %v", err)
		}
		if a.ID == "" {
			return none, errors.New("id is required")
		}
		e.mu.Lock()
		defer e.mu.Unlock()
		v, ok := read(a.ID)
		if !ok {
			return none, fmt.Errorf("no %s %s", kind, a.ID)
		}
		return v, nil
	}, jsonOf[T])
}

func jsonOf[T any](v T) model.ToolResult { return jsonResult(v) }

func jsonResult(v any) model.ToolResult {
	raw, err := json.Marshal(v)
	if err != nil {
		return toolError("could not read: %v", err)
	}
	return model.ToolResult{Text: string(raw)}
}

// versionOf is a blueprint's or flow's version, from its content: any edit gives a new one.
func versionOf(v any) string {
	raw, _ := json.Marshal(v)
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:8])
}

func (m manager) reaches(teamID string) bool { return m.teamID == "" || m.teamID == teamID }

// sees says whether an employee of teamID can be read: one the manager reaches, or one shared by the staffing
// agency, whom every company can pick. Changing them stays with those who reach them.
func (m manager) sees(teamID string) bool { return m.reaches(teamID) || teamID == model.StaffingID }

// teamShown is the company of an item, said only to the airport's staff, who reach them all.
func (m manager) teamShown(teamID string) string {
	if m.teamID == "" {
		return teamID
	}
	return ""
}

// item is a row of a list: what tells it apart.
type item struct {
	ID     string `json:"id"`
	TeamID string `json:"teamId,omitempty"`
	Name   string `json:"name"`
}

func sortedItems(out []item) []item {
	slices.SortFunc(out, func(a, b item) int { return strings.Compare(a.ID, b.ID) })
	return out
}

// ---------- blueprints ----------

// readableBlueprint is a blueprint employees may read: an employee's own settings are theirs, not one to hire from;
// nor are the airport staff's, nor hidden ones. Call it holding the lock.
func (e *Engine) readableBlueprint(id string) *model.Blueprint {
	b := e.w.Blueprints[id]
	if b == nil || b.Owner != "" || b.ID == airportBlueprintID || e.blueprintHidden(b.ID) {
		return nil
	}
	return b
}

func (e *Engine) listBlueprints() []item {
	out := []item{}
	for id := range e.w.Blueprints {
		if b := e.readableBlueprint(id); b != nil {
			out = append(out, item{ID: b.ID, Name: b.Name})
		}
	}
	return sortedItems(out)
}

// blueprintView is a blueprint as read_blueprint reads it.
type blueprintView struct {
	ID       string            `json:"id"`
	Version  string            `json:"version"`
	Name     string            `json:"name"`
	Source   string            `json:"source"`
	Editable bool              `json:"editable"`
	Prompt   string            `json:"prompt"`
	Comment  string            `json:"comment"`
	Tools    []enum.Tool       `json:"tools"`
	Skills   []model.SkillPack `json:"skills"`
}

func (e *Engine) readBlueprint(id string) (blueprintView, bool) {
	b := e.readableBlueprint(id)
	if b == nil {
		return blueprintView{}, false
	}
	return blueprintView{b.ID, versionOf(b), b.Name, b.Source.Kind, !model.IsLockedID(b.ID) && b.Source.Kind != "git", b.Prompt, b.Comment, b.Tools, e.writtenPacks(b.Skills)}, true
}

// ---------- employees and companies ----------

func (e *Engine) listEmployees(m manager) []item {
	out := []item{}
	for _, r := range e.w.Replicas {
		if m.sees(r.TeamID) {
			team := m.teamShown(r.TeamID)
			if r.TeamID == model.StaffingID {
				team = r.TeamID
			}
			out = append(out, item{r.ID, team, r.Name})
		}
	}
	return sortedItems(out)
}

// employeeView is an employee as read_employee reads them.
type employeeView struct {
	ID          string `json:"id"`
	TeamID      string `json:"teamId"`
	Name        string `json:"name"`
	BlueprintID string `json:"blueprintId"`
	Blueprint   string `json:"blueprint"`
	Model       string `json:"model"`
	Effort      string `json:"effort"`
	Version     string `json:"version"`
}

func (e *Engine) readEmployee(m manager, id string) (employeeView, bool) {
	r := e.w.Replicas[id]
	if r == nil || !m.sees(r.TeamID) {
		return employeeView{}, false
	}
	blueprint := ""
	if b := e.w.Blueprints[r.BlueprintID]; b != nil {
		blueprint = b.Name
		if b.Owner != "" {
			blueprint = "(custom)"
		}
	}
	return employeeView{r.ID, r.TeamID, r.Name, r.BlueprintID, blueprint, r.Model, r.Effort, employeeVersion(r)}, true
}

func (e *Engine) listCompanies(m manager) []item {
	out := []item{}
	for _, t := range e.w.Teams {
		if m.reaches(t.ID) {
			out = append(out, item{ID: t.ID, Name: t.Name})
		}
	}
	return sortedItems(out)
}

// companyView is a company as read_company reads it.
type companyView struct {
	ID           string `json:"id"`
	Name         string `json:"name"`
	Folder       string `json:"folder"`
	TargetBranch string `json:"targetBranch"`
}

func (e *Engine) readCompany(m manager, id string) (companyView, bool) {
	t := e.w.Teams[id]
	if t == nil || !m.reaches(t.ID) {
		return companyView{}, false
	}
	return companyView{t.ID, t.Name, t.Folder, t.TargetBranch}, true
}

// ---------- providers ----------

func (e *Engine) listProviders() []item {
	out := []item{}
	for _, p := range e.w.Providers {
		out = append(out, item{ID: p.ID, Name: p.Name})
	}
	return sortedItems(out)
}

// providerView is a provider as read_provider reads it: of its key, only the last 4 characters.
type providerView struct {
	ID       string                      `json:"id"`
	Version  string                      `json:"version"`
	Name     string                      `json:"name"`
	Kind     enum.ProviderKind           `json:"kind"`
	Login    string                      `json:"login"`
	KeyHint  string                      `json:"keyHint,omitempty"`
	SignedIn bool                        `json:"signedIn,omitempty"`
	BaseURL  string                      `json:"baseUrl"`
	Models   []string                    `json:"models"`
	Thinking map[string][]string         `json:"thinking,omitempty"`
	Prices   map[string]model.ModelPrice `json:"prices,omitempty"`
	Window   int                         `json:"contextWindow"`
	// Windows are the lengths the provider reports for its models, in place of Window.
	Windows map[string]int `json:"contextWindows,omitempty"`
}

// offeredWindows are the reported lengths of the models a provider offers; nil when it reports none.
func offeredWindows(p *model.ModelProvider) map[string]int {
	var out map[string]int
	for _, m := range p.Offered() {
		if n := p.Windows[m]; n > 0 {
			if out == nil {
				out = map[string]int{}
			}
			out[m] = n
		}
	}
	return out
}

func (e *Engine) readProvider(id string) (providerView, bool) {
	p := e.w.Providers[id]
	if p == nil {
		return providerView{}, false
	}
	return providerView{p.ID, versionOf(p), p.Name, p.Kind, p.Auth.Kind, p.Auth.KeyHint, p.Auth.SignedIn, p.BaseURL, p.Offered(), p.Thinking, p.Prices, model.ContextWindow(*p, ""), offeredWindows(p)}, true
}
