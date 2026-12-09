package usecase

import (
	"context"
	"encoding/json"
	"fmt"
	"regexp"
	"slices"
	"strings"

	"go.yaml.in/yaml/v3"

	"github.com/yanun0323/Team-Work/internal/adapter"
	"github.com/yanun0323/Team-Work/internal/i18n"
	"github.com/yanun0323/Team-Work/internal/model"
	"github.com/yanun0323/Team-Work/internal/model/enum"
)

const (
	toolListBlueprints = "list_blueprints"
	toolListEmployees  = "list_employees"
	toolListCompanies  = "list_companies"
	toolSaveBlueprint  = "save_blueprint"
	toolSaveWorkflow   = "save_workflow"
	toolListProviders  = "list_providers"
	toolSaveProvider   = "save_provider"
	toolSaveEmployees  = "save_employees"
	// toolSaveSetting is the one tool that writes blueprints, providers and employees; the four above are its
	// targets' old names, and that of the task flows it once wrote too, still found in conversations saved before it.
	toolSaveSetting = "save_setting"

	changeBlueprint = "blueprint"
	changeProvider  = "provider"
	changeEmployees = "employees"
)

// isChangeTool says whether a tool can stop to have the user agree to what it writes: save_setting, or one of the
// tools it replaced, whose calls a change saved before it may still wait on.
func isChangeTool(name string) bool {
	return name == toolSaveSetting || name == toolSaveBlueprint || name == toolSaveWorkflow || name == toolSaveProvider || name == toolSaveEmployees
}

// manager is who is using the tools: an employee in a chat.
type manager struct {
	runID string
	r     *run
	// teamID is the one company they can touch; the airport's staff have none, and reach them all.
	teamID string
	// pause opens what the user answers in the chat.
	pause func(model.PendingChange)
	// chatID is the chat they are in, where what they create shows.
	chatID string
}

// pinMadeBy shows a blueprint or provider an employee created in the chat under the line of the tool that made it,
// else under the chat's last message. Call it holding the lock.
func (e *Engine) pinMadeBy(m manager, tool, kind, id string) {
	c := e.w.Chats[m.chatID]
	if c == nil || len(c.Messages) == 0 {
		return
	}
	// a save_setting line that only looked up a schema made nothing
	at := toolLineOf(c, tool, func(m model.ChatMessage) bool {
		return len(m.Made) == 0 && !strings.Contains(m.Text, `"action":"schema"`)
	})
	if at < 0 {
		at = len(c.Messages) - 1
	}
	c.Messages[at].Made = append(c.Messages[at].Made, model.Made{Kind: kind, ID: id})
}

// toolLineOf is the first line of the tool since the user last spoke that free says has nothing pinned yet, or -1.
func toolLineOf(c *model.Chat, tool string, free func(model.ChatMessage) bool) int {
	at := -1
	for i := len(c.Messages) - 1; i >= 0 && c.Messages[i].From != "user"; i-- {
		m := c.Messages[i]
		if name, _, _ := strings.Cut(m.Text, " "); m.From == "tool" && strings.HasSuffix(name, tool) && free(m) {
			at = i
		}
	}
	return at
}

func (e *Engine) managerOfChat(in chatRun) manager {
	m := manager{runID: in.id, r: in.r, chatID: in.id}
	e.mu.Lock()
	if c := e.w.Chats[in.id]; c != nil {
		m.teamID = c.TeamID
	}
	e.mu.Unlock()
	m.pause = func(change model.PendingChange) {
		e.applyChat(in, func(c *model.Chat) {
			c.Change = &change
			c.Unread = true
		})
	}
	return m
}

// mayManage is what a blueprint's tools allow: read_file lists and reads blueprints, employees, companies and
// providers; write_file and run_command also change them.
func mayManage(allowed []enum.Tool) (read, write bool) {
	write = slices.Contains(allowed, enum.ToolWriteFile) || slices.Contains(allowed, enum.ToolRunCommand)
	return write || slices.Contains(allowed, enum.ToolReadFile), write
}

// manageTools are the tools for blueprints, providers and employees that what is allowed gives. One who may change
// nothing gets the reading ones alone.
func (e *Engine) manageTools(m manager, allowed []enum.Tool, writing bool) []adapter.Tool {
	read, write := mayManage(allowed)
	var out []adapter.Tool
	if read {
		out = append(out, e.readingTools(m)...)
	}
	if write && writing {
		out = append(out, funcTool{model.ToolSpec{Name: toolSaveSetting, Description: saveSettingDescription, Parameters: json.RawMessage(saveSettingSchema)}, e.saveSettingTool(m)})
	}
	return out
}

// ---------- settings ----------

// saveSettingDescription keeps what is offered on every call short: each target's rules and fields come with action
// schema, so the tools offered never change and a provider's cache of them holds.
const saveSettingDescription = "Create or change a blueprint, model provider or employees. Call with action \"schema\" first for the target's rules and the fields data takes; " +
	"then call with action \"save\" and those fields in data. Creating takes effect at once; changing waits for the user to agree."

