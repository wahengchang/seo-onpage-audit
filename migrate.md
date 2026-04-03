# Migration Guide: Claude Browser Interaction — SEO Audit System

## 1. Core Message & Architecture

This system implements a **Human-in-the-Loop (HITL) pattern** for AI-driven workflows:
an automated audit engine that escalates ambiguous decisions to humans via browser UI,
then feeds those decisions back into the pipeline for structured output.

The key insight is **not** the SEO checks themselves — it's the **interaction pattern**:

```
AI Process → detects ambiguity → opens browser → human decides → AI continues
```

This pattern is reusable for ANY domain where automated analysis hits subjective judgment calls.


## 2. Assumptions & Constraints

| Assumption | Status | Notes |
|------------|--------|-------|
| Node.js available on target machine | Required | v18+ (uses dynamic import) |
| Browser available (GUI environment) | Required | `open` pkg handles macOS/Win/Linux |
| localhost:random-port accessible | Required | Firewalls may block in some corp envs |
| Single user, local machine | Assumed | No auth — localhost only |
| Pages are server-rendered HTML | Assumed | SPA/CSR pages return minimal HTML via fetch |
| Sequential URL processing | Current | Human must answer before next URL starts |


## 3. System Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                      CLI Entry Point                        │
│  node seo-audit.js [--csv] [-o file] url1 url2 ...         │
└────────────────────────┬────────────────────────────────────┘
                         │
                         ▼
              ┌─────────────────────┐
              │   URL Loop (sequential)  │
              │   for each URL:     │
              └──────────┬──────────┘
                         │
           ┌─────────────▼─────────────┐
           │      1. FETCH PAGE        │
           │  http(s).get → follow     │
           │  redirects → get HTML     │
           └─────────────┬─────────────┘
                         │
           ┌─────────────▼─────────────┐
           │   2. RUN AUDIT ENGINE     │
           │                           │
           │  SEO_CHECKS[] array       │
           │  Each rule returns:       │
           │  ┌──────────────────────┐ │
           │  │ { status, message,   │ │
           │  │   value, question,   │ │
           │  │   field, detail }    │ │
           │  └──────────────────────┘ │
           │                           │
           │  status = pass│fail│warn  │
           │            │info│human    │
           │                           │
           │  "human" → needs input    │
           └──────────┬───────────────┘
                      │
            ┌─────────▼─────────┐
            │ human questions?  │
            └──┬─────────────┬──┘
           NO  │             │ YES
               ▼             ▼
     ┌──────────────┐  ┌──────────────────────────┐
     │ skip browser │  │  3. OPEN BROWSER          │
     │              │  │                            │
     └──────┬───────┘  │  HTTP server (port 0)     │
            │          │       │                    │
            │          │  ┌────▼────────────────┐   │
            │          │  │  GET /               │   │
            │          │  │  Serve audit HTML    │   │
            │          │  │  ┌────────────────┐  │   │
            │          │  │  │ Human Section  │  │   │
            │          │  │  │ (TOP of page)  │  │   │
            │          │  │  │ Q1: ○ ○ ○      │  │   │
            │          │  │  │ Q2: ○ ○ ○      │  │   │
            │          │  │  │ Q3: ○ ○ ○      │  │   │
            │          │  │  │ [Submit]        │  │   │
            │          │  │  ├────────────────┤  │   │
            │          │  │  │ Full Audit     │  │   │
            │          │  │  │ Results below  │  │   │
            │          │  │  └────────────────┘  │   │
            │          │  └────────────────────┘ │   │
            │          │                          │   │
            │          │  ┌────────────────────┐  │   │
            │          │  │  POST /submit      │  │   │
            │          │  │  { q_id: answer }  │──┘   │
            │          │  └────────┬───────────┘      │
            │          │           │ close server      │
            │          └───────────┼──────────────────┘
            │                      │
            └──────────┬───────────┘
                       │
          ┌────────────▼────────────┐
          │  4. COLLECT RESULTS     │
          │  { url, results[],      │
          │    humanAnswers{} }     │
          └────────────┬────────────┘
                       │
                       ▼
          ┌─────────────────────────┐
          │  5. FORMAT OUTPUT       │
          │                         │
          │  --json (default)       │
          │  └→ JSON to stdout      │
          │                         │
          │  --csv                  │
          │  └→ CSV with columns:   │
          │    url, check_id,       │
          │    category, status,    │
          │    message, value,      │
          │    human_question,      │
          │    human_answer         │
          │                         │
          │  -o file                │
          │  └→ write to file       │
          └─────────────────────────┘
