# SEO Audit with Human-in-the-Loop

Run a structured SEO audit on one or more URLs. Automated checks cover TDK, canonical, OG tags, headings, images, i18n, structured data, links, and more. When ambiguous issues are found, a browser UI opens for human judgment calls.

## Usage

The user will provide URLs as arguments: `/seo-audit https://example.com https://other.com`

If no arguments given, ask the user which URL(s) to audit.

## Instructions

The tool files live in `.claude/tools/seo-audit/` relative to the project root.

### Step 0: Ensure dependencies

Before the first run, check if `node_modules` exists in the tool folder. If not, run setup:

```bash
SKILL_DIR="$(find . -path '*/.claude/tools/seo-audit/seo-audit.js' -exec dirname {} \; | head -1)"
if [ ! -d "$SKILL_DIR/node_modules" ]; then
  cd "$SKILL_DIR" && bash setup.sh
fi
```

### Step 1: Run the audit

Resolve the skill directory, then run:

```bash
SKILL_DIR="$(find . -path '*/.claude/tools/seo-audit/seo-audit.js' -exec dirname {} \; | head -1)"
node "$SKILL_DIR/seo-audit.js" --csv -o /tmp/seo-audit-report.csv $ARGUMENTS
```

Set timeout to 600000 (10 minutes) to allow time for human browser interaction.

If the user provides multiple URLs, pass them all in one command — the tool processes them sequentially, opening the browser for human input when needed.

### Step 2: Read and analyze results

After the command completes, read `/tmp/seo-audit-report.csv` and present:

1. **Summary table** comparing all URLs side-by-side with pass/fail/warn counts
2. **Critical issues** (fail + warn) grouped by priority
3. **Human decisions** — summarize what the user answered in the browser and incorporate those decisions into the analysis
4. **Actionable recommendations** — prioritized list of fixes (P0/P1/P2)

### Step 3: Offer next steps

After presenting results, offer:
- "Want me to audit more pages on the same site?"
- "Want me to save a detailed report to a file?"
- "Want me to compare with competitor sites?"

## Tool capabilities

26 automated SEO checks:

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

**Human-in-the-loop triggers** (opens browser when detected):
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

## Output formats

- `--csv` — structured CSV (default for this skill)
- `--json` — JSON output
- `-o <file>` — write to file instead of stdout