const saveSettingSchema = `{"type":"object","properties":{"target":{"type":"string","enum":["blueprint","provider","employees"]},` +
	`"action":{"type":"string","enum":["schema","save"],"description":"schema: the target's rules and fields, changing nothing; save: write data"},` +
	`"data":{"type":"object","description":"With save: the fields schema gives for the target"}},"required":["target","action"]}`

// settingTarget is what save_setting does for one target: its rules, its fields, and the save itself.
type settingTarget struct {
	rules  string
	fields json.RawMessage
	save   func(context.Context, string, json.RawMessage) model.ToolResult
}

func (e *Engine) saveSettingTool(m manager) func(context.Context, string, json.RawMessage) model.ToolResult {
	targets := map[string]settingTarget{
		changeBlueprint: {saveBlueprintDescription, json.RawMessage(saveBlueprintSchema), e.saveBlueprintTool(m)},
		changeProvider:  {saveProviderDescription, json.RawMessage(saveProviderSchema), e.saveProviderTool(m)},
		changeEmployees: {saveEmployeesDescription, saveEmployeesSchema(m), e.saveEmployeesTool(m)},
	}
	return func(ctx context.Context, cwd string, raw json.RawMessage) model.ToolResult {
		var a struct {
			Target string          `json:"target"`
			Action string          `json:"action"`
			Data   json.RawMessage `json:"data"`
		}
		if err := json.Unmarshal(raw, &a); err != nil {
			return toolError("invalid arguments: %v", err)
		}
		target, ok := targets[a.Target]
		if !ok {
			return toolError("target must be blueprint, provider or employees")
		}
		switch a.Action {
		case "schema":
			return model.ToolResult{Text: target.rules + "\n\nCall save_setting with target " + a.Target + ", action save and data, an object of these fields (JSON Schema):\n" + string(target.fields)}
		case "save":
			if data := strings.TrimSpace(string(a.Data)); !strings.HasPrefix(data, "{") {
				return toolError("data is required with action save: an object of the fields action schema gives for %s", a.Target)
			}
			return target.save(ctx, cwd, a.Data)
		}
		return toolError("action must be schema or save")
	}
}

// act changes the world for a tool, unless its run was stopped or replaced meanwhile. A stopped run must not write.
func (e *Engine) act(m manager, settings bool, fn func() error) error {
	return e.change(settings, func() error {
		if e.runs[m.runID] != m.r {
			return model.Errorf(model.CodeConflict, "這次執行已經停止")
		}
		return fn()
	})
}

// ---------- blueprints ----------

const saveBlueprintDescription = "Without id, create a blueprint; it can be used at once. With id and the version from read_blueprint, change one: the fields you leave out stay, " +
	"and you stop until the user agrees or refuses, which is what this call then returns. Built-in blueprints cannot be changed, so make a new one instead; nor can ones from Git or a source. " +
	"A skills repo not used before is read first and kept at the version read; one that cannot be read or has no skills is refused."

const saveBlueprintSchema = `{"type":"object","properties":{"id":{"type":"string"},"version":{"type":"string"},"name":{"type":"string"},"prompt":{"type":"string"},"comment":{"type":"string"},` +
	`"tools":{"type":"array","items":{"type":"string","enum":["readFile","writeFile","webSearch","runCommand"]}},` +
	`"skills":{"type":"array","items":{"type":"object","properties":{"source":{"type":"object","description":"A folder on this computer, or a Git repo","properties":{"kind":{"type":"string","enum":["local","git"]},"path":{"type":"string","description":"local: the folder; git: a folder in the repo, or leave out for the whole repo"},"repo":{"type":"string"},"ref":{"type":"string"}},"required":["kind"]},` +
	`"include":{"type":"array","items":{"type":"string"}},"exclude":{"type":"array","items":{"type":"string"}}},"required":["source"]}}}}`

type blueprintArgs struct {
	ID      string             `json:"id"`
	Version string             `json:"version"`
	Name    *string            `json:"name"`
	Prompt  *string            `json:"prompt"`
	Comment *string            `json:"comment"`
	Tools   *[]enum.Tool       `json:"tools"`
	Skills  *[]model.SkillPack `json:"skills"`
}

