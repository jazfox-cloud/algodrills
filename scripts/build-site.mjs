#!/usr/bin/env node

import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const contentDir = path.join(root, "boilerplate/content/gold");
const publicDir = path.join(root, "public");
const distDir = path.join(root, "dist");
const workshopPath = "/workshop-certificate-generator/";
const workshopThemes = [
  { key: "standard", path: workshopPath, label: "Standard certificates", title: "Free Bulk Certificate Generator for Coding Workshops", intro: "Issue coding workshop completion certificates year-round, with a class ZIP and individual corrections.", caption: "Grouped Excel example with a navy sidebar and five skills", alt: "Standard completion certificate with a navy sidebar and five listed skills." },
  { key: "christmas", path: workshopPath + "christmas/", label: "Christmas certificates", title: "Free Christmas Coding Workshop Certificate Generator", intro: "Issue certificates for a Christmas coding class with a preselected sample roster and a pine-green certificate.", caption: "Christmas sample with pine-green and gold trim", alt: "Christmas completion certificate with a pine-green border, gold trim, and snowflakes." },
];
const site = {
  title: "Algorithm Notes",
  description: "Independent algorithm interview notes combining verified archive recovery with original learning guides.",
  seoDescription: "Explore archive-backed algorithm interview problems and original guides covering reusable patterns, implementations, complexity, and edge cases.",
  baseUrl: normalizeBaseUrl(process.env.SITE_URL || "https://algodrills.com"),
  analyticsMeasurementId: "G-2YQHQBV332",
  canonicalHost: "algodrills.com",
};
site.socialImageUrl = `${site.baseUrl}/images/algodrills-social.png`;

await main().catch((error) => {
  console.error(error?.stack || error?.message || String(error));
  process.exit(1);
});

async function main() {
  await rm(distDir, { recursive: true, force: true });
  await mkdir(distDir, { recursive: true });
  await cp(publicDir, distDir, { recursive: true });

  const articles = await loadArticles();
  articles.sort((a, b) => a.title.localeCompare(b.title));

  await writeFile(path.join(distDir, "index.html"), renderIndex(articles));
  await writeFile(path.join(distDir, "404.html"), renderNotFound());
  await writeFile(path.join(distDir, "robots.txt"), renderRobots());
  await writeFile(path.join(distDir, "sitemap.xml"), renderSitemap(articles));
  await buildWorkshopPages();

  for (const page of policyPages()) {
    const dir = path.join(distDir, page.slug);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "index.html"), renderPolicyPage(page));
  }

  for (const article of articles) {
    const dir = path.join(distDir, article.slug);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "index.html"), renderArticle(article, articles));
  }

  console.log(`Built ${articles.length} articles into ${distDir}`);
}

