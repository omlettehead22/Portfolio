import { defineConfig } from "vite";
import { keepUnits } from "./src/units.js";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = import.meta.dirname;
const dataFile = resolve(root, "public/projects.json");
const atlasFile = resolve(root, "public/assets/buildings.json");

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Body text as it should be set: a number keeps its unit on the same line, and the 2 of CO₂ is a real
// subscript (the page's fonts have no ₂). Only between tags: attributes and scripts are left alone.
const typeset = (html) =>
  html
    .split(/(<(?:head|script|svg)[\s>][\s\S]*?<\/(?:head|script|svg)>)/)
    .map((part, i) => (i % 2 ? part : part.replace(/>([^<]+)</g, (_, text) => `>${keepUnits(text).replace(/₂/g, "<sub>2</sub>")}<`)))
    .join("");

const list = (items, render) => items.map((i) => `<li>${render(i)}</li>`).join("");

// A TODO placeholder is not shown as a link (or a role line) until it is filled in.
const isTodo = (s) => !s || /^\s*TODO/i.test(s);
// Other TODO text (a summary, a highlight, a skill) shows on the dev server as
// a reminder and is left out of the built site.
let devServer = false;
const shown = (s) => Boolean(s) && (devServer || !isTodo(s));
const listed = (items, render, cls = "") => {
  const kept = (items ?? []).filter(shown);
  return kept.length ? `<ul${cls}>${list(kept, render)}</ul>` : "";
};
const linkItems = (links) =>
  list(
    links.filter((l) => !isTodo(l.url)),
    (l) => `<a href="${esc(l.url)}">${esc(l.label)}</a>`
  );

// The building a project uses, drawn from the game's own sprite sheet.
function thumbnail(sprite, frames, base) {
  const f = frames[sprite]?.frame;
  if (!f) return "";
  return `<div class="thumb" aria-hidden="true" style="width:${f.w}px;height:${f.h}px;background-image:url(${base}assets/buildings.png);background-position:-${f.x}px -${f.y}px"></div>`;
}

// Practical skills (the workshop): the skill, what it means for a team, and the work that shows it.
function offers(items, heading = "Practical skills") {
  const real = (items ?? []).filter((o) => shown(o.title));
  if (!real.length) return "";
  const item = (o) => `
            <li><strong>${esc(o.title)}</strong>${shown(o.detail) ? `<span class="detail">${esc(o.detail)}</span>` : ""}${
              shown(o.proof) ? `<span class="proof">Shown in: ${esc(o.proof)}</span>` : ""
            }</li>`;
  return `<h3>${esc(heading)}</h3>
          <ul class="offers">${real.map(item).join("")}
          </ul>`;
}

function section(p, frames, base, labels = {}) {
  return `
      <article id="${esc(p.id)}">
        ${thumbnail(p.sprite, frames, base)}
        <div class="body">
          <h2>${esc(p.title)}</h2>
          ${isTodo(p.role) ? "" : `<p class="role">${esc(p.role)}</p>`}
          ${shown(p.summary) ? `<p>${esc(p.summary)}</p>` : ""}
          ${p.game ? `<p class="play"><a class="btn primary" href="${base}play/#${esc(p.game.id)}">${esc(p.game.label)}</a></p>` : ""}
          ${offers(p.offers, labels.offers)}
          ${(p.results ?? []).some(shown) ? `<h3>${esc(labels.results ?? "Key results")}</h3>` : ""}
          ${listed(p.results, esc)}
          ${(p.tools ?? []).some(shown) ? `<h3>${esc(labels.tools ?? "Tools used")}</h3>` : ""}
          ${listed(p.tools, esc, ' class="chips"')}
          <h3>${esc(labels.links ?? "Links")}</h3>
          <ul class="links">${linkItems(p.links)}</ul>
        </div>
      </article>`;
}