// applyTo puts what the model gave over a blueprint. It sets neither id, source kind nor look. A repo in read gets
// the version read there, which the source made for it keeps.
func (a blueprintArgs) applyTo(e *Engine, b *model.Blueprint, read map[NewSource]string) error {
	if a.Name != nil {
		b.Name = *a.Name
	}
	if a.Prompt != nil {
		b.Prompt = *a.Prompt
	}
	if a.Comment != nil {
		b.Comment = *a.Comment
	}
	if a.Tools != nil {
		b.Tools = *a.Tools
	}
	if a.Skills != nil {
		packs := make([]model.SkillPack, len(*a.Skills))
		for i, p := range *a.Skills {
			if p.Source == nil {
				return model.Errorf(model.CodeInvalid, "技能要有來源")
			}
			var source model.BlueprintSource
			switch p.Source.Kind {
			case "local":
				if strings.TrimSpace(p.Source.Path) == "" {
					return model.Errorf(model.CodeInvalid, "技能要有來源")
				}
				source = model.BlueprintSource{Kind: "local", Path: strings.TrimSpace(p.Source.Path)}
			case "git":
				if strings.TrimSpace(p.Source.Repo) == "" {
					return model.Errorf(model.CodeInvalid, "技能要有來源")
				}
				source = model.BlueprintSource{Kind: "git", Repo: githubAddress(p.Source.Repo), Ref: strings.TrimSpace(p.Source.Ref), Path: strings.Trim(strings.TrimSpace(p.Source.Path), "/")}
				if commit := read[NewSource{Kind: "git", Repo: source.Repo, Ref: source.Ref}]; commit != "" {
					source.Commit, source.Latest, source.Upstream = commit, commit, true
					source.Update = &model.SourceUpdate{At: e.clock(), OK: true}
				}
			default:
				return model.Errorf(model.CodeInvalid, "技能要有來源")
			}
			packs[i] = model.SkillPack{Source: &source, Include: p.Include, Exclude: p.Exclude}
			if packs[i].Exclude == nil {
				packs[i].Exclude = []string{}
			}
		}
		b.Skills = packs
	}
	b.Source = model.BlueprintSource{Kind: "yaml", Text: blueprintYAML(b, e.writtenPacks(b.Skills))}
	if err := e.checkNewRepos(b); err != nil {
		return err
	}
	return checkBlueprint(b)
}

const githubHTTPS = "https://github.com/"

var githubShort = regexp.MustCompile(`^[\w.-]+/[\w.-]+$`)

// githubAddress is the Git address for what was given: a bare owner/repo means GitHub over HTTPS, and any
// full address, SSH included, stays as written.
func githubAddress(repo string) string {
	repo = strings.TrimSpace(repo)
	if githubShort.MatchString(repo) {
		return githubHTTPS + strings.TrimSuffix(repo, ".git")
	}
	return repo
}

// readNewRepos reads each repo the packs name that is not a source yet, as adding a source does, and gives the version
// read for each. It runs outside the lock and reads no other source. A repo that cannot be read or has no skills is the
// model's to fix, so it comes back as what to tell it.
func (e *Engine) readNewRepos(ctx context.Context, a blueprintArgs) (map[NewSource]string, string) {
	read := map[NewSource]string{}
	if a.Skills == nil {
		return read, ""
	}
	for _, p := range *a.Skills {
		if p.Source == nil || p.Source.Kind != "git" {
			continue
		}
		in, err := cleanSource(NewSource{Kind: "git", Repo: p.Source.Repo, Ref: p.Source.Ref})
		if err != nil {
			continue // applyTo refuses it
		}
		if _, done := read[in]; done || e.keepsSource(in) {
			continue
		}
		got, err := e.PreviewSource(ctx, in)
		if err != nil {
			return nil, fmt.Sprintf("nothing was written: the skills repo %s could not be read: %s", in.Repo, safeText(err))
		}
		if len(got.Items) == 0 {
			return nil, fmt.Sprintf("nothing was written: the skills repo %s has no skills", in.Repo)
		}
		read[in] = got.Commit
	}
	return read, ""
}

func (e *Engine) keepsSource(in NewSource) bool {
	e.mu.Lock()
	defer e.mu.Unlock()
	for _, s := range e.w.Sources {
		if sameSource(s, in) {
			return true
		}
	}
	return false
}

// newRepos are the repos b's packs bring with a version read for them, each once, as the source each will become.
func newRepos(b *model.Blueprint) []model.BlueprintSource {
	var out []model.BlueprintSource
	for _, p := range b.Skills {
		if p.Source == nil || p.Source.Kind != "git" || p.Source.Commit == "" {
			continue
		}
		if !slices.ContainsFunc(out, func(s model.BlueprintSource) bool { return s.Repo == p.Source.Repo && s.Ref == p.Source.Ref }) {
			out = append(out, model.BlueprintSource{Kind: "git", Repo: p.Source.Repo, Ref: p.Source.Ref, Commit: p.Source.Commit})
		}
	}
	return out
}

// checkNewRepos refuses a repo read for b that became a source at another version since, so what is kept is what was
// read and shown. Call it holding the lock.
func (e *Engine) checkNewRepos(b *model.Blueprint) error {
	for _, n := range newRepos(b) {
		for _, s := range e.w.Sources {
			if sameSource(s, NewSource{Kind: "git", Repo: n.Repo, Ref: n.Ref}) && s.Commit != n.Commit {
				return model.Errorf(model.CodeConflict, "技能來源 %s 已經在用別的版本，請重新讀取", n.Repo)
			}
		}
	}
	return nil
}

// repoText names a repo source, its branch and version, as the model and the user read it.
func repoText(s model.BlueprintSource) string {
	out := s.Repo
	if s.Ref != "" {
		out += " " + s.Ref
	}
	return out + " @ " + shortCommit(s.Commit)
}

func shortCommit(c string) string {
	if len(c) > 7 {
		return c[:7]
	}
	return c
}

// newReposSaid tells the model which sources saving b added, if any.
func newReposSaid(b *model.Blueprint) string {
	var names []string
	for _, s := range newRepos(b) {
		names = append(names, repoText(s))
	}
	if len(names) == 0 {
		return ""
	}
	return "; new skill sources kept at the version read: " + strings.Join(names, ", ")
}

