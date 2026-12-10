package usecase

import (
	_ "embed"
	"encoding/json"
	"path/filepath"
	"strings"

	"github.com/yanun0323/Team-Work/internal/model"
	"github.com/yanun0323/Team-Work/internal/model/enum"
)

// presets.json holds what the app itself writes in every language, and the airport staff's blueprint, for the backend
// and the simulator alike.
//
//go:embed presets.json
var presetsJSON []byte

// presetText is one text in every language the app shows, by language code.
type presetText map[string]string

func (t presetText) in(language string) string {
	if text, ok := t[language]; ok {
		return text
	}
	return t[model.LanguageZh]
}

type presetBlueprint struct {
	ID     string      `json:"id"`
	Name   presetText  `json:"name"`
	Prompt presetText  `json:"prompt"`
	Tools  []enum.Tool `json:"tools"`
	Look   model.Look  `json:"look"`
}

var presets = func() (p struct {
	SkillFolders []string          `json:"skillFolders"`
	Blueprints   []presetBlueprint `json:"blueprints"`
	// Looks are what a blueprint an employee makes can look like.
	Looks []model.Look `json:"looks"`
}) {
	if err := json.Unmarshal(presetsJSON, &p); err != nil {
		panic(err)
	}
	return p
}()

// presetSkillFolders are the agents' skill folders: in a company's folder for its skills, and in the home folder for
// what the airport staff can name with "$"; the preferences can leave out the Codex and Claude ones.
func presetSkillFolders(prefs model.Preferences) []string {
	var out []string
	for _, path := range presets.SkillFolders {
		if (path == "~/.codex/" && !prefs.CodexSkills) || (path == "~/.claude/" && !prefs.ClaudeSkills) {
			continue
		}
		out = append(out, path)
	}
	return out
}

// projectPacks are a company's own skills, in the same folders as presetSkillFolders but inside dir, the folder its
// employees work in. Every blueprint reads them, ahead of its own packs, so a skill of the project wins over one by
// the same name elsewhere.
func projectPacks(dir string, prefs model.Preferences) []packRoot {
	var out []packRoot
	for _, path := range presetSkillFolders(prefs) {
		out = append(out, packRoot{source: model.BlueprintSource{Kind: "local", Path: filepath.Join(dir, strings.TrimPrefix(path, "~/"))}})
	}
	return out
}

// in is the blueprint in a language. It reads no skills: the airport staff are told none, and load one only when the
// user names it with "$".
func (p presetBlueprint) in(language string) *model.Blueprint {
	return &model.Blueprint{ID: p.ID, Name: p.Name.in(language), Prompt: p.Prompt.in(language), Tools: p.Tools, Skills: []model.SkillPack{}, Look: p.Look,
		Source: model.BlueprintSource{Kind: model.SourcePreset}}
}

// installPresets puts the built-in blueprints into the world in the language picked. They live here, never in the
// settings files. The blueprints the app comes with are the official source's; only the airport staff's is built in.
func (e *Engine) installPresets() {
	for _, p := range presets.Blueprints {
		e.w.Blueprints[p.ID] = p.in(e.w.Language)
	}
}
