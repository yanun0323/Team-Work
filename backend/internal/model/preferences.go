package model

import (
	"encoding/json"
	"fmt"
	"slices"
)

// Preferences are shared by every client of this data directory.
type Preferences struct {
	MusicStyle       string `json:"musicStyle"`
	SoundNotice      bool   `json:"soundNotice"`
	SoundOpenTeam    bool   `json:"soundOpenTeam"`
	SoundOpenAirport bool   `json:"soundOpenAirport"`
	// SoundOpenTower is the power tower's buzz of current.
	SoundOpenTower bool `json:"soundOpenTower"`
	// SoundOpenStaffing is the immigration office's stamp.
	SoundOpenStaffing bool `json:"soundOpenStaffing"`
	SoundWaves        bool `json:"soundWaves"`
	MusicVolume       int  `json:"musicVolume"`
	EffectsVolume     int  `json:"effectsVolume"`
	MusicMuted        bool `json:"musicMuted"`
	EffectsMuted      bool `json:"effectsMuted"`
	SoundTakeoff      bool `json:"soundTakeoff"`
	SoundLanding      bool `json:"soundLanding"`
	SoundFlyover      bool `json:"soundFlyover"`
	SoundUI           bool `json:"soundUI"`
	MuteInBackground  bool `json:"muteInBackground"`
	// SystemNotices lets the Mac app post macOS notifications for chats waiting on the user, and count them on its Dock icon.
	SystemNotices bool `json:"systemNotices"`
	Detail        bool `json:"detail"`
	Shadows       bool `json:"shadows"`
	Crowd         bool `json:"crowd"`
	Planes        bool `json:"planes"`
	Clouds        bool `json:"clouds"`
	KeepTerminals bool `json:"keepTerminals"`
	// Debug shows the debug strip in the map's corner (frame rate, draw calls, time of day), off by default; dev builds always show it.
	Debug bool `json:"debug"`
	// WideSheets lays the detail sheets across the whole window, over the company file, instead of the left half; off by default.
	WideSheets bool `json:"wideSheets"`
	// MapClick is what a click on the map does while a company or the airport is open: close it at once (home), or first
	// put away its open detail sheets (sheets).
	MapClick string `json:"mapClick"`
	AutoView string `json:"autoView"`
	// BusyAnimation is what a company's building shows while it is at work: shout strokes, money tossed off its sides, or off for nothing.
	BusyAnimation string `json:"busyAnimation"`
	// Daylight is the time of day the town shows: the clock (real), a 20-minute day (minecraft), or always day or night.
	Daylight        string `json:"daylight"`
	ZoomSensitivity int    `json:"zoomSensitivity"`
	// IdleFollow is how long, in seconds, the map is left alone before the camera picks someone on the island to follow;
	// 0 turns it off. One of IdleFollowChoices.
	IdleFollow int `json:"idleFollow"`
	// IdleFollowTarget limits following to map people, or includes office employees (all).
	IdleFollowTarget string `json:"idleFollowTarget"`
	TerminalCommand  string `json:"terminalCommand"`
	// DefaultTab and DefaultAirportTab are the tab a company or the airport opens on, or last for whatever it showed
	// when it was last closed, which the screen keeps for itself.
	DefaultTab        string `json:"defaultTab"`
	DefaultAirportTab string `json:"defaultAirportTab"`
	// DefaultDeskPage is what the airport staff's desk opens on: a new chat (new), its chats (list), or whatever it showed
	// when it was last closed (last), which the screen keeps for itself.
	DefaultDeskPage string `json:"defaultDeskPage"`
	// AutoTab opens a company or the airport on its chats when one is waiting, or off.
	AutoTab string `json:"autoTab"`
	// ChatTitleModel names each new chat from its first message; empty turns naming off.
	ChatTitleModel  string `json:"chatTitleModel"`
	ChatTitleEffort string `json:"chatTitleEffort"`
	// ImageProvider is the image provider every employee draws pictures with; empty gives nobody image_gen.
	ImageProvider string `json:"imageProvider"`
	ImageModel    string `json:"imageModel"`
	// CodexSkills and ClaudeSkills let the built-in blueprints read skills from ~/.codex/ and ~/.claude/.
	CodexSkills  bool `json:"codexSkills"`
	ClaudeSkills bool `json:"claudeSkills"`
	// HiddenBlueprints are left out of every list to pick from and out of employees' tools; employees already on them
	// keep them, and the user can still edit them.
	HiddenBlueprints []string `json:"hiddenBlueprints"`
	// Compact1M, Compact256K, Compact128K and CompactSmall are how full, in percent, a chat on a model of that size may
	// get before it is summed up: 1M tokens or more, 256K or more, 128K or more, and less.
	Compact1M    int `json:"compact1M"`
	Compact256K  int `json:"compact256K"`
	Compact128K  int `json:"compact128K"`
	CompactSmall int `json:"compactSmall"`
	// SemanticSearch is the experimental semantic_search tool, off by default; turning it on takes effect after a
	// restart, turning it off at once.
	SemanticSearch bool `json:"semanticSearch"`
	// CodeMode is the experimental exec tool, on by default: a script that calls tools available to the employee.
	// It takes effect at the next model call.
	CodeMode bool `json:"codeMode"`
}