var toolYAMLNames = map[enum.Tool]string{enum.ToolReadFile: "read_file", enum.ToolWriteFile: "write_file", enum.ToolWebSearch: "web_search", enum.ToolRunCommand: "run_command"}

// blueprintYAML is what a blueprint is kept as, in the form the frontend's blueprintToYaml writes it.
func blueprintYAML(b *model.Blueprint, packs []model.SkillPack) string {
	type pack struct {
		Path    string   `yaml:"path,omitempty"`
		Repo    string   `yaml:"repo,omitempty"`
		Ref     string   `yaml:"ref,omitempty"`
		Include []string `yaml:"include,omitempty"`
		Exclude []string `yaml:"exclude,omitempty"`
	}
	doc := struct {
		Name    string   `yaml:"name"`
		Prompt  string   `yaml:"prompt,omitempty"`
		Comment string   `yaml:"comment,omitempty"`
		Skills  []pack   `yaml:"skills"`
		Tools   []string `yaml:"tools"`
	}{Name: b.Name, Prompt: b.Prompt, Comment: b.Comment, Skills: []pack{}, Tools: []string{}}
	for _, p := range packs {
		if p.Source != nil {
			doc.Skills = append(doc.Skills, pack{p.Source.Path, strings.TrimPrefix(p.Source.Repo, githubHTTPS), p.Source.Ref, p.Include, p.Exclude})
		}
	}
	for _, t := range b.Tools {
		doc.Tools = append(doc.Tools, toolYAMLNames[t])
	}
	raw, err := yaml.Marshal(doc)
	if err != nil {
		return ""
	}
	return string(raw)
}

func (e *Engine) saveBlueprintTool(m manager) func(context.Context, string, json.RawMessage) model.ToolResult {
	return func(ctx context.Context, _ string, raw json.RawMessage) model.ToolResult {
		var a blueprintArgs
		if err := json.Unmarshal(raw, &a); err != nil {
			return toolError("invalid arguments: %v", err)
		}
		read, problem := e.readNewRepos(ctx, a)
		if problem != "" {
			return toolError("%s", problem)
		}
		if a.ID == "" {
			var made *model.Blueprint
			err := e.act(m, true, func() error {
				b := &model.Blueprint{Look: presets.Looks[e.w.Seq%len(presets.Looks)]}
				if err := a.applyTo(e, b, read); err != nil {
					return err
				}
				b.ID = e.uid("bp")
				e.w.Blueprints[b.ID] = b
				e.pinMadeBy(m, toolSaveSetting, changeBlueprint, b.ID)
				made = clone(b)
				return nil
			})
			if err != nil {
				return toolError("%s", safeText(err))
			}
			return model.ToolResult{Text: fmt.Sprintf("created blueprint %s, version %s%s", made.ID, versionOf(made), newReposSaid(made))}
		}
		var change *model.PendingChange
		err := e.act(m, false, func() error {
			old := e.w.Blueprints[a.ID]
			if old == nil || old.Owner != "" || e.blueprintHidden(a.ID) {
				return model.Errorf(model.CodeNotFound, "找不到藍圖")
			}
			if err := errLocked(a.ID); err != nil {
				return err
			}
			if old.Source.Kind == "git" {
				return model.Errorf(model.CodeConflict, "Git 來源的藍圖不能修改")
			}
			if a.Version != versionOf(old) {
				return model.Errorf(model.CodeConflict, "版本不符，內容已經被改過，請重新讀取")
			}
			next := clone(old)
			if err := a.applyTo(e, next, read); err != nil {
				return err
			}
			if lines := e.blueprintDiff(old, next); len(lines) > 0 {
				for _, s := range newRepos(next) {
					lines = append(lines, model.ChangeLine{Field: "source", After: repoText(s)})
				}
				change = &model.PendingChange{Kind: changeBlueprint, TargetID: a.ID, Name: old.Name, Version: a.Version, Lines: lines, Blueprint: next}
			}
			return nil
		})
		return waitForUser(m, change, err)
	}
}

// waitForUser ends a tool that changes something: at once if it was refused or there is nothing to change, or by
// stopping for the user.
func waitForUser(m manager, change *model.PendingChange, err error) model.ToolResult {
	if err != nil {
		return toolError("%s", safeText(err))
	}
	if change == nil {
		return model.ToolResult{Text: "that is what it already is; nothing to change"}
	}
	return model.ToolResult{Stop: true, After: func() { m.pause(*change) }}
}

func (e *Engine) blueprintDiff(before, after *model.Blueprint) []model.ChangeLine {
	var lines []model.ChangeLine
	add := func(field, was, is string) {
		if was != is {
			lines = append(lines, model.ChangeLine{Field: field, Before: was, After: is})
		}
	}
	add("name", before.Name, after.Name)
	add("prompt", before.Prompt, after.Prompt)
	add("comment", before.Comment, after.Comment)
	add("tools", toolNames(before.Tools), toolNames(after.Tools))
	add("skills", skillsText(e.writtenPacks(before.Skills)), skillsText(e.writtenPacks(after.Skills)))
	return lines
}

func toolNames(list []enum.Tool) string {
	names := make([]string, len(list))
	for i, t := range list {
		names[i] = toolYAMLNames[t]
	}
	slices.Sort(names)
	return strings.Join(names, ", ")
}

