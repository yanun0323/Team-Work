package usecase

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/yanun0323/Team-Work/internal/adapter"
	"github.com/yanun0323/Team-Work/internal/i18n"
	"github.com/yanun0323/Team-Work/internal/model"
	"github.com/yanun0323/Team-Work/internal/model/enum"
	"github.com/yanun0323/Team-Work/internal/semantic"
	"github.com/yanun0323/Team-Work/internal/usecase/tools"
)

const (
	// modelRetries and firstRetryDelay wait out a provider down for a while: 2, 4, 8, 16 and 32 seconds, about a
	// minute in all.
	modelRetries    = 5
	firstRetryDelay = 2 * time.Second
	// maxModelCalls bounds one run, so a model going round in circles ends up with the user.
	maxModelCalls = 200
	toolAskUser   = "ask_user"
)

var retryDelay = firstRetryDelay

// turn is the model-and-tools loop: it calls the model and runs what it asks for until the model only
// talks, a tool stops the run, or a callback does.
type turn struct {
	provider adapter.Provider
	req      model.ModelRequest
	tools    map[string]adapter.Tool
	cwd      string
	// onStart comes before each try at the model, so a retry's text does not pile up on the last try's.
	onStart func()
	onText  func(string)
	// onReply records a reply and says whether to go on.
	onReply func(model.ModelReply) bool
	// onTool records that a tool is about to run, and onResults its results.
	onTool    func(model.Block)
	onResults func(model.Message)
	// onOutput, when set, passes on the last lines of a running command, and "" once it is done.
	onOutput func(string)
	// compact, when set, shortens a long conversation and returns what to send instead; false if it could not.
	compact func(context.Context) ([]model.Message, bool)
	// compactAt is about how many tokens the next call may send before compact runs.
	compactAt int
	// exact, when set, asks the turn's provider how many tokens a request would really send, for the rounds
	// where the rough count comes near compactAt: the number, whether it counts the whole request, and whether
	// the provider said at all.
	exact func(context.Context, model.ModelRequest) (int, bool, bool)
	// measured, when set, hears each exact count the turn gets, to keep what the conversation is held at in the
	// world the same number the next call is judged by.
	measured func(int)
	// remeasure, when set, asks a self-hosted server again how much the model reads, and sets compactAt and what
	// compact goes by to match: as the turn starts, and forced after a refusal for a conversation too long.
	remeasure func(ctx context.Context, force bool)
	// steer, when set, returns what the user said meanwhile that goes right after a round of tool results.
	steer func() []model.Message
	// noRetry is for a call the user authorized once, such as a meeting conclusion.
	noRetry bool
	// prepare, when set, comes before every try at the model, before onStart: it may change the tools offered, so a
	// setting changed meanwhile counts from the next call on.
	prepare func()
	// gate, when set, comes before each tool call: false skips it, uncounted, with the result given instead.
	gate func(model.Block) (model.ToolResult, bool)
	// halt, when set, comes after a round of tool results is recorded: true stops the turn there.
	halt func() bool
	// callID is the call of the tool running now, which exec names the calls of its script after.
	callID string
	// hooks, when set, runs the user's hooks on the turn's tool calls and as it ends.
	hooks *hookRun
	// scriptOnly are tools only exec scripts call: a turn with any has exec whatever the script tool's setting.
	// scriptAbout tells exec of them.
	scriptOnly  []adapter.Tool
	scriptAbout string
}

// admit runs a call past the turn's gate and its PreToolUse hooks: the call to run, its arguments perhaps rewritten,
// or the result to give in its place; and what the hooks added for the model to read with the result.
func (t *turn) admit(ctx context.Context, call model.Block) (model.Block, *model.ToolResult, []string) {
	if t.gate != nil {
		if refused, ok := t.gate(call); !ok {
			return call, &refused, nil
		}
	}
	return t.hooks.pre(ctx, call)
}