async function buildWorkshopPages() {
  const template = await readFile(path.join(root, "templates/workshop-certificate.html"), "utf8");
  for (const theme of workshopThemes) {
    const other = workshopThemes.find(({ key }) => key !== theme.key);
    for (const studio of [false, true]) {
      const studioUrl = theme.path + "studio/";
      const dir = path.join(distDir, (studio ? studioUrl : theme.path).slice(1));
      const title = studio ? theme.label + " studio" : theme.title;
      const description = theme.key === "christmas"
        ? "Create free Christmas coding workshop certificates from an Excel or CSV roster. Download a ZIP of individual PDFs and an issuance manifest."
        : "Create free coding workshop completion certificates from an Excel or CSV roster. Download a ZIP of individual PDFs and an issuance manifest.";
      const canonical = escapeHtml(site.baseUrl + theme.path);
      const values = {
        title,
        description: escapeHtml(description),
        metadata: studio ? '<meta name="robots" content="noindex, follow">' : `<link rel="canonical" href="${canonical}">
  <meta property="og:url" content="${canonical}">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:type" content="website">
  <meta property="og:image" content="${escapeHtml(site.socialImageUrl)}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:type" content="image/png">
  <meta property="og:image:alt" content="Algorithm Notes by AlgoDrills">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(title)}">
  <meta name="twitter:description" content="${escapeHtml(description)}">
  <meta name="twitter:image" content="${escapeHtml(site.socialImageUrl)}">
  <meta name="twitter:image:alt" content="Algorithm Notes by AlgoDrills">`,
        entry_script: studio ? `<script type="module" src="${workshopPath}app.js"></script>` : `<script src="${workshopPath}intro.js" defer></script>`,
        other_url: other.path,
        other_label: other.label,
        image: workshopPath + theme.key + "-certificate.png",
        image_alt: theme.alt,
        intro: theme.intro,
        caption: theme.caption,
        standard: theme.key === "standard" ? "selected" : "",
        christmas: theme.key === "christmas" ? "selected" : "",
        studio_url: studioUrl,
      };
      const omitted = studio ? "intro" : "studio";
      const html = template.replace(new RegExp(`<!-- ${omitted} start -->[\\s\\S]*?<!-- ${omitted} end -->`), "")
        .replace(/\{\{(\w+)\}\}/g, (match, key) => values[key] ?? match);
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, "index.html"), html);
    }
  }
}

async function loadArticles() {
  const files = await readdir(contentDir);
  const markdownFiles = files.filter((file) => file.endsWith(".md"));
  const articles = [];

  for (const file of markdownFiles) {
    const raw = await readFile(path.join(contentDir, file), "utf8");
    const parsed = parseMarkdownFile(raw);
    const slug = file.replace(/\.md$/, "");
    articles.push({
      ...parsed.frontmatter,
      slug,
      body: markdownToHtml(parsed.body),
    });
  }

  return articles;
}

function parseMarkdownFile(raw) {
  if (!raw.startsWith("---\n")) throw new Error("Markdown file is missing frontmatter");
  const end = raw.indexOf("\n---", 4);
  if (end === -1) throw new Error("Markdown file has unterminated frontmatter");

  const block = raw.slice(4, end);
  const frontmatter = {};
  for (const line of block.split(/\r?\n/)) {
    const match = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!match) continue;
    frontmatter[match[1]] = stripQuotes(match[2].trim());
  }

  return { frontmatter, body: raw.slice(end + 5).trim() };
}

