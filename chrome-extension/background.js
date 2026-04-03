// Claude Page Auditor — Background Service Worker

// When our /open page loads, grab params, store config, redirect to target
chrome.webNavigation.onCompleted.addListener(async (details) => {
  if (details.frameId !== 0) return;

  let url;
  try {
    url = new URL(details.url);
  } catch {
    return;
  }

  // Detect our trigger URL: http://127.0.0.1:PORT/open?target=URL
  if (url.hostname === "127.0.0.1" && url.pathname === "/open") {
    const targetUrl = url.searchParams.get("target");
    const port = parseInt(url.port);
    if (!targetUrl || !port) return;

    // Fetch config from server
    let config;
    try {
      const res = await fetch(`http://127.0.0.1:${port}/extension-config`);
      config = await res.json();
    } catch (e) {
      console.error("Claude Auditor: failed to fetch config", e);
      return;
    }

    // Store in extension storage — content script will pick it up
    await chrome.storage.local.set({
      claudeAudit: { port, config, targetUrl, tabId: details.tabId, ts: Date.now() },
    });

    // Navigate to target
    chrome.tabs.update(details.tabId, { url: targetUrl });
  }
});

// When any page finishes loading, check if there's a pending audit for this tab
chrome.webNavigation.onCompleted.addListener(async (details) => {
  if (details.frameId !== 0) return;

  const data = await chrome.storage.local.get("claudeAudit");
  const audit = data.claudeAudit;
  if (!audit) return;

  // Only process if this is the right tab and within 30s of setup
  if (audit.tabId !== details.tabId) return;
  if (Date.now() - audit.ts > 30000) {
    await chrome.storage.local.remove("claudeAudit");
    return;
  }

  // Don't trigger on our own /open page
  if (details.url.includes("127.0.0.1") && details.url.includes("/open")) return;

  // Clear pending
  await chrome.storage.local.remove("claudeAudit");

  // Inject CSS + JS first to ensure they're present
  try {
    await chrome.scripting.insertCSS({
      target: { tabId: details.tabId },
      files: ["panel.css"],
    });
    await chrome.scripting.executeScript({
      target: { tabId: details.tabId },
      files: ["content.js"],
    });
  } catch (e) {
    console.error("Claude Auditor: injection failed", e);
    return;
  }

  // Send config to content script (with retries)
  for (let i = 0; i < 5; i++) {
    try {
      await chrome.tabs.sendMessage(details.tabId, {
        type: "claude-audit-config",
        config: audit.config,
        port: audit.port,
      });
      console.log("Claude Auditor: config sent to tab", details.tabId);
      return;
    } catch (e) {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  console.error("Claude Auditor: failed to send config after retries");
});

// Clicking extension icon — manual toggle
chrome.action.onClicked.addListener(async (tab) => {
  try {
    await chrome.scripting.insertCSS({ target: { tabId: tab.id }, files: ["panel.css"] });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] });
  } catch (e) {
    console.error("Claude Auditor: manual inject failed", e);
  }
});