// overflowed says whether a failed call may have been refused for being too long: the provider said so, or it
// refused the request without saying why when what was sent had already reached the point it is summed up at, as
// not every server words it so it can be told.
func (t *turn) overflowed(err error) bool {
	var failure *model.Error
	if !errors.As(err, &failure) {
		return false
	}
	if failure.Code == model.CodeContextOverflow {
		return true
	}
	refused := failure.Code == model.CodeInvalid && slices.Contains([]int{http.StatusBadRequest, http.StatusRequestEntityTooLarge, http.StatusUnprocessableEntity}, failure.Status)
	return refused && requestTokens(t.req)+tokensOf(t.req.Messages) >= t.compactAt
}

// turnResult is how a turn ended: Stopped by a tool or callback, or with the model's Text and no tool calls.
type turnResult struct {
	Stopped bool
	Text    string
}

// saysNothing: a reply with no text and no call. Reasoning alone says nothing: it is kept only to send back to the model.
func saysNothing(reply model.ModelReply) bool {
	return !slices.ContainsFunc(reply.Content, func(b model.Block) bool { return b.Type != enum.BlockReasoning })
}

func (t *turn) complete(ctx context.Context) (model.ModelReply, error) {
	delay := retryDelay
	askedAgain := false
	for attempt := 0; ; attempt++ {
		if t.prepare != nil {
			t.prepare()
		}
		t.onStart()
		reply, err := t.provider.Complete(ctx, t.req, t.onText)
		// Some models now and then end their turn while still thinking (Qwen3.8-Flash-Next sends <|im_end|> inside its
		// thought), which leaves nothing to show. Asked again with the same conversation, without the empty reply, they
		// nearly always go on; kept in it, the model tends to stop at the same place again.
		if err == nil && saysNothing(reply) && !askedAgain && !t.noRetry && ctx.Err() == nil {
			askedAgain = true
			attempt--
			continue
		}
		var failure *model.Error
		if err == nil || t.noRetry || ctx.Err() != nil || !errors.As(err, &failure) || failure.Code != model.CodeUnavailable || attempt == modelRetries {
			return reply, err
		}
		select {
		case <-time.After(delay):
		case <-ctx.Done():
			return reply, ctx.Err()
		}
		delay *= 2
	}
}

