---
name: seo-onpage-audit
description: Run a structured SEO audit on URLs with 26 automated checks (TDK, canonical, OG, headings, images, i18n, structured data, links). Opens a browser UI for human judgment when ambiguous issues are detected. Use when the user asks to audit SEO, check a page's metadata, or analyze on-page SEO factors.
argument-hint: "[url1] [url2] ..."
allowed-tools:
  - Bash
  - Read
---

# SEO On-Page Audit

Automated SEO audit with human-in-the-loop browser escalation for ambiguous findings.

The tool runs 26 checks per URL. When it detects subjective issues (e.g., canonical mismatch, multiple H1s, noindex on a content page), it opens a browser form for the user to make the judgment call, then folds that decision into the structured report.

---

## Setup (first run only)

```bash
cd "${CLAUDE_SKILL_DIR}" && [ ! -d node_modules ] && bash setup.sh
```

## Run the audit

```bash
node "${CLAUDE_SKILL_DIR}/seo-audit.js" --csv -o /tmp/seo-audit-report.csv $ARGUMENTS
```

Set Bash timeout to **600000** (10 min) — the tool blocks while waiting for human input in the browser.

If no URLs provided in `$ARGUMENTS`, ask the user which URL(s) to audit.

## Read and present results

After the command completes, read `/tmp/seo-audit-report.csv` and present:

1. **Summary table** — pass/fail/warn counts per URL, side-by-side if multiple
2. **Critical issues** — fail + warn grouped by priority
3. **Human decisions** — summarize what the user answered in the browser
4. **Recommendations** — prioritized fixes (P0 / P1 / P2)

## Offer next steps

- "Audit more pages on the same site?"
- "Save a detailed report to a file?"
- "Compare with competitor sites?"

---

## Check coverage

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

## Human-in-the-loop triggers

The browser UI opens automatically when these are detected:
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

- `--csv` — structured CSV (default in this skill)
- `--json` — JSON output
- `-o <file>` — write to file instead of stdout