// The publications library, as a list of papers. Unknown details (TODO) are left out.
function publications(entry, frames, base, owner) {
  if (!entry) return "";
  const paper = (p) => {
    const name = isTodo(p.title) ? `Article in ${p.venue}` : p.title;
    const title = isTodo(p.url) ? esc(name) : `<a href="${esc(p.url)}">${esc(name)}</a>`;
    const authors = (p.authors ?? [])
      .filter((a) => !isTodo(a))
      .map((a) => (a === owner ? `<strong>${esc(a)}</strong>` : esc(a)))
      .join(", ");
    const venue = [p.venue, p.publisher].filter((v) => !isTodo(v)).map(esc).join(". ");
    const meta = [p.type, isTodo(p.year) ? null : p.year].filter(Boolean).map(esc).join(" · ");
    const findings = (p.findings ?? []).filter((f) => !isTodo(f));
    return `
            <li>
              <p class="pub-meta">${meta}</p>
              <h3 class="pub-title">${title}</h3>
              ${authors ? `<p class="pub-authors">${authors}</p>` : ""}
              ${venue ? `<p class="pub-venue">${venue}</p>` : ""}
              ${isTodo(p.summary) ? "" : `<p>${esc(p.summary)}</p>`}
              ${findings.length ? `<ul>${list(findings, esc)}</ul>` : ""}
              ${isTodo(p.doi) ? "" : `<p class="pub-doi">DOI <a href="https://doi.org/${esc(p.doi)}">${esc(p.doi)}</a></p>`}
              ${p.game ? `<p class="play"><a class="btn primary" href="${base}play/#${esc(p.game.id)}">${esc(p.game.label)}</a></p>` : ""}
            </li>`;
  };
  return `
      <h2 class="section-title">${esc(entry.title)}</h2>
      <article id="${esc(entry.id)}" class="pubs">
        ${thumbnail(entry.sprite, frames, base)}
        <div class="body">
          <p>${esc(entry.summary ?? "")}</p>
          <ol class="pub-list">${entry.papers.map(paper).join("")}
          </ol>
        </div>
      </article>`;
}

// --- the landing page (index.html) --------------------------------------------------
// The plain, quick overview a recruiter sees first; the game is at play/.
const href = (u, base) => (/^(https?:|mailto:)/.test(u) ? u : base + u);
const real = (items) => (items ?? []).filter((x) => !isTodo(x));
const gameLabel = (g) => g.label.replace(/^Play:\s*/, "");

// Each project's headline number, and the paper's award, as a datasheet table.
function landingFigures(projects) {
  const rows = [];
  for (const p of projects) {
    if (p.draft) continue;
    if (p.figure && !p.kind) rows.push({ ...p.figure, from: p.title, to: `#work-${p.id}` });
    for (const paper of p.papers ?? []) if (paper.figure) rows.push({ ...paper.figure, from: "Microbeads paper", to: "#papers" });
  }
  if (!rows.length) return "";
  return `<table class="figures">
          <caption>Key figures from the work below</caption>
          <thead><tr><th scope="col">Figure</th><th scope="col">What it is</th><th scope="col">From</th></tr></thead>
          <tbody>${rows
            .map((r) => `
            <tr><th scope="row">${esc(r.value)}</th><td>${esc(r.label)}</td><td><a href="${r.to}">${esc(r.from)}</a></td></tr>`)
            .join("")}
          </tbody>
        </table>`;
}

function landingWork(projects, base) {
  return projects
    .filter((p) => !p.draft && !p.kind)
    .map((p) => {
      const links = (p.links ?? []).filter((l) => !isTodo(l.url));
      return `
        <article class="work" id="work-${esc(p.id)}">
          <div class="work-head">
            <h3>${esc(p.title)}</h3>
            ${p.figure ? `<p class="work-figure"><b>${esc(p.figure.value)}</b> ${esc(p.figure.label)}</p>` : ""}
            ${links.length ? `<ul class="work-links">${list(links, (l) => `<a href="${esc(href(l.url, base))}">${esc(l.label)}</a>`)}</ul>` : ""}
          </div>
          <div class="work-body">
            ${shown(p.summary) ? `<p>${esc(p.summary)}</p>` : ""}
            ${real(p.results).length ? `<ul class="results">${list(real(p.results), esc)}</ul>` : ""}
            ${real(p.tools).length ? `<p class="built">Built with ${real(p.tools).map(esc).join(", ")}.</p>` : ""}
            ${p.game ? `<p class="work-game"><a href="${base}play/#${esc(p.game.id)}">Try it as a minigame: ${esc(gameLabel(p.game))}</a></p>` : ""}
          </div>
        </article>`;
    })
    .join("");
}

