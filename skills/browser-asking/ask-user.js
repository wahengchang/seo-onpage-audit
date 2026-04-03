#!/usr/bin/env node

const http = require("http");
const https = require("https");
const { URL } = require("url");

const DEFAULT_PORT = 0; // OS picks available port
const TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

function parseArgs() {
  const args = process.argv.slice(2);
  // Support: --config '{"title":"...","fields":[...]}'
  // Or:     --question "Simple question text"
  // Optional: --page-url "https://..." (split-view with iframe)
  let config = null;
  let pageUrl = null;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--config" && args[i + 1]) {
      config = JSON.parse(args[i + 1]);
    } else if (args[i] === "--page-url" && args[i + 1]) {
      pageUrl = args[i + 1];
    } else if (args[i] === "--question" && args[i + 1]) {
      config = {
        title: "Claude needs your input",
        fields: [{ name: "answer", label: args[i + 1], type: "text" }],
      };
    }
  }

  if (config && pageUrl) {
    config.pageUrl = pageUrl;
  }

  if (!config) {
    // Read from stdin if no args
    return new Promise((resolve, reject) => {
      let data = "";
      process.stdin.setEncoding("utf8");
      process.stdin.on("data", (chunk) => (data += chunk));
      process.stdin.on("end", () => {
        try {
          resolve(JSON.parse(data));
        } catch {
          reject(new Error("No valid config provided via --config, --question, or stdin"));
        }
      });
      // If stdin is a TTY (no pipe), timeout quickly
      if (process.stdin.isTTY) {
        reject(new Error("Usage: ask-user --question 'text' | --config '{...}' | echo '{...}' | ask-user"));
      }
    });
  }

  return config;
}

