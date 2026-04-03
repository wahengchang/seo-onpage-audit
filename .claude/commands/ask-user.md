# Ask User via Browser

Open a browser-based form to collect structured input from the user. Use this when you need the user to make decisions that are better presented visually (multi-choice, forms, previews) rather than via text chat.

## Usage

`/ask-user` — then describe what you need to ask.

## Instructions

The tool files live in `.claude/tools/seo-audit/` relative to the project root.

### Resolve the tool path

```bash
SKILL_DIR="$(find . -path '*/.claude/tools/seo-audit/ask-user.js' -exec dirname {} \; | head -1)"
```

### Simple question

```bash
node "$SKILL_DIR/ask-user.js" --question "Your question here"
```

### Complex form

```bash
node "$SKILL_DIR/ask-user.js" --config '{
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

Set timeout to 300000 (5 minutes) to allow user time.

The tool outputs JSON to stdout with the user's answers. Parse and use them to continue your workflow.

### Field types

- `text` — single line input (also: `email`, `number`)
- `textarea` — multi-line text
- `select` — dropdown
- `radio` — single choice
- `checkbox` — multiple choice

### When to use this

- Collecting structured preferences (project setup, config choices)
- Presenting options that benefit from visual layout
- Multi-field forms that would be tedious in chat
- Any time you need the user to review and decide on multiple things at once
