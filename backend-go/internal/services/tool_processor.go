package services

import (
	"log"
	"regexp"
	"strings"
)

// ToolCall represents a parsed tool invocation from the LLM response.
type ToolCall struct {
	Name string   // e.g. "load_examples"
	Args []string // argument values
}

// ToolResult holds the output of processing a single tool call.
type ToolResult struct {
	Name   string
	Result string
}

// Precompiled regex for load_examples tags.
var loadExamplesRe = regexp.MustCompile(`(?s)<load_examples>(.*?)</load_examples>`)

// ParseToolCalls extracts tool call tags from the LLM response. Currently
// supports the <load_examples> tag which contains comma-separated filenames.
func ParseToolCalls(response string) []ToolCall {
	var calls []ToolCall

	for _, match := range loadExamplesRe.FindAllStringSubmatch(response, -1) {
		content := strings.TrimSpace(match[1])
		if content == "" {
			continue
		}

		// Split comma-separated filenames and trim whitespace.
		parts := strings.Split(content, ",")
		var args []string
		for _, p := range parts {
			p = strings.TrimSpace(p)
			if p != "" {
				args = append(args, p)
			}
		}

		if len(args) > 0 {
			calls = append(calls, ToolCall{
				Name: "load_examples",
				Args: args,
			})
		}
	}

	return calls
}

// ProcessToolCalls parses tool calls from the response, executes them using
// the provided ContextLoader, and returns the calls, their results, and
// whether any tool calls were found.
func ProcessToolCalls(response string, cl *ContextLoader) ([]ToolCall, []ToolResult, bool) {
	calls := ParseToolCalls(response)
	if len(calls) == 0 {
		return nil, nil, false
	}

	var results []ToolResult

	for _, call := range calls {
		switch call.Name {
		case "load_examples":
			content := cl.LoadExamples(call.Args)
			if content != "" {
				results = append(results, ToolResult{
					Name:   "load_examples",
					Result: content,
				})
				log.Printf("[tool-processor] loaded %d example files", len(call.Args))
			}
		default:
			log.Printf("[tool-processor] unknown tool call: %s", call.Name)
		}
	}

	return calls, results, len(calls) > 0
}

// CleanAssistantResponse strips load_examples tags from the response so they
// are not shown to the user.
func CleanAssistantResponse(response string) string {
	result := loadExamplesRe.ReplaceAllString(response, "")

	// Clean up excessive whitespace left behind.
	multiNewline := regexp.MustCompile(`\n{3,}`)
	result = multiNewline.ReplaceAllString(result, "\n\n")
	result = strings.TrimSpace(result)

	return result
}