function landingOffers(skills) {
  const items = (skills?.offers ?? []).filter((o) => shown(o.title));
  if (!items.length) return "";
  // the game's own lede speaks of "this street"; here the proof is the work above
  return `<p class="section-lede">Practical skills I can bring to an energy team, each one shown in the work above.</p>
        <dl class="offers">${items
          .map((o) => `
          <div><dt>${esc(o.title)}</dt>${shown(o.detail) ? `<dd>${esc(o.detail)}</dd>` : ""}${shown(o.proof) ? `<dd class="proof">Shown in: ${esc(o.proof)}</dd>` : ""}</div>`)
          .join("")}
        </dl>`;
}

function landingTools(...entries) {
  const seen = new Set();
  const tools = entries.flatMap((e) => real(e?.tools)).filter((t) => !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()));
  return `<ul class="tools">${list(tools, esc)}</ul>`;
}

function landingPubs(entry, base, owner) {
  if (!entry) return "";
  const paper = (p) => {
    const authors = real(p.authors).map((a) => (a === owner ? `<strong>${esc(a)}</strong>` : esc(a))).join(", ");
    const venue = [p.venue, p.publisher].filter((v) => !isTodo(v)).map(esc).join(". ");
    return `
          <li>
            <h3>${isTodo(p.url) ? esc(p.title) : `<a href="${esc(p.url)}">${esc(p.title)}</a>`}</h3>
            ${authors ? `<p class="authors">${authors}</p>` : ""}
            <p class="venue">${[p.type, venue, isTodo(p.year) ? "" : esc(p.year)].filter(Boolean).join(". ")}.</p>
            ${isTodo(p.doi) ? "" : `<p class="doi">DOI <a href="https://doi.org/${esc(p.doi)}">${esc(p.doi)}</a></p>`}
            ${p.game ? `<p class="work-game"><a href="${base}play/#${esc(p.game.id)}">Try it as a minigame: ${esc(gameLabel(p.game))}</a></p>` : ""}
          </li>`;
  };
  return `<ol class="pubs">${entry.papers.map(paper).join("")}
        </ol>`;
}

// A milestone as a step of the timeline: "Title, detail (year)", the detail and year optional.
function milestone(text) {
  const [, body, year] = text.match(/^(.*?)(?:\s*\((\d{4})\))?$/);
  const [title, ...rest] = body.split(", ");
  const detail = rest.join(", ");
  return `<span class="dot">${icon(/^(BE|BSc|MSc|MEng|PhD)\b/.test(title) ? "cap" : /\b(Intern|Assistant|Engineer)\b/.test(title) ? "briefcase" : "paper")}</span>
              <div class="step">${year ? `<time datetime="${year}">${year}</time>` : ""}<p class="step-title">${esc(title)}</p>${detail ? `<p>${esc(detail[0].toUpperCase() + detail.slice(1))}</p>` : ""}</div>`;
}

function landingBackground(story, about) {
  // story.summary is in the About section
  return `<div class="bg-cols">
          ${real(story?.results).length ? `<div><h3 class="minor">Milestones</h3><ol class="timeline">${list(real(story.results), milestone)}</ol></div>` : ""}
          ${real(about?.results).length ? `<div><h3 class="minor">Highlights</h3><ul class="highlights">${list(real(about.results), esc)}</ul></div>` : ""}
        </div>`;
}