func (t *turn) run(ctx context.Context) (turnResult, error) {
	if t.remeasure != nil {
		t.remeasure(ctx, false)
	}
	for call := 0; call < maxModelCalls; call++ {
		// a hook said to stop: what ran before it is already recorded
		if reason := t.hooks.halted(); reason != "" {
			return turnResult{}, haltError(reason)
		}
		reply, err := t.complete(ctx)
		if t.compact != nil && t.overflowed(err) {
			if t.remeasure != nil { // the server may run another model now, which reads less
				t.remeasure(ctx, true)
			}
			if shorter, ok := t.compact(ctx); ok {
				t.req.Messages = shorter
				reply, err = t.complete(ctx)
			}
		}
		if err != nil {
			return turnResult{}, err
		}
		if saysNothing(reply) {
			return turnResult{}, model.Errorf(model.CodeUnavailable, "模型沒有回覆內容")
		}
		t.req.Messages = append(t.req.Messages, model.Message{Role: enum.RoleAssistant, Content: reply.Content})
		if !t.onReply(reply) {
			return turnResult{Stopped: true}, nil
		}
		var text strings.Builder
		var results []model.Block
		stopped := false
		var after func()
		for _, b := range reply.Content {
			if b.Type == enum.BlockText {
				text.WriteString(b.Text)
			}
			if b.Type != enum.BlockToolCall || stopped {
				continue
			}
			call, refused, added := t.admit(ctx, b)
			if refused != nil {
				results = append(results, model.Block{Type: enum.BlockToolResult, ID: b.ID, Name: b.Name, Text: refused.Text, IsError: true})
				continue
			}
			t.onTool(call)
			t.callID = b.ID
			tool := t.tools[b.Name]
			result := model.ToolResult{Text: "unknown tool " + b.Name, IsError: true}
			if streamer, ok := tool.(tools.Streamer); ok && t.onOutput != nil {
				result = streamer.RunStream(ctx, t.cwd, call.Args, t.onOutput)
				t.onOutput("")
			} else if tool != nil {
				result = tool.Run(ctx, t.cwd, call.Args)
			}
			if ctx.Err() != nil {
				return turnResult{}, ctx.Err()
			}
			if result.Stop {
				stopped, after = true, result.After
				continue
			}
			result = t.hooks.post(ctx, call, result, added)
			results = append(results, model.Block{Type: enum.BlockToolResult, ID: b.ID, Name: b.Name, Text: result.Text, IsError: result.IsError, MimeType: result.MimeType, Data: result.Data})
		}
		if stopped {
			// what already ran stays known, or the model would be told to do it again
			if len(results) > 0 {
				t.onResults(model.Message{Role: enum.RoleUser, Content: results})
			}
			if after != nil {
				after()
			}
			return turnResult{Stopped: true}, nil
		}
		if len(results) == 0 {
			if reply.Truncated {
				return turnResult{}, model.Errorf(model.CodeUnavailable, "模型的回覆太長被截斷")
			}
			if more := t.hooks.stop(ctx); more != "" {
				msg := userText("A Stop hook of the user's asks you to go on: " + more)
				t.req.Messages = append(t.req.Messages, msg)
				t.onResults(msg)
				continue
			}
			if reason := t.hooks.halted(); reason != "" {
				return turnResult{}, haltError(reason)
			}
			return turnResult{Text: text.String()}, nil
		}
		msg := model.Message{Role: enum.RoleUser, Content: results}
		t.req.Messages = append(t.req.Messages, msg)
		t.onResults(msg)
		if t.halt != nil && t.halt() {
			return turnResult{Stopped: true}, nil
		}
		if t.steer != nil {
			t.req.Messages = append(t.req.Messages, t.steer()...)
		}
		if t.compact != nil && t.needsCompacting(ctx, reply.Usage.Input+reply.Usage.Output+tokensAbout(msg)) {
			if shorter, ok := t.compact(ctx); ok {
				t.req.Messages = shorter
			}
		}
	}
	return turnResult{}, model.Errorf(model.CodeUnavailable, "模型呼叫超過 %d 次仍沒有結束", maxModelCalls)
}

// funcTool is a tool made from a function, for what only the engine can do.
type funcTool struct {
	spec model.ToolSpec
	fn   func(ctx context.Context, cwd string, args json.RawMessage) model.ToolResult
}

func (f funcTool) Spec() model.ToolSpec { return f.spec }
func (f funcTool) Run(ctx context.Context, cwd string, args json.RawMessage) model.ToolResult {
	return f.fn(ctx, cwd, args)
}

// agentSpec is what a run needs from the world, copied under the lock so it can work outside it.
type agentSpec struct {
	provider adapter.Provider
	price    *model.ModelPrice
	model    string
	effort   string
	prompt   promptParts
	allowed  []enum.Tool
	packs    []packRoot
	// own is the repo the blueprint's prompt is read from, when it has none written down
	own  *model.BlueprintSource
	name string
	// images draws pictures for image_gen; nil when no ChatGPT subscription is set to
	images              adapter.ImageMaker
	imageGenerationOnly bool
	// read lists folders readable besides the working directory, skills and attachments
	read []string
}

// packRoot is a skill pack as read at run time.
type packRoot struct {
	source  model.BlueprintSource
	include []string
	exclude []string
}

// providerFor finds who offers a model; the oldest provider wins, so the answer never changes by chance.
func (e *Engine) providerFor(modelID string) *model.ModelProvider {
	var found *model.ModelProvider
	for _, p := range e.w.Providers {
		if slices.Contains(p.Models, modelID) && (found == nil || len(p.ID) < len(found.ID) || (len(p.ID) == len(found.ID) && p.ID < found.ID)) {
			found = p
		}
	}
	return found
}

