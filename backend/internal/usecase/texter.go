package usecase

import "github.com/yanun0323/Team-Work/internal/model"

// texter is an answer read as text by a direct call.
type texter interface{ text() string }

func showText[T texter](v T) model.ToolResult { return model.ToolResult{Text: v.text()} }