const contactLabel = (l) => (/^CV\b/.test(l.label) ? "Download CV" : /^Email/.test(l.label) ? "Email me" : l.label);
function contactButtons(links, base) {
  return (links ?? [])
    .filter((l) => !isTodo(l.url))
    .map((l, i) => `<a class="button${i === 0 ? " primary" : ""}" href="${esc(href(l.url, base))}"${/^CV\b/.test(l.label) ? ' target="_blank" rel="noopener"' : ""}>${esc(contactLabel(l))}</a>`)
    .join("\n          ");
}

// Line icons for the landing page, 24-unit grid, drawn in the text colour (after Lucide, ISC licence).
const ICONS = {
  pin: '<path d="M20 10c0 5-5.5 10.2-7.4 11.8a1 1 0 0 1-1.2 0C9.5 20.2 4 15 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
  cap: '<path d="M21.4 10.9a1 1 0 0 0 0-1.8l-8.6-3.9a2 2 0 0 0-1.7 0L2.6 9.1a1 1 0 0 0 0 1.8l8.6 3.9a2 2 0 0 0 1.7 0z"/><path d="M22 10v6"/><path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5"/>',
  briefcase: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
  linkedin: '<path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-4 0v7h-4v-7a6 6 0 0 1 6-6z"/><rect x="2" y="9" width="4" height="12"/><circle cx="4" cy="4" r="2"/>',
  github: '<path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.1-1.3-.3-2.5-1-3.5.3-1.2.3-2.4 0-3.5 0 0-1 0-3 1.5-2.6-.5-5.4-.5-8 0C6 2 5 2 5 2c-.3 1.2-.3 2.4 0 3.5A5.4 5.4 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.4.5-.7 1-.9 1.7-.2.6-.2 1.2-.1 1.8v4"/><path d="M9 18c-4.5 2-5-2-7-2"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-9 5.7a2 2 0 0 1-2 0L2 7"/>',
  copy: '<rect x="8" y="8" width="14" height="14" rx="2"/><path d="M4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
  chat: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2m-7.1-17.1 1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4"/>',
  paper: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v6h6M8 13h8M8 17h8"/>',
  user: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="10" r="3"/><path d="M7 20.7V19a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v1.7"/>',
  arrow: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  gamepad: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 12h4M8 10v4"/><path d="M15 13h.01M18 11h.01"/>',
  external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
};
const icon = (name, cls = "icon") =>
  `<svg class="${cls}" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[name]}</svg>`;

// About's facts, each with the icon its words call for.
function sideFacts(facts) {
  const items = real(facts);
  if (!items.length) return "";
  const pick = (f) => (/\b(based|lives?)\b/i.test(f) ? "pin" : /\b(MSc|BSc|BE|degree|university)\b/i.test(f) ? "cap" : /\bopen to\b/i.test(f) ? "globe" : "briefcase");
  return `<ul class="side-facts">${list(items, (f) => `${icon(pick(f))}<span>${esc(f)}</span>`)}</ul>`;
}

// The sidebar's links as icons (everything but the CV, which has its own button) and its copy-email button.
function sideLinks(links, base) {
  const kind = (l) => (/linkedin/i.test(l.label) ? "linkedin" : /github/i.test(l.label) ? "github" : l.url.startsWith("mailto:") ? "mail" : "external");
  return (links ?? [])
    .filter((l) => !isTodo(l.url) && !/^CV\b/.test(l.label))
    .map((l) => `<a href="${esc(href(l.url, base))}" title="${esc(l.label)}">${icon(kind(l))}<span class="visually-hidden">${esc(l.label)}</span></a>`)
    .join("\n            ");
}
function copyEmail(links) {
  const email = (links ?? []).find((l) => l.url.startsWith("mailto:"));
  return email
    ? `<button class="button square" type="button" title="Copy email address" data-copy-email="${esc(email.url.replace(/^mailto:/, ""))}">${icon("copy")}<span class="visually-hidden">Copy email address</span></button>`
    : "";
}