// modelSpec is the part of a spec that comes from the model alone.
func (e *Engine) modelSpec(modelID, wanted string) (agentSpec, error) {
	p := e.providerFor(modelID)
	if p == nil {
		return agentSpec{}, model.Errorf(model.CodeInvalid, "沒有模型供應商提供 %s", modelID)
	}
	provider, err := e.providers.For(*p, e.secrets[p.ID])
	if err != nil {
		return agentSpec{}, err
	}
	// the default sends no level, and neither does one the model turned out not to take
	effort := ""
	if wanted != model.ThinkingDefault && e.takesEffort(modelID, wanted) {
		effort = wanted
	}
	spec := agentSpec{provider: provider, model: modelID, effort: effort, images: e.imageMaker(), imageGenerationOnly: e.w.Preferences.ImageModel != ""}
	if price, ok := p.Prices[modelID]; ok {
		spec.price = &price
	}
	kind := string(p.Kind)
	if p.Auth.Kind != "apiKey" {
		kind += "/subscription"
	}
	spec.provider = meter{Provider: provider, e: e, providerID: p.ID, providerName: p.Name, kind: kind, model: modelID, price: spec.price}
	return spec, nil
}

// imageMaker is the subscription the preferences draw pictures with, or nil when there is none that can.
func (e *Engine) imageMaker() adapter.ImageMaker {
	p := e.w.Providers[e.w.Preferences.ImageProvider]
	if p == nil {
		return nil
	}
	maker, err := e.providers.Images(*p, e.secrets[p.ID], e.w.Preferences.ImageModel)
	if err != nil {
		return nil
	}
	return maker
}

// imageTools is image_gen, when pictures can be drawn. keep, when set, gets each saved picture.
func imageTools(spec agentSpec, read []string, keep func(output string, data, preview []byte)) []adapter.Tool {
	if spec.images == nil {
		return nil
	}
	return []adapter.Tool{tools.Image{Maker: spec.images, GenerationOnly: spec.imageGenerationOnly, Extra: read, Keep: keep}}
}

// buildSpec is an employee's model, tools and skills; the instructions are the caller's to write.
func (e *Engine) buildSpec(r *model.Replica) (agentSpec, error) {
	bp := e.w.Blueprints[r.BlueprintID]
	if bp == nil {
		return agentSpec{}, model.Errorf(model.CodeInvalid, "%s 的員工藍圖已不存在，請編輯這位員工，重新選擇藍圖", r.Name)
	}
	spec, err := e.modelSpec(r.Model, r.Effort)
	if err != nil {
		return agentSpec{}, err
	}
	var own *model.BlueprintSource
	if bp.Source.Kind == "git" && bp.Prompt == "" {
		own = ptr(bp.Source)
	}
	spec.own, spec.name, spec.allowed = own, r.Name, slices.Clone(bp.Tools)
	spec.packs = e.packsOf(bp)
	return spec, nil
}

// loadSkills finds the skills of a blueprint's packs; one that cannot be read is reported and left out. The same
// skill in several packs, as agent folders often share them, counts once: the first pack's. A skill's own folder is
// a root too, because it may be a link to somewhere outside its pack.
func (e *Engine) loadSkills(ctx context.Context, packs []packRoot) (found []skill, roots []string, problems []string) {
	seen := map[string]bool{}
	for _, p := range packs {
		root, inside := "", ""
		switch p.source.Kind {
		case "local":
			root = expandHome(p.source.Path)
		case "git":
			dir, err := e.git.Fetch(ctx, p.source.Repo, p.source.Commit)
			// the folder in the repo, which must stay inside it
			sub := filepath.Clean(strings.Trim(p.source.Path, "/"))
			if err != nil || !filepath.IsLocal(sub) {
				problems = append(problems, i18n.T("技能來源 %s 讀取失敗", p.source.Repo))
				continue
			}
			root, inside = filepath.Join(dir, sub), dir
			if !insideDir(dir, root) {
				problems = append(problems, i18n.T("技能來源 %s 讀取失敗", p.source.Repo))
				continue
			}
		case "missing":
			problems = append(problems, missingSource())
			continue
		default:
			continue
		}
		roots = append(roots, root)
		for _, s := range skillsIn(root, inside, p.include, p.exclude) {
			if !seen[s.name] {
				seen[s.name] = true
				found = append(found, s)
				roots = append(roots, filepath.Dir(s.path))
			}
		}
	}
	return found, roots, problems
}