// IdleFollowChoices are the waits, in seconds, IdleFollow may be set to; 0 is off.
var IdleFollowChoices = []int{0, 5, 15, 30, 60, 300, 900, 1800, 3600, 10800}

// CompactLeast and CompactMost bound the compaction percentages.
const (
	CompactLeast = 10
	CompactMost  = 100
)

// CompactShare is the percentage that applies to a model that reads window tokens.
func (p Preferences) CompactShare(window int) int {
	switch {
	case window >= 1_000_000:
		return p.Compact1M
	case window >= 256_000:
		return p.Compact256K
	case window >= 128_000:
		return p.Compact128K
	}
	return p.CompactSmall
}

func DefaultPreferences() Preferences {
	return Preferences{CodeMode: true, MuteInBackground: true, SystemNotices: true, MusicStyle: "bossa", SoundNotice: true, SoundOpenTeam: true, SoundOpenAirport: true, SoundOpenTower: true, SoundOpenStaffing: true, SoundWaves: true, MusicVolume: 50, EffectsVolume: 100, SoundTakeoff: true, SoundLanding: true, SoundFlyover: true, SoundUI: true, Detail: true, Shadows: true, Crowd: true, Planes: true, Clouds: true, MapClick: "sheets", AutoView: "panZoom", BusyAnimation: "money", Daylight: "minecraft", ZoomSensitivity: 100, IdleFollow: 15, IdleFollowTarget: "map", DefaultTab: "last", DefaultAirportTab: "last", DefaultDeskPage: "last", AutoTab: "chats", CodexSkills: true, ClaudeSkills: true, HiddenBlueprints: []string{}, Compact1M: 40, Compact256K: 90, Compact128K: 95, CompactSmall: 95}
}