```


## 4. Module Breakdown

```
claude-browser-interaction/
├── seo-audit.js          # 884 lines — monolith, all-in-one
│   ├── parseCliArgs()        # CLI flag parsing
│   ├── csvEscape/resultsToCSV()  # CSV output formatter
│   ├── SEO_CHECKS[]          # 26 rule definitions (pluggable array)
│   ├── fetchPage()           # HTTP fetcher with redirect follow
│   ├── runAudit()            # Engine: runs checks, splits human vs auto
│   ├── generateAuditHTML()   # Browser UI generator (inline HTML/CSS/JS)
│   ├── escapeHTML()          # XSS prevention
│   ├── auditOne()            # Single-URL orchestrator
│   └── main()                # Multi-URL loop + output
│
├── ask-user.js           # 336 lines — generic browser question tool
│   ├── parseArgs()           # --question / --config / stdin
│   ├── generateHTML()        # Form UI (text/select/radio/checkbox/textarea)
│   └── main()                # Server + browser + collect answer
│
├── package.json          # deps: cheerio, open
└── report.csv            # example output
```


## 5. Migration Paths

### Path A: Extract as Reusable NPM Package

Split the monolith into composable modules:

```
@your-org/hitl-browser/
├── src/
│   ├── server.js         # ephemeral HTTP server + browser open
│   ├── ui-generator.js   # HTML template engine
│   └── index.js          # askUser(config) → Promise<answers>
│
@your-org/seo-audit/
├── src/
│   ├── checks/           # one file per check category
│   │   ├── tdk.js
│   │   ├── canonical.js
│   │   ├── og.js
│   │   ├── headings.js
│   │   ├── images.js
│   │   ├── i18n.js
│   │   ├── structured-data.js
│   │   └── links.js
│   ├── engine.js         # runAudit() — loads checks, classifies results
│   ├── fetcher.js        # fetchPage() with redirect/timeout
│   ├── formatters/
│   │   ├── csv.js
│   │   └── json.js
│   └── cli.js            # entry point
```

### Path B: Wrap as MCP Server (Claude Code Integration)

```
mcp-seo-audit/
├── server.js             # MCP server exposing tools:
│   │
│   ├── tool: seo_audit       # audit URL(s), return structured results
│   │   params: { urls: string[], format: "json"|"csv" }
│   │   returns: audit results (auto checks only)
│   │
│   ├── tool: seo_audit_hitl  # audit with browser for human questions
│   │   params: { urls: string[] }
│   │   returns: audit results + human answers
│   │
│   └── tool: ask_user        # generic browser question
│       params: { title, fields[], description }
│       returns: user answers
```

Claude Code can then natively call `seo_audit("https://example.com")`.

### Path C: Web Service (Multi-User)

```
seo-audit-service/
├── api/
│   ├── POST /audit           # submit URLs → job ID
│   ├── GET  /audit/:id       # poll results
│   └── GET  /audit/:id/hitl  # serve human questions page
├── worker/                   # background audit runner
├── db/                       # store results + answers
└── ui/                       # dashboard for viewing reports
```

Adds: auth, job queue, persistent storage, multi-user support.


## 6. Key Design Decisions for Migration

### What to Keep (Proven Patterns)

```
 PATTERN                          WHY IT WORKS
 ─────────────────────────────    ──────────────────────────────────
 Rule array with status:"human"   Zero coupling between check logic
                                  and interaction logic. Add a check
                                  = add an object. No wiring needed.

 Ephemeral server (port 0)        No config, no port conflicts,
                                  auto-cleanup. Production-safe.

 Questions at TOP of UI           User acts first, reviews second.
                                  Reduces time-to-submit.

 stdout for data, stderr for log  Clean pipe-ability:
                                  node audit.js url | jq .
                                  node audit.js url 2>/dev/null

 Sequential URL processing        Human answers ONE page at a time.
                                  Prevents tab-overload confusion.