// ownPrompt reads the role a blueprint keeps in its repo. A repo without one has nothing to add.
func (e *Engine) ownPrompt(ctx context.Context, own *model.BlueprintSource) (string, error) {
	dir, err := e.git.Fetch(ctx, own.Repo, own.Commit)
	if err != nil {
		return "", err
	}
	raw, err := readInside(dir, "AGENTS.md") // a link out of the repo is not its role
	if err != nil {
		return "", nil
	}
	return "\n# Your role\n" + string(raw) + "\n", nil
}

func (e *Engine) stopRun(id string) {
	if r := e.runs[id]; r != nil {
		delete(e.runs, id)
		r.cancel()
		if c := e.w.Chats[id]; c != nil {
			c.Compacting = false // a summary the stopped reply waited on no longer comes
		}
		if _, ok := e.live[id]; ok {
			delete(e.live, id)
			e.publish(Event{Type: "deltaReset", SubID: id})
		}
		e.clearOutput(id)
	}
}

// safeText is an error's text when it is meant to be shown; other errors stay in the server's log.
func safeText(err error) string {
	var failure *model.Error
	if errors.As(err, &failure) {
		return failure.Message
	}
	return i18n.T("執行時發生內部錯誤")
}

// restartLive empties what the employee of a chat or discussion is writing, for a new try at the model.
func (e *Engine) restartLive(id string, r *run) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.runs[id] != r {
		return
	}
	delete(e.live, id)
	e.publish(Event{Type: "deltaReset", SubID: id})
}

// addLive passes on what is being written. It is kept until it becomes a message, for whoever connects meanwhile.
func (e *Engine) addLive(id string, r *run, text string) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.runs[id] != r {
		return
	}
	e.live[id] += text
	e.publish(Event{Type: "delta", SubID: id, Text: text})
}

type liveOutput struct {
	r    *run
	text string
}

// setOutput passes on the last lines of a running command, in place of the ones before. It is not kept.
func (e *Engine) setOutput(id string, r *run, text string) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if text == "" {
		if e.output[id].r == r {
			e.clearOutput(id)
		}
		return
	}
	if e.runs[id] != r {
		return
	}
	e.output[id] = liveOutput{r: r, text: text}
	e.publish(Event{Type: "toolOutput", SubID: id, Text: text})
}

func (e *Engine) clearOutput(id string) {
	if _, ok := e.output[id]; ok {
		delete(e.output, id)
		e.publish(Event{Type: "toolOutput", SubID: id})
	}
}

// toolLine is how a tool call shows in a log: its name and arguments, cut short, with secrets down to their last 4
// characters first.
func toolLine(call model.Block) string {
	if call.Name == toolExec {
		return execLine(call.Args)
	}
	if call.Name == toolSaveSetting {
		// what it writes first, so cutting the line short keeps it
		var a struct {
			Target, Action string
			Data           json.RawMessage
		}
		if json.Unmarshal(call.Args, &a) == nil {
			line := fmt.Sprintf(`{"target":%q,"action":%q`, a.Target, a.Action)
			if len(a.Data) > 0 {
				line += `,"data":` + maskSecrets(a.Data)
			}
			return call.Name + " " + clip(line+"}", 200)
		}
	}
	return call.Name + " " + clip(maskSecrets(call.Args), 200)
}

// maskSecrets is a tool call's arguments with every secret down to its last 4 characters, however deep in objects
// and arrays it is, such as save_setting's data.api_key.
func maskSecrets(raw []byte) string {
	var args any
	if json.Unmarshal(raw, &args) != nil {
		return string(raw)
	}
	if !maskIn(args) {
		return string(raw)
	}
	out, err := json.Marshal(args)
	if err != nil {
		return "{}"
	}
	return string(out)
}