func skillsText(packs []model.SkillPack) string {
	out := make([]string, 0, len(packs))
	for _, p := range packs {
		where := ""
		if p.Source != nil {
			where = p.Source.Path + p.Source.Repo
			if p.Source.Kind == "git" && p.Source.Path != "" {
				where = p.Source.Repo + "/" + p.Source.Path
			}
		}
		if p.Include != nil {
			where += " +" + strings.Join(p.Include, ",")
		}
		if len(p.Exclude) > 0 {
			where += " -" + strings.Join(p.Exclude, ",")
		}
		out = append(out, where)
	}
	return strings.Join(out, "\n")
}

// ---------- providers ----------

const saveProviderDescription = "Without id, add a model provider; it can be used at once. With id and the version from read_provider, change one: the fields you leave out stay, " +
	"and you stop until the user agrees or refuses, which is what this call then returns. A provider with an API key is asked for its models first, so a wrong key or base URL fails here. " +
	"A subscription cannot be signed in from here: add it with login subscription, then ask the user to sign in on the settings page."

const saveProviderSchema = `{"type":"object","properties":{"id":{"type":"string"},"version":{"type":"string"},"name":{"type":"string"},` +
	`"kind":{"type":"string","enum":["anthropic","openai","google","compatible"],"description":"Only when adding; compatible is any OpenAI-compatible API and needs base_url"},` +
	`"login":{"type":"string","enum":["apiKey","subscription"],"description":"Only when adding; apiKey when left out. Subscriptions are for anthropic and openai"},` +
	`"api_key":{"type":"string","description":"Required when adding with apiKey; when changing, a new key, or leave out to keep the one there is"},` +
	`"base_url":{"type":"string"},` +
	`"context_window":{"type":"integer","description":"How many tokens its models can read, 8000 to 10000000; only for google and compatible, as anthropic and openai have their own; a length the provider reports for a model comes first. 0 unsets it"},` +
	`"prices":{"type":"object","description":"Model id to its price in USD per million tokens; replaces all prices","additionalProperties":{"type":"object","properties":{"input":{"type":"number"},"output":{"type":"number"},"cacheRead":{"type":"number"}}}}}}`

func (e *Engine) saveProviderTool(m manager) func(context.Context, string, json.RawMessage) model.ToolResult {
	return func(ctx context.Context, _ string, raw json.RawMessage) model.ToolResult {
		var a struct {
			ID      string                      `json:"id"`
			Version string                      `json:"version"`
			Name    *string                     `json:"name"`
			Kind    enum.ProviderKind           `json:"kind"`
			Login   string                      `json:"login"`
			APIKey  *string                     `json:"api_key"`
			BaseURL *string                     `json:"base_url"`
			Prices  map[string]model.ModelPrice `json:"prices"`
			Window  *int                        `json:"context_window"`
		}
		if err := json.Unmarshal(raw, &a); err != nil {
			return toolError("invalid arguments: %v", err)
		}
		for id, price := range a.Prices {
			if price.Input < 0 || price.Output < 0 || price.CacheRead < 0 {
				return toolError("the price of %s cannot be negative", id)
			}
		}
		if e.stopped(m) {
			return toolError("this run has stopped")
		}
		if a.ID == "" {
			in := NewProvider{Kind: a.Kind, Login: ProviderLogin{Kind: "apiKey"}, Prices: a.Prices}
			if !slices.Contains([]enum.ProviderKind{enum.ProviderAnthropic, enum.ProviderOpenAI, enum.ProviderGoogle, enum.ProviderCompatible}, a.Kind) {
				return toolError("kind must be anthropic, openai, google or compatible")
			}
			if a.Name != nil {
				in.Name = *a.Name
			}
			if a.BaseURL != nil {
				in.BaseURL = *a.BaseURL
			}
			if a.APIKey != nil {
				in.Login.APIKey = *a.APIKey
			}
			if a.Window != nil {
				in.ContextWindow = *a.Window
			}
			switch a.Login {
			case "", "apiKey":
			case "subscription":
				in.Login.Kind = "subscription"
			default:
				return toolError("login must be apiKey or subscription")
			}
			made, err := e.AddProvider(ctx, in)
			if err != nil {
				return toolError("%s", safeText(err))
			}
			_ = e.do(func() error {
				e.pinMadeBy(m, toolSaveSetting, changeProvider, made.ID)
				return nil
			})
			text := fmt.Sprintf("added provider %s, version %s, with models: %s", made.ID, versionOf(made), strings.Join(made.Models, ", "))
			if made.Auth.Kind == "subscription" {
				text = fmt.Sprintf("added provider %s; it has no models until the user signs in on the settings page", made.ID)
			}
			return model.ToolResult{Text: text}
		}
		if a.Kind != "" || a.Login != "" {
			return toolError("kind and login cannot be changed; leave them out")
		}
		e.mu.Lock()
		old := e.w.Providers[a.ID]
		var before model.ModelProvider
		if old != nil {
			before = *clone(old)
		}
		e.mu.Unlock()
		if old == nil {
			return toolError("no provider with id %s", a.ID)
		}
		if a.Version != versionOf(&before) {
			return toolError("version does not match: it was changed since; read it again with read_provider")
		}
		patch := ProviderPatch{Name: a.Name, BaseURL: a.BaseURL, Prices: a.Prices, ContextWindow: a.Window}
		newKey := a.APIKey != nil && strings.TrimSpace(*a.APIKey) != ""
		if newKey {
			patch.Login = &ProviderLogin{Kind: "apiKey", APIKey: *a.APIKey}
		}
		// The stored key goes to a new address only once the user agrees: before that, the model's address is asked
		// nothing, and the models are read again after the change is written.
		moved := a.BaseURL != nil && strings.TrimSpace(*a.BaseURL) != before.BaseURL && !newKey
		edit, err := e.prepareProvider(ctx, a.ID, patch, !moved)
		if err != nil {
			return toolError("%s", safeText(err))
		}
		var change *model.PendingChange
		err = e.act(m, false, func() error {
			if now := e.w.Providers[a.ID]; now == nil || versionOf(now) != a.Version {
				return model.Errorf(model.CodeConflict, "版本不符，內容已經被改過，請重新讀取")
			}
			lines := providerDiff(&before, &edit.provider, newKey && edit.key != e.secrets[a.ID])
			if len(lines) == 0 {
				return nil
			}
			change = &model.PendingChange{Kind: changeProvider, TargetID: a.ID, Name: before.Name, Version: a.Version, Lines: lines, Provider: clone(&edit.provider)}
			if newKey {
				change.KeyRef = e.uid("key")
				e.pendingKeys[change.KeyRef] = edit.key
			}
			return nil
		})
		return waitForUser(m, change, err)
	}
}