```

### What to Change (Migration Targets)

```
 CURRENT LIMITATION               MIGRATION TARGET
 ─────────────────────────────    ──────────────────────────────────
 Inline HTML in JS strings        → Template files (EJS/Handlebars)
                                    or React SSR for complex UIs

 http(s).get (no JS rendering)    → Puppeteer/Playwright for SPA
                                    pages that need JS execution

 No result persistence            → SQLite/Postgres for historical
                                    tracking and trend analysis

 Single-file 884 lines            → Module split (see Path A above)

 No auth on local server          → Token-based if exposing beyond
                                    localhost (Path C)

 Hardcoded check thresholds       → Config file: thresholds.json
   (title 20-60, desc 70-160)       allows per-market tuning

 No retry on fetch failure        → Retry with backoff, especially
                                    for rate-limited sites

 rejectUnauthorized: false        → Proper CA bundle or flag as
                                    explicit security finding
```


## 7. Reuse Beyond SEO: The HITL Pattern

The core pattern is domain-agnostic. Replace `SEO_CHECKS[]` with any rule set:

```
 DOMAIN              AUTOMATED CHECKS          HUMAN ESCALATION
 ──────────────────  ────────────────────────  ──────────────────────
 SEO Audit           TDK, canonical, OG...     canonical intent?
                                               noindex intentional?

 Code Review         lint, complexity, deps     "This function is
                                               complex — refactor?"

 Content Moderation  keyword match, spam score  "Is this sarcasm or
                                               genuine hate speech?"

 Data Validation     schema, range, format      "This value is an
                                               outlier — keep/fix?"

 Compliance Audit    policy rules, checklist    "This clause is
                                               ambiguous — flag?"

 Accessibility       WCAG automated checks      "Is this color
                                               contrast acceptable?"
```

The migration formula:

```
1. Define CHECKS[] array with { id, category, check(input) }
2. check() returns { status: "human", question, field } when unsure
3. Engine splits auto vs human results
4. Browser collects human answers
5. Merge and output
```


## 8. Minimal Migration Checklist

```
[ ] Split seo-audit.js into modules (engine, checks, ui, cli)
[ ] Extract HITL browser interaction as standalone package
[ ] Add Playwright/Puppeteer option for SPA crawling
[ ] Move inline HTML to template files
[ ] Add config file for thresholds and check toggles
[ ] Add result persistence (SQLite for local, Postgres for service)
[ ] Add retry logic to fetcher
[ ] Remove rejectUnauthorized:false, handle TLS properly
[ ] Add --parallel flag for concurrent fetching (sequential HITL)
[ ] Package as MCP server for Claude Code native integration
[ ] Add tests for each check rule
[ ] Add CI pipeline for check regression testing
```


## 9. Dependency Analysis

```
 PACKAGE     PURPOSE              REPLACEABLE WITH
 ──────────  ───────────────────  ────────────────────────
 cheerio     HTML parsing         jsdom (heavier, more accurate)
                                  linkedom (lighter)
                                  parse5 (spec-compliant)

 open        Cross-platform       Child process:
             browser launch         macOS: open URL
                                    Linux: xdg-open URL
                                    Win: start URL

 node http   Ephemeral server     express (if routing grows)
                                  fastify (if perf matters)
                                  Stays as-is if simple
```

Both current deps are lightweight (23 packages total). No heavy framework lock-in.


## 10. Risk Assessment

```
 RISK                    LIKELIHOOD  IMPACT  MITIGATION
 ──────────────────────  ──────────  ──────  ──────────────────────
 SPA returns empty HTML  HIGH        HIGH    Add Playwright renderer
 Timeout — user ignores  MEDIUM      LOW     Already handled, returns
   browser tab                                {_timeout: true}
 Port blocked by corp    LOW         HIGH    Fallback to CLI prompt
   firewall                                   mode (no browser)
 Site rate-limits/blocks LOW         MEDIUM  Rotate UA, add delays,
   audit requests                             respect robots.txt
 HTML injection in       LOW         HIGH    escapeHTML() already
   audit output                               applied — keep strict
```
