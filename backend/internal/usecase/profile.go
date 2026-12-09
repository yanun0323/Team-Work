package usecase

import (
	"cmp"
	"context"
	"slices"
	"strings"

	"github.com/yanun0323/Team-Work/internal/model"
)

// ProfileStats sums the user's milestones on this island: since when it was used, chats, what the user said in them
// and what employees said back, the employees worked with most, every model call's usage, and how far along its road each
// landmark is.
func (e *Engine) ProfileStats(ctx context.Context) (model.ProfileStats, error) {
	records, err := e.store.LoadUsage(ctx, 0)
	if err != nil {
		return model.ProfileStats{}, err
	}
	var out model.ProfileStats
	seen := func(at float64) {
		if at > 0 && (out.Since == 0 || at < out.Since) {
			out.Since = at
		}
	}
	for _, u := range records {
		out.Usage.Add(u)
	}
	if len(records) > 0 {
		seen(records[0].At)
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	together := map[string]int{}
	for _, c := range e.w.Chats {
		out.Chats++
		together[c.ReplicaID]++
		out.Replies += replies(c)
		for _, m := range c.Messages {
			seen(m.At)
			if m.From == "user" {
				out.Messages++
			}
		}
	}
	out.Partners = []model.ProfilePartner{}
	for id, n := range together {
		if r := e.w.Replicas[id]; r != nil {
			out.Partners = append(out.Partners, model.ProfilePartner{ID: id, Name: r.Name, Look: r.Look, Count: n})
		}
	}
	slices.SortFunc(out.Partners, func(a, b model.ProfilePartner) int {
		return cmp.Or(b.Count-a.Count, strings.Compare(a.Name, b.Name), strings.Compare(a.ID, b.ID))
	})
	if len(out.Partners) > model.MaxProfilePartners {
		out.Partners = out.Partners[:model.MaxProfilePartners]
	}
	out.Landmarks = e.landmarkRoads()
	return out, nil
}