// stopped says whether a tool's run was stopped or replaced, for a tool that has to ask something before it writes.
func (e *Engine) stopped(m manager) bool {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.runs[m.runID] != m.r
}

func providerDiff(before, after *model.ModelProvider, newKey bool) []model.ChangeLine {
	var lines []model.ChangeLine
	add := func(field, was, is string) {
		if was != is {
			lines = append(lines, model.ChangeLine{Field: field, Before: was, After: is})
		}
	}
	hint := func(p *model.ModelProvider) string {
		if p.Auth.Kind != "apiKey" {
			return p.Auth.Kind
		}
		return "…" + p.Auth.KeyHint
	}
	add("name", before.Name, after.Name)
	add("baseUrl", before.BaseURL, after.BaseURL)
	if newKey {
		lines = append(lines, model.ChangeLine{Field: "apiKey", Before: hint(before), After: hint(after)})
	}
	add("prices", pricesText(before.Prices), pricesText(after.Prices))
	add("models", strings.Join(before.Models, ", "), strings.Join(after.Models, ", "))
	return lines
}

func pricesText(prices map[string]model.ModelPrice) string {
	out := make([]string, 0, len(prices))
	for id, p := range prices {
		out = append(out, fmt.Sprintf("%s: %g / %g / %g", id, p.Input, p.Output, p.CacheRead))
	}
	slices.Sort(out)
	return strings.Join(out, "\n")
}

// ---------- employees ----------

const saveEmployeesDescription = "Hire or change employees, several in one call. An item without id hires one at once: name, blueprint_id from list_blueprints " +
	"and model from read_provider are needed; effort is one of the model's thinking levels, its default when left out. " +
	"An item with id and the version from read_employee changes that employee: the fields you leave out stay. " +
	"The changes are shown to the user together and you stop until they agree or refuse, which is what this call then returns. " +
	"If any item is refused, nothing is written; hires stand even when the user refuses the changes. Hire only when the user asked for it; who works a task's steps is theirs to decide."

func saveEmployeesSchema(m manager) json.RawMessage {
	team := ""
	if m.teamID == "" {
		team = `"team_id":{"type":"string","description":"The company to hire into, from list_companies"},`
	}
	return json.RawMessage(`{"type":"object","properties":{` + team + `"employees":{"type":"array","minItems":1,"items":{"type":"object","properties":{` +
		`"id":{"type":"string"},"version":{"type":"string"},"name":{"type":"string"},"blueprint_id":{"type":"string"},"model":{"type":"string"},"effort":{"type":"string"}}}}},` +
		`"required":["employees"]}`)
}

// employeeVersion is the version of what save_employees changes about an employee; their notes changing does not move it.
func employeeVersion(r *model.Replica) string {
	return versionOf(struct{ Name, BlueprintID, Model, Effort string }{r.Name, r.BlueprintID, r.Model, r.Effort})
}

func patchOf(c model.EmployeeChange) ReplicaPatch {
	return ReplicaPatch{Name: c.Name, BlueprintID: c.BlueprintID, Model: c.Model, Effort: c.Effort}
}