function generateHTML(config) {
  const fields = config.fields || [];
  const title = config.title || "Claude needs your input";
  const description = config.description || "";
  const submitLabel = config.submitLabel || "Submit";
  const pageUrl = config.pageUrl || "";
  const isSplitView = !!pageUrl;
  // "popup" mode: target page opens in browser, form is a compact standalone window
  const isPopupMode = config._popupMode || false;

  const fieldHTML = fields
    .map((f) => {
      const required = f.required !== false ? "required" : "";
      const id = `field-${f.name}`;

      switch (f.type) {
        case "select":
          const options = (f.options || [])
            .map((o) => {
              const val = typeof o === "string" ? o : o.value;
              const label = typeof o === "string" ? o : o.label;
              return `<option value="${escapeHTML(val)}">${escapeHTML(label)}</option>`;
            })
            .join("");
          return `
            <div class="field">
              <label for="${id}">${escapeHTML(f.label)}</label>
              <select id="${id}" name="${escapeHTML(f.name)}" ${required}>${options}</select>
            </div>`;

        case "checkbox":
          const checks = (f.options || [])
            .map((o, i) => {
              const val = typeof o === "string" ? o : o.value;
              const label = typeof o === "string" ? o : o.label;
              return `<label class="check-label">
                <input type="checkbox" name="${escapeHTML(f.name)}" value="${escapeHTML(val)}">
                ${escapeHTML(label)}
              </label>`;
            })
            .join("");
          return `
            <div class="field">
              <label>${escapeHTML(f.label)}</label>
              <div class="check-group">${checks}</div>
            </div>`;

        case "radio":
          const radios = (f.options || [])
            .map((o) => {
              const val = typeof o === "string" ? o : o.value;
              const label = typeof o === "string" ? o : o.label;
              return `<label class="check-label">
                <input type="radio" name="${escapeHTML(f.name)}" value="${escapeHTML(val)}" ${required}>
                ${escapeHTML(label)}
              </label>`;
            })
            .join("");
          return `
            <div class="field">
              <label>${escapeHTML(f.label)}</label>
              <div class="check-group">${radios}</div>
            </div>`;

        case "textarea":
          return `
            <div class="field">
              <label for="${id}">${escapeHTML(f.label)}</label>
              <textarea id="${id}" name="${escapeHTML(f.name)}" rows="${f.rows || 4}" placeholder="${escapeHTML(f.placeholder || "")}" ${required}></textarea>
            </div>`;

        default: // text, email, number, etc.
          return `
            <div class="field">
              <label for="${id}">${escapeHTML(f.label)}</label>
              <input id="${id}" type="${f.type || "text"}" name="${escapeHTML(f.name)}" placeholder="${escapeHTML(f.placeholder || "")}" ${f.defaultValue ? `value="${escapeHTML(f.defaultValue)}"` : ""} ${required}>
            </div>`;
      }
    })
    .join("");

  return `<!DOCTYPE html>
<html lang="zh-TW">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHTML(title)}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: #0a0a0a;
    color: #e0e0e0;
    min-height: 100vh;
    ${isSplitView ? `
    display: flex;
    flex-direction: row;
    padding: 0;
    overflow: hidden;
    ` : `
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 2rem;
    `}
  }
  /* Split-view: left = iframe, right = sticky form panel */
  .page-frame {
    flex: 1;
    height: 100vh;
    border: none;
  }
  .sidebar {
    width: 380px;
    min-width: 380px;
    height: 100vh;
    overflow-y: auto;
    background: #1a1a1a;
    border-left: 1px solid #333;
    padding: 1.5rem;
    display: flex;
    flex-direction: column;
  }
  .sidebar .container {
    max-width: 100%;
    box-shadow: none;
    border: none;
    padding: 0;
    background: transparent;
  }
  /* Resize handle */
  .resize-handle {
    width: 5px;
    cursor: col-resize;
    background: #333;
    transition: background 0.2s;
    flex-shrink: 0;
  }
  .resize-handle:hover, .resize-handle.active {
    background: #d4a574;
  }
  .container {
    background: #1a1a1a;
    border: 1px solid #333;
    border-radius: 12px;
    padding: 2.5rem;
    max-width: 560px;
    width: 100%;
    box-shadow: 0 8px 32px rgba(0,0,0,0.4);
  }
  h1 {
    font-size: 1.4rem;
    margin-bottom: 0.5rem;
    color: #fff;
  }
  .description {
    color: #888;
    margin-bottom: 1.5rem;
    font-size: 0.95rem;
    line-height: 1.5;
  }
  .field { margin-bottom: 1.25rem; }
  label {
    display: block;
    font-size: 0.9rem;
    font-weight: 500;
    margin-bottom: 0.4rem;
    color: #ccc;
  }
  input[type="text"], input[type="email"], input[type="number"],
  textarea, select {
    width: 100%;
    padding: 0.6rem 0.8rem;
    background: #111;
    border: 1px solid #444;
    border-radius: 6px;
    color: #e0e0e0;
    font-size: 0.95rem;
    transition: border-color 0.2s;
  }
  input:focus, textarea:focus, select:focus {
    outline: none;
    border-color: #d4a574;
  }
  .check-group { display: flex; flex-direction: column; gap: 0.5rem; }
  .check-label {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-weight: normal;
    cursor: pointer;
  }
  button {
    width: 100%;
    padding: 0.75rem;
    background: #d4a574;
    color: #000;
    border: none;
    border-radius: 6px;
    font-size: 1rem;
    font-weight: 600;
    cursor: pointer;
    margin-top: 0.5rem;
    transition: background 0.2s;
  }
  button:hover { background: #e0b584; }
  .done {
    text-align: center;
    padding: 3rem 1rem;
  }
  .done h2 { color: #d4a574; margin-bottom: 0.5rem; }
  .done p { color: #888; }
  .badge {
    display: inline-block;
    background: #d4a574;
    color: #000;
    font-size: 0.7rem;
    font-weight: 700;
    padding: 0.15rem 0.5rem;
    border-radius: 4px;
    margin-bottom: 1rem;
    letter-spacing: 0.05em;
  }
  .page-url-bar {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    background: #111;
    border: 1px solid #333;
    border-radius: 6px;
    padding: 0.4rem 0.8rem;
    margin-bottom: 1.25rem;
    font-size: 0.8rem;
    color: #888;
    overflow: hidden;
  }
  .page-url-bar span {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .page-url-bar .dot { color: #4a4; font-size: 0.6rem; }
</style>
</head>
<body>
${isSplitView && !isPopupMode ? `
<iframe class="page-frame" id="page-frame" src="/proxy/"></iframe>
<div class="resize-handle" id="resize-handle"></div>
<div class="sidebar">
  <div class="container" id="form-view">
    <div class="badge">CLAUDE</div>
    <div class="page-url-bar"><span class="dot">●</span><span>${escapeHTML(pageUrl)}</span></div>
    <h1>${escapeHTML(title)}</h1>
    ${description ? `<p class="description">${escapeHTML(description)}</p>` : ""}
    <form id="form" method="POST" action="/submit">
      ${fieldHTML}
      <button type="submit">${escapeHTML(submitLabel)}</button>
    </form>
  </div>
  <div class="container done" id="done-view" style="display:none">
    <h2>Done!</h2>
    <p>Your response has been sent to Claude.<br>You can close this tab.</p>
  </div>
</div>
` : `
<div class="container" id="form-view">
  <div class="badge">CLAUDE</div>
  ${pageUrl ? `<div class="page-url-bar"><span class="dot">●</span><span>Reviewing: ${escapeHTML(pageUrl)}</span></div>` : ""}
  <h1>${escapeHTML(title)}</h1>
  ${description ? `<p class="description">${escapeHTML(description)}</p>` : ""}
  ${isPopupMode ? `<p class="description" style="color:#d4a574;font-size:0.85rem;">The page has been opened in another browser tab. Please review it and answer below.</p>` : ""}
  <form id="form" method="POST" action="/submit">
    ${fieldHTML}
    <button type="submit">${escapeHTML(submitLabel)}</button>
  </form>
</div>
<div class="container done" id="done-view" style="display:none">
  <h2>Done!</h2>
  <p>Your response has been sent to Claude.<br>You can close this tab.</p>
</div>
`}
<script>
  document.getElementById('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const data = {};
    for (const [key, val] of fd.entries()) {
      if (data[key]) {
        if (!Array.isArray(data[key])) data[key] = [data[key]];
        data[key].push(val);
      } else {
        data[key] = val;
      }
    }
    await fetch('/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    document.getElementById('form-view').style.display = 'none';
    document.getElementById('done-view').style.display = 'block';
  });
  // Resize handle for split view
  const handle = document.getElementById('resize-handle');
  if (handle) {
    let dragging = false;
    handle.addEventListener('mousedown', (e) => {
      dragging = true;
      handle.classList.add('active');
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
      e.preventDefault();
    });
    document.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const sidebar = handle.nextElementSibling;
      const newWidth = Math.max(280, Math.min(600, window.innerWidth - e.clientX));
      sidebar.style.width = newWidth + 'px';
      sidebar.style.minWidth = newWidth + 'px';
    });
    document.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      handle.classList.remove('active');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    });
  }
</script>
</body>
</html>`;
}

