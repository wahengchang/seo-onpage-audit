# Claude Browser Interaction

Browser-based human-in-the-loop tools for [Claude Code](https://claude.ai/code). Two skills and a Chrome extension that give Claude the ability to interact with you directly on any web page.

![Audit Panel on BBC.com](audit_sample.png)

*SEO audit panel injected on BBC.com — Claude asks questions while you review the actual page.*

## How it works

```
Claude runs audit → detects ambiguous issue → opens target page with side panel
→ you see the issue details + the page → answer in panel → response flows back to Claude
```

**Adaptive detection**: If the Chrome extension is installed, questions appear as a side panel on the page itself. If not, it falls back to a full-page form in a separate tab.

## Components

### Chrome Extension: Claude Page Auditor

Injects an interactive side panel directly into any web page. Works on sites that block iframes (MEXC, BBC, etc.).

**Install:**
1. Open `chrome://extensions`
2. Enable "Developer mode" (top right)
3. Click "Load unpacked" → select the `chrome-extension/` folder

**Features:**
- Side panel with questions injected on the right side of the page
- Draggable toggle button to collapse/expand
- Auto-close tab after submission
- Issue context display: shows what was found (category, finding, details) before asking your judgment

### Skill: `seo-onpage-audit`

Runs 26 automated on-page SEO checks on any URL. When it hits ambiguous findings (canonical mismatch, multiple H1s, noindex on content pages, hreflang domain differences, etc.), it opens the audit panel for you to make the call, then folds your decision into a structured CSV/JSON report.

**Check coverage:**

| Category | Checks |
|----------|--------|
| TDK | title exists/length/quality, description exists/length, keywords, description-duplicate-title |
| Canonical | exists, URL match |
| OG | title, description, image, url, image-relevance, url-mismatch |
| Headings | H1 exists/count, heading hierarchy |
| Images | alt attributes |
| Indexing | robots meta / noindex |
| i18n | html lang, hreflang, lang-content-mismatch, hreflang-domains |
| Structured Data | JSON-LD detection |
| Mobile | viewport |
| Security | HTTPS |
| Links | internal/external/nofollow/empty count, empty-links ratio |

**Human-in-the-loop triggers** (panel opens when detected):
- Canonical URL differs from page URL
- Multiple H1 tags
- Page has noindex directive
- Title contains placeholder/garbage text
- lang attribute doesn't match content language
- Generic og:image on specific content page
- og:url doesn't match page URL
- Description duplicates title
- Hreflang uses multiple domains
- High ratio of empty/placeholder links

### Skill: `browser-asking`

Generic browser-based form builder. Claude can open a styled form with text fields, dropdowns, radio buttons, checkboxes, and textareas — useful for collecting structured input during any workflow.

Supports `--page-url` to open the form alongside a target page (via extension side panel or fallback full-page form).

## Install

### Chrome Extension

```bash
# In Chrome: chrome://extensions → Developer mode → Load unpacked → select chrome-extension/
```

### Skills (as Claude Code plugin)

Inside Claude Code, run:

```
/plugin marketplace add wahengchang/seo-onpage-audit
/plugin install seo-onpage-audit@wahengchang-seo-onpage-audit
```

### Manual install

```bash
cp -r skills/seo-onpage-audit ~/.claude/skills/
cp -r skills/browser-asking ~/.claude/skills/
cd ~/.claude/skills/seo-onpage-audit && bash setup.sh
cd ~/.claude/skills/browser-asking && bash setup.sh
```

## Usage

```bash
# SEO audit (opens panel on the page for human questions)
> Audit the SEO of https://www.bbc.com

# Multiple sites
> SEO audit https://lbank.com https://mexc.com https://bitbase.com

# Generic question on a page
> Ask me about the design of https://example.com

# Direct CLI usage
node skills/seo-onpage-audit/seo-audit.js --csv -o report.csv https://www.bbc.com
node skills/browser-asking/ask-user.js --page-url "https://example.com" --question "Does this look right?"
```

## Requirements

- Node.js 18+
- A GUI environment with a browser (macOS, Linux with desktop, Windows)
- Claude Code CLI
- Chrome/Chromium (for the extension; optional — falls back to full-page form)

## License

MIT