func (e *Engine) saveEmployeesTool(m manager) func(context.Context, string, json.RawMessage) model.ToolResult {
	return func(_ context.Context, _ string, raw json.RawMessage) model.ToolResult {
		var a struct {
			TeamID    string `json:"team_id"`
			Employees []struct {
				model.EmployeeChange
				BlueprintID *string `json:"blueprint_id"`
			} `json:"employees"`
		}
		if err := json.Unmarshal(raw, &a); err != nil {
			return toolError("invalid arguments: %v", err)
		}
		if len(a.Employees) == 0 {
			return toolError("employees is required")
		}
		var hired []string
		var change *model.PendingChange
		err := e.act(m, true, func() error {
			// everything is checked before anything is written, since a refusal does not undo what came before it
			var hires []NewReplica
			var edits []model.EmployeeChange
			var lines []model.ChangeLine
			var names []string
			for _, in := range a.Employees {
				c := in.EmployeeChange
				c.BlueprintID = in.BlueprintID
				if c.ID == "" {
					hire, err := e.hireFor(m, a.TeamID, c)
					if err != nil {
						return err
					}
					hires = append(hires, hire)
					continue
				}
				r := e.w.Replicas[c.ID]
				if r == nil || !m.reaches(r.TeamID) {
					return model.Errorf(model.CodeNotFound, "找不到員工 %s", c.ID)
				}
				if slices.ContainsFunc(edits, func(x model.EmployeeChange) bool { return x.ID == c.ID }) {
					return model.Errorf(model.CodeInvalid, "同一位員工只能出現一次：%s", r.Name)
				}
				if c.Version != employeeVersion(r) {
					return model.Errorf(model.CodeConflict, "%s 的版本不符，內容已經被改過，請重新讀取", r.Name)
				}
				effort, err := e.checkPatch(c.ID, patchOf(c))
				if err != nil {
					return err
				}
				if diff := e.employeeDiff(r, c, effort); len(diff) > 0 {
					edits, lines, names = append(edits, c), append(lines, diff...), append(names, r.Name)
				}
			}
			for _, in := range hires {
				r, err := e.hire(in)
				if err != nil {
					return err
				}
				hired = append(hired, fmt.Sprintf("%s (%s, version %s)", r.Name, r.ID, employeeVersion(r)))
			}
			if len(edits) > 0 {
				change = &model.PendingChange{Kind: changeEmployees, Name: strings.Join(names, "、"), Lines: lines, Employees: edits, Hired: strings.Join(hired, ", ")}
			}
			return nil
		})
		if err != nil {
			return toolError("%s", safeText(err))
		}
		if change != nil {
			return waitForUser(m, change, nil)
		}
		if len(hired) > 0 {
			return model.ToolResult{Text: "hired " + strings.Join(hired, ", ")}
		}
		return model.ToolResult{Text: "that is what they already are; nothing to change"}
	}
}

// hireFor is one employee save_employees would hire, into the employee's own company or, for the airport's staff, the
// one named; checked, not yet hired. Call it holding the lock.
func (e *Engine) hireFor(m manager, teamID string, c model.EmployeeChange) (NewReplica, error) {
	if c.Version != "" {
		return NewReplica{}, model.Errorf(model.CodeInvalid, "新員工沒有版本；要修改既有的員工請帶 id")
	}
	if m.teamID != "" {
		if teamID != "" && teamID != m.teamID {
			return NewReplica{}, model.Errorf(model.CodeInvalid, "只能雇用到自己的公司")
		}
		teamID = m.teamID
	} else if teamID == "" {
		return NewReplica{}, model.Errorf(model.CodeInvalid, "要用 team_id 指定公司")
	}
	in := NewReplica{TeamID: teamID}
	for _, x := range []struct {
		to   *string
		from *string
	}{{&in.Name, c.Name}, {&in.BlueprintID, c.BlueprintID}, {&in.Model, c.Model}, {&in.Effort, c.Effort}} {
		if x.from != nil {
			*x.to = *x.from
		}
	}
	if in.BlueprintID == "" || in.Model == "" {
		return NewReplica{}, model.Errorf(model.CodeInvalid, "雇用要有 name、blueprint_id 和 model")
	}
	_, _, err := e.checkHire(in)
	return in, err
}

// employeeDiff is what a change to r would do, for the user to read; effort is the level they end up with.
func (e *Engine) employeeDiff(r *model.Replica, c model.EmployeeChange, effort string) []model.ChangeLine {
	var lines []model.ChangeLine
	add := func(field, was, is string) {
		if was != is {
			lines = append(lines, model.ChangeLine{Field: field, Node: r.Name, Before: was, After: is})
		}
	}
	if c.Name != nil {
		add("name", r.Name, strings.TrimSpace(*c.Name))
	}
	if c.BlueprintID != nil {
		add("blueprint", e.blueprintName(r.BlueprintID), e.blueprintName(*c.BlueprintID))
	}
	if c.Model != nil {
		add("model", r.Model, *c.Model)
	}
	add("effort", r.Effort, effort)
	return lines
}

func (e *Engine) blueprintName(id string) string {
	if b := e.w.Blueprints[id]; b != nil {
		return b.Name
	}
	return id
}

// settleEmployees writes the changes to employees the user agreed to, all or none. Call it holding the lock.
func (e *Engine) settleEmployees(c *model.PendingChange) (string, bool) {
	for _, x := range c.Employees {
		r := e.w.Replicas[x.ID]
		if r == nil || employeeVersion(r) != x.Version {
			return staleChange, true
		}
		if _, err := e.checkPatch(x.ID, patchOf(x)); err != nil {
			return "The user agreed, but nothing was written: " + safeText(err), true
		}
	}
	var done []string
	for _, x := range c.Employees {
		_ = e.updateReplica(x.ID, patchOf(x)) // checked above
		done = append(done, fmt.Sprintf("%s is now version %s", x.ID, employeeVersion(e.w.Replicas[x.ID])))
	}
	return "The user agreed and it is written; " + strings.Join(done, ", ") + ".", false
}