function landingContact(contact, base) {
  if (!contact) return "";
  const email = (contact.links ?? []).find((l) => l.url.startsWith("mailto:"));
  return `${shown(contact.summary) ? `<p class="section-lede">${esc(contact.summary)}</p>` : ""}
        ${email ? `<p class="email"><a href="${esc(email.url)}">${esc(email.url.replace(/^mailto:/, ""))}</a></p>` : ""}
        <p class="actions">${contactButtons(contact.links, base)}</p>`;
}

// Link-preview tags, so a link pasted into LinkedIn, Slack or a message shows
// a picture of the street, a title and a description.
function previewTags(site, title, path) {
  const url = new URL(path, site.url).href;
  const image = new URL("og.png", site.url).href;
  return `
    <link rel="canonical" href="${url}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="${esc(site.owner)}" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${esc(site.tagline)}" />
    <meta property="og:url" content="${url}" />
    <meta property="og:image" content="${image}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="A pixel-art street of lab buildings, each one a project" />
    <meta name="twitter:card" content="summary_large_image" />
  `;
}

// Fills the {{…}} placeholders in the HTML pages from public/projects.json, so
// the landing page is plain HTML and it and the game always show the same
// content. Also adds the link-preview tags to every page.
function projectsHtml() {
  let base = "/";
  return {
    name: "projects-html",
    configResolved(config) {
      base = config.base;
      devServer = config.command === "serve";
    },
    transformIndexHtml: {
      order: "pre",
      handler(html, ctx) {
        const { site, about, projects } = JSON.parse(readFileSync(dataFile, "utf8"));
        const { frames } = JSON.parse(readFileSync(atlasFile, "utf8"));
        const path = ctx.path.replace(/^\//, "").replace(/index\.html$/, ""); // "", "play/", "projects.html"…
        const articles = projects
          .filter((p) => !p.draft && !p.kind) // buildings still waiting for a project are left off the list
          .map((p) => section(p, frames, base))
          .join("\n");
        const skills = projects.find((p) => p.kind === "skills");
        const story = projects.find((p) => p.kind === "story");
        const title = html.match(/<title>(.*?)<\/title>/)?.[1] ?? site.owner;
        // the CV link from About; with none filled in yet, the top bar's CV button is left out
        const cv = about?.links?.find((l) => /^CV\b/.test(l.label) && !isTodo(l.url))?.url;
        const withCv = (s) =>
          cv
            ? s.replaceAll("{{cv}}", /^(https?:)?\/\//.test(cv) ? esc(cv) : base + esc(cv))
            : s.replace(/\s*<a [^>]*data-cv[^>]*>[\s\S]*?<\/a>/g, "");
        const filled = (s) =>
          withCv(s)
            .replaceAll("{{owner}}", esc(site.owner))
            .replaceAll("{{tagline}}", esc(site.tagline))
            .replaceAll("{{github}}", esc(site.github))
            .replaceAll("{{base}}", base)
            .replaceAll("{{role}}", isTodo(about?.role) ? "" : esc(about.role));
        const gameIds = ["about", ...projects.map((p) => p.id), ...projects.flatMap((p) => [p.game?.id, ...(p.papers ?? []).map((x) => x.game?.id)]).filter(Boolean)];
        const out = filled(html)
          .replace("{{about}}", about ? section(about, frames, base, about.labels) : "")
          .replace("{{skills}}", skills ? section(skills, frames, base, skills.labels) : "")
          .replace("{{projects}}", articles)
          .replace("{{publications}}", publications(projects.find((p) => p.kind === "publications"), frames, base, site.owner))
          .replace("{{thumb}}", thumbnail("library", frames, base))
          .replace("{{figures}}", landingFigures(projects))
          .replace("{{work}}", landingWork(projects, base))
          .replace("{{offers}}", landingOffers(skills))
          .replace("{{tools}}", landingTools(about, story))
          .replace("{{pubs}}", landingPubs(projects.find((p) => p.kind === "publications"), base, site.owner))
          .replace("{{background}}", landingBackground(story, about))
          .replace("{{contact}}", landingContact(projects.find((p) => p.kind === "contact"), base))
          .replace("{{contact_buttons}}", contactButtons(about?.links, base))
          .replaceAll("{{headline}}", esc(about?.headline ?? ""))
          .replace("{{facts}}", sideFacts([about?.facts?.[0], about?.workRights, ...(about?.facts ?? []).slice(1)].filter(Boolean)))
          // the first sentence: where I am and where I could go are in the facts below it
          .replace("{{bio}}", shown(about?.role) ? esc(about.role.match(/^.*?\.(?=\s|$)/)?.[0] ?? about.role) : "")
          .replace("{{intro}}", esc(shown(about?.intro) ? about.intro : about?.summary ?? site.tagline))
          // About's summary less the sentence the hero already shows
          .replace("{{about_rest}}", ((t) => (t ? `<p>${esc(t)}</p>` : ""))(shown(about?.summary) ? about.summary.replace(shown(about?.intro) ? about.intro : "\u0000", "").trim() : ""))
          .replace("{{story_summary}}", shown(story?.summary) ? `<p>${esc(story.summary)}</p>` : "")
          .replace(/\{\{icon:(\w+)\}\}/g, (_, name) => icon(name))
          .replace("{{side_links}}", sideLinks(about?.links, base))
          .replace("{{copy_email}}", copyEmail(about?.links))
          .replaceAll("{{about_summary}}", esc(about?.summary ?? site.tagline))
          .replace("{{game_ids}}", JSON.stringify(gameIds))
          .replace("{{year}}", String(new Date().getFullYear()))
          .replace("</head>", `${previewTags(site, filled(title), path)}</head>`);
        // the landing page sends any address naming a building or game to play/, so its own anchors mustn't
        if (path === "") {
          const clash = [...out.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]).filter((id) => gameIds.includes(id));
          if (clash.length) throw new Error(`index.html: ids ${clash.join(", ")} are also building or game ids, which open the game`);
          return typeset(out);
        }
        return out;
      },
    },
    configureServer(server) {
      // reload the pages when the data changes during development
      server.watcher.add(dataFile);
      server.watcher.on("change", (file) => {
        if (file === dataFile) server.ws.send({ type: "full-reload" });
      });
    },
  };
}

// In the built site the interface frames and buttons the stylesheet draws with
// (public/assets/ui/*.png, 1-3 kB each) travel inside it as data: URLs: one file
// instead of fifteen, so on a connection that drops requests the page is either
// styled whole or not at all (index.html retries that), never half-framed.
function inlineUiArt() {
  return {
    name: "inline-ui-art",
    apply: "build",
    enforce: "pre",
    transform(code, id) {
      if (!id.endsWith("/src/style.css")) return null;
      return code.replace(/url\("\/assets\/ui\/([\w-]+\.png)"\)/g, (_, name) => {
        const png = readFileSync(resolve(root, "public/assets/ui", name));
        return `url("data:image/png;base64,${png.toString("base64")}")`;
      });
    },
  };
}

export default defineConfig({
  // GitHub Pages serves this repo at https://<user>.github.io/Portfolio/.
  // The deploy workflow passes the real repo name in BASE_PATH, so a rename needs no edit here.
  base: process.env.BASE_PATH ?? "/Portfolio/",
  plugins: [projectsHtml(), inlineUiArt()],
  resolve: {
    alias: {
      // Phaser's build without the Matter physics engine, which this game does not use (about 110 kB smaller).
      phaser: resolve(root, "node_modules/phaser/dist/phaser-arcade-physics.min.js"),
    },
  },
  build: {
    rollupOptions: {
      input: {
        landing: resolve(root, "index.html"), // the landing page
        main: resolve(root, "play/index.html"), // the game: its code stays main-*.js, which play/index.html's retry and check.html look for
        projects: resolve(root, "projects.html"),
        notFound: resolve(root, "404.html"), // GitHub Pages shows this for any missing page
      },
    },
    chunkSizeWarningLimit: 1200, // Phaser is one large file; it is loaded on demand
  },
});