function stripQuotes(value) {
  return value.replace(/^["']|["']$/g, "");
}

function markdownToHtml(markdown) {
  const lines = markdown.split(/\r?\n/);
  const html = [];
  let paragraph = [];
  let list = [];
  let inCode = false;
  let codeLines = [];

  const flushParagraph = () => {
    if (!paragraph.length) return;
    html.push(`<p>${inline(paragraph.join(" "))}</p>`);
    paragraph = [];
  };

  const flushList = () => {
    if (!list.length) return;
    html.push(`<ul>${list.map((item) => `<li>${inline(item)}</li>`).join("")}</ul>`);
    list = [];
  };

  for (const line of lines) {
    if (line.startsWith("```")) {
      if (inCode) {
        html.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
        codeLines = [];
        inCode = false;
      } else {
        flushParagraph();
        flushList();
        inCode = true;
      }
      continue;
    }

    if (inCode) {
      codeLines.push(line);
      continue;
    }

    if (!line.trim()) {
      flushParagraph();
      flushList();
      continue;
    }

    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      flushParagraph();
      flushList();
      const level = heading[1].length;
      html.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      continue;
    }

    const bullet = line.match(/^\s*[-*]\s+(.+)$/);
    if (bullet) {
      flushParagraph();
      list.push(bullet[1]);
      continue;
    }

    paragraph.push(line.trim());
  }

  flushParagraph();
  flushList();
  return html.join("\n");
}

function inline(value) {
  return escapeHtml(value)
    .replace(/\[([^\]]+)\]\((\/[A-Za-z0-9\-_/]*\/?)\)/g, '<a href="$2">$1</a>')
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderIndex(articles) {
  const cards = articles
    .map(
      (article) => `
        <article class="card">
          <a href="/${article.slug}/" data-analytics-content="article_card" data-analytics-slug="${escapeHtml(article.slug)}" data-analytics-placement="home_grid">${escapeHtml(article.title)}</a>
          <p>${escapeHtml(article.topic)} · ${article.content_type === "original-guide" ? "Original guide" : `${escapeHtml(article.evidence_tier)} archive recovery`}</p>
        </article>`,
    )
    .join("\n");

  return layout({
    title: site.title,
    description: site.seoDescription,
    canonicalPath: "/",
    body: `
      <section class="hero">
        <p class="eyebrow">Algorithm interview study guides</p>
        <h1>Practice algorithm interview patterns</h1>
        <p>Work through archive-backed problems and original guides, from search spaces to numeric reasoning.</p>
        <a class="roadmap-link" href="/algorithm-interview-pattern-roadmap/#four-session-order">Follow the four-session roadmap <span aria-hidden="true">→</span></a>
      </section>
      <section class="home-workshops" aria-labelledby="workshop-heading">
        <h2 id="workshop-heading">Free workshop certificates</h2>
        <p>Turn an Excel or CSV roster into print-ready certificates. Pick a style to see a sample.</p>
        <div class="workshop-grid">
          ${workshopThemes.map((theme) => `<a class="workshop-card" href="${theme.path}">
            <img src="${workshopPath}${theme.key}-certificate.png" width="927" height="655" alt="${theme.alt}">
            <span>${theme.label}<span aria-hidden="true">→</span></span>
          </a>`).join("")}
        </div>
      </section>
      <section aria-labelledby="notes-heading"><h2 id="notes-heading">Algorithm notes</h2><div class="grid">${cards}</div></section>
      <section class="notice">
        <h2>Source policy</h2>
        <p>Recovered articles identify their verified Wayback evidence and are independently rewritten. Original guides are labeled separately and do not claim a historical source.</p>
      </section>`,
  });
}

function renderArticle(article, articles) {
  const related = articles
    .filter((item) => item.slug !== article.slug)
    .map((item) => `<li><a href="/${item.slug}/" data-analytics-content="related_note" data-analytics-slug="${escapeHtml(item.slug)}" data-analytics-placement="related_notes">${escapeHtml(item.title)}</a></li>`)
    .join("");

  return layout({
    title: article.seo_title || article.title,
    description: article.description || `${article.topic} note rebuilt in public recovery mode.`,
    canonicalPath: `/${article.slug}/`,
    pageType: "article",
    body: `
      <article class="article">
        ${article.slug === "algorithm-interview-pattern-roadmap"
          ? article.body.replace("<h2>A Practical Four-Session Order</h2>", '<h2 id="four-session-order">A Practical Four-Session Order</h2>')
            .replace("<h2>What to Write Down After Each Drill</h2>", `<p>Teaching these sessions? Issue <a href="${workshopPath}">standard workshop certificates</a> or <a href="${workshopPath}christmas/">Christmas workshop certificates</a>.</p><h2>What to Write Down After Each Drill</h2>`)
          : article.body}
        ${renderSourceNote(article)}
      </article>
      <nav class="related">
        <h2>More Notes</h2>
        <ul>${related}</ul>
      </nav>`,
  });
}

function renderSourceNote(article) {
  if (article.content_type === "original-guide") {
    return `<aside class="source"><h2>Editorial Note</h2><p>This is an original Algorithm Notes guide. It expands on related archive-backed problems without claiming a historical source.</p></aside>`;
  }

  return `<aside class="source">
    <h2>Archive Evidence</h2>
    <p><strong>Evidence tier:</strong> ${escapeHtml(article.evidence_tier)}</p>
    <p><strong>Historical source path:</strong> <code>${escapeHtml(article.source_path)}</code></p>
    <p><strong>Wayback snapshot:</strong> <a href="${escapeHtml(article.wayback_snapshot)}" rel="nofollow noopener">${escapeHtml(article.wayback_snapshot)}</a></p>
  </aside>`;
}

function policyPages() {
  return [
    {
      slug: "about",
      title: "About Algorithm Notes",
      description: "Learn how Algorithm Notes uses verified archive evidence and original editorial work to publish independent algorithm interview study guides.",
      body: `<h1>About Algorithm Notes</h1><p>Algorithm Notes is an independent educational reference combining recovered algorithm-interview topics with original guides about reusable problem-solving patterns.</p><p>AlgoDrills is actively maintained. <a href="https://github.com/jazfox-cloud/algodrills">View the project on GitHub</a>.</p><h2>Editorial approach</h2><p>Recovered articles identify their evidence tier, historical source path, and Wayback snapshot. The archive proves that a topic existed; the published explanation, examples, and structure are independently rewritten and manually reviewed.</p><p>Original guides are labeled separately, connect related problems, and do not claim a historical source.</p><h2>Independent status</h2><p>This site does not claim ownership of the historical domain or affiliation with the companies, interview platforms, or archives mentioned in source notes.</p>`
    },
    {
      slug: "contact",
      title: "Contact Algorithm Notes",
      description: "Contact Algorithm Notes to report a technical correction, ask about archive evidence, or raise a privacy or accessibility concern.",
      body: `<h1>Contact Algorithm Notes</h1><p>Email <a href="mailto:hello@algodrills.com">hello@algodrills.com</a> for technical corrections, archive-source questions, privacy requests, or accessibility reports.</p><p>For a correction, include the page URL, the exact statement or code example to review, and a reliable technical reference. We do not provide personalized interview, hiring, or academic-assessment services.</p>`
    },
    {
      slug: "privacy",
      title: "Privacy Policy",
      description: "Read how Algorithm Notes and its hosting, analytics, security, and advertising providers may process visitor and device information.",
      body: `<h1>Privacy Policy</h1><p>Algorithm Notes does not require accounts or payments to read educational content. Hosting, analytics, and security providers may process IP addresses, browser or device information, requested pages, timestamps, and referral data to operate and protect the site.</p><h2>Analytics choices</h2><p>On algodrills.com, Google Analytics 4 is used only after analytics consent to understand aggregate page visits, content-card clicks, related-note clicks, and site performance. The site does not send user answers, numbers, code, run output, free-form text, email addresses, or names to Google Analytics.</p><p>You can accept, reject, or withdraw analytics consent from the cookie notice or the Cookie Settings link in the footer. Accepting analytics grants analytics storage only; advertising storage, ad user data, and ad personalization stay denied unless a separate advertising consent system is configured.</p><h2>Advertising cookies</h2><p>Algorithm Notes does not currently load Google AdSense or a Google-certified advertising CMP. If advertising is added later, the privacy notice and consent controls should be updated before ad tags are enabled.</p><h2>Contact</h2><p>Privacy questions can be sent to <a href="mailto:hello@algodrills.com">hello@algodrills.com</a>.</p><p>Last updated July 28, 2026.</p>`
    },
    {
      slug: "terms",
      title: "Terms of Use",
      description: "Review the terms for using Algorithm Notes educational explanations, code examples, archive evidence, and independently written material.",
      body: `<h1>Terms of Use</h1><p>Last updated July 11, 2026.</p><h2>Educational use</h2><p>Algorithm Notes provides independent educational explanations and code examples. Content is not a guarantee of interview, hiring, academic, or production-software outcomes.</p><h2>Archive evidence</h2><p>Historical paths and Wayback links document topic provenance. They do not imply endorsement, ownership of a former domain, or permission to misrepresent archived material.</p><h2>Acceptable use</h2><p>Do not interfere with the site, use it to facilitate cheating or deception, or republish substantial portions of its editorial work as your own.</p><h2>Contact</h2><p>Questions can be sent to <a href="mailto:hello@algodrills.com">hello@algodrills.com</a>.</p>`
    }
  ];
}

function renderPolicyPage(page) {
  return layout({ title: `${page.title} · ${site.title}`, description: page.description, canonicalPath: `/${page.slug}/`, body: `<article class="article">${page.body}</article>` });
}

function renderNotFound() {
  return layout({
    title: "Page Not Found · Algorithm Notes",
    description: "The requested Algorithm Notes page could not be found. Return to the homepage to browse the available algorithm interview guides.",
    canonicalPath: null,
    robots: "noindex, follow",
    body: `<article class="article"><h1>Page not found</h1><p>The requested page does not exist.</p><p><a href="/">Return to Algorithm Notes</a>.</p></article>`,
  });
}

function layout({ title, description, canonicalPath, body, pageType = "website", robots = "" }) {
  const canonicalUrl = canonicalPath === null ? "" : `${site.baseUrl}${canonicalPath}`;
  const canonicalTags = canonicalUrl
    ? `  <link rel="canonical" href="${escapeHtml(canonicalUrl)}">
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}">`
    : "";
  const robotsTag = robots ? `  <meta name="robots" content="${escapeHtml(robots)}">\n` : "";
  const socialImageAlt = "AlgoDrills — Algorithm Practice, Explained Clearly";
  const socialImageTags = canonicalUrl
    ? `  <meta property="og:image" content="${escapeHtml(site.socialImageUrl)}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:type" content="image/png">
  <meta property="og:image:alt" content="${escapeHtml(socialImageAlt)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:image" content="${escapeHtml(site.socialImageUrl)}">
  <meta name="twitter:image:alt" content="${escapeHtml(socialImageAlt)}">`
    : `  <meta name="twitter:card" content="summary">`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="shortcut icon" href="/favicon.ico?v=3" type="image/x-icon">
  <link rel="icon" type="image/png" sizes="32x32" href="/brand/favicon-32.png?v=3">
  <link rel="icon" type="image/png" sizes="16x16" href="/brand/favicon-16.png?v=3">
  <link rel="apple-touch-icon" sizes="32x32" href="/brand/favicon-32.png?v=3">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
${robotsTag}${canonicalTags}
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:type" content="${escapeHtml(pageType)}">
${socialImageTags}
  <meta name="twitter:title" content="${escapeHtml(title)}">
  <meta name="twitter:description" content="${escapeHtml(description)}">
  <script>
    window.dataLayer = window.dataLayer || [];
    function gtag(){dataLayer.push(arguments);}
    window.gtag = gtag;
    gtag('consent', 'default', {
      analytics_storage: 'denied',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      wait_for_update: 500
    });
  </script>${canonicalPath === "/" ? '\n  <link rel="stylesheet" href="/workshop-certificate-generator/home.css">' : ""}
  <style>
    :root {
      color-scheme: light;
      --text: #172033;
      --muted: #5f6b7a;
      --line: #d9e0ea;
      --soft: #f6f8fb;
      --accent: #2457c5;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    * { box-sizing: border-box; }
    body { margin: 0; color: var(--text); background: #fff; line-height: 1.65; }
    a { color: var(--accent); text-decoration-thickness: 1px; text-underline-offset: 3px; overflow-wrap: anywhere; }
    .shell { max-width: 960px; margin: 0 auto; padding: 28px 20px 56px; }
    header { display: flex; justify-content: space-between; gap: 20px; align-items: center; border-bottom: 1px solid var(--line); padding-bottom: 16px; margin-bottom: 48px; }
    header a { color: var(--text); text-decoration: none; font-weight: 700; }
    header span { color: var(--muted); font-size: 14px; }
    .hero { max-width: 760px; margin-bottom: 28px; }
    .eyebrow { color: var(--accent); font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: .08em; margin: 0 0 10px; }
    h1 { font-size: clamp(34px, 7vw, 56px); line-height: 1.05; margin: 0 0 18px; letter-spacing: 0; }
    h2 { font-size: 24px; margin-top: 38px; }
    h3 { font-size: 19px; margin-top: 28px; }
    p { margin: 0 0 16px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 14px; margin: 34px 0; }
    .card { border: 1px solid var(--line); border-radius: 8px; padding: 18px; background: #fff; }
    .card a { display: block; font-size: 18px; font-weight: 700; margin-bottom: 8px; }
    .card p, .notice p, header span { color: var(--muted); }
    .notice, .source, .related { border-top: 1px solid var(--line); margin-top: 38px; padding-top: 22px; }
    .article { max-width: 760px; }
    .article h1 { font-size: clamp(30px, 6vw, 46px); }
    code { background: var(--soft); border: 1px solid var(--line); border-radius: 5px; padding: 1px 5px; font-size: .92em; overflow-wrap: anywhere; }
    pre { overflow: auto; background: var(--soft); border: 1px solid var(--line); border-radius: 8px; padding: 14px; }
    pre code { border: 0; padding: 0; background: transparent; overflow-wrap: normal; }
    ul { padding-left: 22px; }
    footer { margin-top: 54px; color: var(--muted); font-size: 14px; border-top: 1px solid var(--line); padding-top: 18px; }
    footer button { appearance: none; border: 0; background: transparent; color: var(--accent); cursor: pointer; font: inherit; padding: 0; text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 3px; }
    .consent-banner { position: fixed; inset: auto 16px 16px; z-index: 20; display: none; max-width: 720px; margin: 0 auto; padding: 16px; border: 1px solid var(--line); border-radius: 8px; background: #fff; box-shadow: 0 14px 40px rgba(23, 32, 51, .18); }
    .consent-banner.is-visible { display: block; }
    .consent-banner p { margin: 0 0 12px; color: var(--muted); }
    .consent-actions { display: flex; flex-wrap: wrap; gap: 10px; }
    .consent-actions button { border: 1px solid var(--line); border-radius: 8px; background: #fff; color: var(--text); cursor: pointer; font: inherit; font-weight: 700; min-height: 42px; padding: 8px 14px; }
    .consent-actions button:first-child { border-color: var(--accent); background: var(--accent); color: #fff; }
    .consent-actions button:focus-visible, footer button:focus-visible { outline: 3px solid rgba(36, 87, 197, .35); outline-offset: 2px; }
    @media (max-width: 520px) {
      .consent-banner { inset: auto 10px 10px; }
      .consent-actions { display: grid; grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <div class="shell">
    <header>
      <a href="/">Algorithm Notes</a>
      <span>Archive-backed notes · Original guides</span>
    </header>
    <main>${body}</main>
    <footer>Independent algorithm education with clearly labeled archive recovery and original guides. <a href="/about/">About</a> · <a href="/contact/">Contact</a> · <a href="/privacy/">Privacy</a> · <a href="/terms/">Terms</a> · <a href="https://github.com/jazfox-cloud/algodrills">GitHub</a> · <button type="button" data-open-analytics-choices>Cookie Settings</button></footer>
  </div>
  <div class="consent-banner" data-analytics-banner role="dialog" aria-live="polite" aria-label="Analytics choices">
    <p>Help improve Algorithm Notes with privacy-conscious analytics. We measure aggregate page visits and content navigation after consent, without sending answers, code, numbers, or free-form text.</p>
    <div class="consent-actions">
      <button type="button" data-accept-analytics>Accept analytics</button>
      <button type="button" data-reject-analytics>Reject analytics</button>
    </div>
  </div>
  <script>
    (function () {
      var measurementId = "${site.analyticsMeasurementId}";
      var canonicalHost = "${site.canonicalHost}";
      var choiceKey = "algodrills_analytics_consent";
      var scriptLoaded = false;
      var pageConfigured = false;
      var selectedContent = {};
      var banner = document.querySelector("[data-analytics-banner]");

      function isProductionHost() {
        return window.location.hostname === canonicalHost;
      }

      function ensureGtag() {
        window.dataLayer = window.dataLayer || [];
        window.gtag = function gtag() { window.dataLayer.push(arguments); };
      }

      function updateConsent(analyticsStorage) {
        ensureGtag();
        window.gtag("consent", "update", {
          analytics_storage: analyticsStorage,
          ad_storage: "denied",
          ad_user_data: "denied",
          ad_personalization: "denied"
        });
      }

      function loadAnalytics() {
        if (!isProductionHost()) return;
        ensureGtag();
        updateConsent("granted");
        window.gtag("js", new Date());
        if (!pageConfigured) {
          window.gtag("config", measurementId, {
            anonymize_ip: true,
            allow_google_signals: false,
            allow_ad_personalization_signals: false
          });
          pageConfigured = true;
        }
        if (!scriptLoaded && !document.querySelector('script[src*="googletagmanager.com/gtag/js?id=' + measurementId + '"]')) {
          var script = document.createElement("script");
          script.async = true;
          script.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(measurementId);
          document.head.appendChild(script);
          scriptLoaded = true;
        }
      }

      function hideBanner() {
        if (banner) banner.classList.remove("is-visible");
      }

      function showBanner() {
        if (banner) banner.classList.add("is-visible");
      }

      function setChoice(choice) {
        try {
          window.localStorage.setItem(choiceKey, choice);
        } catch {}
        if (choice === "granted") loadAnalytics();
        else updateConsent("denied");
        hideBanner();
      }

      function getChoice() {
        try {
          return window.localStorage.getItem(choiceKey);
        } catch {
          return null;
        }
      }

      document.querySelectorAll("[data-open-analytics-choices]").forEach(function (button) {
        button.addEventListener("click", showBanner);
      });
      document.querySelectorAll("[data-accept-analytics]").forEach(function (button) {
        button.addEventListener("click", function () { setChoice("granted"); });
      });
      document.querySelectorAll("[data-reject-analytics]").forEach(function (button) {
        button.addEventListener("click", function () { setChoice("denied"); });
      });

      document.addEventListener("click", function (event) {
        var link = event.target.closest && event.target.closest("[data-analytics-content]");
        if (!link || getChoice() !== "granted" || !isProductionHost()) return;
        var contentType = link.getAttribute("data-analytics-content") || "";
        var contentSlug = link.getAttribute("data-analytics-slug") || "";
        var placement = link.getAttribute("data-analytics-placement") || "";
        var key = contentType + ":" + contentSlug + ":" + placement;
        if (selectedContent[key]) return;
        selectedContent[key] = true;
        ensureGtag();
        window.gtag("event", "select_content", {
          content_type: contentType,
          content_slug: contentSlug,
          placement: placement,
          transport_type: "beacon"
        });
      });

      var initialChoice = getChoice();
      if (initialChoice === "granted") loadAnalytics();
      else if (initialChoice === "denied") updateConsent("denied");
      else showBanner();
    })();
  </script>
</body>
</html>`;
}

function renderRobots() {
  return `User-agent: *
Allow: /
Sitemap: ${site.baseUrl}/sitemap.xml
`;
}

function renderSitemap(articles) {
  const urls = ["/", ...workshopThemes.map((theme) => theme.path), ...policyPages().map((page) => `/${page.slug}/`), ...articles.map((article) => `/${article.slug}/`)]
    .map((url) => `  <url><loc>${site.baseUrl}${url}</loc></url>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`;
}

function normalizeBaseUrl(value) {
  const parsed = new URL(String(value).replace(/\/+$/, ""));
  parsed.protocol = "https:";
  if (parsed.hostname === "www.algodrills.com") {
    parsed.hostname = "algodrills.com";
  }
  return parsed.toString().replace(/\/+$/, "");
}
