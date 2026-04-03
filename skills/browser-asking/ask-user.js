#!/usr/bin/env node

const http = require("http");
const { URL } = require("url");

const DEFAULT_PORT = 0; // OS picks available port
const TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

function parseArgs() {
  const args = process.argv.slice(2);
  // Support: --config '{"title":"...","fields":[...]}'
  // Or:     --question "Simple question text"
  // Optional: --page-url "https://..." (extension side panel or fallback)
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
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 2rem;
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
<div class="container" id="form-view">
  <div class="badge">CLAUDE</div>
  ${pageUrl ? `<div class="page-url-bar"><span class="dot">\u25cf</span><span>Reviewing: ${escapeHTML(pageUrl)}</span></div>` : ""}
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

async function main() {
  const config = await parseArgs();

  let extensionDetected = false;

  return new Promise((resolve) => {
    const server = http.createServer(async (req, res) => {
      const url = new URL(req.url, `http://localhost`);

      if (req.method === "GET" && url.pathname === "/") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(generateHTML(config));
        return;
      }

      // Extension config endpoint — also signals extension is alive
      if (req.method === "GET" && url.pathname === "/extension-config") {
        extensionDetected = true;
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
        // Try extension first: open target page with hash trigger
        const sep = config.pageUrl.includes("#") ? "&" : "#";
        const targetWithHash = `${config.pageUrl}${sep}__claude=${port}`;
        process.stderr.write(`Opening ${config.pageUrl} — detecting extension...\n`);
        await open(targetWithHash);

        // Wait up to 5s for extension to call /extension-config
        await new Promise(r => setTimeout(r, 5000));

        if (!extensionDetected) {
          // No extension — fall back to full-page form
          process.stderr.write(`Extension not detected — opening full-page form\n`);
          config._popupMode = true;
          await open(url);
        } else {
          process.stderr.write(`Extension detected — using side panel\n`);
        }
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
