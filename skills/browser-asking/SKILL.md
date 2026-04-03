---
name: browser-asking
description: Collect structured input from the user via a browser-based form. Supports text, textarea, select, radio, and checkbox fields. Use when you need the user to make decisions that benefit from visual layout — multi-choice forms, structured preferences, or multi-field input that would be tedious in chat.
allowed-tools:
  - Bash
  - Read
---

# Browser-Based User Input

Open a local browser form to collect structured answers from the user, then return them as JSON to stdout.

---

## Setup (first run only)

```bash
cd "${CLAUDE_SKILL_DIR}" && [ ! -d node_modules ] && bash setup.sh
```

## Simple question

```bash
node "${CLAUDE_SKILL_DIR}/ask-user.js" --question "Your question here"
```

## Complex form

```bash
node "${CLAUDE_SKILL_DIR}/ask-user.js" --config '{
  "title": "Form Title",
  "description": "Optional description",
  "fields": [
    {"name": "field1", "label": "Text input", "type": "text", "placeholder": "hint..."},
    {"name": "field2", "label": "Pick one", "type": "select", "options": ["A", "B", "C"]},
    {"name": "field3", "label": "Choose", "type": "radio", "options": ["X", "Y", "Z"]},
    {"name": "field4", "label": "Multi-select", "type": "checkbox", "options": ["1", "2", "3"]},
    {"name": "field5", "label": "Long text", "type": "textarea", "rows": 4}
  ],
  "submitLabel": "Submit"
}'
```

Set Bash timeout to **300000** (5 min) to allow the user time to respond.

## Output

The tool prints JSON to stdout with the user's answers. Parse and use them to continue your workflow.

## Field types

| Type | Description |
|------|-------------|
| `text` | Single line input (also: `email`, `number`) |
| `textarea` | Multi-line text |
| `select` | Dropdown |
| `radio` | Single choice |
| `checkbox` | Multiple choice |

## When to use

- Collecting structured preferences (project setup, config choices)
- Presenting options that benefit from visual layout
- Multi-field forms that would be tedious in chat
- Review/decide on multiple things at once
