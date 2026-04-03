// Claude Page Auditor — Content Script
// Reads #__claude=PORT from URL hash, fetches config, injects panel

(function () {
  // Capture hash ASAP (before SPA routers might strip it)
  const rawHash = location.hash;
  const match = rawHash.match(/__claude=(\d+)/);
  if (!match) return; // Not a Claude audit page — do nothing

  const port = parseInt(match[1]);

  // Clean up the hash immediately
  const cleanHash = rawHash.replace(/__claude=\d+&?/, "").replace(/^#&?$/, "");
  try {
    history.replaceState(null, "", location.pathname + location.search + (cleanHash || ""));
  } catch {}

  // Wait for DOM to be ready, then inject
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => boot(port));
  } else {
    boot(port);
  }
})();

async function boot(port) {
  // Fetch form config from local server
  let config;
  for (let i = 0; i < 15; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/extension-config`);
      if (res.ok) {
        config = await res.json();
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 400));
  }

  if (!config) {
    console.error("Claude Auditor: could not connect to server on port", port);
    return;
  }

  injectPanel(config, port);
}

function injectPanel(config, port) {
  if (document.getElementById("claude-audit-panel")) return;

  const title = config.title || "Claude Audit";
  const description = config.description || "";
  const submitLabel = config.submitLabel || "Submit";
  const fields = config.fields || [];

  // Build panel
  const panel = document.createElement("div");
  panel.id = "claude-audit-panel";

  // Header
  let html = `
    <div class="cap-header">
      <span class="cap-badge">CLAUDE</span>
      <span class="cap-title">${esc(title)}</span>
      <span class="cap-status" id="cap-status">Active</span>
    </div>
    <div class="cap-body" id="cap-body">
  `;

  if (description) {
    html += `<p class="cap-description">${esc(description)}</p>`;
  }

  html += '<form id="cap-form">';

  fields.forEach((f) => {
    const id = `cap-f-${f.name}`;
    const req = f.required !== false ? "required" : "";
    html += '<div class="cap-field">';

    // Issue context block — show what was found before asking the question
    if (f.category || f.context || f.detail || f.value) {
      html += '<div class="cap-issue-box">';
      if (f.category) {
        html += `<span class="cap-issue-cat">${esc(f.category)}</span>`;
      }
      if (f.context) {
        html += `<div class="cap-issue-msg">${esc(f.context)}</div>`;
      }
      if (f.detail) {
        html += `<pre class="cap-issue-detail">${esc(f.detail)}</pre>`;
      }
      if (f.value && !f.detail) {
        html += `<pre class="cap-issue-detail">${esc(f.value)}</pre>`;
      }
      html += '</div>';
    }

    switch (f.type) {
      case "select":
        html += `<label for="${id}">${esc(f.label)}</label><select id="${id}" name="${esc(f.name)}" ${req}>`;
        (f.options || []).forEach((o) => {
          const v = typeof o === "string" ? o : o.value;
          const l = typeof o === "string" ? o : o.label;
          html += `<option value="${esc(v)}">${esc(l)}</option>`;
        });
        html += "</select>";
        break;

      case "checkbox":
        html += `<label>${esc(f.label)}</label><div class="cap-check-group">`;
        (f.options || []).forEach((o) => {
          const v = typeof o === "string" ? o : o.value;
          const l = typeof o === "string" ? o : o.label;
          html += `<label class="cap-check-label"><input type="checkbox" name="${esc(f.name)}" value="${esc(v)}"> ${esc(l)}</label>`;
        });
        html += "</div>";
        break;

      case "radio":
        html += `<label>${esc(f.label)}</label><div class="cap-check-group">`;
        (f.options || []).forEach((o) => {
          const v = typeof o === "string" ? o : o.value;
          const l = typeof o === "string" ? o : o.label;
          html += `<label class="cap-check-label"><input type="radio" name="${esc(f.name)}" value="${esc(v)}" ${req}> ${esc(l)}</label>`;
        });
        html += "</div>";
        break;

      case "textarea":
        html += `<label for="${id}">${esc(f.label)}</label><textarea id="${id}" name="${esc(f.name)}" rows="${f.rows || 3}" placeholder="${esc(f.placeholder || "")}" ${req}></textarea>`;
        break;

      default:
        html += `<label for="${id}">${esc(f.label)}</label><input id="${id}" type="${f.type || "text"}" name="${esc(f.name)}" placeholder="${esc(f.placeholder || "")}" ${f.defaultValue ? `value="${esc(f.defaultValue)}"` : ""} ${req}>`;
    }
    html += "</div>";
  });

  html += `<button type="submit" class="cap-submit">${esc(submitLabel)}</button></form></div>`;

  panel.innerHTML = html;
  document.body.appendChild(panel);

  // Toggle button
  const toggle = document.createElement("button");
  toggle.id = "claude-audit-toggle";
  toggle.textContent = "CLAUDE";
  toggle.addEventListener("click", () => {
    const collapsed = panel.classList.toggle("collapsed");
    toggle.classList.toggle("collapsed", collapsed);
    document.body.classList.toggle("claude-audit-active", !collapsed);
    document.body.classList.toggle("claude-audit-collapsed", collapsed);
  });
  document.body.appendChild(toggle);
  document.body.classList.add("claude-audit-active");

  // Submit handler
  document.getElementById("cap-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const data = {};
    for (const [k, v] of fd.entries()) {
      if (data[k]) {
        if (!Array.isArray(data[k])) data[k] = [data[k]];
        data[k].push(v);
      } else {
        data[k] = v;
      }
    }

    const status = document.getElementById("cap-status");
    try {
      await fetch(`http://127.0.0.1:${port}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });

      document.getElementById("cap-body").innerHTML = `
        <div class="cap-done">
          <h2>Done!</h2>
          <p>Response sent to Claude.</p>
          <p style="margin-top:12px;font-size:12px;color:#666">This tab will close in 3 seconds...</p>
        </div>`;
      if (status) status.textContent = "Submitted";

      // Auto-close tab after 3s
      setTimeout(() => window.close(), 3000);
    } catch {
      if (status) status.textContent = "Submit failed";
    }
  });
}

function esc(str) {
  const d = document.createElement("div");
  d.textContent = String(str);
  return d.innerHTML;
}