// maskIn hides the secrets in v in place, and says whether there were any. A secret field holding an object or array
// has every string in it hidden.
func maskIn(v any) bool {
	masked := false
	switch x := v.(type) {
	case map[string]any:
		for k, item := range x {
			if s, ok := item.(string); ok && secretField(k) {
				x[k] = hideSecret(s)
				masked = true
			} else if secretField(k) {
				masked = hideAll(item) || masked
			} else {
				masked = maskIn(item) || masked
			}
		}
	case []any:
		for _, item := range x {
			masked = maskIn(item) || masked
		}
	}
	return masked
}

// hideAll hides every string in v, in place.
func hideAll(v any) bool {
	hid := false
	switch x := v.(type) {
	case map[string]any:
		for k, item := range x {
			if s, ok := item.(string); ok {
				x[k], hid = hideSecret(s), true
			} else {
				hid = hideAll(item) || hid
			}
		}
	case []any:
		for i, item := range x {
			if s, ok := item.(string); ok {
				x[i], hid = hideSecret(s), true
			} else {
				hid = hideAll(item) || hid
			}
		}
	}
	return hid
}

func secretField(name string) bool {
	name = strings.ToLower(strings.NewReplacer("_", "", "-", "").Replace(name))
	for _, s := range []string{"apikey", "token", "secret", "password"} {
		if strings.Contains(name, s) {
			return true
		}
	}
	return false
}

func hideSecret(s string) string {
	r := []rune(strings.TrimSpace(s))
	if len(r) <= 4 {
		return "…"
	}
	return "…" + string(r[len(r)-4:])
}

func clip(s string, n int) string {
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return string(r[:n]) + "…"
}

func cost(u model.ModelUsage, p model.ModelPrice) float64 {
	fresh := max(u.Input-u.CacheRead, 0)
	return (float64(fresh)*p.Input + float64(u.Output)*p.Output + float64(u.CacheRead)*p.CacheRead) / 1e6
}

// tokensUsed is what a reply newly consumed: everything but what was read back from the cache.
func tokensUsed(u model.ModelUsage) int {
	return max(u.Input-u.CacheRead, 0) + u.Output
}

// askUserHow is how ask_user is answered. The user answers by picking an option; what they write instead is a new
// message, so a question with nothing to pick is refused.
const askUserHow = "The user answers by picking one of the options, so give at least one, each a whole answer. Anything they write instead comes to you as a new message, not an answer."

// askOptions is the options of an ask_user call, trimmed and each once; an error when none are left.
func askOptions(given []string, typed string) ([]string, *model.ToolResult) {
	options := []string{}
	for _, o := range given {
		if o = strings.TrimSpace(o); o != "" && !slices.Contains(options, o) {
			options = append(options, o)
		}
	}
	if len(options) == 0 {
		res := toolError("options are required: the user answers by picking one. %s", typed)
		return nil, &res
	}
	return options, nil
}

// rememberSpec, forgetSpec and searchMemorySpec are the memory tools. Which company's notes they reach is the
// chat's, never the model's to say.
var (
	rememberSpec = model.ToolSpec{Name: "remember", Description: "Keep something useful for later work. Not the progress of the work at hand. " +
		"scope \"company\" (the default) keeps it in this company's memory, which everyone working here reads: anything about this company or its project, " +
		"such as paths, commands, conventions, pitfalls, rules, or the user's preferences here, goes there. " +
		"scope \"mine\" keeps it in your own memory, which goes with you to every company: only how you work or reminders about your role that would hold just as well in another company.",
		Parameters: json.RawMessage(`{"type":"object","properties":{"text":{"type":"string"},"scope":{"type":"string","enum":["company","mine"],"description":"company (default) or mine"}},"required":["text"]}`)}
	forgetSpec = model.ToolSpec{Name: "forget", Description: "Remove a note by its id, this company's or your own, because it is wrong or out of date.",
		Parameters: json.RawMessage(`{"type":"object","properties":{"id":{"type":"string"}},"required":["id"]}`)}
	searchMemorySpec = model.ToolSpec{Name: "search_memory", Description: "Search this company's notes and your own, including older ones your prompt leaves out, by meaning and by keyword. Each line says whether it is the company's or yours. " +
		"Describe the subject and the specific issue. Keep exact commands, error messages, and numbers with their units when known. If the first few results are unrelated, try a more specific term.",
		Parameters: json.RawMessage(`{"type":"object","properties":{"query":{"type":"string","description":"Words or a sentence saying what you are looking for; at most 4096 UTF-8 bytes"},"offset":{"type":"integer","minimum":0,"description":"Notes to skip (default 0). Use the returned offset with the same query for the next five results."}},"required":["query"]}`)}
)

