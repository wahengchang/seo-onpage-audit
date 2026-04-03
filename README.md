# Claude Browser Interaction

Browser-based human-in-the-loop tools for [Claude Code](https://claude.ai/code). Two skills that give Claude the ability to open a browser when it needs human judgment.

## Skills

### `seo-auditing`

Runs 26 automated SEO checks on any URL. When it hits ambiguous findings (canonical mismatch, multiple H1s, noindex on content pages, etc.), it opens a browser form for you to make the call, then folds your decision into a structured CSV/JSON report.

### `browser-asking`

Generic browser-based form builder. Claude can open a styled form with text fields, dropdowns, radio buttons, checkboxes, and textareas — useful for collecting structured input that would be tedious in chat.

## Install

### As a Claude Code plugin (recommended)

```bash
claude plugins add /path/to/claude-browser-interaction
```

Or from GitHub:

```bash
claude plugins add https://github.com/ppchang/claude-browser-interaction
```

### Manual install

Copy the `skills/` directory into your project's `.claude/skills/` or your global `~/.claude/skills/`:

```bash
cp -r skills/seo-auditing ~/.claude/skills/
cp -r skills/browser-asking ~/.claude/skills/
```

Then run setup in each skill directory:

```bash
cd ~/.claude/skills/seo-auditing && bash setup.sh
cd ~/.claude/skills/browser-asking && bash setup.sh
```

## Usage

Once installed, the skills are auto-discovered by Claude Code:

```
> Audit the SEO of https://example.com
> Ask me a structured question about my project preferences via browser
```

Or invoke directly:

```
/seo-auditing https://example.com https://other.com
/browser-asking
```

## Requirements

- Node.js 18+
- A GUI environment with a browser (macOS, Linux with desktop, Windows)
- Claude Code CLI

## How it works

```
Claude process → detects need for human input → opens browser form
→ user decides → response flows back to Claude → continues workflow
```

The key pattern is **not** the SEO checks — it's the browser-based escalation. The `browser-asking` skill makes this pattern reusable for any domain.

## License

MIT