function escapeHTML(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Fetch a URL and return { statusCode, headers, body }
function proxyFetch(targetUrl) {
  return new Promise((resolve, reject) => {
    const parsedUrl = new URL(targetUrl);
    const client = parsedUrl.protocol === "https:" ? https : http;
    const req = client.get(targetUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9,zh-TW;q=0.8",
      },
    }, (response) => {
      // Follow redirects
      if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
        const redirectUrl = new URL(response.headers.location, targetUrl).href;
        proxyFetch(redirectUrl).then(resolve).catch(reject);
        return;
      }
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => {
        resolve({
          statusCode: response.statusCode,
          headers: response.headers,
          body: Buffer.concat(chunks),
        });
      });
    });
    req.on("error", reject);
  });
}

// Rewrite relative URLs in HTML to absolute URLs via our proxy
function rewriteHtml(html, baseUrl) {
  const base = new URL(baseUrl);
  // Inject <base> tag so relative URLs resolve correctly
  return html.replace(/<head([^>]*)>/i, `<head$1><base href="${base.origin}/">`);
}

async function main() {
  const config = await parseArgs();

  return new Promise((resolve) => {
    const server = http.createServer(async (req, res) => {
      const url = new URL(req.url, `http://localhost`);

      if (req.method === "GET" && url.pathname === "/") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(generateHTML(config));
        return;
      }

      // Proxy handler — serves the target page without iframe-blocking headers
      if (req.method === "GET" && url.pathname.startsWith("/proxy/") && config.pageUrl) {
        try {
          // Build target URL: /proxy/ -> pageUrl, /proxy/foo -> pageUrl + /foo
          const subPath = url.pathname.slice("/proxy/".length);
          const targetBase = new URL(config.pageUrl);
          const targetUrl = subPath ? new URL(subPath + url.search, targetBase.origin).href : config.pageUrl;

          const result = await proxyFetch(targetUrl);

          // Copy headers but strip iframe-blocking ones
          const fwdHeaders = {};
          const skipHeaders = new Set([
            "x-frame-options",
            "content-security-policy",
            "content-security-policy-report-only",
            "content-encoding",    // we re-encode
            "transfer-encoding",
            "content-length",      // body may change
          ]);
          for (const [k, v] of Object.entries(result.headers)) {
            if (!skipHeaders.has(k.toLowerCase())) {
              fwdHeaders[k] = v;
            }
          }

          const contentType = (result.headers["content-type"] || "").toLowerCase();
          let body = result.body;

          if (contentType.includes("text/html")) {
            let html = body.toString("utf-8");
            html = rewriteHtml(html, targetUrl);
            body = Buffer.from(html, "utf-8");
          }

          fwdHeaders["content-length"] = body.length;
          res.writeHead(result.statusCode, fwdHeaders);
          res.end(body);
        } catch (err) {
          res.writeHead(502, { "Content-Type": "text/html" });
          res.end(`<html><body style="background:#111;color:#e00;padding:2rem;font-family:sans-serif"><h2>Proxy Error</h2><p>${escapeHTML(err.message)}</p></body></html>`);
        }
        return;
      }

      // Extension config endpoint — returns the form config as JSON
      if (req.method === "GET" && url.pathname === "/extension-config") {
        res.writeHead(200, {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
        });
        res.end(JSON.stringify(config));
        return;
      }

      // CORS preflight for extension
      if (req.method === "OPTIONS") {
        res.writeHead(204, {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
        });
        res.end();
        return;
      }

      // Extension trigger — browser opens this URL, extension detects and redirects
      if (req.method === "GET" && url.pathname === "/open") {
        const target = url.searchParams.get("target");
        const port = server.address().port;
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(`<!DOCTYPE html><html><head><title>Claude Auditor</title>
          <style>
            body { background:#0a0a0a;color:#e0e0e0;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0; }
            .c { text-align:center; }
            h2 { color:#d4a574; }
            p { color:#888;font-size:13px;margin:8px 0; }
          </style>
          </head>
          <body><div class="c">
            <h2>Claude Page Auditor</h2>
            <p>Redirecting to ${escapeHTML(target || "")}...</p>
            <p>The audit panel will appear on the right side of the page.</p>
            <p id="status">Waiting for extension...</p>
          </div>
          <script>
            // Tell the extension to set up, then redirect
            const port = ${port};
            const target = ${JSON.stringify(target)};

            // Method 1: chrome.runtime.sendMessage (if externally_connectable works)
            // Method 2: Let the background script detect this URL via webNavigation
            // Method 3: Fallback — just redirect, content script polls server

            // Store port info that content script can find
            try { sessionStorage.setItem('claude-audit-port', port); } catch {}

            // Redirect after a short delay to let extension detect
            setTimeout(() => {
              document.getElementById('status').textContent = 'Redirecting...';
              location.href = target + '#claude-audit-port=' + port;
            }, 1000);
          </script>
          </body></html>`);
        return;
      }

      if (req.method === "POST" && url.pathname === "/submit") {
        let body = "";
        req.on("data", (chunk) => (body += chunk));
        req.on("end", () => {
          res.writeHead(200, {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
          });
          res.end(JSON.stringify({ ok: true }));

          const result = JSON.parse(body);

          // Give browser time to show success, then shutdown
          clearTimeout(timer);
          setTimeout(() => {
            server.close();
            process.stdout.write(JSON.stringify(result, null, 2) + "\n");
            resolve();
          }, 300);
        });
        return;
      }

      res.writeHead(404);
      res.end("Not found");
    });

    server.listen(DEFAULT_PORT, "127.0.0.1", async () => {
      const port = server.address().port;
      const url = `http://127.0.0.1:${port}`;
      process.stderr.write(`Waiting for user input at ${url}\n`);

      // Dynamic import for ESM-only 'open' package
      const open = (await import("open")).default;

      if (config.pageUrl) {
        // Extension mode: open target page with hash trigger
        // Content script reads #__claude=PORT, fetches config, injects panel
        const sep = config.pageUrl.includes("#") ? "&" : "#";
        const targetWithHash = `${config.pageUrl}${sep}__claude=${port}`;
        process.stderr.write(`Opening ${config.pageUrl} with audit panel (extension mode)\n`);
        await open(targetWithHash);
      } else {
        // No page URL — open standalone form
        await open(url);
      }
    });

    // Timeout safety
    const timer = setTimeout(() => {
      server.close();
      process.stderr.write("Timeout: no response received\n");
      process.stdout.write(JSON.stringify({ _error: "timeout", _message: "User did not respond within timeout" }) + "\n");
      resolve();
    }, TIMEOUT_MS);
  });
}

main().catch((err) => {
  process.stderr.write(err.message + "\n");
  process.exit(1);
});