// rememberArgs are remember's: the text, trimmed, and where it goes.
func rememberArgs(raw json.RawMessage) (text, scope string, err *model.ToolResult) {
	var a struct {
		Text  string `json:"text"`
		Scope string `json:"scope"`
	}
	if json.Unmarshal(raw, &a) != nil || strings.TrimSpace(a.Text) == "" {
		res := toolError("text is required")
		return "", "", &res
	}
	switch a.Scope {
	case "", scopeCompany:
		a.Scope = scopeCompany
	case scopeMine:
	default:
		res := toolError("scope must be company or mine")
		return "", "", &res
	}
	return strings.TrimSpace(a.Text), a.Scope, nil
}

// memoryQueryBytes bounds keyword expansion as well as embedding, including when semantic search is off.
const memoryQueryBytes = 4096

// searchMemoryTool searches the notes of the company and employee where names.
// Under the lock it copies only those notes, as the lines it hands out; the model ranks that copy with the lock let
// go, and when it cannot, the search is by keyword alone.
func (e *Engine) searchMemoryTool(where func() (string, *string)) dataTool {
	return jsonTool(searchMemorySpec.Name, searchMemorySpec.Description, string(searchMemorySpec.Parameters), func(ctx context.Context, _ string, raw json.RawMessage) (textData, error) {
		var a struct {
			Query  string `json:"query"`
			Offset int    `json:"offset"`
		}
		err := json.Unmarshal(raw, &a)
		if strings.TrimSpace(a.Query) == "" {
			return textData{}, errors.New("query is required")
		}
		if err != nil || a.Offset < 0 {
			return textData{}, errors.New("offset must be a nonnegative integer")
		}
		if len(a.Query) > memoryQueryBytes {
			return textData{}, fmt.Errorf("query is longer than %d bytes; shorten it", memoryQueryBytes)
		}
		e.mu.Lock()
		teamID, replicaID := where()
		var notes []model.MemoryEntry
		lines := map[string]string{}
		keep := func(m model.MemoryEntry, line string) {
			if _, ok := lines[m.ID]; !ok {
				notes = append(notes, m)
				lines[m.ID] = line
			}
		}
		if t := e.w.Teams[teamID]; t != nil && teamID != "" {
			for _, m := range t.Memory {
				keep(m, "company "+e.companyLine(m)[2:])
			}
		}
		if replicaID != nil && e.w.Replicas[*replicaID] != nil {
			for _, m := range e.w.Replicas[*replicaID].Memory {
				keep(m, "yours "+memoryLine(m)[2:])
			}
		}
		rank := e.rankNotes
		e.mu.Unlock()
		var vector []string
		if rank != nil && len(notes) > 0 {
			readable := make([]semantic.Note, len(notes))
			for i, m := range notes {
				readable[i] = semantic.Note{ID: m.ID, Text: m.Text}
			}
			if ranked, ok := rank(ctx, a.Query, readable); ok {
				vector = ranked
			}
		}
		return textData{Text: searchMemory(notes, a.Query, vector, a.Offset, func(m model.MemoryEntry) string { return lines[m.ID] })}, nil
	}, textData.result)
}

// textData is what a tool that answers in text finds, as exec reads it: the text a direct call shows.
type textData struct {
	Text string `json:"text"`
}

func (d textData) result() model.ToolResult { return model.ToolResult{Text: d.Text} }

func toolError(format string, args ...any) model.ToolResult {
	return model.ToolResult{Text: fmt.Sprintf(format, args...), IsError: true}
}
