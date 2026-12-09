package usecase

import (
	"cmp"
	"fmt"
	"slices"
	"strings"
	"unicode"

	"github.com/yanun0323/Team-Work/internal/model"
)

// Memory scopes: a company's notes, read and written by everyone working in it, or an employee's own, which go with
// them from company to company.
const (
	scopeCompany = "company"
	scopeMine    = "mine"
)

// memoryOf is the list a note in scope goes to: the company teamID's, or the employee's own. Nil when there is none.
func (e *Engine) memoryOf(teamID string, replicaID *string, scope string) *[]model.MemoryEntry {
	if scope == scopeMine {
		if replicaID != nil && e.w.Replicas[*replicaID] != nil {
			return &e.w.Replicas[*replicaID].Memory
		}
		return nil
	}
	if t := e.w.Teams[teamID]; t != nil {
		return &t.Memory
	}
	return nil
}

// remember keeps text in the company teamID's memory, or in scope "mine" the employee's own, skipping a note that list
// already holds. The company's note says who wrote it.
func (e *Engine) remember(teamID string, replicaID *string, scope, text, source, chatID string) bool {
	list := e.memoryOf(teamID, replicaID, scope)
	if list == nil || (scope != scopeMine && replicaID == nil) {
		return false
	}
	for _, m := range *list {
		if m.Text == text {
			return false
		}
	}
	note := model.MemoryEntry{ID: e.uid("mem"), Text: text, Source: source, At: e.w.Now, CreatedAt: e.w.Now, ChatID: chatID}
	if scope != scopeMine {
		note.By = *replicaID
	}
	*list = append([]model.MemoryEntry{note}, *list...)
	return true
}

// forget drops one note, of the company teamID or the employee's own, and says what it read, so the log keeps a way
// back. Another company's notes and other employees' own are not found.
func (e *Engine) forget(teamID string, replicaID *string, id string) (string, bool) {
	for _, scope := range []string{scopeCompany, scopeMine} {
		if list := e.memoryOf(teamID, replicaID, scope); list != nil {
			if text, ok := dropNote(list, id); ok {
				return text, true
			}
		}
	}
	return "", false
}

// dropNote removes the note id from list, without touching the array a snapshot may share.
func dropNote(list *[]model.MemoryEntry, id string) (string, bool) {
	i := slices.IndexFunc(*list, func(m model.MemoryEntry) bool { return m.ID == id })
	if i < 0 {
		return "", false
	}
	text := (*list)[i].Text
	*list = slices.Delete(slices.Clone(*list), i, i+1)
	return text, true
}

// memorySearchLimit is how many notes one search returns at most.
const memorySearchLimit = 5

// searchMemory finds the notes holding any of the query's words, ignoring case, and, when vector is not nil, the notes
// it names, closest in meaning first: the two lists are fused by reciprocal rank, so a note found both ways comes
// first and an exact word (a command, a file name) still finds its note. By keyword alone, notes holding more of the
// words come first, then the order they are in. line writes each found note.
func searchMemory(notes []model.MemoryEntry, query string, vector []string, offset int, line func(model.MemoryEntry) string) string {
	words, pairs := memoryTerms(query)
	type hit struct {
		note  model.MemoryEntry
		score float64
	}
	var hits []hit
	for _, m := range notes {
		text, score := strings.ToLower(m.Text), 0
		for _, w := range words {
			if strings.Contains(text, w) {
				score += 10
			}
		}
		for _, p := range pairs {
			if strings.Contains(text, p) {
				score++
			}
		}
		if score > 0 {
			hits = append(hits, hit{m, float64(score)})
		}
	}
	slices.SortStableFunc(hits, func(a, b hit) int { return cmp.Compare(b.score, a.score) })
	if vector != nil {
		byID := map[string]model.MemoryEntry{}
		for _, m := range notes {
			if _, ok := byID[m.ID]; !ok {
				byID[m.ID] = m
			}
		}
		fused := map[string]int{} // id to its place in hits
		for i := range hits {
			id := hits[i].note.ID
			hits[i].score = 1 / float64(memoryRRF+i+1)
			fused[id] = i
		}
		for rank, id := range vector {
			m, ok := byID[id]
			if !ok {
				continue // never one the caller may not read
			}
			if i, ok := fused[id]; ok {
				hits[i].score += 1 / float64(memoryRRF+rank+1)
				continue
			}
			fused[id] = len(hits)
			hits = append(hits, hit{m, 1 / float64(memoryRRF+rank+1)})
		}
		slices.SortStableFunc(hits, func(a, b hit) int { return cmp.Compare(b.score, a.score) })
	}
	if len(hits) == 0 {
		return "No notes match."
	}
	if offset >= len(hits) {
		return "No more matching notes."
	}
	end := offset + min(len(hits)-offset, memorySearchLimit)
	var b strings.Builder
	for _, h := range hits[offset:end] {
		b.WriteString(line(h.note))
	}
	if end < len(hits) {
		fmt.Fprintf(&b, "%d more match; for the next page use the same query with offset: %d.\n", len(hits)-end, end)
	}
	return b.String()
}

// memoryRRF is the k of reciprocal rank fusion, as semantic_search has it.
const memoryRRF = 60

// memoryTerms are what searchMemory looks for: the query's words, lowercased, and, for words with Chinese characters,
// each two characters next to each other, so a Chinese sentence with no spaces still finds notes sharing some of it.
func memoryTerms(query string) (words, pairs []string) {
	seen := map[string]bool{}
	for _, w := range strings.Fields(strings.ToLower(query)) {
		if !seen[w] {
			seen[w] = true
			words = append(words, w)
		}
	}
	for _, w := range words {
		run := []rune(w)
		for i := 0; i+1 < len(run); i++ {
			if !unicode.Is(unicode.Han, run[i]) || !unicode.Is(unicode.Han, run[i+1]) {
				continue
			}
			if p := string(run[i : i+2]); !seen[p] {
				seen[p] = true
				pairs = append(pairs, p)
			}
		}
	}
	return words, pairs
}
