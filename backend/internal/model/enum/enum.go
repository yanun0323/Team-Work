// Package enum holds the domain's fixed sets of values. Spellings match the frontend's types.
package enum

type ProviderKind string

const (
	ProviderAnthropic  ProviderKind = "anthropic"
	ProviderOpenAI     ProviderKind = "openai"
	ProviderGoogle     ProviderKind = "google"
	ProviderCompatible ProviderKind = "compatible"
)

type Tool string

const (
	ToolReadFile   Tool = "readFile"
	ToolWriteFile  Tool = "writeFile"
	ToolWebSearch  Tool = "webSearch"
	ToolRunCommand Tool = "runCommand"
)

type Role string

const (
	RoleUser      Role = "user"
	RoleAssistant Role = "assistant"
)

type BlockType string

const (
	BlockText       BlockType = "text"
	BlockImage      BlockType = "image"
	BlockToolCall   BlockType = "tool_call"
	BlockToolResult BlockType = "tool_result"
	// BlockReasoning is a provider's own record of how its model reasoned, sent back to that model only.
	BlockReasoning BlockType = "reasoning"
)