// ---------- the user's answer ----------

// settleChange writes a change the user agreed to, unless what it would replace moved on while they read it. It says
// what to tell the model, which is told whatever happens. Call it holding the lock, inside a change to the settings
// when agreed.
func (e *Engine) settleChange(c *model.PendingChange, agreed bool, note string) (text string, isError bool) {
	said := ""
	if note != "" {
		said = " They said: " + note
	}
	var key string
	if c != nil && c.KeyRef != "" {
		key = e.pendingKeys[c.KeyRef]
		delete(e.pendingKeys, c.KeyRef)
	}
	if !agreed {
		return hiredToo(c, "The user refused the change, so nothing was written."+said), true
	}
	if c == nil {
		return "The change is gone, so nothing was written.", true
	}
	var err error
	var version string
	switch c.Kind {
	case changeBlueprint:
		now := e.w.Blueprints[c.TargetID]
		if now == nil || versionOf(now) != c.Version || c.Blueprint == nil {
			return staleChange, true
		}
		if err := e.checkNewRepos(c.Blueprint); err != nil {
			return "The user agreed, but nothing was written: " + safeText(err), true
		}
		if err = e.saveBlueprint(c.TargetID, *clone(c.Blueprint)); err == nil {
			version = versionOf(e.w.Blueprints[c.TargetID]) + newReposSaid(c.Blueprint)
		}
	case "workflow": // asked for before task flows were removed
		return "Task flows were removed from the app, so nothing was written.", true
	case changeEmployees:
		text, isError := e.settleEmployees(c)
		return hiredToo(c, text+said), isError
	case changeProvider:
		now := e.w.Providers[c.TargetID]
		if now == nil || versionOf(now) != c.Version || c.Provider == nil {
			return staleChange, true
		}
		if c.KeyRef != "" && key == "" {
			return "The user agreed, but nothing was written: the new API key was lost when the app restarted. Ask for it again if the change is still needed.", true
		}
		edit := providerEdit{provider: *clone(c.Provider), key: key, wasKey: now.Auth.Kind == "apiKey"}
		if c.KeyRef == "" {
			edit.key = e.secrets[c.TargetID]
		}
		moved := c.KeyRef == "" && edit.wasKey && edit.provider.Auth.Kind == "apiKey" && now.BaseURL != edit.provider.BaseURL
		if err = e.writeProvider(e.ctx, edit); err == nil {
			version = versionOf(e.w.Providers[c.TargetID])
			if moved {
				e.refreshLater(c.TargetID)
			}
		}
	default:
		return "The change is of an unknown kind, so nothing was written.", true
	}
	if err != nil {
		return "The user agreed, but it could not be written: " + safeText(err), true
	}
	return fmt.Sprintf("The user agreed and it is written; %s %s is now version %s.%s", c.Kind, c.TargetID, version, said), false
}

// hiredToo adds who the same call already hired to what the model is told.
func hiredToo(c *model.PendingChange, text string) string {
	if c == nil || c.Hired == "" {
		return text
	}
	return "Hired at once: " + c.Hired + ". The changes: " + text
}

const staleChange = "The user agreed, but nothing was written: it was edited or removed while waiting. Read it again if the change is still needed."

// ResolveChatChange is the user's answer on a chat's card: yes or no, and the employee goes on. A no is also what
// saying something else in the chat means.
func (e *Engine) ResolveChatChange(id string, agreed bool, note string) error {
	change := e.do
	if agreed {
		change = e.doSettings
	}
	return change(func() error {
		c := e.w.Chats[id]
		if c == nil {
			return model.Errorf(model.CodeNotFound, "找不到對話")
		}
		if c.Change == nil {
			return model.Errorf(model.CodeConflict, "這個對話沒有在等確認")
		}
		if e.chatLeft(c) {
			return model.Errorf(model.CodeInvalid, "%s 已經離開公司", c.Name)
		}
		note = strings.TrimSpace(note)
		if err := e.loadConversation(c.ID); err != nil {
			return err
		}
		text, isError := e.settleChange(c.Change, agreed, note)
		line := i18n.T("拒絕修改")
		if agreed {
			line = i18n.T("同意修改")
		}
		c.Messages = append(c.Messages, model.ChatMessage{At: e.w.Now, From: "tool", Text: line})
		c.Change = nil
		e.w.Conversations[c.ID] = answerChange(e.w.Conversations[c.ID], text, isError)
		e.dirty[c.ID] = true
		speaker := c.Speaker // the one who asked goes on, then the rest of the round
		if speaker == "" {
			speaker = c.ReplicaID
		}
		spec, err := e.chatSpec(c, speaker)
		if err != nil {
			e.chatSays(c, i18n.T("（回覆失敗：%s）", safeText(err)))
			return nil
		}
		e.launchChat(c, speaker, spec)
		return nil
	})
}