// MergePreferences accepts only known, non-null fields; omitted fields keep their values.
func MergePreferences(current Preferences, patch map[string]json.RawMessage) (Preferences, error) {
	raw, _ := json.Marshal(current)
	var fields map[string]json.RawMessage
	_ = json.Unmarshal(raw, &fields)
	for key, value := range patch {
		if _, ok := fields[key]; !ok || string(value) == "null" {
			return current, fmt.Errorf("invalid preference: %s", key)
		}
		fields[key] = value
	}
	raw, _ = json.Marshal(fields)
	type plain Preferences
	var next plain
	if err := json.Unmarshal(raw, &next); err != nil {
		return current, err
	}
	// Older clients stored sound as a separate airport tab.
	if next.DefaultAirportTab == "sound" {
		next.DefaultAirportTab = "prefs"
	}
	if !slices.Contains([]string{"piano", "ambient", "bossa", "chiptune"}, next.MusicStyle) || next.MusicVolume < 0 || next.MusicVolume > 100 || next.EffectsVolume < 0 || next.EffectsVolume > 100 ||
		next.ZoomSensitivity < 20 || next.ZoomSensitivity > 300 ||
		!slices.Contains(IdleFollowChoices, next.IdleFollow) ||
		!slices.Contains([]string{"map", "all"}, next.IdleFollowTarget) ||
		slices.ContainsFunc([]int{next.Compact1M, next.Compact256K, next.Compact128K, next.CompactSmall}, func(n int) bool { return n < CompactLeast || n > CompactMost }) ||
		!slices.Contains([]string{"panZoom", "pan", "off"}, next.AutoView) ||
		!slices.Contains([]string{"home", "sheets"}, next.MapClick) ||
		!slices.Contains([]string{"shout", "money", "off"}, next.BusyAnimation) ||
		!slices.Contains([]string{"real", "minecraft", "day", "night"}, next.Daylight) ||
		!slices.Contains([]string{"off", "chats"}, next.AutoTab) ||
		!slices.Contains([]string{"last", "chats", "crew", "memory", "terminal", "settings"}, next.DefaultTab) ||
		!slices.Contains([]string{"last", "chats", "providers", "blueprints", "sources", "stats", "terminal", "prefs", "about"}, next.DefaultAirportTab) ||
		!slices.Contains([]string{"new", "list", "last"}, next.DefaultDeskPage) {
		return current, fmt.Errorf("invalid preference value")
	}
	return Preferences(next), nil
}

// UnmarshalJSON fills omitted preferences with defaults, including future additions.
func (p *Preferences) UnmarshalJSON(raw []byte) error {
	var patch map[string]json.RawMessage
	if err := json.Unmarshal(raw, &patch); err != nil {
		return err
	}
	if patch == nil {
		return fmt.Errorf("preferences must be an object")
	}
	// Files written while this was a checkbox.
	if old, ok := patch["autoZoom"]; ok {
		delete(patch, "autoZoom")
		if _, set := patch["autoView"]; !set && string(old) == "false" {
			patch["autoView"] = json.RawMessage(`"off"`)
		}
	}
	// Files written while this was a checkbox: on takes the default.
	if old, ok := patch["openWaitingTab"]; ok {
		delete(patch, "openWaitingTab")
		if _, set := patch["autoTab"]; !set && string(old) == "false" {
			patch["autoTab"] = json.RawMessage(`"off"`)
		}
	}
	// Files written while this was a checkbox.
	if old, ok := patch["mapClickLeaves"]; ok {
		delete(patch, "mapClickLeaves")
		if _, set := patch["mapClick"]; !set && string(old) == "false" {
			patch["mapClick"] = json.RawMessage(`"sheets"`)
		}
	}
	// Files written while opening a waiting task could also open its sub-task.
	delete(patch, "openWaitingSub")
	// Files written before tasks and their flows were removed: their tabs go to the nearest one left.
	delete(patch, "logOrder")
	delete(patch, "hiddenWorkflows")
	for _, tab := range [][3]string{{"defaultTab", "tasks", "chats"}, {"autoTab", "tasks", "chats"}, {"defaultAirportTab", "flows", "blueprints"}} {
		if string(patch[tab[0]]) == `"`+tab[1]+`"` {
			patch[tab[0]] = json.RawMessage(`"` + tab[2] + `"`)
		}
	}
	// Files written while 10 seconds was a choice.
	if string(patch["idleFollow"]) == "10" {
		patch["idleFollow"] = json.RawMessage(`15`)
	}
	next, err := MergePreferences(DefaultPreferences(), patch)
	if err != nil {
		return err
	}
	*p = next
	return nil
}

// Plot belongs to the company runtime record, not its editable configuration.
type Plot struct {
	At    []int  `json:"at"`
	Style string `json:"style"`
	Seed  uint32 `json:"seed"`
}
