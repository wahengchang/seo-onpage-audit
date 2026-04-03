#!/usr/bin/env node

const http = require("http");
const https = require("https");
const { URL } = require("url");
const cheerio = require("cheerio");

const TIMEOUT_MS = 10 * 60 * 1000;

// ─── CLI args ───────────────────────────────────────────────────────────────

function parseCliArgs() {
  const args = process.argv.slice(2);
  const urls = [];
  let format = "json";
  let outputFile = null;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--csv") format = "csv";
    else if (args[i] === "--json") format = "json";
    else if (args[i] === "--output" && args[i + 1]) { outputFile = args[++i]; }
    else if (args[i] === "-o" && args[i + 1]) { outputFile = args[++i]; }
    else if (!args[i].startsWith("-")) urls.push(args[i]);
  }

  return { urls, format, outputFile };
}

// ─── CSV helpers ────────────────────────────────────────────────────────────

function csvEscape(val) {
  if (val == null) return "";
  const s = String(val);
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

function resultsToCSV(allAudits) {
  const headers = [
    "url", "check_id", "category", "status", "message", "value", "human_question", "human_answer"
  ];
  const rows = [headers.join(",")];

  for (const audit of allAudits) {
    for (const r of audit.results) {
      const humanAnswer = audit.humanAnswers[`q_${r.id}`] || "";
      rows.push([
        csvEscape(audit.url),
        csvEscape(r.id),
        csvEscape(r.category),
        csvEscape(r.status),
        csvEscape(r.message),
        csvEscape(r.value || ""),
        csvEscape(r.question || ""),
        csvEscape(humanAnswer),
      ].join(","));
    }
  }

  return rows.join("\n") + "\n";
}

// ─── SEO Rules ──────────────────────────────────────────────────────────────

const SEO_CHECKS = [
  // Title
  {
    id: "title-exists",
    category: "TDK",
    check: ($) => {
      const title = $("title").text().trim();
      if (!title) return { status: "fail", message: "Missing <title> tag" };
      return { status: "pass", message: `Title: "${title}"`, value: title };
    },
  },
  {
    id: "title-length",
    category: "TDK",
    check: ($) => {
      const title = $("title").text().trim();
      if (!title) return null; // skip if no title
      const len = title.length;
      if (len < 20) return { status: "warn", message: `Title too short (${len} chars). Recommend 20-60.`, value: title };
      if (len > 60) return { status: "warn", message: `Title too long (${len} chars). Recommend 20-60.`, value: title };
      return { status: "pass", message: `Title length OK (${len} chars)`, value: title };
    },
  },
  // Meta Description
  {
    id: "description-exists",
    category: "TDK",
    check: ($) => {
      const desc = $('meta[name="description"]').attr("content")?.trim();
      if (!desc) return { status: "fail", message: "Missing meta description" };
      return { status: "pass", message: `Description: "${desc.slice(0, 80)}..."`, value: desc };
    },
  },
  {
    id: "description-length",
    category: "TDK",
    check: ($) => {
      const desc = $('meta[name="description"]').attr("content")?.trim();
      if (!desc) return null;
      const len = desc.length;
      if (len < 70) return { status: "warn", message: `Description too short (${len} chars). Recommend 70-160.`, value: desc };
      if (len > 160) return { status: "warn", message: `Description too long (${len} chars). Recommend 70-160.`, value: desc };
      return { status: "pass", message: `Description length OK (${len} chars)`, value: desc };
    },
  },
  // Keywords
  {
    id: "keywords",
    category: "TDK",
    check: ($) => {
      const kw = $('meta[name="keywords"]').attr("content")?.trim();
      if (!kw) return { status: "info", message: "No meta keywords (low SEO impact, but good practice for some markets)" };
      return { status: "pass", message: `Keywords: "${kw.slice(0, 80)}..."`, value: kw };
    },
  },
  // Canonical
  {
    id: "canonical",
    category: "Canonical",
    check: ($, url) => {
      const canonical = $('link[rel="canonical"]').attr("href")?.trim();
      if (!canonical) return { status: "warn", message: "Missing canonical URL" };
      // Check if canonical matches current URL
      try {
        const canonicalUrl = new URL(canonical, url).href;
        const currentUrl = new URL(url).href;
        if (canonicalUrl !== currentUrl) {
          return {
            status: "human",
            message: `Canonical URL differs from page URL`,
            detail: `Page: ${currentUrl}\nCanonical: ${canonicalUrl}`,
            question: "Is this canonical URL intentional? (e.g., this page is a variant/duplicate)",
            field: { type: "radio", options: ["Yes, intentional", "No, should match page URL", "Not sure, need to investigate"] },
            value: canonical,
          };
        }
      } catch {}
      return { status: "pass", message: `Canonical: ${canonical}`, value: canonical };
    },
  },
  // Open Graph
  {
    id: "og-title",
    category: "OG",
    check: ($) => {
      const og = $('meta[property="og:title"]').attr("content")?.trim();
      if (!og) return { status: "warn", message: "Missing og:title" };
      return { status: "pass", message: `og:title: "${og}"`, value: og };
    },
  },
  {
    id: "og-description",
    category: "OG",
    check: ($) => {
      const og = $('meta[property="og:description"]').attr("content")?.trim();
      if (!og) return { status: "warn", message: "Missing og:description" };
      return { status: "pass", message: `og:description: "${og.slice(0, 60)}..."`, value: og };
    },
  },
  {
    id: "og-image",
    category: "OG",
    check: ($) => {
      const og = $('meta[property="og:image"]').attr("content")?.trim();
      if (!og) return { status: "warn", message: "Missing og:image" };
      return { status: "pass", message: `og:image: ${og}`, value: og };
    },
  },
  {
    id: "og-url",
    category: "OG",
    check: ($) => {
      const og = $('meta[property="og:url"]').attr("content")?.trim();
      if (!og) return { status: "info", message: "No og:url set" };
      return { status: "pass", message: `og:url: ${og}`, value: og };
    },
  },
  // H1
  {
    id: "h1-exists",
    category: "Headings",
    check: ($) => {
      const h1s = $("h1");
      if (h1s.length === 0) return { status: "fail", message: "No <h1> tag found" };
      if (h1s.length > 1) {
        const texts = h1s.map((_, el) => $(el).text().trim().slice(0, 50)).get();
        return {
          status: "human",
          message: `Multiple <h1> tags found (${h1s.length})`,
          detail: texts.map((t, i) => `H1 #${i + 1}: "${t}"`).join("\n"),
          question: "Multiple H1s detected. Is this intentional for this page layout?",
          field: { type: "radio", options: ["Yes, intentional (e.g. SPA/section-based)", "No, should have single H1", "Not sure"] },
        };
      }
      return { status: "pass", message: `H1: "${$("h1").first().text().trim()}"` };
    },
  },
  {
    id: "heading-hierarchy",
    category: "Headings",
    check: ($) => {
      const headings = [];
      $("h1, h2, h3, h4, h5, h6").each((_, el) => {
        headings.push({ level: parseInt(el.tagName[1]), text: $(el).text().trim().slice(0, 40) });
      });
      // Check for skipped levels
      const issues = [];
      for (let i = 1; i < headings.length; i++) {
        if (headings[i].level - headings[i - 1].level > 1) {
          issues.push(`Skipped level: H${headings[i - 1].level} → H${headings[i].level} ("${headings[i].text}")`);
        }
      }
      if (issues.length > 0) {
        return { status: "warn", message: `Heading hierarchy issues:\n${issues.join("\n")}` };
      }
      return { status: "pass", message: `Heading structure OK (${headings.length} headings)` };
    },
  },
  // Images
  {
    id: "img-alt",
    category: "Images",
    check: ($) => {
      const imgs = $("img");
      const total = imgs.length;
      if (total === 0) return { status: "info", message: "No images found" };
      const missingAlt = [];
      imgs.each((_, el) => {
        const alt = $(el).attr("alt");
        if (alt === undefined || alt === null) {
          missingAlt.push($(el).attr("src")?.slice(0, 60) || "(unknown src)");
        }
      });
      if (missingAlt.length > 0) {
        const detail = missingAlt.slice(0, 10).join("\n");
        return {
          status: "warn",
          message: `${missingAlt.length}/${total} images missing alt attribute`,
          detail: detail + (missingAlt.length > 10 ? `\n...and ${missingAlt.length - 10} more` : ""),
        };
      }
      return { status: "pass", message: `All ${total} images have alt attributes` };
    },
  },
  // Robots
  {
    id: "robots-meta",
    category: "Indexing",
    check: ($) => {
      const robots = $('meta[name="robots"]').attr("content")?.trim();
      if (!robots) return { status: "info", message: "No robots meta tag (defaults to index, follow)" };
      if (robots.includes("noindex")) {
        return {
          status: "human",
          message: `Page has noindex directive`,
          detail: `robots: "${robots}"`,
          question: "This page is set to noindex. Is this intentional?",
          field: { type: "radio", options: ["Yes, should not be indexed", "No, this should be indexed", "Not sure"] },
          value: robots,
        };
      }
      return { status: "pass", message: `Robots: "${robots}"`, value: robots };
    },
  },
  // Language
  {
    id: "html-lang",
    category: "i18n",
    check: ($) => {
      const lang = $("html").attr("lang");
      if (!lang) return { status: "warn", message: "Missing lang attribute on <html>" };
      return { status: "pass", message: `Language: ${lang}`, value: lang };
    },
  },
  // Hreflang
  {
    id: "hreflang",
    category: "i18n",
    check: ($) => {
      const hreflangs = $('link[rel="alternate"][hreflang]');
      if (hreflangs.length === 0) return { status: "info", message: "No hreflang tags (OK if single-language site)" };
      const langs = hreflangs.map((_, el) => `${$(el).attr("hreflang")}: ${$(el).attr("href")}`).get();
      return { status: "pass", message: `Hreflang tags (${langs.length}):\n${langs.join("\n")}` };
    },
  },
  // Structured Data
  {
    id: "structured-data",
    category: "Structured Data",
    check: ($) => {
      const ldJson = $('script[type="application/ld+json"]');
      if (ldJson.length === 0) return { status: "info", message: "No JSON-LD structured data found" };
      const types = [];
      ldJson.each((_, el) => {
        try {
          const data = JSON.parse($(el).html());
          types.push(data["@type"] || "unknown");
        } catch {}
      });
      return { status: "pass", message: `Structured data: ${types.join(", ")}` };
    },
  },
  // Viewport
  {
    id: "viewport",
    category: "Mobile",
    check: ($) => {
      const vp = $('meta[name="viewport"]').attr("content")?.trim();
      if (!vp) return { status: "fail", message: "Missing viewport meta tag" };
      return { status: "pass", message: `Viewport: ${vp}`, value: vp };
    },
  },
  // HTTPS
  {
    id: "https",
    category: "Security",
    check: ($, url) => {
      if (!url.startsWith("https://")) {
        return { status: "warn", message: "Page not served over HTTPS" };
      }
      return { status: "pass", message: "HTTPS: Yes" };
    },
  },
  // Links analysis
  {
    id: "links",
    category: "Links",
    check: ($, url) => {
      const links = $("a[href]");
      let internal = 0, external = 0, nofollow = 0, empty = 0;
      const origin = new URL(url).origin;
      links.each((_, el) => {
        const href = $(el).attr("href")?.trim();
        if (!href || href === "#") { empty++; return; }
        const rel = $(el).attr("rel") || "";
        if (rel.includes("nofollow")) nofollow++;
        try {
          const resolved = new URL(href, url);
          if (resolved.origin === origin) internal++;
          else external++;
        } catch { internal++; }
      });
      return {
        status: "pass",
        message: `Links: ${internal} internal, ${external} external, ${nofollow} nofollow, ${empty} empty`,
      };
    },
  },
  // ─── Additional human-in-the-loop rules ─────────────────────────────────
  // Title quality (subjective)
  {
    id: "title-quality",
    category: "TDK",
    check: ($) => {
      const title = $("title").text().trim();
      if (!title) return null;
      // Detect common issues: placeholder text, template vars, garbage
      const suspicious = /\{\{|undefined|null|TODO|placeholder|test|Simple Empty|lorem/i;
      if (suspicious.test(title)) {
        return {
          status: "human",
          message: `Title may contain placeholder/garbage text`,
          detail: `Title: "${title}"`,
          question: "This title looks like it may contain template artifacts or placeholder text. Is it correct?",
          field: { type: "radio", options: ["Yes, it's correct", "No, needs fixing", "Not sure"] },
          value: title,
        };
      }
      return null; // skip, already covered by title-exists/length
    },
  },
  // Lang vs content mismatch
  {
    id: "lang-content-mismatch",
    category: "i18n",
    check: ($) => {
      const lang = $("html").attr("lang")?.toLowerCase() || "";
      const title = $("title").text().trim();
      const desc = $('meta[name="description"]').attr("content")?.trim() || "";
      const text = title + " " + desc;
      // Detect CJK characters
      const cjkCount = (text.match(/[\u4e00-\u9fff\u3040-\u309f\u30a0-\u30ff\uac00-\ud7af]/g) || []).length;
      const totalChars = text.replace(/\s/g, "").length;
      const cjkRatio = totalChars > 0 ? cjkCount / totalChars : 0;

      if (lang.startsWith("en") && cjkRatio > 0.3) {
        return {
          status: "human",
          message: `lang="${lang}" but content appears to be CJK (${Math.round(cjkRatio * 100)}% CJK characters)`,
          detail: `Title: "${title}"\nDescription: "${desc.slice(0, 80)}..."`,
          question: "The page lang is set to English but content is primarily in CJK. Is this a misconfiguration?",
          field: { type: "radio", options: ["Yes, lang should match content language", "No, this is intentional", "Not sure"] },
        };
      }
      return null;
    },
  },
  // OG image vs page mismatch (generic brand image on specific page)
  {
    id: "og-image-relevance",
    category: "OG",
    check: ($, url) => {
      const ogImage = $('meta[property="og:image"]').attr("content")?.trim();
      if (!ogImage) return null;
      // Check if URL suggests a specific content page but og:image looks generic
      const isSpecificPage = /\/(price|coin|token|trade|article|blog|news)\//i.test(url);
      const isGenericImage = /(logo|brand|og-|default|share|cover)/i.test(ogImage);
      if (isSpecificPage && isGenericImage) {
        return {
          status: "human",
          message: `OG image may be generic for a specific content page`,
          detail: `Page: ${url}\nog:image: ${ogImage}`,
          question: "This page appears to be specific content (e.g. price/article) but uses a generic brand image for og:image. Should it use a content-specific image?",
          field: { type: "radio", options: ["Yes, should use specific image", "No, generic is fine", "Not applicable"] },
        };
      }
      return null;
    },
  },
  // og:url mismatch
  {
    id: "og-url-mismatch",
    category: "OG",
    check: ($, url) => {
      const ogUrl = $('meta[property="og:url"]').attr("content")?.trim();
      if (!ogUrl) return null;
      try {
        const ogNorm = new URL(ogUrl).href.replace(/\/$/, "");
        const pageNorm = new URL(url).href.replace(/\/$/, "");
        if (ogNorm !== pageNorm) {
          return {
            status: "human",
            message: `og:url differs from page URL`,
            detail: `Page: ${pageNorm}\nog:url: ${ogNorm}`,
            question: "og:url doesn't match the current page URL. Is this intentional?",
            field: { type: "radio", options: ["Yes, intentional", "No, should match page URL", "Not sure"] },
          };
        }
      } catch {}
      return null;
    },
  },
  // Description quality — duplicate of title
  {
    id: "description-duplicate-title",
    category: "TDK",
    check: ($) => {
      const title = $("title").text().trim().toLowerCase();
      const desc = $('meta[name="description"]').attr("content")?.trim().toLowerCase();
      if (!title || !desc) return null;
      // Check if description is just the title repeated
      if (desc === title || desc.startsWith(title) || title.startsWith(desc)) {
        return {
          status: "human",
          message: `Description appears to duplicate the title`,
          detail: `Title: "${$("title").text().trim()}"\nDescription: "${$('meta[name="description"]').attr("content")?.trim()}"`,
          question: "The meta description is very similar to the title. Should it be more descriptive?",
          field: { type: "radio", options: ["Yes, description should be unique", "No, this is fine", "Not sure"] },
        };
      }
      return null;
    },
  },
  // Hreflang uses different domains
  {
    id: "hreflang-domains",
    category: "i18n",
    check: ($) => {
      const hreflangs = $('link[rel="alternate"][hreflang]');
      if (hreflangs.length < 2) return null;
      const domains = new Set();
      hreflangs.each((_, el) => {
        try {
          domains.add(new URL($(el).attr("href")).hostname);
        } catch {}
      });
      if (domains.size > 1) {
        return {
          status: "human",
          message: `Hreflang tags point to ${domains.size} different domains`,
          detail: [...domains].join("\n"),
          question: "Hreflang alternates use multiple domains. Is this intentional (e.g. regional domains)?",
          field: { type: "radio", options: ["Yes, intentional (regional domains)", "No, should be same domain", "Not sure"] },
        };
      }
      return null;
    },
  },
  // Empty links ratio
  {
    id: "empty-links",
    category: "Links",
    check: ($) => {
      const links = $("a[href]");
      const total = links.length;
      let empty = 0;
      links.each((_, el) => {
        const href = $(el).attr("href")?.trim();
        if (!href || href === "#" || href === "javascript:void(0)" || href === "javascript:;") empty++;
      });
      if (empty > 5 && empty / total > 0.1) {
        return {
          status: "human",
          message: `${empty}/${total} links are empty/placeholder (${Math.round(empty/total*100)}%)`,
          detail: `Empty href includes: #, javascript:void(0), etc.`,
          question: "High ratio of empty links detected. Are these intentional (e.g. JS-driven navigation) or should they have real hrefs?",
          field: { type: "radio", options: ["Intentional (JS handles navigation)", "Should have real hrefs", "Mix of both", "Not sure"] },
        };
      }
      return null;
    },
  },
];

// ─── Fetch page ─────────────────────────────────────────────────────────────

function fetchPage(url) {
  return new Promise((resolve, reject) => {
    const mod = url.startsWith("https") ? https : http;
    const req = mod.get(url, {
      rejectUnauthorized: false,
      headers: {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9,zh-TW;q=0.8",
        "Accept-Encoding": "identity",
        "Connection": "keep-alive",
      },
      timeout: 15000,
    }, (res) => {
      // Follow redirects
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        const redirectUrl = new URL(res.headers.location, url).href;
        process.stderr.write(`Redirect ${res.statusCode} → ${redirectUrl}\n`);
        fetchPage(redirectUrl).then(resolve).catch(reject);
        return;
      }
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => resolve({ html: data, statusCode: res.statusCode, headers: res.headers, finalUrl: url }));
    });
    req.on("error", reject);
    req.on("timeout", () => { req.destroy(); reject(new Error("Request timeout")); });
  });
}

// ─── Run audit ──────────────────────────────────────────────────────────────

function runAudit(html, url) {
  const $ = cheerio.load(html);
  const results = [];
  const humanQuestions = [];

  for (const rule of SEO_CHECKS) {
    const result = rule.check($, url);
    if (!result) continue;

    const entry = { id: rule.id, category: rule.category, ...result };
    results.push(entry);

    if (result.status === "human") {
      humanQuestions.push(entry);
    }
  }

  return { results, humanQuestions };
}

// ─── Browser UI for human-in-the-loop ───────────────────────────────────────

function generateAuditHTML(auditUrl, results, humanQuestions) {
  const categories = {};
  for (const r of results) {
    if (!categories[r.category]) categories[r.category] = [];
    categories[r.category].push(r);
  }

  const statusIcon = { pass: "check_circle", fail: "cancel", warn: "warning", info: "info", human: "help" };
  const statusColor = { pass: "#4caf50", fail: "#f44336", warn: "#ff9800", info: "#64b5f6", human: "#d4a574" };

  const resultRows = Object.entries(categories)
    .map(([cat, items]) => {
      const rows = items
        .map((r) => {
          const icon = statusIcon[r.status] || "help";
          const color = statusColor[r.status] || "#888";
          const detail = r.detail ? `<div class="detail">${escapeHTML(r.detail)}</div>` : "";
          return `<div class="row ${r.status}">
            <span class="icon" style="color:${color}">${icon === "check_circle" ? "\u2714" : icon === "cancel" ? "\u2718" : icon === "warning" ? "\u26A0" : icon === "info" ? "\u2139" : "\u2753"}</span>
            <div class="row-content">
              <span class="rid">${escapeHTML(r.id)}</span>
              <span class="msg">${escapeHTML(r.message)}</span>
              ${detail}
            </div>
          </div>`;
        })
        .join("");
      return `<div class="category"><h3>${escapeHTML(cat)}</h3>${rows}</div>`;
    })
    .join("");

  // Human questions form
  const questionsHTML = humanQuestions.length > 0
    ? humanQuestions
        .map((q, i) => {
          const field = q.field || { type: "text" };
          let inputHTML = "";
          if (field.type === "radio") {
            inputHTML = (field.options || [])
              .map((o) => `<label class="check-label"><input type="radio" name="q_${q.id}" value="${escapeHTML(o)}" required> ${escapeHTML(o)}</label>`)
              .join("");
            inputHTML = `<div class="check-group">${inputHTML}</div>`;
          } else {
            inputHTML = `<textarea name="q_${q.id}" rows="2" placeholder="Your answer..."></textarea>`;
          }
          return `
            <div class="question-card">
              <div class="q-badge">${escapeHTML(q.category)}</div>
              <p class="q-title">${escapeHTML(q.message)}</p>
              ${q.detail ? `<pre class="q-detail">${escapeHTML(q.detail)}</pre>` : ""}
              <p class="q-ask">${escapeHTML(q.question)}</p>
              ${inputHTML}
            </div>`;
        })
        .join("")
    : '<p class="no-questions">No decisions needed — all checks are clear.</p>';

  const needsForm = humanQuestions.length > 0;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SEO Audit — ${escapeHTML(auditUrl)}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace;
    background: #0a0a0a; color: #ccc;
    padding: 2rem; line-height: 1.6;
  }
  .header {
    max-width: 800px; margin: 0 auto 2rem;
    border-bottom: 1px solid #333; padding-bottom: 1rem;
  }
  .header h1 { color: #fff; font-size: 1.3rem; }
  .header .url { color: #d4a574; font-size: 0.9rem; word-break: break-all; }
  .stats { display: flex; gap: 1rem; margin-top: 0.8rem; flex-wrap: wrap; }
  .stat { background: #1a1a1a; padding: 0.4rem 0.8rem; border-radius: 6px; font-size: 0.85rem; }
  .stat.pass { border-left: 3px solid #4caf50; }
  .stat.fail { border-left: 3px solid #f44336; }
  .stat.warn { border-left: 3px solid #ff9800; }
  .stat.human { border-left: 3px solid #d4a574; }

  .content { max-width: 800px; margin: 0 auto; }
  .section-title { color: #fff; font-size: 1.1rem; margin: 1.5rem 0 0.8rem; }
  .category { margin-bottom: 1.5rem; }
  .category h3 { color: #888; font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.1em; margin-bottom: 0.5rem; }
  .row { display: flex; gap: 0.6rem; padding: 0.5rem 0.8rem; background: #141414; margin-bottom: 2px; border-radius: 4px; align-items: flex-start; }
  .row.fail { background: #1a1010; }
  .row.human { background: #1a1610; border: 1px solid #d4a57433; }
  .icon { font-size: 1rem; flex-shrink: 0; margin-top: 2px; }
  .row-content { flex: 1; min-width: 0; }
  .rid { color: #666; font-size: 0.75rem; display: block; }
  .msg { font-size: 0.9rem; }
  .detail { color: #888; font-size: 0.8rem; white-space: pre-wrap; margin-top: 0.3rem; background: #111; padding: 0.4rem; border-radius: 3px; }

  .human-section { background: #1a1610; border: 1px solid #d4a57444; border-radius: 10px; padding: 1.5rem; margin-top: 2rem; }
  .human-section h2 { color: #d4a574; font-size: 1rem; margin-bottom: 1rem; }
  .question-card { background: #111; border-radius: 8px; padding: 1rem; margin-bottom: 1rem; }
  .q-badge { display: inline-block; background: #333; color: #aaa; font-size: 0.7rem; padding: 0.1rem 0.5rem; border-radius: 3px; margin-bottom: 0.4rem; }
  .q-title { color: #fff; font-size: 0.95rem; margin-bottom: 0.3rem; }
  .q-detail { color: #888; font-size: 0.8rem; background: #0a0a0a; padding: 0.5rem; border-radius: 4px; margin-bottom: 0.5rem; overflow-x: auto; }
  .q-ask { color: #d4a574; font-size: 0.9rem; margin-bottom: 0.5rem; font-weight: 500; }
  .check-group { display: flex; flex-direction: column; gap: 0.4rem; }
  .check-label { display: flex; align-items: center; gap: 0.5rem; cursor: pointer; font-size: 0.9rem; color: #ccc; }
  textarea { width: 100%; padding: 0.5rem; background: #0a0a0a; border: 1px solid #444; border-radius: 4px; color: #ccc; font-size: 0.9rem; font-family: inherit; }
  textarea:focus { outline: none; border-color: #d4a574; }
  .no-questions { color: #4caf50; font-size: 0.9rem; }

  button {
    display: block; width: 100%; padding: 0.75rem;
    background: #d4a574; color: #000; border: none; border-radius: 6px;
    font-size: 1rem; font-weight: 600; cursor: pointer; margin-top: 1rem;
  }
  button:hover { background: #e0b584; }
  button.secondary { background: #333; color: #ccc; }
  button.secondary:hover { background: #444; }

  .done { text-align: center; padding: 3rem 1rem; max-width: 800px; margin: 0 auto; }
  .done h2 { color: #d4a574; }
  .done p { color: #888; }
</style>
</head>
<body>
<div class="header">
  <h1>SEO Audit Report</h1>
  <div class="url">${escapeHTML(auditUrl)}</div>
  <div class="stats">
    <div class="stat pass">\u2714 ${results.filter((r) => r.status === "pass").length} pass</div>
    <div class="stat fail">\u2718 ${results.filter((r) => r.status === "fail").length} fail</div>
    <div class="stat warn">\u26A0 ${results.filter((r) => r.status === "warn").length} warn</div>
    <div class="stat human">\u2753 ${humanQuestions.length} need input</div>
  </div>
</div>

<div class="content" id="main-view">
  ${needsForm ? `
  <div class="human-section" style="margin-top:0; margin-bottom:2rem;">
    <h2>\u2753 Human Input Needed (${humanQuestions.length} question${humanQuestions.length > 1 ? 's' : ''})</h2>
    <p style="color:#888; font-size:0.85rem; margin-bottom:1rem;">Please answer the questions below, then scroll down to review the full audit and submit.</p>
    <form id="form">
      ${questionsHTML}
      <button type="submit">Submit Answers & Complete Audit</button>
    </form>
  </div>
  ` : `
  <div class="human-section" style="margin-top:0; margin-bottom:2rem; border-color:#4caf5044; background:#101a10;">
    <h2 style="color:#4caf50;">\u2714 No Human Input Needed</h2>
    <p style="color:#888; font-size:0.85rem;">All checks are clear. Review the results below and confirm.</p>
    <form id="form">
      <button type="submit" class="secondary">Confirm & Complete Audit</button>
    </form>
  </div>
  `}

  <h2 class="section-title">Full Audit Results</h2>
  ${resultRows}
</div>

<div class="done" id="done-view" style="display:none">
  <h2>Audit Complete</h2>
  <p>Your responses have been sent back to Claude.<br>You can close this tab.</p>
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
    document.getElementById('main-view').style.display = 'none';
    document.getElementById('done-view').style.display = 'block';
  });
</script>
</body>
</html>`;
}

function escapeHTML(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ─── Main ───────────────────────────────────────────────────────────────────

async function auditOne(targetUrl) {
  const url = targetUrl.startsWith("http") ? targetUrl : `https://${targetUrl}`;
  process.stderr.write(`\nFetching ${url}...\n`);

  const { html, statusCode } = await fetchPage(url);
  process.stderr.write(`Status: ${statusCode} (${html.length} bytes)\n`);

  const { results, humanQuestions } = runAudit(html, url);

  const passCount = results.filter((r) => r.status === "pass").length;
  const failCount = results.filter((r) => r.status === "fail").length;
  const warnCount = results.filter((r) => r.status === "warn").length;
  process.stderr.write(`Audit: ${passCount} pass, ${failCount} fail, ${warnCount} warn, ${humanQuestions.length} need human input\n`);

  if (humanQuestions.length === 0) {
    return { url, results, humanAnswers: {} };
  }

  process.stderr.write(`Opening browser for ${humanQuestions.length} question(s)...\n`);

  // Build extension-compatible config from human questions
  const extensionConfig = {
    title: `SEO Audit: ${new URL(url).hostname}`,
    description: `${humanQuestions.length} issue(s) need your judgment.`,
    submitLabel: "Submit Answers",
    fields: humanQuestions.map((q) => ({
      name: `q_${q.id}`,
      label: q.question || q.message,
      type: "radio",
      context: q.message,
      detail: q.detail || null,
      value: q.value || null,
      category: q.category,
      options: (q.field && q.field.options ? q.field.options : null) || [
        { value: "ok", label: "It's fine / intentional" },
        { value: "fix", label: "Needs fixing" },
        { value: "skip", label: "Not sure / skip" },
      ],
    })),
  };

  let extensionDetected = false;

  const humanAnswers = await new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url, "http://localhost");

      if (req.method === "GET" && reqUrl.pathname === "/") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(generateAuditHTML(url, results, humanQuestions));
        return;
      }

      // Extension config endpoint — also signals extension is alive
      if (req.method === "GET" && reqUrl.pathname === "/extension-config") {
        extensionDetected = true;
        res.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" });
        res.end(JSON.stringify(extensionConfig));
        return;
      }

      // CORS preflight
      if (req.method === "OPTIONS") {
        res.writeHead(204, {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
        });
        res.end();
        return;
      }

      if (req.method === "POST" && reqUrl.pathname === "/submit") {
        let body = "";
        req.on("data", (chunk) => (body += chunk));
        req.on("end", () => {
          res.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" });
          res.end(JSON.stringify({ ok: true }));
          const answers = JSON.parse(body);
          clearTimeout(timer);
          setTimeout(() => {
            server.close();
            resolve(answers);
          }, 300);
        });
        return;
      }

      res.writeHead(404);
      res.end("Not found");
    });

    server.listen(0, "127.0.0.1", async () => {
      const port = server.address().port;
      const localUrl = `http://127.0.0.1:${port}`;
      process.stderr.write(`Audit UI: ${localUrl}\n`);
      const open = (await import("open")).default;

      // Open target page with extension hash trigger
      const sep = url.includes("#") ? "&" : "#";
      process.stderr.write(`Opening ${url} — detecting extension...\n`);
      await open(`${url}${sep}__claude=${port}`);

      // Wait up to 5s for extension to call /extension-config
      await new Promise((r) => setTimeout(r, 5000));

      if (!extensionDetected) {
        // No extension — fall back to full-page form
        process.stderr.write(`Extension not detected — opening full-page form\n`);
        await open(localUrl);
      } else {
        process.stderr.write(`Extension detected — using side panel\n`);
      }
    });

    const timer = setTimeout(() => {
      server.close();
      process.stderr.write("Timeout waiting for human input\n");
      resolve({ _timeout: true });
    }, TIMEOUT_MS);
  });

  return { url, results, humanAnswers };
}

async function main() {
  const { urls, format, outputFile } = parseCliArgs();

  if (urls.length === 0) {
    process.stderr.write("Usage: node seo-audit.js [--csv] [--output file] <url1> [url2] [url3...]\n");
    process.stderr.write("\nExamples:\n");
    process.stderr.write("  node seo-audit.js https://example.com\n");
    process.stderr.write("  node seo-audit.js --csv https://a.com https://b.com https://c.com\n");
    process.stderr.write("  node seo-audit.js --csv -o report.csv https://a.com https://b.com\n");
    process.exit(1);
  }

  const allAudits = [];
  for (const targetUrl of urls) {
    const audit = await auditOne(targetUrl);
    allAudits.push(audit);
  }

  // Format output
  let output;
  if (format === "csv") {
    output = resultsToCSV(allAudits);
  } else {
    output = JSON.stringify(urls.length === 1 ? allAudits[0] : allAudits, null, 2) + "\n";
  }

  // Write output
  if (outputFile) {
    const fs = require("fs");
    fs.writeFileSync(outputFile, output, "utf8");
    process.stderr.write(`\nReport written to ${outputFile}\n`);
  } else {
    process.stdout.write(output);
  }
}

main().catch((err) => {
  process.stderr.write(`Error: ${err.message}\n`);
  process.exit(1);
});
