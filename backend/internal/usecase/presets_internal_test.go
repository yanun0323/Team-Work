package usecase

import (
	"strings"
	"testing"

	"github.com/yanun0323/Team-Work/internal/model"
)

// Every built-in text, and every text of the official source's built-in copy, comes in every language the app can be
// set to.
func TestPresetsHaveEveryLanguage(t *testing.T) {
	t.Parallel()
	var texts []presetText
	for _, b := range presets.Blueprints {
		texts = append(texts, b.Name, b.Prompt)
	}
	for _, text := range texts {
		for language := range languageNames {
			if text[language] == "" {
				t.Errorf("%s missing in %v", language, text[model.LanguageEn])
			}
		}
	}
	var official []sourcedText
	for _, f := range sourcedFiles(officialFS, sourcedBlueprints) {
		b, err := readSourcedBlueprint(OfficialSourceID, f.name, f.raw)
		if err != nil {
			t.Fatalf("%s: %v", f.name, err)
		}
		official = append(official, b.name, b.prompt)
	}
	if len(official) < 2*12 {
		t.Fatalf("%d texts", len(official))
	}
	for _, text := range official {
		for language := range languageNames {
			if strings.TrimSpace(text.texts[language]) == "" {
				t.Errorf("%s missing in %q", language, text.in(model.LanguageEn))
			}
		}
	}
}
