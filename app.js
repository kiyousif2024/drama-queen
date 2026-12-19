// Billd: the page. Plays come from the static data files (data/index.json and its
// shards, or plays.js when opened as a file); members, diaries, reviews and lists
// come from social.js. Pages are drawn from the address (#/play/…, #/u/…), so every
// page has a link that can be shared, and the back button works.
"use strict";
function billdMain() {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // a link from data (scraped, researched or sent by a member) is used only if it is http(s)
  const safeUrl = (u) => (/^https?:\/\//i.test(String(u ?? "").trim()) ? String(u).trim() : "");
  const fold = (s) => String(s ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const S = window.BilldSocial;
  const CFG = window.DQ_CONFIG || {};
  // the iPhone and Android apps (web/native.js); on the website APP is false and N's calls do what the site always did
  const N = window.BilldNative;
  const APP = !!N.isApp;
  // ---- design previews: billd.theater/?look=feed,outline tries a look on this browser only (kept until
  // ?look=off). "feed": members' home opens on the feed, no stage. "outline": outlined buttons.
  const LOOKS = ["feed", "outline"];
  const look = (() => {
    let v = null;
    try {
      const q = new URLSearchParams(location.search).get("look");
      if (q != null) {
        v = q === "off" ? [] : q.split(",").filter((x) => LOOKS.includes(x));
        if (v.length) localStorage.setItem("billd-look", v.join(",")); else localStorage.removeItem("billd-look");
        history.replaceState(null, "", location.pathname + location.hash);
      } else v = (localStorage.getItem("billd-look") || "").split(",").filter((x) => LOOKS.includes(x));
    } catch (e) { v = []; }
    return new Set(v);
  })();
  if (look.size) {
    document.documentElement.dataset.look = [...look].join(" ");
    const bar = document.createElement("p");
    bar.className = "look-bar";
    bar.innerHTML = `Preview: ${[...look].map((x) => ({ feed: "home opens on the feed", outline: "outlined buttons" }[x])).join(" + ")} · only on this browser · <a href="?look=off">Back to normal</a>`;
    document.body.prepend(bar);
  }
  const OB = window.BilldOutbox;
  const DEVICE = APP ? "phone" : "device";

  // lookups without a prototype, so an id such as "constructor" or "__proto__" finds nothing
  const dict = () => Object.create(null);
  let D, works = [], byId = dict(), trad = dict(), reg = dict(), lang = dict(), ppl = dict(), genre = dict();
  let places = dict(), venues = dict(), orgs = dict();
  let me = null, myStatus = {}, rated = {}, popular = {};
  // members the signed-in member blocked: the database already hides their posts from everyone but the
  // Billd team; the page also leaves them out (for the team's own feeds, and as a second line)
  let blockedSet = new Set(), dbSettings = {};
  const notBlocked = (rows, key = "user_id") => (blockedSet.size ? rows.filter((r) => !blockedSet.has(r[key] ?? r.profile?.id)) : rows);

  // ---------------------------------------------------------------- formatting
  const TODAY = new Date().toISOString().slice(0, 10);  // UTC: for listings, checked in UTC
  // the visitor's own calendar date: an evening show in Los Angeles is logged on that day
  const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const THIS_YEAR = +TODAY.slice(0, 4);
  const fy = (y) => (y < 0 ? `${-y} BCE` : `${y}`);
  function fmtDate(w) {
    const a = w.year_from, b = w.year_to;
    if (a == null && b == null) return "";
    const c = w.date_certain ? "" : "c. ";
    if (a == null) return `before ${fy(b)}`;
    if (a === b || b == null) return c + fy(a);
    if (a < 0 && b < 0) return `${c}${-a}–${-b} BCE`;
    return `${c}${fy(a)}–${fy(b)}`;
  }
  const yearOf = (w) => w.year_from ?? w.year_to;
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function fmtPartial(d) {
    if (!d) return "";
    const m = /^(-?\d+)(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(d);
    if (!m) return d;
    const y = fy(parseInt(m[1], 10));
    if (m[3]) return `${parseInt(m[3], 10)} ${MONTHS[parseInt(m[2], 10) - 1]} ${y}`;
    if (m[2]) return `${MONTHS[parseInt(m[2], 10) - 1]} ${y}`;
    return y;
  }
  const stars = (r) => r ? "★".repeat(Math.floor(r / 2)) + (r % 2 ? "½" : "") : "";
  const starsLabel = (r) => r ? `${r / 2} ${r === 2 ? "star" : "stars"}` : "";
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  function ago(iso) {
    const s = (Date.parse(iso) - Date.now()) / 1000;
    for (const [u, n] of [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]]) {
      if (Math.abs(s) >= n) return rtf.format(Math.round(s / n), u);
    }
    return "just now";
  }
  function hash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); }
  const plural = (n, one, many = one + "s") => `${n.toLocaleString()} ${n === 1 ? one : many}`;
  const regionName = (id) => reg[id]?.name || id || "";
  const macroOf = (id) => { const r = reg[id]; return r ? (r.kind === "macro" ? r.id : r.parent || r.id) : "other"; };
  const MACRO_ORDER = ["europe", "mena", "south_asia", "east_asia", "southeast_asia", "africa", "north_america", "latin_america", "caribbean", "oceania"];
  const macroList = () => D.regions.filter((r) => r.kind === "macro")
    .sort((a, b) => (MACRO_ORDER.indexOf(a.id) + 1 || 99) - (MACRO_ORDER.indexOf(b.id) + 1 || 99));
  const sameTitle = (a, b) => fold(a) === fold(b);
  function writers(w) {
    const ws = w.people.filter((p) => p.role === "playwright" || p.role === "co-author");
    return ws.length ? ws : w.people;  // e.g. a musical credited only to its composer and lyricist
  }
  const byText = (w) => writers(w).map((p) => ppl[p.person]?.name || p.person).join(", ");
  // Never pan sideways. iOS (the iPhone app especially) can let the whole page slide left and right even
  // though app.css clips anything wider than the screen: put it straight back at the left edge.
  addEventListener("scroll", () => { if (window.scrollX) window.scrollTo(0, window.scrollY); }, { passive: true });
  function toast(msg) {
    const t = $("#toast"); t.textContent = msg; t.hidden = false;
    (document.querySelector("dialog[open]") || document.body).appendChild(t);  // modal dialogs sit above everything else
    clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), msg.length > 60 ? 6000 : 2600);
  }
  // A member's picture: their profile photo if they added one (on Billd's server, or kept on this
  // device in preview mode), otherwise the first letter of their name on a colour of their own.
  function avatarSrc(p) {
    const u = typeof p?.avatar_url === "string" ? p.avatar_url : "";
    return /^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\/avatars\/[\w./-]+$/.test(u)
      || /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/.test(u) ? u : "";
  }
  const AVATAR_PX = { lg: 132, sm: 26 };
  function avatarFace(p, cls = "") {
    const src = avatarSrc(p), px = AVATAR_PX[cls] || 44;
    const name = p?.display_name || cap(p?.username) || "?";
    return src ? `<img src="${esc(src)}" alt="" width="${px}" height="${px}" loading="lazy" decoding="async">` : esc(name.trim()[0] || "?");
  }
  function avatar(p, cls = "") {
    const name = p?.display_name || cap(p?.username) || "?";
    return `<a class="avatar ${cls}${avatarSrc(p) ? " has-photo" : ""}" href="#/u/${esc(p?.username || "")}" style="--hue:${hash(p?.username || "") % 360}" aria-label="${esc(name)}" data-initial="${esc(name.trim()[0] || "?")}">${avatarFace(p, cls)}</a>`;
  }
  // a photo that has gone (removed, or no connection): back to the initial
  document.addEventListener("error", (e) => {
    const a = e.target?.tagName === "IMG" && e.target.parentElement;
    if (a && a.classList.contains("avatar")) { a.classList.remove("has-photo"); a.textContent = a.dataset.initial || "?"; }
  }, true);
  const cap = (u) => (u ? u.charAt(0).toUpperCase() + u.slice(1) : "");
  const who = (p) => esc(p?.display_name || cap(p?.username) || "Someone");
  const playUrl = (id) => "#/play/" + encodeURIComponent(id);

  // ---------------------------------------------------------------- data
  // the app's downloaded catalogue (web/native.js), or null: the files beside the page
  let dataSrc = null;
  async function load() {
    if (window.PLAYS_DATA) return window.PLAYS_DATA;
    if (APP) {  // a newer catalogue downloaded from billd.theater, else the one the app was built with
      try { dataSrc = await N.catalogue.source(); if (dataSrc) return await dataSrc.json("index.json"); }
      catch (e) { console.warn("catalogue: using the bundled copy", e); dataSrc = null; }
    }
    // ask the server each time (GitHub Pages lets browsers reuse the index for 10 minutes), so a new publish shows at once
    const get = (url) => fetch(url, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });
    return get("data/index.json").catch(() => get("plays.json"));
  }
  // a file of the catalogue (a shard, the credits): named with the build's date, so a cached copy is always right
  const dataJSON = (path) => (dataSrc ? dataSrc.json(path)
    : fetch(`data/${path}?v=${encodeURIComponent(D.meta.generated)}`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }));
  // The split site (build_db.py --site) ships a compact index and loads each play's
  // description and productions from a shard when the play is opened.
  function expandIndex(data) {
    const P = data.people.map((r) => ({ slug: r[0], name: r[1], name_native: r[2] ?? null, birth_year: r[3] ?? null, death_year: r[4] ?? null, dates_approx: !!r[5] }));
    data.people = P;
    data.works = data.works.map((c, i) => ({
      id: c.i, title: c.t, original_title: c.o || null, alt_titles: c.at || [], search_titles: c.hs || [],
      people: (c.p || []).map((x) => Array.isArray(x) ? { person: P[x[0]].slug, role: x[1], disputed: !!x[2] } : { person: P[x].slug, role: "playwright", disputed: false }),
      tradition: c.tr || null, tradition_rule: c.tl || null, languages: c.l || [], region: c.r || null,
      year_from: c.a ?? null, year_to: c.b ?? null, date_basis: c.db || null, era: c.e || "undated",
      genres: c.g || [], date_certain: !!c.c, attribution_disputed: !!c.d, source: c.s || "wikidata",
      ids: {}, notes: null, productions: [], _lazy: true, _shard: i % data.shards, image: c.im || null,
      _n: c.n || 0, _ds: c.ds || [],
      _runs: (c.ru || []).map((r) => ({ place: r[0] != null ? data.places[r[0]].id : null, district: r[1] || null, yf: r[2] ?? null, yt: r[3] ?? null,
                                         checked: r[4] || null, from: r[5] || null, to: r[6] || null })),
    }));
  }
  // A listed run is "now" or "soon" while its closing date has not passed and a live
  // listing confirmed it recently; older listings are not trusted.
  const STALE_DAYS = 45;
  function listingStatus(checked, from, to) {
    if (!checked) return null;
    if ((Date.parse(TODAY) - Date.parse(checked)) / 864e5 > STALE_DAYS) return null;
    // a closing date may be a year or a month ("2000", "2026-08"): compare it at its own precision
    if (to && to < TODAY.slice(0, to.length)) return null;
    if (!to && from && from.length < 10 && from < TODAY.slice(0, from.length)) return null;
    if (from && from.length === 10 && from > TODAY) return "soon";
    return "now";
  }
  // Actors and directors: data/credits.json lists who was in or directed each play. It comes after the
  // page is up; its names join each play's search text, so searching a name finds their shows.
  let creditsLoaded = false;
  function loadCredits() {
    if (creditsLoaded || !D?.meta?.generated || !D.shards) return;
    creditsLoaded = true;
    dataJSON("credits.json").then((c) => {
      if (!c) return;
      const names = c.names.map((n) => fold(n));
      for (const [id, list] of Object.entries(c.works)) {
        const w = byId[id]; if (!w) continue;
        w._hay += " \u0001 " + list.map((i) => names[i]).join(" \u0001 ");
      }
      if (state.q.length && !$("#v-browse").hidden) applyBrowse();
    }).catch(() => { creditsLoaded = false; });
  }
  const shardCache = {};
  function loadDetail(w) {
    if (!w._lazy || w._loaded) return Promise.resolve(w);
    const n = String(w._shard).padStart(2, "0");
    shardCache[n] = shardCache[n] || dataJSON(`d/${n}.json`);
    return shardCache[n].then((sh) => {
      Object.entries(sh._people || {}).forEach(([slug, r]) => {
        if (!ppl[slug]) ppl[slug] = { slug, name: r[0], name_native: r[1] ?? null, birth_year: r[2] ?? null, death_year: r[3] ?? null, dates_approx: !!r[4] };
      });
      Object.assign(w, sh[w.id] || {});
      w._loaded = true;
      return w;
    });
  }

  function init(data) {
    if (data.format === "index-v1") expandIndex(data);
    D = data; works = data.works;
    data.traditions.forEach((t) => (trad[t.id] = t));
    data.regions.forEach((r) => (reg[r.id] = r));
    data.languages.forEach((l) => (lang[l.id] = l));
    data.people.forEach((p) => (ppl[p.slug] = p));
    (data.genres || []).forEach((g) => (genre[g.id] = g));
    (data.places || []).forEach((x) => (places[x.id] = x));
    (data.venues || []).forEach((x) => (venues[x.id] = x));
    (data.organizations || []).forEach((x) => (orgs[x.id] = x));
    for (const w of works) {
      byId[w.id] = w;
      w._macro = macroOf(w.region);
      w.productions = w.productions || [];
      if (!w._lazy) {
        w._n = w.productions.length;
        w._runs = w.productions.flatMap((p) => p.runs.map((r) => ({ place: r.place, district: r.district, yf: r.from ? parseInt(r.from, 10) : null,
          yt: r.to ? parseInt(r.to, 10) : null, checked: r.checked, from: r.from, to: r.to })));
        w._ds = [...new Set(w._runs.map((r) => r.district).filter(Boolean))];
      }
      for (const r of w._runs) r.st = listingStatus(r.checked, r.from, r.to);
      w._now = w._runs.some((r) => r.st === "now") ? "now" : w._runs.some((r) => r.st === "soon") ? "soon" : null;
      w._latest = Math.max(-99999, ...w._runs.map((r) => (r.st ? THIS_YEAR + 1 : r.yt ?? r.yf ?? -99999)));
      const recent = w._runs.filter((r) => r.st || (r.yf ?? -1e9) >= THIS_YEAR - 10).length;
      // a stand-in for popularity until members' activity says otherwise: what is on now, then what is staged often
      w._pop = (w._now === "now" ? 100000 : w._now === "soon" ? 50000 : 0) + new Set(w._runs.filter((r) => r.st).map((r) => r.place)).size * 1000 + recent * 20 + w._n;
      // search_titles: a title as written when the one shown has a masked word (build_db.py), so it's still found
      w._hay = fold([w.title, w.original_title, ...w.alt_titles, ...(w.search_titles || []),
        ...w.people.map((p) => `${ppl[p.person]?.name || ""} ${ppl[p.person]?.name_native || ""}`),
        trad[w.tradition]?.name, regionName(w.region), ...w.languages.map((l) => lang[l]?.name), ...w.genres,
        ...[...new Set(w._runs.map((r) => r.place))].map((id) => places[id]?.name || ""), ...w._ds].join(" \u0001 "));
    }
    $("#gen").textContent = `${plural(works.length, "play")}, with ${plural(works.reduce((a, w) => a + w._n, 0), "production")}. Data built ${data.meta.generated.slice(0, 10)}.`;
    buildFacets();
    restorePrefs();
    $("#loading").hidden = true;
    loadCredits();
    route();
    // the app: fetch a newer catalogue from billd.theater in the background, for the next launch
    if (APP && !window.PLAYS_DATA) setTimeout(() => N.catalogue.refresh().catch((e) => console.warn("catalogue refresh:", e.message)), 5000);
  }

  // ---------------------------------------------------------------- posters
  const PALETTE = [  // [cover, type, brass]: deep jewel programme covers, each with a brass or ink accent
    ["#6d1726", "#fbf1dc", "#e3c27a"], ["#1d3d5c", "#f6efe2", "#e3c27a"], ["#1f5f5b", "#f2ece0", "#e9c97a"],
    ["#3b3a7a", "#f4ecf6", "#e3c27a"], ["#7a3a12", "#fbf1e4", "#f0d48c"], ["#245a3a", "#eef3e6", "#e9c97a"],
    ["#4a1420", "#f6ead6", "#d9a84a"], ["#2a2f45", "#f2ece0", "#e3c27a"], ["#a87a22", "#24170a", "#24170a"],
    ["#5b2a3a", "#fbeef3", "#f0d48c"], ["#5a4a2a", "#f6f0dc", "#f0d48c"], ["#16494d", "#eef3ef", "#e3c27a"],
  ];
  // tag "span" when the poster sits inside another link (a list row, a list card): links can't nest
  // now: the badge for one city's listings (a play on now in New York may only be coming soon to Detroit)
  function poster(w, { badge = true, cls = "", tag = "a", now = w?._now } = {}) {
    if (!w) return `<div class="fav-empty">Not found</div>`;
    const h = hash(w.id);
    const [bg, fg, acc] = PALETTE[h % PALETTE.length];
    const layout = ["a", "b", "c"][(h >> 4) % 3];
    const t = w.title, len = t.length;
    const size = len > 46 ? " xlong" : len > 26 ? " long" : "";
    const top = trad[w.tradition]?.name || regionName(w.region) || "";
    const nb = badge && now ? `<span class="p-badge${now === "soon" ? " soon" : ""}">${now === "now" ? "On now" : "Soon"}</span>` : "";
    // a real picture when there is one (a free Commons image, never a production's artwork); the designed
    // cover stays underneath and shows again if the picture can't load
    const img = w.image && w.image[1] === "commons" ? `<img class="p-img" src="${esc(safeUrl(w.image[0]))}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : "";
    return `<${tag} class="poster ${layout} ${cls}"${tag === "a" ? ` href="${playUrl(w.id)}"` : ""} style="--bg1:${bg};--fg:${fg};--acc:${acc}" aria-label="${esc(t)}${yearOf(w) != null ? ` (${esc(fmtDate(w))})` : ""}">${img}${nb}
      <span class="p-top" aria-hidden="true">${esc(top)}</span>
      <span class="p-title${size}" aria-hidden="true" lang="en">${esc(t)}</span>
      <span class="p-rule" aria-hidden="true"></span>
      <span class="p-by" aria-hidden="true">${esc(byText(w) || "Anonymous")}</span>
      <span class="p-yr" aria-hidden="true">${esc(fmtDate(w))}</span></${tag}>`;
  }
  // A picture replaces the designed cover once it has loaded. A wide one (Ticketmaster's artwork,
  // a landscape photo) sits whole across the top, like a playbill, so its own lettering isn't cut off.
  function billdImg(img) {
    const p = img.parentNode; if (!p) return;
    p.classList.add("has-img");
    if (img.naturalWidth > img.naturalHeight * 1.05) p.classList.add("wide");
  }
  // load and error don't bubble, so these listen in the capture phase (no inline handlers: the
  // page's content security policy forbids them)
  document.addEventListener("load", (e) => { const t = e.target; if (t.matches?.("img.p-img")) billdImg(t); }, true);
  document.addEventListener("error", (e) => {
    const t = e.target;
    if (t.matches?.("img.p-img")) t.remove();
    else if (t.matches?.(".np-art img")) t.parentNode?.remove();
  }, true);
  // who made the picture: Commons images need their author and licence; Ticketmaster's are its own
  function imageCredit(w) {
    const im = w.image; if (!im) return "";
    const [, , credit, license, page] = im;
    return `<p class="img-credit">Image: ${creditHTML(credit, license, page)}</p>`;
  }
  // Credit for a Commons picture: author (or "author unknown"), licence linked to its text, and the file's page
  function licenseLink(l) {
    const m = /^CC (BY(?:-SA)?) (\d\.\d)(?: ([a-z]{2}))?$/i.exec(l || "");
    if (m) return `https://creativecommons.org/licenses/${m[1].toLowerCase()}/${m[2]}/${m[3] ? m[3].toLowerCase() + "/" : ""}`;
    if (/^CC0$/i.test(l || "")) return "https://creativecommons.org/publicdomain/zero/1.0/";
    if (/^FAL$/i.test(l || "")) return "https://artlibre.org/licence/lal/en/";
    return "";
  }
  function creditHTML(credit, license, page) {
    const lic = license ? (licenseLink(license) ? `<a href="${esc(licenseLink(license))}" target="_blank" rel="noopener license">${esc(license)}</a>` : esc(license)) : "";
    return `${credit ? esc(credit) : "author unknown"}${lic ? `, ${lic}` : ""}, via <a href="${esc(safeUrl(page) || "https://commons.wikimedia.org/")}" target="_blank" rel="noopener">Wikimedia Commons</a>`;
  }
  // #/credits: every picture on Billd with its author and licence (a poster in a grid has no room for one)
  function renderCredits() {
    document.title = "Image credits · Billd";
    const rows = works.filter((w) => w.image && w.image[1] === "commons").sort((a, b) => a.title.localeCompare(b.title));
    pageEl().innerHTML = `<div class="wrap prose" style="padding-top:30px"><h1 class="h1">Image credits</h1>
      <p>Billd's posters use free pictures from <a href="https://commons.wikimedia.org" target="_blank" rel="noopener">Wikimedia Commons</a>: premiere posters, title pages, programmes and production photos. Here is each one with its author and licence; each play's page shows the same credit. Artwork for shows on stage now comes from Ticketmaster and appears only beside their ticket links.</p>
      <p class="hint">${plural(rows.length, "picture")}.</p>
      <ul class="credits">${rows.map((w) => `<li><a href="${playUrl(w.id)}">${esc(w.title)}</a>: ${creditHTML(w.image[2], w.image[3], w.image[4])}</li>`).join("")}</ul></div>`;
  }
  // #/copyright: how to report material on Billd that infringes your rights
  function renderCopyright() {
    document.title = "Copyright · Billd";
    pageEl().innerHTML = `<div class="wrap prose" style="padding-top:30px"><h1 class="h1">Copyright</h1>
      <p>Billd respects the rights of writers, photographers, designers and producers. Pictures on Billd are free-licensed images from Wikimedia Commons, credited on each play and on the <a href="#/credits">image credits</a> page, or artwork supplied by Ticketmaster for shows on sale. Facts about plays come from open data, listed on <a href="#/about">About the data</a>. Members' reviews, comments and lists are their own.</p>
      <h2>Reporting a problem</h2>
      <p>If something on Billd uses your work without permission, tell us and we'll look at it promptly and take it down where it infringes. Please include:</p>
      <ul><li>the page on Billd (its address) and what on it is yours;</li>
        <li>the original work, or where it can be seen;</li>
        <li>your name and how to reach you, and that you own the rights or act for the owner.</li></ul>
      <p>${CFG.contact?.copyright ? `Write to <a href="mailto:${esc(CFG.contact.copyright)}">${esc(CFG.contact.copyright)}</a>, or` : ""} <button class="linkbtn" type="button" id="cr-fb">send a copyright report</button>. Members can also use <b>Report</b> on any review, comment, list or profile and choose “Copyright infringement”.</p>
      ${CFG.contact?.agent ? `<h2>Designated agent</h2><p>Formal notices under the US Digital Millennium Copyright Act go to Billd's designated agent:<br>${["name", "address", "phone", "email"].map((k) => CFG.contact.agent[k]).filter(Boolean).map(esc).join("<br>")}</p>${CFG.contact.agent.registration ? `<p class="hint">Registered with the US Copyright Office's DMCA Designated Agent Directory (${esc(CFG.contact.agent.registration)}).</p>` : ""}` : ""}
      <h2>What a formal notice needs</h2>
      <p>Under 17 U.S.C. § 512(c)(3), a notice must include: your physical or electronic signature; the copyrighted work you say is infringed; the material on Billd and where it is (its address), precisely enough for us to find it; your address, phone number and email; a statement that you believe in good faith that the use isn't authorised by the owner, its agent or the law; and a statement, under penalty of perjury, that the notice is accurate and that you own the right or may act for the owner.</p>
      <h2>If your post was removed</h2>
      <p>If you believe something you posted was removed by mistake, you can send a counter-notice through the same route; we'll restore it unless the person who complained tells us they've started court proceedings.</p>
      <h2>Repeat infringers</h2>
      <p>Billd closes the accounts of members who repeatedly post material that infringes others' copyright.</p></div>`;
    $("#cr-fb").addEventListener("click", () => openFeedback({ id: "copyright", title: "Copyright report" }));
  }
  // #/terms, #/privacy, #/guidelines: the texts in web/legal/*.md, shown as plain text. Only headings (#),
  // bullets (-), **bold** and links to Billd's own pages or to https addresses are recognised; everything
  // else is escaped, so the files can't add HTML to the page.
  const LEGAL = { terms: "Terms of Use", privacy: "Privacy Policy", guidelines: "Community Guidelines" };
  function inlineMD(t) {
    let out = "", last = 0;
    for (const m of t.matchAll(/\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g)) {
      out += esc(t.slice(last, m.index));
      if (m[1] != null) out += `<b>${esc(m[1])}</b>`;
      else {
        const href = /^#\/[\w/-]*$/.test(m[3]) ? m[3] : safeUrl(m[3]);
        out += href ? `<a href="${esc(href)}"${href.startsWith("#") ? "" : ' target="_blank" rel="noopener"'}>${esc(m[2])}</a>` : esc(m[2]);
      }
      last = m.index + m[0].length;
    }
    return out + esc(t.slice(last));
  }
  function legalHTML(md) {
    const out = []; let para = [], list = null;
    const flush = () => {
      if (para.length) { out.push(`<p>${inlineMD(para.join(" "))}</p>`); para = []; }
      if (list) { out.push(`<ul>${list.map((x) => `<li>${inlineMD(x)}</li>`).join("")}</ul>`); list = null; }
    };
    for (const raw of String(md).replace(/\r/g, "").split("\n")) {
      const line = raw.trim();
      const h = /^(#{1,3})\s+(.*)$/.exec(line), li = /^[-*]\s+(.*)$/.exec(line);
      if (!line) flush();
      else if (h) { flush(); const n = h[1].length; out.push(n === 1 ? `<h1 class="h1">${inlineMD(h[2])}</h1>` : `<h${n}>${inlineMD(h[2])}</h${n}>`); }
      else if (li) { if (para.length) flush(); (list = list || []).push(li[1]); }
      else if (list && /^\s{2,}/.test(raw)) list[list.length - 1] += " " + line;  // a bullet continued on the next line
      else { if (list) flush(); para.push(line.replace(/^>\s?/, "")); }
    }
    flush();
    return out.join("\n");
  }
  async function renderLegal(name) {
    const tok = routeSeq;
    document.title = `${LEGAL[name]} · Billd`;
    pageEl().innerHTML = `<div class="wrap legal" style="padding-top:30px"><p class="hint">Loading…</p></div>`;
    let text = "";
    try { const r = await fetch(`legal/${name}.md`, { cache: "no-cache" }); if (!r.ok) throw new Error(r.status); text = await r.text(); }
    catch (e) { if (!stale(tok)) pageEl().innerHTML = `<div class="wrap legal" style="padding-top:30px"><h1 class="h1">${LEGAL[name]}</h1><p class="empty">This page couldn't be loaded. Check your connection and try again.</p></div>`; return; }
    if (stale(tok)) return;
    const draft = name === "terms" && !termsState().live;  // the Privacy Policy is in force (7 Oct 2026), the Terms from 11 Oct 2026; a draft shows while terms.live is off
    pageEl().innerHTML = `<div class="wrap legal" style="padding-top:30px">${draft ? `<p class="banner draft"><b>Draft.</b> These aren't in force yet: Billd's ${name === "terms" ? "Terms of Use are" : "Privacy Policy is"} being finalised.</p>` : ""}
      ${legalHTML(text)}
      <p class="foot-links" style="margin-top:30px">${Object.entries(LEGAL).filter(([k]) => k !== name).map(([k, n]) => `<a href="#/${k}">${n}</a>`).join(" · ")}${name === "privacy" ? ` · <a href="#/delete-account">Deleting your account</a>` : ""}</p></div>`;
  }

  // a poster with the viewer's own marks under it (seen, rating, like)
  function cell(w, extra = "", now) {
    const s = myStatus[w.id];
    const mine = s ? `${s.seen ? `<span class="seen-i" title="Seen">●</span>` : ""}${s.rating ? `<span class="stars" aria-label="${starsLabel(s.rating)}">${stars(s.rating)}</span>` : ""}${s.liked ? `<span class="heart" title="Liked">♥</span>` : ""}${s.want && !s.seen ? `<span title="Want to see">◷</span>` : ""}` : "";
    return `<div class="cell">${poster(w, now ? { now } : {})}${extra || `<div class="cell-meta">${mine}</div>`}</div>`;
  }

  // ---------------------------------------------------------------- routing
  const pageEl = () => $("#page");
  let lastRoute = null;
  const navStack = [], scrollAt = {};
  // "‹ Back" to the page the visitor came from in Billd, named; a page opened directly goes to fallback
  function backLink(fallback = "#/onstage", fallbackName = "On stage now") {
    const prev = navStack.length > 1 ? navStack[navStack.length - 2] : null;
    const name = prev == null ? fallbackName : routeName(prev);
    return `<a class="back" href="${prev == null ? fallback : "#" + esc(prev)}" data-back="${prev == null ? "" : "1"}">‹ ${esc(name)}</a>`;
  }
  function routeName(h) {
    const [a, b] = h.replace(/^\//, "").split("/").map((x) => { try { return decodeURIComponent(x); } catch (e) { return x; } });
    if (!a) return "Home";
    if (a === "onstage") return b && places[b] ? `On stage in ${cityName(metroOf(b))}` : "On stage now";
    if (a === "browse") return "Shows";
    if (a === "play") return byId[b]?.title || "Back";
    if (a === "u") return `@${b}`;
    return { spooky: "Spooky season", activity: "Activity", lists: "Lists", members: "Members", me: "My diary", list: "List", review: "Review", settings: "Settings",
             terms: "Terms of Use", privacy: "Privacy Policy", guidelines: "Community Guidelines", "delete-account": "Deleting your account" }[a] || "Back";
  }
  document.addEventListener("click", (e) => {
    const a = e.target.closest("a[data-back='1']");
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    history.back();
  });
  // ---------------------------------------------------------------- visit counts
  // Anonymous, for the team's Traffic page: a random id for this browser tab (gone when it closes), the page
  // opened (and which play, city, list or review), where the visit came from (the referring site and any
  // utm_ campaign tags on the link), the device's time zone and language, the kind of device, and whether
  // someone was signed in, never who. No IP address, cookie or account. Not counted: visitors with Do Not
  // Track or Global Privacy Control on, and the Billd team (their own testing would swamp the numbers).
  const TRACK_OFF = navigator.globalPrivacyControl === true || navigator.doNotTrack === "1" || window.doNotTrack === "1";
  function refName(u) {
    let h; try { h = new URL(u).hostname.toLowerCase(); } catch (e) { return null; }
    if (!h || h === location.hostname) return null;
    h = h.replace(/^(www|m|l|lm|mobile)\./, "");
    const known = [[/(^|\.)instagram\.com$/, "instagram"], [/(^|\.)(facebook|fb|messenger)\.com$|^fb\.me$/, "facebook"], [/(^|\.)threads\.(net|com)$/, "threads"],
      [/^t\.co$|(^|\.)(x|twitter)\.com$/, "x"], [/(^|\.)tiktok\.com$/, "tiktok"], [/(^|\.)reddit\.com$/, "reddit"], [/(^|\.)linkedin\.com$|^lnkd\.in$/, "linkedin"],
      [/(^|\.)google\./, "google"], [/(^|\.)bing\.com$/, "bing"], [/(^|\.)duckduckgo\.com$/, "duckduckgo"], [/(^|\.)yahoo\.com$/, "yahoo"]];
    for (const [re, n] of known) if (re.test(h)) return n;
    return h.slice(0, 120);
  }
  const visit = (() => {
    let sid = null;
    try { sid = sessionStorage.getItem("billd-visit"); } catch (e) { /* not kept */ }
    const first = !sid;
    if (!sid) {
      sid = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
      try { sessionStorage.setItem("billd-visit", sid); } catch (e) { /* counted as a new visit each page */ }
    }
    const q = new URLSearchParams(location.search);
    const tag = (k, n) => (q.get("utm_" + k) || "").trim().toLowerCase().slice(0, n) || null;
    const from = first ? { source: tag("source", 60), medium: tag("medium", 60), campaign: tag("campaign", 80), referrer: refName(document.referrer) } : {};
    // the campaign tags have done their job: tidy them out of the address bar
    // (and Facebook's and Instagram's own click ids, which Billd doesn't keep)
    const tidy = (k) => k.startsWith("utm_") || k === "fbclid" || k === "igshid";
    if ([...q.keys()].some(tidy)) {
      [...q.keys()].filter(tidy).forEach((k) => q.delete(k));
      history.replaceState(null, "", location.pathname + (q.toString() ? "?" + q : "") + location.hash);
    }
    return { sid, first, from };
  })();
  const track = (() => {
    let queue = [], timer = 0;
    const device = () => matchMedia("(pointer: coarse)").matches ? (Math.min(screen.width, screen.height) >= 600 ? "tablet" : "phone") : "desktop";
    const os = () => {
      const u = navigator.userAgent;
      return /iPhone|iPad|iPod/.test(u) || (/Macintosh/.test(u) && navigator.maxTouchPoints > 1) ? "iOS" : /Android/.test(u) ? "Android" : /Windows/.test(u) ? "Windows"
        : /CrOS/.test(u) ? "ChromeOS" : /Mac OS X/.test(u) ? "macOS" : /Linux/.test(u) ? "Linux" : null;
    };
    const flush = () => {
      timer = 0;
      const rows = queue; queue = [];
      if (rows.length) social.then(() => { if (S.kind !== "local" && !myRank()) return S.track(rows); }).catch(() => { /* not counted */ });
    };
    addEventListener("pagehide", () => { if (timer) { clearTimeout(timer); flush(); } });
    return (kind, page, item) => {
      if (TRACK_OFF) return;
      const row = { session: visit.sid, kind, page: String(page || "home").slice(0, 40), item: item == null || item === "" ? null : String(item).slice(0, 160), member: !!me, app: APP };
      if (visit.first && kind === "view") {
        visit.first = false;
        let tz = null; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch (e) { /* unknown */ }
        Object.assign(row, { first: true, ...visit.from, tz: tz && tz.slice(0, 60), lang: (navigator.language || "").slice(0, 20) || null, device: device(), os: os() });
      }
      queue.push(row);
      clearTimeout(timer); timer = setTimeout(flush, 2500);
    };
  })();
  // a ticket link opened: which ticket site (for the team's Traffic page)
  document.addEventListener("click", (e) => {
    const a = e.target.closest('a[rel~="sponsored"], a[data-tix]');
    if (a) { try { track("event", "tickets", new URL(a.href).hostname.replace(/^www\./, "")); } catch (err) { /* not a link */ } }
  }, true);

  // Pages load members' data asynchronously; each render checks, after every wait, that the
  // visitor hasn't moved on, so a slow page never draws over the one now showing.
  let routeSeq = 0, freshView = false;
  const stale = (tok) => tok !== routeSeq;
  function route() {
    if (!D) return;
    const tok = ++routeSeq;
    let h = location.hash.replace(/^#/, "");
    // the return from an email link (confirm sign-up, reset password) carries Supabase's
    // tokens or an error in the address; supabase-js reads them, so show the home page
    if (/(^|[&#])(access_token|error_description|error_code)=/.test(h)) {
      const q = new URLSearchParams(h.slice(h.search(/(access_token|error)/)));
      const err = q.get("error_description");
      if (err) toast("That link didn't work (it may have expired). Try logging in, or ask for a new link.");
      const recovery = q.get("type") === "recovery";
      if (recovery) setTimeout(() => toast("Choose a new password below"), 400);
      h = recovery ? "/settings" : "";
      history.replaceState(null, "", location.pathname + location.search + (h ? "#" + h : ""));
    }
    // links from before Billd: #play-id
    if (h && !h.startsWith("/")) { let id = ""; try { id = decodeURIComponent(h); } catch (e) { /* malformed */ } if (byId[id]) { location.replace(playUrl(id)); return; } }
    let parts;
    try { parts = h.replace(/^\//, "").split("/").map((x) => decodeURIComponent(x)); }
    catch (e) { $("#v-browse").hidden = true; pageEl().hidden = false; return renderNotFound(); }  // a malformed address
    const [a, b, c] = parts;
    // a tapped check-in or review nudge (#/nudge/checkin/<play> or #/nudge/review/<play>): act, then show the play
    if (a === "nudge" && byId[c]) { nudgeTapped(b, c); return; }
    const isBrowse = a === "browse";
    $("#v-browse").hidden = !isBrowse;
    pageEl().hidden = isBrowse;
    const nav = { "": "home", spooky: "spooky", browse: "browse", onstage: "onstage", lists: "lists", list: "lists", members: "members", activity: "activity" }[a || ""];
    $$(".nav a").forEach((x) => { if (x.dataset.nav === nav) x.setAttribute("aria-current", "page"); else x.removeAttribute("aria-current"); });
    const mine = me && a === "u" && b === me.username;
    const tab = a === "" || a == null ? "home" : isBrowse ? "browse" : a === "activity" ? "activity" : (a === "me" || mine) ? "me" : "";
    $$(".tabbar a").forEach((x) => { if (x.dataset.tab === tab) x.setAttribute("aria-current", "page"); else x.removeAttribute("aria-current"); });
    const key = h;
    const sameView = key === lastRoute;
    // where the visitor came from, so a page can offer "‹ Back" to it, and the scroll position to
    // return to: going back to the previous page restores both, its filters included
    let restore = null;
    if (!sameView) {
      scrollAt[lastRoute] = window.scrollY;
      if (navStack.length > 1 && navStack[navStack.length - 2] === key) { navStack.pop(); restore = scrollAt[key]; }
      else navStack.push(key);
    }
    lastRoute = key; freshView = !sameView;
    if (!sameView) track("view", a || "home", ["play", "onstage", "list", "review"].includes(a) ? b : null);
    const settle = () => { if (restore != null && !stale(tok)) requestAnimationFrame(() => window.scrollTo(0, restore)); };
    if (isBrowse) { applyBrowse(); document.title = "Shows · Billd"; if (restore != null) settle(); else if (!sameView) window.scrollTo(0, 0); return; }
    if (!sameView) window.scrollTo(0, 0);
    const go = {
      "": renderHome, spooky: renderSpooky, onstage: () => renderOnStage(b), play: () => renderPlay(b), u: () => renderProfile(b, c), me: renderMe,
      lists: renderLists, list: () => renderList(b), review: () => renderReview(b), members: renderMembers,
      activity: () => renderActivity(b), settings: renderSettings, about: renderAbout, admin: () => renderAdmin(b),
      credits: renderCredits, copyright: renderCopyright, "delete-account": () => renderDeleteAccount(b),
      terms: () => renderLegal("terms"), privacy: () => renderLegal("privacy"), guidelines: () => renderLegal("guidelines"),
    }[a || ""] || renderNotFound;
    Promise.resolve(go()).then(settle).catch((e) => { console.error(e); if (stale(tok)) return; pageEl().innerHTML = `<div class="wrap"><p class="empty">${e?.code === "no_copy" ? esc(e.message) : `Something went wrong: ${esc(e.message)}`}</p></div>`; });
  }
  window.addEventListener("hashchange", route);
  // iPhone app: drag from the left edge to go back a page, as in Safari (owner, 8 Nov 2026). The app's pan
  // recogniser (BilldViewController.swift) reports each step here. The page (not the header or the tab bar)
  // follows the finger; let go past 70 points, or flick, and it slides off to the right while the page before
  // slides in from the left (owner, 16 Dec 2026: the page moves, no arrow). A short drag springs back; with
  // nowhere to go back to, the page only gives a little. Billd's own page list first, the web view's history
  // when that has nothing (a page opened from a link or a notification). Not while a window is open.
  if (APP && N.platform === "ios") {
    let can = false, busy = false;
    const GO = 70, FLICK = 600, EASE = "cubic-bezier(.2,.8,.2,1)";
    const panes = () => [$("#main"), $("#foot")].filter(Boolean);
    const openDialog = () => [...document.querySelectorAll("dialog[open]")].some((d) => d.getClientRects().length);
    const set = (x, ms = 0, extra = {}) => panes().forEach((el) => {
      el.style.transition = ms ? `transform ${ms}ms ${EASE}, opacity ${ms}ms ${EASE}` : "none";
      el.style.transform = x ? `translate3d(${x}px,0,0)` : "";
      el.style.opacity = extra.opacity ?? "";
      el.classList.toggle("swiping", !!x);
    });
    const later = (ms) => new Promise((ok) => setTimeout(ok, ms));
    const frame = () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
    window.billdEdgeSwipe = async (phase, dx, y, vx = 0) => {
      if (busy) return;
      if (phase === "start") can = !openDialog() && (navStack.length > 1 || history.length > 1);
      const d = Math.max(dx, 0), x = can ? d : Math.min(d * 0.15, 24);
      if (phase === "start" || phase === "move") return set(x);
      if (phase === "end" && can && (d >= GO || (vx > FLICK && d > 16))) {
        busy = true;
        const w = window.innerWidth;
        set(w, Math.max(120, Math.min(260, ((w - d) / Math.max(vx, 900)) * 1000)));
        await later(200);
        const moved = new Promise((ok) => { window.addEventListener("hashchange", ok, { once: true }); setTimeout(ok, 600); });
        panes().forEach((el) => { el.style.opacity = "0"; });
        history.back();
        await moved; await frame();
        set(-w * 0.3, 0, { opacity: "0.6" });
        await frame();
        set(0, 260);
        await later(280);
        set(0); busy = false;
        return;
      }
      set(0, 220);
    };
  }
  function renderNotFound() {
    document.title = "Billd";
    pageEl().innerHTML = `<div class="wrap"><h1 class="h1" style="margin-top:40px">That page isn't on the bill.</h1><p><a class="linkbtn" href="#/">Go to the home page</a></p></div>`;
  }
  const signedIn = () => !!me;
  function requireMe(why) {
    if (signedIn()) return true;
    openAuth(S.kind === "local" ? "in" : "up", why);
    return false;
  }

  // ---------------------------------------------------------------- top bar
  function renderAcct() {
    const el = $("#acct");
    if (me && S.kind !== "local") {
      const name = me.display_name || cap(me.username) || "?";
      el.innerHTML = `${myRank() ? `<a class="btn ghost sm acct-admin" href="#/admin">Admin</a>` : ""}<button class="btn sm" type="button" data-log>+ Log</button>`
        + `<span class="acct-menu"><button class="avatar${avatarSrc(me) ? " has-photo" : ""}" type="button" id="acct-btn" style="--hue:${hash(me.username || "") % 360}" aria-haspopup="menu" aria-expanded="false" aria-controls="acct-pop" aria-label="${esc(name)}: your account" data-initial="${esc(name.trim()[0] || "?")}">${avatarFace(me)}</button>`
        + `<div class="acct-pop" id="acct-pop" role="menu" hidden><div class="who">@${esc(me.username)}</div><a role="menuitem" href="#/u/${esc(me.username)}">Your profile and diary</a>${myRank() ? `<a role="menuitem" href="#/admin">Admin</a>` : ""}<a role="menuitem" href="#/settings">Settings</a><button role="menuitem" type="button" data-logout>Log out</button></div></span>`;
    } else if (S.kind === "local") {
      el.innerHTML = `<button class="btn sm" type="button" data-log>+ Log</button>${avatar(S.me())}`;
    } else {
      el.innerHTML = `<button class="btn ghost sm" type="button" data-auth-open="in">Log in</button><button class="btn sm" type="button" data-auth-open="up">Join</button>`;
    }
  }
  // the menu under your picture: profile, Settings, Log out
  const acctMenu = (open) => {
    const pop = $("#acct-pop"), btn = $("#acct-btn"); if (!pop || !btn) return;
    pop.hidden = !open; btn.setAttribute("aria-expanded", String(open));
    if (open) pop.querySelector("[role=menuitem]")?.focus();
  };
  document.addEventListener("click", (e) => { if (!e.target.closest(".acct-menu")) acctMenu(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && $("#acct-pop") && !$("#acct-pop").hidden) { acctMenu(false); $("#acct-btn")?.focus(); } });
  window.addEventListener("hashchange", () => acctMenu(false));
  $("#acct").addEventListener("click", (e) => {
    if (e.target.closest("#acct-btn")) return acctMenu($("#acct-pop").hidden);
    if (e.target.closest("#acct-pop [role=menuitem]")) acctMenu(false);
    const a = e.target.closest("[data-auth-open]"); if (a) return openAuth(a.dataset.authOpen);
    if (e.target.closest("[data-log]")) openLog(null);
  });
  $("#tab-log").addEventListener("click", () => openLog(null));
  if (matchMedia("(max-width: 600px)").matches) $("#q").placeholder = "Search shows";
  $("#search-form").addEventListener("submit", (e) => { e.preventDefault(); goSearch($("#q").value); });
  let qt;
  $("#q").addEventListener("input", (e) => { clearTimeout(qt); qt = setTimeout(() => goSearch(e.target.value, true), 160); });
  function goSearch(text, live) {
    state.q = fold(text).split(/\s+/).filter(Boolean); state.shown = 60;
    if (!location.hash.startsWith("#/browse")) { if (!text.trim() && live) return; location.hash = "#/browse"; }
    else applyBrowse();
  }

  // ---------------------------------------------------------------- home
  const ICONS = {
    eye: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5C6.5 5 2.4 9.2 1 12c1.4 2.8 5.5 7 11 7s9.6-4.2 11-7c-1.4-2.8-5.5-7-11-7Zm0 11.5a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9Zm0-2.3a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4Z"/></svg>`,
    heart: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7.5-4.6-10-9.3C.4 8.4 2.4 4 6.5 4c2.3 0 3.9 1.3 5.5 3.2C13.6 5.3 15.2 4 17.5 4c4.1 0 6.1 4.4 4.5 7.7C19.5 16.4 12 21 12 21Z"/></svg>`,
    clock: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm1 10.6 3.6 2.1-1 1.7-4.6-2.7V6h2Z"/></svg>`,
    lines: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h18v2.5H3zM3 9h13v2.5H3zM3 14h18v2.5H3zM3 19h10v2.5H3z"/></svg>`,
    star: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2 3 6.6 7.2.8-5.4 4.9 1.5 7.1L12 17.8l-6.3 3.6 1.5-7.1L1.8 9.4 9 8.6Z"/></svg>`,
    cal: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 2h2v3h6V2h2v3h3a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h3Zm-2 8v10h14V10Z"/></svg>`,
    grid: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3h8v8H3zm10 0h8v8h-8zM3 13h8v8H3zm10 0h8v8h-8z"/></svg>`,
    ticket: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v3a3 3 0 0 0 0 6v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a3 3 0 0 0 0-6Zm11 1v2h2V7Zm0 4v2h2v-2Zm0 4v2h2v-2Z"/></svg>`,
  };
  const onNow = () => works.filter((w) => w._now).sort((a, b) => (popular[b.id] || 0) - (popular[a.id] || 0) || b._pop - a._pop);
  // The landing stage: house curtains part, a spotlight finds the floor, the words sit in its light
  // Halloween (October, through the 31st, in the visitor's own time): candle-warm stage lights, a few bats
  // crossing the stage, a pumpkin by the logo and a row of spooky shows on the home page. Off by itself on 1 November.
  const HALLOWEEN = (() => { const d = new Date(); return d.getMonth() === 9; })();
  // "What's happening in Detroit": a link on the home page for visitors whose device is on Detroit time
  // (Michigan phones report America/Detroit), or whose city on Billd is Detroit because they chose it or
  // "Use my location" found it (Windows often reports Michigan as plain Eastern time, America/New_York).
  // No location prompt and no lookup. ?detroit in the address shows it anywhere, to preview it.
  const DETROIT_TZ = (() => {
    let tz = ""; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) { /* an old browser */ }
    return tz === "America/Detroit" || /[?&]detroit\b/.test(location.search);
  })();
  function isDetroiter() {
    if (DETROIT_TZ) return true;
    const c = store.get(CITY_KEY, null);
    if (!c || typeof c.id !== "string" || (c.by !== "chosen" && c.by !== "located")) return false;
    if (c.id === "wd-detroit") return true;
    try { return metroOf(c.id) === "wd-detroit"; } catch (e) { return false; }  // a suburb kept from before
  }
  // the Spirit of Detroit (Marshall Fredericks, 1958; public domain), from an illustration made for Billd (icons/spirit.png),
  // tucked into the side of the stage: an Easter egg for Detroiters, so no words beside it (screen readers still hear where it goes)
  const SPIRIT = `<img src="icons/spirit.png" alt="" width="70" height="56">`;
  const detroitHTML = () => !isDetroiter() ? "" : `<a class="detroit" href="${APP ? "https://billd.theater/detroit/" : "detroit/"}"${APP ? ' target="_blank" rel="noopener"' : ""} aria-label="What's happening in Detroit this week">${SPIRIT}</a>`;
  // "What's happening in New York": the same for New Yorkers, the Statue of Liberty (Bartholdi, 1886; public domain) from an
  // illustration made for Billd (icons/liberty.png), on the other side of the stage. Shown when the visitor's city on Billd is
  // New York because they chose it or "Use my location" found it (homeCity, CITY_KEY), not from the time zone, which New York
  // shares with the whole East Coast. ?nyc in the address shows it anywhere, to preview it.
  const NYC_PREVIEW = /[?&]nyc\b/.test(location.search);
  const LIBERTY = `<img src="icons/liberty.png" alt="" width="63" height="64">`;
  // New York is the city in the city bar: the one picked (or found by location), else the time-zone guess,
  // as the bar shows it. A city picked elsewhere wins over the guess.
  function isNewYorker() {
    if (NYC_PREVIEW) return true;
    try { return homeCity(cityCounts(onNow()))?.id === "new_york"; } catch (e) { return false; }  // before the plays load
  }
  const nycHTML = () => !isNewYorker() ? "" : `<a class="nyc" href="${APP ? "https://billd.theater/nyc/" : "nyc/"}"${APP ? ' target="_blank" rel="noopener"' : ""} aria-label="What's happening in New York this week">${LIBERTY}</a>`;
  if (HALLOWEEN) {
    document.documentElement.classList.add("season-halloween");
    $(".nav")?.insertAdjacentHTML("afterbegin", `<a href="#/spooky" data-nav="spooky" class="nav-spooky">Spooky season</a>`);
  }
  const BAT = `<svg viewBox="0 0 64 28" aria-hidden="true"><path d="M32 9c1.4-3 3-4 3-4s.2 2.6 1.2 3.4C40 6 46 1 64 3c-6 2-9 6-10 11-3-2-7-2-10 1-1.5-2-4-3-6-1-1-1.6-3-2.4-6-2.4s-5 .8-6 2.4c-2-2-4.5-1-6 1-3-3-7-3-10-1C9 9 6 5 0 3c18-2 24 3 27.8 5.4C28.8 7.6 29 5 29 5s1.6 1 3 4z"/></svg>`;
  // The curtains open and the lights come up the first time the home page is shown in a visit; after that
  // (back from another page, or a reload in the same tab) the stage starts as it ends, open and settled.
  let stagePlayed = false; try { stagePlayed = sessionStorage.getItem("billd-stage") === "1"; } catch (e) { /* storage blocked */ }
  function stageHTML(copy) {
    return `<div class="stage${stagePlayed ? " instant settled" : ""}">
          <div class="st-back" aria-hidden="true"></div><div class="st-beam" aria-hidden="true"></div>
          <div class="st-floor" aria-hidden="true"></div><div class="st-pool" aria-hidden="true"></div>
          <div class="st-copy">${copy}</div>
          <div class="st-seats" aria-hidden="true"></div>
          <div class="st-drape l" aria-hidden="true"></div><div class="st-drape r" aria-hidden="true"></div><div class="st-valance" aria-hidden="true"></div>${detroitHTML()}${nycHTML()}
          ${HALLOWEEN ? `<div class="st-moon" aria-hidden="true"></div><div class="st-webs" aria-hidden="true"><i></i><i></i></div>
          <div class="st-lanterns" aria-hidden="true"><i></i><i></i></div>
          <div class="st-bats" aria-hidden="true">${`<i>${BAT}</i>`.repeat(5)}</div>` : ""}
        </div>`;
  }
  // once the curtains are open and the lights are up (about 2.5 s), the stage shrinks to a band and the
  // rows below rise into view; at once for reduced motion. Not if the visitor has already scrolled down.
  function settleStage() {
    const st = pageEl().querySelector(".hero .stage");
    if (!st) return;
    if (!stagePlayed) { stagePlayed = true; try { sessionStorage.setItem("billd-stage", "1"); } catch (e) { /* this visit only */ } }
    if (st.classList.contains("instant")) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    setTimeout(() => { if (st.isConnected && window.scrollY < 40) st.classList.add("settled"); }, still ? 0 : 2700);
  }
  async function renderHome() {
    const tok = routeSeq;
    document.title = "Billd: a diary for theatregoers";
    const now = onNow();
    const intro = !me || S.kind === "local" ? `
      <section class="hero${APP ? " hero-app" : ""}">
        ${stageHTML(`<h1>Your <em>show biz.</em></h1>
            <p>Every play you've watched, from your first school trip to last night's preview, kept in one place, with the plays of every culture and era to browse between curtains.</p>
            <div class="acts">${S.kind === "local" ? `<button class="btn" type="button" data-log>Log a show</button>` : `<button class="btn" type="button" data-auth-open="up">Join Billd</button>`}
              ${APP && S.kind !== "local" ? `<button class="btn ghost" type="button" data-auth-open="in">Log in</button>` : `<a class="btn ghost" href="#/onstage">What's on now</a>`}</div>`)}
        <div class="lets" aria-label="What you can do on Billd">
          <a class="let" href="#/onstage">${ICONS.ticket}<p><b>What's on</b><span>Tonight, near you</span></p></a>
          <button class="let" type="button" data-log>${ICONS.cal}<p><b>Log it</b><span>Every show you see</span></p></button>
          <a class="let" href="#/activity/everyone">${ICONS.lines}<p><b>Review it</b><span>One line or a full notice</span></p></a>
          <a class="let" href="#/browse">${ICONS.grid}<p><b>Every play</b><span>Sophocles to this season</span></p></a>
        </div>
        ${S.kind === "local" ? `<p class="banner"><b>Preview mode.</b> Your diary is saved on this device. Member accounts, following and shared reviews switch on when Billd's server is connected.</p>` : ""}
      </section>` : `<section class="hero hero-member">${stageHTML(`<h1>Welcome back, <em>${who(me)}.</em></h1>
            <div class="acts"><button class="btn" type="button" data-log>Log a show</button><a class="btn ghost" href="#/onstage">What's on now</a>
              <a class="btn ghost" href="#/u/${esc(me.username)}/diary">Your diary</a></div>`)}</section>`;
    const feedHome = look.has("feed") && me && S.kind !== "local";
    const circleHome = !feedHome && !!me && S.kind !== "local";
    const ahead = signedIn() ? comingUp() : [];
    const sec = {
      feed: feedHome ? `<section class="feed-home"><div class="fh-head"><h1 class="h1">Hello, <em>${who(me)}</em></h1>
          <div class="acts"><button class="btn" type="button" data-log>Log a show</button><a class="btn ghost" href="#/onstage">What's on now</a><a class="btn ghost" href="#/u/${esc(me.username)}/diary">Your diary</a></div>${detroitHTML()}${nycHTML()}</div>
          <div class="sec-head"><h2 id="fh-title">From the people you follow</h2><a href="#/activity">All activity →</a></div>
          <ul class="feed" id="home-feed"><li class="hint">Loading…</li></ul></section>` : "",
      // members: the people they follow come first, what they've seen, loved and want to see (owner, 16 Dec 2026)
      circle: circleHome ? `<section class="sec circle" id="home-circle"><div class="sec-head"><h2>Your friends</h2><a href="#/activity">All activity →</a></div>
          <div id="circle-body"><p class="hint">Loading…</p></div></section>` : "",
      plans: ahead.length ? `<section class="sec" id="home-plans"><div class="sec-head"><h2>Coming up</h2></div><ul class="stubs">${ahead.map(planStubHTML).join("")}</ul></section>` : "",
      // the app opens on the member's own diary (App Store guideline 4.2: a diary, not a page of ticket links)
      diary: APP && signedIn() ? `<section class="sec" id="home-diary"><div class="sec-head"><h2>Recently in your diary</h2><a href="#/u/${esc((me || S.me()).username)}/diary">Diary →</a></div><div class="scraps" id="home-diary-row"><p class="hint">Loading…</p></div></section>` : "",
      onstage: homeOnstageHTML(now),
      spooky: HALLOWEEN && spooky().length >= 3 ? `<section class="sec spooky-band"><div class="sec-head"><h2>Spooky season on stage</h2><a href="#/spooky">See all →</a></div>
        <p class="lead">Ghosts, witches and things that go bump in the night, on stage now.</p>
        <div class="row-scroll" style="margin-top:14px">${spooky().slice(0, 18).map((w) => cell(w)).join("")}</div></section>` : "",
      pop: `<section class="sec" id="home-pop" hidden><div class="sec-head"><h2>Popular on Billd this week</h2></div><div class="row-scroll" id="home-pop-row"></div></section>`,
      friends: `<section class="sec" id="home-friends" hidden><div class="sec-head"><h2>New from friends</h2><a href="#/activity">More →</a></div><div class="row-scroll" id="home-friends-row"></div></section>`,
      rev: `<section class="sec" id="home-rev" hidden><div class="sec-head"><h2>${signedIn() ? "Recent reviews" : "What theatregoers are saying"}</h2><a href="#/activity/everyone">More →</a></div><ul class="reviews" id="home-rev-list"></ul></section>`,
      explore: `<section class="sec"><div class="sec-head"><h2>Explore the archive</h2><a href="#/browse">Browse ${works.length.toLocaleString()} plays →</a></div>
        <p class="lead">Plays from every culture and era, from Sophocles to this season, with where and when they were staged.</p>
        <div class="row-scroll" style="margin-top:16px">${classics().map((w) => cell(w)).join("")}</div></section>`,
    };
    const order = feedHome ? ["spooky", "feed", "plans", "onstage", "pop", "explore"]
      : circleHome ? (APP ? ["circle", "plans", "spooky", "onstage", "diary", "rev", "pop", "explore"] : ["circle", "plans", "spooky", "onstage", "rev", "pop", "explore"])
      : APP ? ["plans", "spooky", "diary", "friends", "rev", "onstage", "pop", "explore"] : ["plans", "spooky", "onstage", "rev", "pop", "friends", "explore"];
    pageEl().innerHTML = `<div class="wrap">${whereBarHTML(now)}${feedHome ? "" : intro}${order.map((k) => sec[k]).join("")}</div>`;
    if (feedHome) {
      // friends first; when they haven't logged anything yet, everyone's latest
      (async () => {
        try {
          let [lg, mk] = await Promise.all([S.feed(40), S.recentMarks(40, { friends: true }).catch(() => [])]);
          let mine = notBlocked(withMarks(lg.filter((l) => byId[l.play_id]), mk));
          if (!mine.length) {
            [lg, mk] = await Promise.all([S.recentLogs(40), S.recentMarks(40, { friends: false }).catch(() => [])]);
            mine = notBlocked(withMarks(lg.filter((l) => byId[l.play_id]), mk));
            if ($("#fh-title")) $("#fh-title").textContent = "Latest on Billd";
          }
          if (stale(tok) || !$("#home-feed")) return;
          $("#home-feed").innerHTML = mine.length ? mine.slice(0, 25).map(feedItem).join("") : `<li class="empty">Nothing yet. <button class="linkbtn" type="button" data-log>Log a show</button> to start.</li>`;
        } catch (e) { if (!stale(tok) && $("#home-feed")) $("#home-feed").innerHTML = `<li class="empty">${esc(e.message)}</li>`; }
      })();
    } else settleStage();
    if (circleHome) fillCircle(tok, now);
    setTimeout(maybeGeoCheckin, 1500);  // at the theatre for a show planned today? (opt-in)
    // members' activity fills in as it arrives
    if (sec.diary) {
      const who0 = me || S.me();
      S.logsForUser(who0.id).then((logs) => {
        if (stale(tok) || !$("#home-diary-row")) return;
        const recent = logs.filter((l) => byId[l.play_id]).slice(0, 6);
        $("#home-diary-row").innerHTML = recent.length ? recent.map((l) => scrapHTML(l, true)).join("")
          : `<p class="empty">Nothing logged yet. <button class="linkbtn" type="button" data-log>Log the last show you saw.</button></p>`;
      }).catch(() => { if ($("#home-diary-row")) $("#home-diary-row").innerHTML = `<p class="empty">Your diary couldn't be loaded. Check your connection.</p>`; });
    }
    try {
      const pop = Object.keys(popular).map((id) => byId[id]).filter(Boolean).slice(0, 18);
      if (pop.length >= 4) { $("#home-pop-row").innerHTML = pop.map((w) => cell(w)).join(""); $("#home-pop").hidden = false; }
      if (me && S.kind !== "local" && !circleHome) {
        const [lg, mk] = await Promise.all([S.feed(30), S.recentMarks(30, { friends: true }).catch(() => [])]);
        const feed = notBlocked(withMarks(lg.filter((l) => byId[l.play_id]), mk.filter((m) => m.seen)).filter((l) => l.user_id !== me.id));
        if (stale(tok)) return;
        if (feed.length) {
          $("#home-friends-row").innerHTML = feed.slice(0, 18).map((l) => cell(byId[l.play_id], `<div class="cell-meta">${avatar(l.profile, "sm")}${l.rating ? `<span class="stars">${stars(l.rating)}</span>` : ""}${l.liked ? `<span class="heart">♥</span>` : ""}</div>`)).join("");
          $("#home-friends").hidden = false;
        }
      }
      const revs = notBlocked((await S.recentReviews(6)).filter((l) => byId[l.play_id]));
      if (stale(tok)) return;
      if (revs.length && S.kind !== "local") { $("#home-rev-list").innerHTML = revs.map((l) => reviewHTML(l)).join(""); $("#home-rev").hidden = false; }
    } catch (e) { console.warn(e); }
  }
  // ---------------------------------------------------------------- your friends (the members' home)
  // What the people a member follows want to see, loved and did lately, so they can see what their group
  // thinks is good and who to go with. Shows on near the member come first, then those on anywhere.
  const firstNames = (ps, max = 2) => {
    const n = ps.map((p) => esc(p.display_name?.split(" ")[0] || p.username || "?"));
    if (n.length > max) return `${n.slice(0, max).join(", ")} and ${n.length - max} more`;
    return n.length > 1 ? `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}` : n[0] || "";
  };
  const avStack = (ps) => `<span class="avs">${ps.slice(0, 4).map((p) => avatar(p, "sm")).join("")}</span>`;
  function circleGroups(marks, now) {
    const hc = homeCity(cityCounts(now)), near = new Set(hc ? cityShows(now, hc.id).map((w) => w.id) : []);
    const by = new Map();
    marks.forEach((m) => { if (byId[m.play_id] && m.profile) { if (!by.has(m.play_id)) by.set(m.play_id, []); by.get(m.play_id).push(m); } });
    const rank = (w) => (near.has(w.id) ? 2 : w._now ? 1 : 0);
    const want = [], loved = [];
    by.forEach((ms, id) => {
      const w = byId[id];
      const wa = ms.filter((m) => m.want && !m.seen).map((m) => m.profile);
      const lv = ms.filter((m) => m.seen && (m.liked || (m.rating || 0) >= 8));
      if (wa.length) want.push({ w, who: wa, me: !!myStatus[id]?.want && !myStatus[id]?.seen, at: rank(w) });
      if (lv.length) {
        const rs = lv.filter((m) => m.rating).map((m) => m.rating);
        loved.push({ w, who: lv.map((m) => m.profile), avg: rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : 0, seen: !!myStatus[id]?.seen, at: rank(w) });
      }
    });
    want.sort((a, b) => b.at - a.at || b.who.length - a.who.length || (b.me - a.me));
    loved.sort((a, b) => b.at - a.at || b.who.length - a.who.length || b.avg - a.avg);
    return { want, loved, hc, near };
  }
  async function fillCircle(tok, now) {
    const body = () => !stale(tok) && $("#circle-body");
    try {
      const [fol, marks, lg] = await Promise.all([S.following(me.id), S.friendsMarks().catch(() => []), S.feed(40).catch(() => [])]);
      if (!body()) return;
      if (!fol.length) {
        body().innerHTML = `<div class="circle-empty"><p><b>Billd is better with friends.</b> Follow the people you see shows with, and this is where you'll find what they've seen, what they loved and what they want to see next.</p>
          <div class="acts"><a class="btn" href="#/members">Find people</a><button class="btn ghost" type="button" data-invite>Invite a friend</button></div></div>`;
        return;
      }
      const g = circleGroups(notBlocked(marks), now);
      const nearTag = (w) => g.near.has(w.id) ? `<span class="ctag now">In ${esc(cityName(g.hc.id))}</span>` : "";
      const wantRow = g.want.slice(0, 18).map((x) => cell(x.w, `<div class="cell-meta">${avStack(x.who)}</div>
          <div class="cell-cap">${x.me ? `<b>You and ${firstNames(x.who)}</b> want to see it` : `${firstNames(x.who)} ${x.who.length > 1 ? "want" : "wants"} to see it`}</div>${nearTag(x.w)}`, x.w._now)).join("");
      const lovedRow = g.loved.slice(0, 18).map((x) => cell(x.w, `<div class="cell-meta">${avStack(x.who)}${x.avg ? `<span class="stars" aria-label="${starsLabel(Math.round(x.avg))}">${stars(Math.round(x.avg))}</span>` : `<span class="heart">♥</span>`}</div>
          <div class="cell-cap">${firstNames(x.who)} loved it${x.seen ? " too" : ""}</div>${nearTag(x.w)}`, x.w._now)).join("");
      const feed = notBlocked(withMarks(lg.filter((l) => byId[l.play_id] && l.user_id !== me.id), marks.filter((m) => m.seen))).slice(0, 8);
      body().innerHTML = (wantRow ? `<h3 class="circle-h">Your friends want to see</h3>${g.want.some((x) => x.me) ? `<p class="hint circle-sub">Looking for someone to go with? <b>You and…</b> means it's on your list too.</p>` : ""}<div class="row-scroll">${wantRow}</div>` : "")
        + (lovedRow ? `<h3 class="circle-h">Your friends loved</h3><div class="row-scroll">${lovedRow}</div>` : "")
        + (feed.length ? `<h3 class="circle-h">Lately</h3><ul class="feed">${feed.map(feedItem).join("")}</ul>` : "")
        || `<p class="empty">The ${plural(fol.length, "person", "people")} you follow ${fol.length > 1 ? "haven't" : "hasn't"} logged or marked a show yet. <a href="#/members">Find more people</a></p>`;
    } catch (e) { if (body()) body().innerHTML = `<p class="empty">Your friends' shows couldn't be loaded. ${esc(e.message)}</p>`; }
  }
  function nowWhere(w) {
    const rs = w._runs.filter((r) => r.st);
    const cities = [...new Set(rs.map((r) => r.place && cityName(r.place)).filter(Boolean))];
    const d = rs.find((r) => r.district)?.district;
    return d && cities.length === 1 ? d : cities.length > 2 ? `${cities.slice(0, 2).join(", ")} +${cities.length - 2}` : cities.join(", ");
  }
  // the Halloween row: ghosts, witches, vampires and other gothic shows on now or soon
  const SPOOKY = /\b(dracula|frankenstein|phantom|ghosts?|haunt\w*|witch(es)?|wicked|vampires?|zombies?|macbeth|sweeney todd|little shop of horrors|rocky horror|beetlejuice|addams|carrie|evil dead|woman in black|jekyll|coraline|sleepy hollow|nightmare|exorcis\w*|monsters?|halloween|hocus pocus|blithe spirit|turn of the screw|crucible|gaslight|dorian gray|poltergeist|creepy|spooky|scream|gothic)\b/i;
  const NOT_SPOOKY = /mariupol|the lion, the witch|^the monsters$/i;  // "ghosts", "witch" or "monsters" in the title, but not Halloween fare (The Monsters is a family drama)
  const spooky = () => onNow().filter((w) => SPOOKY.test(w.title) && !NOT_SPOOKY.test(w.title));
  function renderSpooky() {
    if (!HALLOWEEN) return renderNotFound();
    document.title = "Spooky season · Billd";
    const list = spooky();
    pageEl().innerHTML = `<div class="wrap"><section class="sec spooky-band spooky-page"><h1 class="h1">Spooky season on stage</h1>
      <p class="lead">Ghosts, witches, vampires and things that go bump in the night: ${list.length.toLocaleString()} shows on stage now.</p></section>
      <section class="sec"><div class="grid">${list.map((w) => cell(w, `<div class="cell-cap">${esc(nowWhere(w))}</div>`)).join("") || `<p class="empty">Nothing spooky listed right now.</p>`}</div></section></div>`;
  }
  let classicsCache;
  function classics() {
    if (classicsCache) return classicsCache;
    // a spread of eras and traditions, the most staged of each
    const seen = new Set(), out = [];
    const pool = works.filter((w) => w._n >= 3 && w.source === "curated").sort((a, b) => b._n - a._n);
    for (const w of pool) { const k = w.tradition || w.era; if (seen.has(k)) continue; seen.add(k); out.push(w); if (out.length >= 18) break; }
    return (classicsCache = out);
  }

  // ---------------------------------------------------------------- your city
  // The home page's "On stage" row starts in the visitor's city: the one they chose (kept on this device), else a
  // guess from the browser's time zone, worked out here (no location service), else everywhere. "Use my location"
  // asks the browser only when tapped and keeps just the nearest city's id, never the coordinates.
  const CITY_KEY = "billd-city", LOOKUPS_KEY = "billd-cities-v1", DAY = 864e5;
  // Zones whose city is a fair guess for someone set to them: the zone's own city (where the zone covers a wide
  // area, its main city), as coordinates so the city with shows is found whatever its id in the data
  const TZ_AT = {
    "America/New_York": [40.71, -74.01], "US/Eastern": [40.71, -74.01], "America/Detroit": [42.33, -83.05], "US/Michigan": [42.33, -83.05],
    "America/Chicago": [41.88, -87.63], "US/Central": [41.88, -87.63], "America/Los_Angeles": [34.05, -118.24], "US/Pacific": [34.05, -118.24],
    "America/Denver": [39.74, -104.99], "America/Phoenix": [33.45, -112.07], "America/Toronto": [43.65, -79.38], "America/Vancouver": [49.28, -123.12],
    "America/Mexico_City": [19.43, -99.13], "America/Sao_Paulo": [-23.55, -46.63], "America/Argentina/Buenos_Aires": [-34.6, -58.38],
    "Europe/London": [51.51, -0.13], "Europe/Dublin": [53.35, -6.26], "Europe/Paris": [48.86, 2.35], "Europe/Berlin": [52.52, 13.4],
    "Europe/Madrid": [40.42, -3.7], "Europe/Rome": [41.9, 12.5], "Europe/Vienna": [48.21, 16.37], "Europe/Amsterdam": [52.37, 4.9],
    "Europe/Brussels": [50.85, 4.35], "Europe/Zurich": [47.37, 8.54], "Europe/Stockholm": [59.33, 18.07], "Europe/Oslo": [59.91, 10.75],
    "Europe/Copenhagen": [55.68, 12.57], "Europe/Helsinki": [60.17, 24.94], "Europe/Warsaw": [52.23, 21.01], "Europe/Prague": [50.08, 14.44],
    "Europe/Budapest": [47.5, 19.04], "Europe/Athens": [37.97, 23.73], "Europe/Lisbon": [38.72, -9.14], "Europe/Istanbul": [41.01, 28.98],
    "Europe/Moscow": [55.76, 37.62], "Asia/Tokyo": [35.68, 139.69], "Asia/Seoul": [37.57, 126.98], "Asia/Hong_Kong": [22.32, 114.17],
    "Asia/Singapore": [1.29, 103.85], "Australia/Sydney": [-33.87, 151.21], "Australia/Melbourne": [-37.81, 144.96],
    "Pacific/Auckland": [-36.85, 174.76], "Africa/Johannesburg": [-26.2, 28.05], "Africa/Cairo": [30.04, 31.24],
  };
  // The city and the lookups are also kept in the app's native storage (N.prefs): iOS writes the web view's
  // localStorage to disk lazily, so a city chosen just before the app was closed could be lost (owner, 8 Nov 2026).
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } },
    set(k, v) { N.prefs.set(k, JSON.stringify(v)); },
  };
  // the native copy, when the web view's storage came back without it: then redraw the home page's city
  if (APP) [CITY_KEY, LOOKUPS_KEY].forEach((k) => {
    let has = false; try { has = localStorage.getItem(k) != null; } catch (e) { /* restore */ }
    if (!has) N.prefs.restore(k).then((v) => { if (v != null && k === CITY_KEY && works.length) refreshHomeOnstage(); });
  });
  // how many shows are on now (or soon) in each city, its suburbs counted in (metroOf)
  function cityCounts(now) {
    const counts = {};
    now.forEach((w) => new Set(w._runs.filter((r) => r.st && r.place).map((r) => metroOf(r.place))).forEach((p) => (counts[p] = (counts[p] || 0) + 1)));
    return counts;
  }
  const km = (a1, o1, a2, o2) => {
    const r = Math.PI / 180, x = Math.sin((a2 - a1) * r / 2) ** 2 + Math.cos(a1 * r) * Math.cos(a2 * r) * Math.sin((o2 - o1) * r / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(x));
  };
  // the city with shows nearest a point, within `within` km; a borough listed beside its city (a few km apart)
  // gives way to whichever of them has more shows
  function nearestCity(lat, lon, counts, within) {
    const near = Object.keys(counts).map((id) => ({ id, d: places[id]?.lat != null && places[id]?.lon != null ? km(lat, lon, places[id].lat, places[id].lon) : Infinity }))
      .filter((x) => x.d <= within).sort((a, b) => a.d - b.d);
    if (!near.length) return null;
    return near.filter((x) => x.d <= near[0].d + 5).sort((a, b) => counts[b.id] - counts[a.id])[0].id;
  }
  function tzCity(counts) {
    let tz = ""; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) { /* no guess */ }
    const at = TZ_AT[tz];
    return at ? nearestCity(at[0], at[1], counts, 40) : null;
  }
  // {id, by}: by "chosen" (id "" is everywhere, chosen), "located" or "tz"; null when there is no city to show
  function homeCity(counts) {
    const c = store.get(CITY_KEY, null), cid = c && typeof c.id === "string" && c.id ? metroOf(c.id) : "";  // a suburb kept from before: its city
    // a chosen city stays chosen while it has nothing on (or before the listings load): it is never swapped for a guess
    if (c && typeof c.id === "string" && (cid === "" || counts[cid] || places[cid])) return cid ? { id: cid, by: c.by === "located" ? "located" : "chosen" } : null;
    const id = tzCity(counts);
    return id ? { id, by: "tz" } : null;
  }
  // Cities the visitor keeps looking up: each lookup (choosing the city on the On stage page, or opening its page)
  // is a timestamp on this device (lookups under 30 minutes apart count once, so it takes separate visits).
  // Two or more in 30 days put the city first in the drop-down until 7 days after the latest one.
  function lookups() {
    const L = store.get(LOOKUPS_KEY, {}), out = {}, cut = Date.now() - 30 * DAY;
    if (L && typeof L === "object") for (const [id, ts] of Object.entries(L)) {
      const keep = Array.isArray(ts) ? ts.filter((t) => typeof t === "number" && t > cut).slice(-10) : [];
      if (keep.length) out[id] = keep;
    }
    return out;
  }
  function noteLookup(id) {
    const L = lookups();
    const t = Date.now(), prev = L[id] || [];
    L[id] = prev.length && t - prev[prev.length - 1] < 30 * 60e3 ? [...prev.slice(0, -1), t] : [...prev, t];
    const ids = Object.keys(L).sort((a, b) => Math.max(...L[b]) - Math.max(...L[a])).slice(0, 40);
    store.set(LOOKUPS_KEY, Object.fromEntries(ids.map((k) => [k, L[k]])));
  }
  function pinnedCities() {
    const L = lookups(), since = Date.now() - 7 * DAY;
    return [...new Set(Object.keys(L).filter((id) => L[id].length >= 2 && Math.max(...L[id]) > since).sort((a, b) => Math.max(...L[b]) - Math.max(...L[a])).map(metroOf))];
  }
  // for what's on now, the city's current name: "Tokyo", not the catalogue's "Tokyo (Edo)"
  const cityName = (id) => (places[id]?.name || id).replace(/ \([^)]*\)$/, "");
  // Suburbs are listed under their city, never as cities of their own: a town within AREA_KM of a bigger city is
  // part of it, so Detroit takes in Royal Oak, Ferndale and Rochester (Meadow Brook), and Miami takes in Coral
  // Gables and Fort Lauderdale, while Ann Arbor (58 km from Detroit) stays its own city, as do Washington and
  // Baltimore (57 km). The cities are picked first in METRO_FIRST's order (the well-known city names the area),
  // then by how many shows each town has; a town takes the city it was grouped with, else the nearest city.
  // Sprawling areas reach further (METRO_KM): Los Angeles takes in Thousand Oaks and Costa Mesa, Chicago Aurora.
  const AREA_KM = 45, METRO_KM = { los_angeles: 65, chicago: 65, "wd-seattle": 60 };
  const METRO_FIRST = ["new_york", "london", "seoul", "wd-tokyo-edo", "paris", "toronto", "chicago", "los_angeles", "washington",
    "san_francisco", "wd-boston", "wd-philadelphia", "miami", "wd-detroit", "wd-ann-arbor", "wd-houston", "wd-atlanta", "wd-seattle",
    "dallas", "wd-fort-worth", "wd-san-diego", "ru-minneapolis", "montreal", "moscow", "berlin", "osaka", "melbourne", "wd-sydney"];
  let metro = null, metroWorks = null;
  function metroOf(id) {
    if (metroWorks !== works) {  // once per catalogue load
      metroWorks = works; metro = {};
      const shows = {};
      works.forEach((w) => w._runs.forEach((r) => r.st && r.place && (shows[r.place] = (shows[r.place] || 0) + 1)));
      const at = (pid) => places[pid]?.lat != null && places[pid]?.lon != null;
      const rank = (pid) => { const i = METRO_FIRST.indexOf(pid); return i < 0 ? METRO_FIRST.length : i; };
      const listed = Object.keys(shows).filter(at).sort((a, b) => rank(a) - rank(b) || shows[b] - shows[a]), hubs = [];
      for (const h of listed) {
        if (metro[h]) continue;
        metro[h] = h; hubs.push(h);
        const c = places[h], reach = METRO_KM[h] || AREA_KM;
        for (const t of listed) if (!metro[t] && km(c.lat, c.lon, places[t].lat, places[t].lon) <= reach) metro[t] = h;
      }
      metro._hubs = hubs;
    }
    if (metro[id]) return metro[id];
    const p = places[id];
    let best = id, bd = Infinity;
    if (p?.lat != null && p?.lon != null) for (const h of metro._hubs) { const d = km(p.lat, p.lon, places[h].lat, places[h].lon); if (d <= (METRO_KM[h] || AREA_KM) && d < bd) { best = h; bd = d; } }
    return (metro[id] = best);
  }
  const inArea = (id, place) => !!place && metroOf(place) === id;
  const aroundName = (now, id) => (now.some((w) => w._runs.some((r) => r.st && r.place !== id && inArea(id, r.place))) ? `in and around ${cityName(id)}` : `in ${cityName(id)}`);
  // a play's listing in one city and the towns around it (on now if any is), and those plays: on now there first,
  // then the soonest to open
  const runIn = (w, id) => w._runs.find((r) => r.st === "now" && inArea(id, r.place)) || w._runs.filter((r) => r.st && inArea(id, r.place)).sort((a, b) => (a.from || "").localeCompare(b.from || ""))[0];
  // a listing's caption in a city view: the theatre district, else the town when it isn't the city itself
  const runWhere = (r, id) => r.district || cityName(r.place || id);
  function cityShows(now, id) {
    const on = [], soon = [];
    now.forEach((w) => { const r = runIn(w, id); if (r) (r.st === "now" ? on : soon).push([w, r]); });
    return [...on, ...soon.sort((a, b) => (a[1].from || "").localeCompare(b[1].from || ""))].map((x) => x[0]);
  }
  const cityOpt = (id, counts, sel) => `<option value="${esc(id)}"${id === sel ? " selected" : ""}>${esc(cityName(id))} (${counts[id] || 0})</option>`;
  // the city drop-down's groups: your cities (your city, then the ones you keep looking up), the 8 with most shows,
  // then all A–Z; only the first copy of the chosen city is marked selected
  function cityOptions(counts, sel, home, total) {
    const byCount = Object.keys(counts).sort((a, b) => counts[b] - counts[a]), top = byCount.slice(0, 8);
    const yours = [...new Set([home, ...pinnedCities().filter((id) => !top.includes(id))])].filter((id) => id && (counts[id] || id === home));
    let marked = false;
    const opt = (id) => { const s = !marked && id === sel; if (s) marked = true; return cityOpt(id, counts, s ? sel : null); };
    const az = byCount.slice().sort((x, y) => cityName(x).localeCompare(cityName(y)));
    return `<option value=""${sel ? "" : " selected"}>Everywhere (${total})</option>`
      + (yours.length ? `<optgroup label="Your cities">${yours.map(opt).join("")}</optgroup>` : "")
      + `<optgroup label="Most shows">${top.map(opt).join("")}</optgroup><optgroup label="All cities, A–Z">${az.map(opt).join("")}</optgroup>`;
  }
  // The home page's row: the visitor's city, how Billd picked it, and a way to change it or see everywhere
  const WHY = { tz: "Guessed from your time zone", chosen: "Your city", located: "Nearest to you" };
  function homeOnstage(now) {
    const counts = cityCounts(now), hc = homeCity(counts), id = hc?.id;
    const list = id ? cityShows(now, id) : now;
    const cap = (w) => {
      if (!id) return nowWhere(w);
      const r = runIn(w, id);
      return r.st === "soon" && r.from ? `From ${fmtPartial(r.from)}${r.place && r.place !== id ? ` · ${cityName(r.place)}` : ""}` : runWhere(r, id);
    };
    return {
      counts, hc,
      title: id ? `On stage ${esc(aroundName(now, id))}` : "On stage now",
      all: id ? `<a href="#/onstage/${esc(encodeURIComponent(id))}" id="hos-all">All ${list.length.toLocaleString()} →</a>` : `<a href="#/onstage/all" id="hos-all">All ${now.length.toLocaleString()} →</a>`,
      why: id ? `${WHY[hc.by]} · ` : "Showing every city · ",
      change: id ? "Change city" : "Choose your city",
      row: list.slice(0, 18).map((w) => cell(w, `<div class="cell-cap">${esc(cap(w))}</div>`, id && runIn(w, id).st)).join("") || `<p class="empty">No current listings.</p>`,
    };
  }
  // the home page's city, at the very top: where Billd thinks the visitor is, and the picker to change it
  // (a city, or "Use my location"); the On stage row, the Detroit and New York links follow it
  const PIN = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7Zm0 9.6A2.6 2.6 0 1 1 12 6.4a2.6 2.6 0 0 1 0 5.2Z"/></svg>`;
  function whereBarHTML(now) {
    const h = homeOnstage(now), geo = !APP && "geolocation" in navigator && window.isSecureContext;
    return `<div class="where-bar"><span class="where-now">${PIN}<b id="where-city">${h.hc ? esc(cityName(h.hc.id)) : "Everywhere"}</b><small id="where-why">${h.hc ? esc(WHY[h.hc.by]) : "No city chosen"}</small></span>
        <button class="linkbtn" type="button" id="hos-change" aria-expanded="false" aria-controls="near-pick">${h.change}</button></div>
      <div class="near-pick where-pick" id="near-pick" hidden>
        <label class="city-pick"><span>Your city</span><select id="near-city">${cityOptions(h.counts, h.hc?.id || "", h.hc?.id, now.length)}</select></label>
        ${geo ? `<button class="btn ghost sm" type="button" id="near-geo">${PIN}Use my location</button>` : ""}
        <p class="hint" id="near-msg" role="status"></p>
      </div>`;
  }
  function homeOnstageHTML(now) {
    const h = homeOnstage(now);
    return `<section class="sec" id="home-onstage"><div class="sec-head"><h2 id="hos-title">${h.title}</h2>${h.all}</div>
        <p class="near"><span id="hos-why">${h.why}</span><button class="linkbtn" type="button" data-where>${h.change}</button><span id="hos-every"${h.hc ? "" : " hidden"}> · <a href="#/onstage/all">See everywhere</a></span></p>
        <div class="row-scroll" id="hos-row">${h.row}</div></section>`;
  }
  // after a change, redraw the row and its heading but not the picker, so focus stays where it is
  function refreshHomeOnstage() {
    if (!$("#home-onstage")) return;
    const now = onNow(), h = homeOnstage(now);
    $("#hos-title").textContent = h.hc ? `On stage in ${cityName(h.hc.id)}` : "On stage now";
    $("#hos-all").outerHTML = h.all;
    $("#hos-why").textContent = h.why;
    $("#hos-change").textContent = h.change;
    $$("[data-where]").forEach((b) => (b.textContent = h.change));
    $("#where-city").textContent = h.hc ? cityName(h.hc.id) : "Everywhere";
    $("#where-why").textContent = h.hc ? WHY[h.hc.by] : "No city chosen";
    // the Detroit and New York links follow the city
    pageEl().querySelectorAll("a.detroit, a.nyc").forEach((a) => a.remove());
    const host = pageEl().querySelector(".hero .stage") || pageEl().querySelector(".fh-head");
    if (host) host.insertAdjacentHTML("beforeend", detroitHTML() + nycHTML());
    $("#hos-every").hidden = !h.hc;
    $("#hos-row").innerHTML = h.row;
    $("#hos-row").scrollLeft = 0;
  }
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-where]")) {  // "Change city" by the On stage row opens the picker at the top
      const b = $("#hos-change"); if (!b) return;
      if (b.getAttribute("aria-expanded") !== "true") b.click();
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (e.target.closest("#hos-change")) {
      const b = $("#hos-change"), open = b.getAttribute("aria-expanded") !== "true";
      b.setAttribute("aria-expanded", String(open)); $("#near-pick").hidden = !open;
      if (open) $("#near-city").focus();
    }
    if (e.target.closest("#near-geo")) {
      const msg = $("#near-msg"), btn = $("#near-geo");
      msg.textContent = "Finding the nearest city with shows…"; btn.disabled = true;
      navigator.geolocation.getCurrentPosition((pos) => {
        btn.disabled = false;
        if (!$("#home-onstage")) return;
        const counts = cityCounts(onNow()), id = nearestCity(pos.coords.latitude, pos.coords.longitude, counts, 150);
        if (!id) { msg.textContent = "No shows are listed within 150 km of you yet. Choose a city instead."; return; }
        store.set(CITY_KEY, { id, by: "located" });
        refreshHomeOnstage();
        $("#near-city").value = id;
        msg.textContent = `Showing ${cityName(id)}, the nearest city with shows.`;
      }, (err) => {
        btn.disabled = false;
        msg.textContent = err.code === 1 ? "Location isn't allowed for Billd in this browser. Choose a city instead." : "Billd couldn't find your location. Choose a city instead.";
      }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 });
    }
  });
  document.addEventListener("change", (e) => {
    if (e.target.id !== "near-city") return;
    store.set(CITY_KEY, { id: e.target.value, by: "chosen" });
    refreshHomeOnstage();
    $("#near-msg").textContent = e.target.value ? `Billd will show ${cityName(e.target.value)} first on this ${DEVICE}.` : `Billd will show every city on this ${DEVICE}.`;
  });

  // ---------------------------------------------------------------- on stage
  // On stage: opens in the visitor's city (#/onstage), or every city (#/onstage/all), or the one in the address.
  // Two filters (owner, 8 Nov 2026): when (any date, tonight, this weekend, a chosen date: a show counts when its
  // run covers the day, as the listings give runs, not single performances) and, in a city, the area: the theatre
  // district or the nearby town each listing names. They last for the visit; the area resets with the city.
  const osf = { when: "", date: "", area: "" };
  let osfCity = null;
  const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  function osRange() {
    const t = new Date(), today = isoDay(t);
    if (osf.when === "today") return [today, today];
    if (osf.when === "weekend") {  // the coming Friday to Sunday; on a weekend, the rest of it
      const dow = t.getDay(), fri = new Date(t), sun = new Date(t);
      fri.setDate(t.getDate() + (dow === 0 ? 0 : dow === 6 ? -1 : 5 - dow)); sun.setDate(t.getDate() + (dow === 0 ? 0 : 7 - dow));
      const f = isoDay(fri);
      return [f < today ? today : f, isoDay(sun)];
    }
    if (osf.when === "date" && /^\d{4}-\d{2}-\d{2}$/.test(osf.date)) return [osf.date, osf.date];
    return null;
  }
  // a run's dates may be a year or a month: compare at their own precision
  const runCovers = (r, [a, b]) => (!r.from || r.from <= b.slice(0, r.from.length)) && (!r.to || r.to >= a.slice(0, r.to.length));
  function renderOnStage(city) {
    document.title = "On stage now · Billd";
    const now = onNow(), counts = cityCounts(now);
    const hc = city ? null : homeCity(counts);
    const want = city === "all" ? null : city ? metroOf(city) : hc?.id;  // a suburb's page is its city's
    const sel = want && (counts[want] || places[want]) ? want : null;
    if (sel && city && freshView) noteLookup(sel);  // not when the same page is drawn again (signing in, say)
    if (sel !== osfCity) { osf.area = ""; osfCity = sel; }
    const range = osRange();
    // the runs that pass the filters, for one play
    const runsOf = (w) => w._runs.filter((r) => r.st && (!sel || inArea(sel, r.place)) && (!osf.area || runWhere(r, sel) === osf.area) && (!range || runCovers(r, range)));
    const cityRuns = sel ? now.flatMap((w) => w._runs.filter((r) => r.st && inArea(sel, r.place))) : [];
    const areas = [...new Set(cityRuns.map((r) => runWhere(r, sel)))].sort((x, y) => x.localeCompare(y));
    if (osf.area && !areas.includes(osf.area)) osf.area = "";
    const base = sel ? cityShows(now, sel) : now;
    const shown = base.filter((w) => runsOf(w).length);
    const st = (w) => (range ? "now" : runsOf(w).some((r) => r.st === "now") ? "now" : "soon");
    const soon = shown.filter((w) => st(w) === "soon"), playing = shown.filter((w) => st(w) === "now");
    const capOf = (w) => { const r = runsOf(w)[0]; return sel ? runWhere(r, sel) : r.place ? cityName(r.place) + (r.district ? ` · ${r.district}` : "") : nowWhere(w); };
    const whenLabel = { today: "tonight", weekend: "this weekend", date: osf.date ? `on ${fmtPartial(osf.date)}` : "" }[osf.when] || "";
    const filtered = !!(range || osf.area);
    pageEl().innerHTML = `<div class="wrap" style="padding-top:30px">
      <h1 class="h1">On stage ${sel ? esc(aroundName(now, sel)) : "now"}</h1>
      <p class="count" style="margin:8px 0 18px">${range ? `${plural(playing.length, "show")} running ${esc(whenLabel)}${osf.area ? ` · ${esc(osf.area === cityName(sel) ? `other ${osf.area} venues` : osf.area)}` : ""}` : `${plural(playing.length, "show")} playing${soon.length ? `, ${soon.length} coming soon` : ""}${osf.area ? ` · ${esc(osf.area === cityName(sel) ? `other ${osf.area} venues` : osf.area)}` : ""}`}. From the theatres' listings and Ticketmaster, checked in the last ${STALE_DAYS} days.</p>
      <div class="os-filters">
        <label class="city-pick"><span>City</span>
          <select id="city-pick" aria-label="City">${cityOptions(counts, sel, homeCity(counts)?.id, now.length)}</select></label>
        <label class="city-pick"><span>When</span>
          <select id="os-when" aria-label="When">${[["", "Any date"], ["today", "Tonight"], ["weekend", "This weekend"], ["date", "Choose a date…"]].map(([v, t]) => `<option value="${v}"${osf.when === v ? " selected" : ""}>${t}</option>`).join("")}</select>
          ${osf.when === "date" ? `<input type="date" id="os-date" aria-label="Date" value="${esc(osf.date)}" min="${isoDay(new Date())}">` : ""}</label>
        ${sel && areas.length > 1 ? `<label class="city-pick"><span>Area</span>
          <select id="os-area" aria-label="Area"><option value="">All areas</option>${areas.map((a) => `<option value="${esc(a)}"${a === osf.area ? " selected" : ""}>${esc(a === cityName(sel) ? `Other ${a} venues` : a)}</option>`).join("")}</select></label>` : ""}
      </div>
      ${range ? `<p class="hint os-note">Shows whose run includes ${esc(whenLabel.replace(/^on /, ""))}. Check the theatre's calendar for performance times.</p>` : ""}
      <section class="sec"><div class="sec-head"><h2>${range ? "Running " + esc(whenLabel) : "Playing now"}</h2>${filtered ? `<button class="linkbtn" type="button" id="os-clear">Clear filters</button>` : ""}</div><div class="grid">${playing.map((w) => cell(w, `<div class="cell-cap">${esc(capOf(w))}</div>`, sel && "now")).join("") || `<p class="empty">Nothing listed${filtered ? " for these filters" : ""}.</p>`}</div></section>
      ${soon.length ? `<section class="sec"><div class="sec-head"><h2>Coming soon</h2></div><div class="grid">${soon.map((w) => cell(w, `<div class="cell-cap">${esc(soonWhen(w, sel))}</div>`, sel && "soon")).join("")}</div></section>` : ""}
    </div>`;
  }
  const redrawOnStage = () => { const parts = location.hash.replace(/^#\/?/, "").split("/"); if (parts[0] === "onstage") { let c = parts[1]; try { c = c && decodeURIComponent(c); } catch (e) { /* as is */ } renderOnStage(c); } };
  document.addEventListener("change", (e) => {
    const id = e.target.id;
    if (id === "city-pick") {
      // choosing a city here makes it the visitor's city too, so the app opens there next time (owner, 8 Nov 2026)
      if (e.target.value) store.set(CITY_KEY, { id: e.target.value, by: "chosen" });
      location.hash = e.target.value ? `#/onstage/${encodeURIComponent(e.target.value)}` : "#/onstage/all";
    } else if (id === "os-when") { osf.when = e.target.value; if (osf.when !== "date") osf.date = ""; else if (!osf.date) osf.date = isoDay(new Date()); redrawOnStage(); }
    else if (id === "os-date") { osf.date = e.target.value; redrawOnStage(); }
    else if (id === "os-area") { osf.area = e.target.value; redrawOnStage(); }
  });
  document.addEventListener("click", (e) => { if (e.target.closest("#os-clear")) { osf.when = ""; osf.date = ""; osf.area = ""; redrawOnStage(); } });
  function soonWhen(w, city) {
    const r = w._runs.filter((x) => x.st === "soon" && (!city || inArea(city, x.place))).sort((a, b) => (a.from || "").localeCompare(b.from || ""))[0];
    return r ? `${fmtPartial(r.from)} · ${(r.place ? cityName(r.place) : "")}` : "";
  }

  // ---------------------------------------------------------------- browse
  // Every filter is a group of chips: tap to select, tap again to unselect. Within a group
  // the choices widen the result (English OR Russian); across groups they narrow it. Where a
  // play is staged ("Performed in", "Theatre district") counts only the runs in the chosen
  // period, on now by default, so Broadway means what is on Broadway, not every revival.
  const state = { q: [], sel: {}, when: "now", sort: "popular", layout: "posters", shown: 60 };
  const TOP = 10;
  const FLAG_NAMES = { now: "On stage now or soon", seen: "Seen by me", unseen: "Not seen by me", want: "On my want-to-see list",
                       staged: "With production history", disputed: "Disputed attribution", curated: "Curated entries only" };
  let FACETS = [];
  const facetUI = {};
  const inWhen = (r) => state.when === "ever" || !!r.st || (state.when === "recent" && (r.yt ?? r.yf ?? -1e9) >= THIS_YEAR - 10);
  function buildFacets() {
    const eraLabel = Object.fromEntries(D.meta.eras.map((e) => [e.id, e.label]).concat([["undated", "Undated"]]));
    const eraOrder = D.meta.eras.map((e) => e.id).concat(["undated"]);
    FACETS = [
      { key: "flags", label: "Show only", all: true, order: ["now", "seen", "unseen", "want", "staged", "disputed", "curated"], name: (v) => FLAG_NAMES[v],
        values: (w) => { const s = myStatus[w.id]; return [w._now && "now", s?.seen && "seen", !s?.seen && "unseen", s?.want && "want", w._n && "staged", w.attribution_disputed && "disputed", w.source === "curated" && "curated"].filter(Boolean); } },
      { key: "place", label: "Performed in", when: true, values: (w) => [...new Set(w._runs.filter(inWhen).map((r) => r.place).filter(Boolean))], name: (v) => places[v]?.name || v },
      { key: "district", label: "Theatre district", when: true, values: (w) => [...new Set(w._runs.filter(inWhen).map((r) => r.district).filter(Boolean))], name: (v) => v },
      { key: "era", label: "Era", values: (w) => [w.era], name: (v) => eraLabel[v] || v, order: eraOrder },
      { key: "tradition", label: "Tradition", values: (w) => [w.tradition || "__none"], name: (v) => v === "__none" ? "Unclassified" : (trad[v]?.name || v) },
      { key: "macro", label: "Part of the world", values: (w) => [w._macro], name: (v) => reg[v]?.name || "Other" },
      { key: "region", label: "Country or region", values: (w) => w.region ? [w.region] : [], name: (v) => regionName(v) },
      { key: "language", label: "Language", values: (w) => w.languages, name: (v) => lang[v]?.name || v },
    ];
    for (const f of FACETS) { state.sel[f.key] = state.sel[f.key] || new Set(); facetUI[f.key] = facetUI[f.key] || { expanded: false, find: "" }; }
    totals();
    $("#facets").innerHTML = FACETS.map((f) => `<section class="facet" data-facet="${f.key}">
        <div class="facet-head"><h3 id="fh-${f.key}">${esc(f.label)}</h3><button class="facet-clear" type="button" data-clear="${f.key}" hidden>Clear</button></div>
        ${f.key === "place" ? `<div class="when" role="group" aria-label="When">${[["now", "On now"], ["recent", "Last 10 yrs"], ["ever", "Any time"]].map(([k, l]) => `<button type="button" data-when="${k}" aria-pressed="${state.when === k}">${l}</button>`).join("")}</div><p class="when-hint" id="when-hint"></p>` : ""}
        <input class="facet-find" type="search" data-find="${f.key}" placeholder="Find ${esc(f.label.toLowerCase())}…" aria-label="Find ${esc(f.label.toLowerCase())}" hidden>
        <div class="chips" role="group" aria-labelledby="fh-${f.key}" data-chips="${f.key}"></div>
        <button class="facet-more" type="button" data-more="${f.key}" hidden></button>
      </section>`).join("");
  }
  function totals() {
    for (const f of FACETS) {
      const total = {};
      for (const w of works) f.values(w).forEach((v) => { if (v) total[v] = (total[v] || 0) + 1; });
      f.total = total;
      f.keys = f.order ? f.order.filter((v) => total[v]) : Object.keys(total).sort((a, b) => total[b] - total[a] || f.name(a).localeCompare(f.name(b)));
      // the viewer's own marks filter only once they have some
      if (f.key === "flags" && !Object.keys(myStatus).length) f.keys = f.keys.filter((v) => !["seen", "unseen", "want"].includes(v) || state.sel.flags.has(v));
    }
  }
  function facetMatch(f, w) {
    const sel = state.sel[f.key];
    if (!sel || !sel.size) return true;
    const vals = f.values(w);
    return f.all ? [...sel].every((v) => vals.includes(v)) : vals.some((v) => sel.has(v));
  }
  function matches(w, skip) {
    for (const f of FACETS) if (f.key !== skip && !facetMatch(f, w)) return false;
    for (const tok of state.q) if (!w._hay.includes(tok)) return false;
    return true;
  }
  function renderFacets() {
    const focused = document.activeElement?.closest?.(".chip[data-f]");
    const keep = focused ? [focused.dataset.f, focused.dataset.v] : null;
    for (const f of FACETS) {
      const live = {};
      for (const w of works) if (matches(w, f.key)) f.values(w).forEach((v) => { if (v) live[v] = (live[v] || 0) + 1; });
      const sel = state.sel[f.key], ui = facetUI[f.key];
      const find = fold(ui.find || "");
      const keys = f.keys.filter((v) => !find || fold(f.name(v)).includes(find));
      const order = f.order ? keys.filter((v) => live[v] || sel.has(v) || f.key !== "flags") : keys.filter((v) => live[v] || sel.has(v));
      let shown = order;
      const limit = find || ui.expanded || f.order ? Infinity : TOP;
      if (shown.length > limit) shown = shown.slice(0, limit).concat(order.slice(limit).filter((v) => sel.has(v)));
      $(`[data-chips="${f.key}"]`).innerHTML = shown.map((v) => `<button class="chip${live[v] ? "" : " dim"}" type="button" aria-pressed="${sel.has(v)}" data-f="${f.key}" data-v="${esc(v)}">${esc(f.name(v))} <small>${(live[v] || 0).toLocaleString()}</small></button>`).join("")
        || `<small class="hint">${f.when && state.when === "now" ? "Nothing listed now. Try Any time." : "No match"}</small>`;
      const more = $(`[data-more="${f.key}"]`);
      more.hidden = !(order.length - shown.length > 0 || (ui.expanded && order.length > TOP && !find));
      more.textContent = ui.expanded ? "Show fewer" : `Show all ${order.length.toLocaleString()}`;
      $(`[data-find="${f.key}"]`).hidden = f.keys.length <= 15;
      $(`[data-clear="${f.key}"]`).hidden = !sel.size;
    }
    $$(".when button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.when === state.when)));
    $("#when-hint").textContent = { now: "Where shows are playing now.", recent: "Where plays were staged in the last ten years.", ever: "Every recorded staging, back to the premiere." }[state.when];
    if (keep) document.querySelector(`.chip[data-f="${keep[0]}"][data-v="${CSS.escape(keep[1])}"]`)?.focus({ preventScroll: true });
    const pills = [];
    if (state.q.length) pills.push(`<button class="pill" type="button" data-unq="1">“${esc(state.q.join(" "))}” <span class="x" aria-hidden="true">×</span><span class="vh"> remove search</span></button>`);
    for (const f of FACETS) for (const v of state.sel[f.key]) pills.push(`<button class="pill" type="button" data-f="${f.key}" data-v="${esc(v)}" aria-label="Remove filter ${esc(f.name(v))}">${esc(f.name(v))}${f.when && state.when !== "ever" ? ` <small>(${state.when === "now" ? "on now" : "last 10 yrs"})</small>` : ""} <span class="x" aria-hidden="true">×</span></button>`);
    $("#active").innerHTML = pills.length ? pills.join("") + (pills.length > 1 ? `<button class="clear-all" type="button" data-clearall="1">Clear all</button>` : "") : "";
    $("#active").hidden = !pills.length;
  }
  function toggleFilter(key, value) {
    const sel = state.sel[key]; if (!sel) return;
    if (sel.has(value)) sel.delete(value); else sel.add(value);
    state.shown = 60; applyBrowse();
  }
  function clearFilters() {
    for (const k in state.sel) state.sel[k].clear();
    state.q = []; $("#q").value = ""; state.shown = 60;
    for (const k in facetUI) facetUI[k].find = "";
    $$(".facet-find").forEach((i) => (i.value = ""));
    applyBrowse();
  }
  let filtered = [];
  function applyBrowse() {
    if (!D) return;
    totals();  // the viewer's seen and want-to-see marks may have changed
    filtered = works.filter((w) => matches(w));
    const nActive = Object.values(state.sel).reduce((a, x) => a + x.size, 0);
    $("#rail-toggle").textContent = nActive ? `Filters (${nActive})` : "Filters";
    $("#rail-done").textContent = `Show ${filtered.length.toLocaleString()} ${filtered.length === 1 ? "play" : "plays"}`;
    const ry = (w) => yearOf(w) ?? 99999;
    const cmp = {
      popular: (a, b) => (popular[b.id] || 0) - (popular[a.id] || 0) || (rated[b.id]?.seen || 0) - (rated[a.id]?.seen || 0) || b._pop - a._pop || a.title.localeCompare(b.title),
      recent: (a, b) => b._latest - a._latest || b._pop - a._pop,
      rated: (a, b) => (rated[b.id]?.avg ?? -1) - (rated[a.id]?.avg ?? -1) || (rated[b.id]?.n || 0) - (rated[a.id]?.n || 0) || b._pop - a._pop,
      year: (a, b) => ry(a) - ry(b) || a.title.localeCompare(b.title),
      title: (a, b) => fold(a.title).localeCompare(fold(b.title)),
    }[state.sort];
    filtered.sort(cmp);
    renderFacets();
    renderResults();
    savePrefs();
  }
  function renderResults() {
    $("#count").innerHTML = `<b>${filtered.length.toLocaleString()}</b> ${filtered.length === 1 ? "play" : "plays"}${filtered.length !== works.length ? ` of ${works.length.toLocaleString()}` : ""}`;
    $("#browse-h").textContent = state.sel.flags.has("now") || (state.when === "now" && (state.sel.place.size || state.sel.district.size)) ? "On stage" : "Shows";
    $$(".toolbar .seg button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.layout === state.layout)));
    for (const l of ["posters", "list", "timeline", "traditions"]) $("#b-" + l).hidden = state.layout !== l;
    $("#sort").value = state.sort;
    const items = filtered.slice(0, state.shown);
    const empty = `<p class="empty">No plays match. ${state.when === "now" && (state.sel.place.size || state.sel.district.size) ? `<button class="linkbtn" type="button" data-when="ever">Include past productions</button> or remove a filter.` : "Try removing a filter or shortening the search."}
      ${state.q.length ? `<br>Billd doesn't have it? <button class="linkbtn" type="button" data-suggest-play>Suggest a play</button>` : ""}</p>`;
    if (state.layout === "posters") $("#b-posters").innerHTML = items.length ? items.map((w) => cell(w)).join("") : empty;
    if (state.layout === "list") $("#b-list").innerHTML = items.length ? items.map(listRow).join("") : `<li>${empty}</li>`;
    if (state.layout === "timeline") drawTimeline();
    if (state.layout === "traditions") renderTraditions();
    const rest = filtered.length - items.length;
    $("#more").hidden = rest <= 0 || state.layout === "timeline" || state.layout === "traditions";
    $("#more").textContent = `Show ${Math.min(rest, 120).toLocaleString()} more`;
  }
  function listRow(w) {
    const s = myStatus[w.id], t = trad[w.tradition];
    const where = w._now ? nowWhere(w) : w._n ? plural(w._n, "production") : "";
    return `<li><a class="lrow" href="${playUrl(w.id)}">${poster(w, { badge: false, tag: "span" })}
      <span class="t"><strong>${esc(w.title)}</strong>${w.original_title && !sameTitle(w.original_title, w.title) ? `<span class="orig" dir="auto">${esc(w.original_title)}</span>` : ""}${w._now ? ` <span class="badge now">${w._now === "now" ? "On now" : "Soon"}</span>` : ""}
        <small>${esc(byText(w) || "Anonymous")}${fmtDate(w) ? ` · ${esc(fmtDate(w))}` : ""}${t ? ` · ${esc(t.name)}` : ""}</small></span>
      <span class="r">${s?.rating ? `<span class="stars">${stars(s.rating)}</span><br>` : ""}${esc(where)}</span></a></li>`;
  }
  function renderTraditions() {
    const tc = {}; filtered.forEach((w) => { tc[w.tradition || "__none"] = (tc[w.tradition || "__none"] || 0) + 1; });
    let h = "";
    macroList().forEach((m) => {
      const ts = D.traditions.filter((t) => macroOf(t.region) === m.id && tc[t.id]);
      if (!ts.length) return;
      h += `<div class="tgroup"><h3>${esc(m.name)}</h3><div class="tgrid">` + ts.map((t) => `
        <button class="tcard" type="button" data-trad="${t.id}"><header><strong>${esc(t.name)}</strong><span class="n">${plural(tc[t.id], "play")}</span></header>
          <span class="per">${t.native_name ? `<span dir="auto">${esc(t.native_name)}</span> · ` : ""}${esc(t.period_label || "")}</span><p>${esc(t.description || "")}</p></button>`).join("") + `</div></div>`;
    });
    if (tc.__none) h += `<div class="tgroup"><h3>Unclassified</h3><div class="tgrid"><button class="tcard" type="button" data-trad="__none"><header><strong>Not yet assigned</strong><span class="n">${plural(tc.__none, "play")}</span></header><p>Imported plays not yet assigned to a tradition.</p></button></div></div>`;
    $("#b-traditions").innerHTML = h || `<p class="empty">No traditions match these filters.</p>`;
  }
  function filterTradition(id) { state.sel.tradition = new Set([id]); state.layout = state.layout === "traditions" ? "posters" : state.layout; state.shown = 60; location.hash === "#/browse" ? applyBrowse() : (location.hash = "#/browse"); }
  $("#facets").addEventListener("click", (e) => {
    const chip = e.target.closest(".chip[data-f]"); if (chip) return toggleFilter(chip.dataset.f, chip.dataset.v);
    const w = e.target.closest("[data-when]"); if (w) return setWhen(w.dataset.when);
    const clear = e.target.closest("[data-clear]"); if (clear) { state.sel[clear.dataset.clear].clear(); state.shown = 60; return applyBrowse(); }
    const more = e.target.closest("[data-more]"); if (more) { const ui = facetUI[more.dataset.more]; ui.expanded = !ui.expanded; renderFacets(); }
  });
  function setWhen(k) {
    state.when = k; totals();
    // a place picked for "now" that has no runs in the new period stays selected, and shows 0
    state.shown = 60; applyBrowse();
  }
  $("#facets").addEventListener("input", (e) => { const k = e.target.dataset?.find; if (!k) return; facetUI[k].find = e.target.value; renderFacets(); });
  $("#active").addEventListener("click", (e) => {
    const p = e.target.closest("button"); if (!p) return;
    if (p.dataset.clearall) return clearFilters();
    if (p.dataset.unq) { state.q = []; $("#q").value = ""; return applyBrowse(); }
    if (p.dataset.f) toggleFilter(p.dataset.f, p.dataset.v);
  });
  $("#v-browse").addEventListener("click", (e) => {
    const w = e.target.closest(".results [data-when]"); if (w) return setWhen(w.dataset.when);
    const t = e.target.closest(".tcard"); if (t) return filterTradition(t.dataset.trad);
  });
  $("#sort").addEventListener("change", (e) => { state.sort = e.target.value; applyBrowse(); });
  $("#reset").addEventListener("click", clearFilters);
  $(".toolbar .seg").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; state.layout = b.dataset.layout; renderResults(); savePrefs(); });
  $("#more").addEventListener("click", () => { state.shown += 120; renderResults(); });
  function setRail(open) {
    $("#rail").classList.toggle("open", open); $("#rail-toggle").setAttribute("aria-expanded", String(open));
    if (!open) $("#rail-toggle").scrollIntoView({ block: "nearest" });
  }
  $("#rail-toggle").addEventListener("click", () => setRail(!$("#rail").classList.contains("open")));
  $("#rail-done").addEventListener("click", () => { setRail(false); $(".results-head").scrollIntoView({ block: "start" }); });

  // timeline: a piecewise-linear time axis, since antiquity is long but sparse
  const SEG = [[-560, 500, 0.20], [500, 1500, 0.15], [1500, 1800, 0.22], [1800, 1900, 0.15], [1900, 2030, 0.28]];
  const TICKS = [-500, 1, 500, 1000, 1500, 1600, 1700, 1800, 1850, 1900, 1950, 2000];
  let tlHits = [];
  function xOf(y, x0, w) {
    let acc = 0;
    for (const [a, b, f] of SEG) {
      if (y <= b || b === SEG[SEG.length - 1][1]) return x0 + (acc + Math.max(0, Math.min(1, (y - a) / (b - a))) * f) * w;
      acc += f;
    }
    return x0 + w;
  }
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  function drawTimeline() {
    const canvas = $("#tl"), inner = $("#tl-inner");
    const dated = filtered.filter((w) => yearOf(w) != null);
    const macros = macroList().map((r) => r.id);
    const laneIds = [...new Set(dated.map((w) => w.tradition || "__none"))];
    laneIds.sort((a, b) => {
      const ta = trad[a], tb = trad[b];
      const ma = ta ? macros.indexOf(macroOf(ta.region)) : 99, mb = tb ? macros.indexOf(macroOf(tb.region)) : 99;
      return ma - mb || (ta?.year_from ?? 9999) - (tb?.year_from ?? 9999) || (ta?.name || "").localeCompare(tb?.name || "");
    });
    const LABEL = inner.clientWidth < 700 ? 120 : 210, TOPY = 34, LANE = 22, GAP = 18;
    const rows = []; let y = TOPY, lastMacro = null;
    laneIds.forEach((id) => {
      const m = trad[id] ? macroOf(trad[id].region) : "other";
      if (m !== lastMacro) { rows.push({ head: reg[m]?.name || "Unclassified", y }); y += GAP; lastMacro = m; }
      rows.push({ id, y }); y += LANE;
    });
    const H = Math.max(y + 12, 120), W = inner.clientWidth, dpr = window.devicePixelRatio || 1;
    canvas.width = W * dpr; canvas.height = H * dpr; canvas.style.height = H + "px";
    const ctx = canvas.getContext("2d"); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const C = { ink: css("--ink"), muted: css("--muted"), line: css("--line"), accent: css("--gold"), surface: css("--surface"), sunk: css("--raise") };
    const x0 = LABEL, plotW = W - LABEL - 30;  // room for the dots after 2000
    ctx.clearRect(0, 0, W, H);
    let acc = 0;
    SEG.forEach(([, , f], i) => { if (i % 2 === 1) { ctx.fillStyle = C.sunk; ctx.globalAlpha = 0.5; ctx.fillRect(x0 + acc * plotW, TOPY - 8, f * plotW, H - TOPY); ctx.globalAlpha = 1; } acc += f; });
    ctx.font = `11px ${css("--font-ui")}`; ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
    TICKS.forEach((t) => {
      const x = xOf(t, x0, plotW);
      ctx.strokeStyle = C.line; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x + 0.5, TOPY - 8); ctx.lineTo(x + 0.5, H); ctx.stroke();
      ctx.fillStyle = C.muted; ctx.fillText(t === 1 ? "1 CE" : t < 0 ? `${-t} BCE` : String(t), x, 18);
    });
    const laneY = {};
    ctx.textAlign = "left"; ctx.textBaseline = "middle";
    rows.forEach((r) => {
      if (r.head) { ctx.fillStyle = C.ink; ctx.font = `700 13px ${css("--font-display")}`; ctx.fillText(r.head, 10, r.y + GAP / 2 + 1); return; }
      laneY[r.id] = r.y + LANE / 2;
      ctx.strokeStyle = C.line; ctx.globalAlpha = 0.6; ctx.beginPath(); ctx.moveTo(x0, r.y + LANE - 0.5); ctx.lineTo(W - 16, r.y + LANE - 0.5); ctx.stroke(); ctx.globalAlpha = 1;
      ctx.fillStyle = C.muted; ctx.font = `12.5px ${css("--font-ui")}`;
      let name = trad[r.id]?.name || "Unclassified";
      while (ctx.measureText(name).width > LABEL - 22 && name.length > 4) name = name.slice(0, -2) + "…";
      ctx.fillText(name, 10, r.y + LANE / 2);
    });
    tlHits = [];
    const marks = dated.map((w) => {
      const a = w.year_from ?? w.year_to, b = w.year_to ?? w.year_from;
      const xa = xOf(a, x0, plotW), xb = xOf(b, x0, plotW);
      return { w, xa, xb, x: (xa + xb) / 2, y: laneY[w.tradition || "__none"] + ((hash(w.id) % 7) - 3) * 1.6 };
    });
    ctx.lineCap = "round";
    marks.forEach((m) => { if (m.xb - m.xa > 2) { ctx.strokeStyle = C.accent; ctx.globalAlpha = 0.35; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(m.xa, m.y); ctx.lineTo(m.xb, m.y); ctx.stroke(); ctx.globalAlpha = 1; } });
    marks.forEach((m) => {
      ctx.beginPath(); ctx.arc(m.x, m.y, 6, 0, Math.PI * 2); ctx.fillStyle = C.surface; ctx.fill();
      ctx.beginPath(); ctx.arc(m.x, m.y, 4.5, 0, Math.PI * 2);
      if (m.w.date_certain) { ctx.fillStyle = C.accent; ctx.fill(); } else { ctx.lineWidth = 2; ctx.strokeStyle = C.accent; ctx.stroke(); }
      tlHits.push(m);
    });
  }
  function hitAt(ev) {
    const rect = $("#tl").getBoundingClientRect(), x = ev.clientX - rect.left, y = ev.clientY - rect.top;
    let best = null, bd = 100;
    for (const m of tlHits) { const d = (m.x - x) ** 2 + (m.y - y) ** 2; if (d < bd) { bd = d; best = m; } }
    return best ? { m: best } : null;
  }
  $("#tl").addEventListener("mousemove", (e) => {
    const h = hitAt(e), tip = $("#tip");
    if (!h) { tip.hidden = true; $("#tl").style.cursor = "default"; return; }
    const w = h.m.w;
    tip.innerHTML = `<b>${esc(w.title)}</b><span>${esc(byText(w) || "Anonymous")}</span><span>${esc(fmtDate(w))} · ${esc(trad[w.tradition]?.name || "Unclassified")}</span>`;
    tip.hidden = false; $("#tl").style.cursor = "pointer";
    tip.style.left = Math.min(h.m.x + 12, $("#tl-inner").clientWidth - 310) + "px"; tip.style.top = (h.m.y + 12) + "px";
  });
  $("#tl").addEventListener("mouseleave", () => ($("#tip").hidden = true));
  $("#tl").addEventListener("click", (e) => { const h = hitAt(e); if (h) location.hash = playUrl(h.m.w.id); });
  let rt; window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => !$("#v-browse").hidden && state.layout === "timeline" && drawTimeline(), 120); });

  function savePrefs() { try { localStorage.setItem("billd-browse", JSON.stringify({ sort: state.sort, layout: state.layout, when: state.when })); } catch (e) { /* storage blocked */ } }
  function restorePrefs() {
    try {
      const s = JSON.parse(localStorage.getItem("billd-browse") || "{}");
      if (s.sort) state.sort = s.sort; if (s.layout) state.layout = s.layout;
      if (s.when) { state.when = s.when; totals(); }
    } catch (e) { /* ignore */ }
  }

  // ---------------------------------------------------------------- play page
  async function renderPlay(id) {
    const tok = routeSeq;
    const w = byId[id];
    if (!w) return renderNotFound();
    document.title = `${w.title} · Billd`;
    const draw = () => {
      pageEl().innerHTML = `<div class="wrap">${backLink()}<article class="play">
        <div class="play-poster">${poster(w)}${imageCredit(w)}</div>
        <div class="play-main">
          <header class="play-head">
            <h1>${esc(w.title)}${fmtDate(w) ? ` <span class="yr">${esc(fmtDate(w))}</span>` : ""}</h1>
            ${w.original_title && !sameTitle(w.original_title, w.title) ? `<p class="orig" dir="auto" lang="${esc(w.languages[0] || "")}">${esc(w.original_title)}</p>` : ""}
            <p class="byline">${writers(w).length ? "by " + writers(w).map((p) => `<button class="linkbtn" type="button" data-person="${esc(ppl[p.person]?.name || p.person)}">${esc(ppl[p.person]?.name || p.person)}</button>`).join(", ") : "Anonymous"}</p>
            <div class="tags">${w.tradition ? `<button class="tag" type="button" data-trad="${esc(w.tradition)}">${esc(trad[w.tradition]?.name)}</button>` : ""}${w.region ? `<span class="tag">${esc(regionName(w.region))}</span>` : ""}${w.languages.map((l) => `<span class="tag">${esc(lang[l]?.name || l)}</span>`).join("")}${w.genres.map((g) => `<span class="tag">${esc(genre[g]?.name || g)}</span>`).join("")}</div>
          </header>
          <div class="play-actions-slot" id="play-now">${w._lazy && !w._loaded ? "" : nowPlayingHTML(w)}</div>
          <div class="play-actions-slot" id="play-actions-sm"></div>
          <div class="play-body">
            <div id="play-desc">${w._lazy && !w._loaded ? `<p class="src">Loading…</p>` : descHTML(w)}</div>
            <section class="sec" id="play-reviews"><div class="sec-head"><h2>Reviews</h2><button type="button" data-log-play>Write a review</button></div><ul class="reviews" id="play-rev-list"><li class="empty">Loading reviews…</li></ul></section>
            <div class="suggested" id="play-suggest"></div>
            <section class="sec" id="play-prods">${w._lazy && !w._loaded ? "" : productionsHTML(w)}</section>
            <section class="sec"><div class="sec-head"><h2>Details</h2></div><div id="play-facts">${w._lazy && !w._loaded ? "" : factsHTML(w)}</div></section>
          </div>
        </div>
        <aside class="side">
          <div class="box" id="play-actions"></div>
          <div class="box" id="play-friends" hidden></div>
          <div class="box" id="play-stats"></div>
          <div class="box" id="play-lists" hidden></div>
        </aside>
      </article></div>`;
    };
    draw();
    renderPlayActions(w);
    if (w._lazy && !w._loaded) {
      try { await loadDetail(w); } catch (e) { if (!stale(tok)) $("#play-desc").innerHTML = `<p class="src">Could not load the details of this play.</p>`; return; }
      if (stale(tok)) return;
      $("#play-desc").innerHTML = descHTML(w); $("#play-now").innerHTML = nowPlayingHTML(w);
      $("#play-prods").innerHTML = productionsHTML(w); $("#play-facts").innerHTML = factsHTML(w);
    }
    renderPlaySocial(w, tok);
  }
  function descHTML(w) {
    const ids = w.ids || {};
    if (!w.notes) return "";
    const src = w.notes_source === "wikipedia" ? `From the English Wikipedia article${ids.enwiki ? ` <a href="https://en.wikipedia.org/wiki/${encodeURIComponent(ids.enwiki.replace(/ /g, "_"))}" target="_blank" rel="noopener">${esc((w.search_titles || []).length ? w.title : ids.enwiki)}</a>` : ""}, lightly edited; <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener license">CC BY-SA 4.0</a>.`
      : w.notes_source === "wikidata" ? "Description from Wikidata." : w.notes_source === "generated" ? "Summary written from the records below." : "";
    // Wikipedia leads lose their pronunciation guides in extraction, leaving "Hamlet (), is"
    const text = w.notes.replace(/\s*\(\s*[;,]?\s*\)/g, "").replace(/\(\s*[;,]\s*/g, "(");
    return `<p class="synopsis">${esc(text)}</p>${src ? `<p class="src">${src}</p>` : ""}`;
  }
  const SELLER = { todaytix: "TodayTix", broadway_direct: "Broadway Direct" };
  // A ticket link with the affiliate tracking set at publish (CFG.affiliates: seller -> template with {url})
  function aff(url, seller) {
    let host = ""; try { host = new URL(url).hostname; } catch (e) { /* not a link */ }
    seller = seller || (/(^|\.)ticketmaster\.[a-z.]+$/.test(host) ? "ticketmaster" : /(^|\.)todaytix\.com$/.test(host) ? "todaytix" : /(^|\.)broadwaydirect\.com$/.test(host) ? "broadway_direct" : "");
    const t = (CFG.affiliates || {})[seller];
    return t ? t.replace("{url}", encodeURIComponent(url)) : url;
  }
  // listings from KOPIS, Korea's official performing-arts register, carry the credit its terms ask for
  const KOPIS_CREDIT = `<a href="https://www.kopis.or.kr" target="_blank" rel="noopener">출처: 공연예술통합전산망(KOPIS)</a>`;
  const isKopis = (p) => /^https?:\/\/(?:www\.)?kopis\.or\.kr\//.test(p.citation || "");
  // Current and upcoming runs with where to buy tickets. Links come only from the listing
  // sources (the theatre's own site, Ticketmaster); none are made up.
  function nowPlayingHTML(w) {
    const rows = w.productions.flatMap((p) => p.runs.map((r) => ({ r, p, st: listingStatus(r.checked, r.from, r.to) })))
      .filter((x) => x.st).sort((a, b) => (a.st === "now" ? 0 : 1) - (b.st === "now" ? 0 : 1) || (a.r.from || "").localeCompare(b.r.from || ""));
    if (!rows.length) return "";
    const items = rows.map(({ r, p, st }) => {
      const v = venues[r.venue], where = [v?.name, places[r.place]?.name].filter(Boolean).map(esc).join(", ");
      const when = st === "soon" ? `Opens ${fmtPartial(r.from)}` : (r.from && r.from.length >= 7 ? `Since ${fmtPartial(r.from)}` : "Playing now");
      const until = r.to ? ` · until ${fmtPartial(r.to)}` : (st === "now" ? " · open-ended" : "");
      const main = safeUrl(r.ticket_url) ? `<a class="btn sm" href="${esc(aff(safeUrl(r.ticket_url)))}" target="_blank" rel="noopener nofollow sponsored">Tickets${/ticketmaster\./.test(r.ticket_url) ? " · Ticketmaster" : ""}</a>`
        : (safeUrl(v?.website) ? `<a class="btn sm" href="${esc(safeUrl(v.website))}" target="_blank" rel="noopener nofollow">Tickets · box office</a>` : "");
      const more = (r.links || []).filter(([, url]) => safeUrl(url)).map(([seller, url]) => `<a class="btn ghost sm" href="${esc(aff(url, seller))}" target="_blank" rel="noopener nofollow sponsored">${SELLER[seller] || "Tickets"}</a>`).join("");
      const tickets = main || more ? `<div class="np-buy">${main}${more}</div>` : "";
      return `<li><div><div class="np-where"><strong>${where || "Venue to be announced"}</strong>${r.district ? ` <span class="badge dist">${esc(r.district)}</span>` : ""}</div>
        <div class="np-when">${esc(when + until)}</div></div>${tickets}${whoIsInIt(p, r)}<small class="np-src">${isKopis(p) ? `${KOPIS_CREDIT}. ` : ""}Listing checked ${esc(fmtPartial(r.checked))}. Check with the seller for dates and prices.</small></li>`;
    });
    // the current production's artwork, from Ticketmaster: shown here, beside its tickets, and nowhere else
    const art = w.artwork && safeUrl(w.artwork[0]) ? `<figure class="np-art"><img src="${esc(safeUrl(w.artwork[0]))}" alt="Artwork for this production of ${esc(w.title)}" loading="lazy" referrerpolicy="no-referrer">
      <figcaption>Artwork via <a href="${esc(aff(safeUrl(w.artwork[1]) || "https://www.ticketmaster.com/"))}" target="_blank" rel="noopener nofollow sponsored">Ticketmaster</a></figcaption></figure>` : "";
    return `<section class="nowp" aria-label="On stage now"><h2>${rows.some((x) => x.st === "now") ? "On stage now" : "Coming soon"}</h2>${art}<ul>${items.join("")}</ul>
      ${Object.keys(CFG.affiliates || {}).length ? `<p class="src">Billd may earn a commission when you buy tickets through these links.</p>` : ""}
      ${safeUrl(w.ids?.website) ? `<p class="src"><a href="${esc(safeUrl(w.ids.website))}" target="_blank" rel="noopener nofollow">Official website</a></p>` : ""}</section>`;
  }
  // who is in this production: its director(s) and cast, parts where known; the rest of a long
  // cast folds away. Names search Billd for that person, like the playwrights' names.
  function whoIsInIt(p, r) {
    const current = (p.credits || []).some((c) => c.since && (c.role === "cast" || c.role === "director"));
    const since = current ? (p.credits.find((c) => c.since)?.since || "") : "";
    const cr = (role) => (p.credits || []).filter((c) => c.role === role && (current ? !!c.since || (role === "director" && !p.credits.some((x) => x.since && x.role === "director")) : !c.since))
      .map((c) => ({ name: c.person ? ppl[c.person]?.name : orgs[c.org]?.name, part: c.character })).filter((x) => x.name);
    // a run that opened over a year ago without a current cast list: its credits are the original company
    const original = !current && r?.from && r.from.slice(0, 10) < new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
    const castLabel = current ? `Cast <small>as of ${esc(fmtPartial(since.slice(0, 7)))}</small>` : original ? "Original cast" : "Cast";
    const one = (x) => `<button class="linkbtn" type="button" data-person="${esc(x.name)}">${esc(x.name)}</button>${x.part ? ` <span class="np-part">as ${esc(x.part)}</span>` : ""}`;
    const dirs = cr("director"), cast = cr("cast"), SHOW = 6;
    if (!dirs.length && !cast.length) return "";
    return `<div class="np-cast">${dirs.length ? `<div><span class="np-l">Directed by</span> ${dirs.map(one).join(", ")}</div>` : ""}${cast.length ? `<div><span class="np-l">${castLabel}</span> ${cast.slice(0, SHOW).map(one).join(", ")}${cast.length > SHOW
      ? `<details class="np-more"><summary>and ${cast.length - SHOW} more</summary>, ${cast.slice(SHOW).map(one).join(", ")}</details>` : ""}</div>` : ""}</div>`;
  }
  function factsHTML(w) {
    const grouped = [];
    w.people.forEach((p) => { const g = grouped.find((x) => x.person === p.person); if (g) g.roles.push(p.role); else grouped.push({ ...p, roles: [p.role] }); });
    const pplHTML = grouped.length ? grouped.map((p) => {
      const P = ppl[p.person] || { name: p.person };
      const life = P.birth_year != null || P.death_year != null ? `${P.dates_approx ? "c. " : ""}${P.birth_year != null ? fy(P.birth_year) : "?"}–${P.death_year != null ? fy(P.death_year) : ""}` : "";
      return `<div><button class="linkbtn" type="button" data-person="${esc(P.name)}">${esc(P.name)}</button>${P.name_native && P.name_native !== P.name ? ` <span dir="auto">${esc(P.name_native)}</span>` : ""}
        <small>${p.roles.join() !== "playwright" ? ` · ${esc(p.roles.join(", "))}` : ""}${p.disputed ? " · disputed" : ""}${life ? ` · ${esc(life)}` : ""}</small></div>`;
    }).join("") : "Anonymous";
    const ids = w.ids || {}, links = [];
    if (ids.enwiki) links.push(`<a href="https://en.wikipedia.org/wiki/${encodeURIComponent(ids.enwiki.replace(/ /g, "_"))}" target="_blank" rel="noopener">Wikipedia</a>`);
    if (ids.wikidata) links.push(`<a href="https://www.wikidata.org/wiki/${esc(ids.wikidata)}" target="_blank" rel="noopener">Wikidata</a>`);
    if (safeUrl(ids.website)) links.push(`<a href="${esc(safeUrl(ids.website))}" target="_blank" rel="noopener nofollow">Official website</a>`);
    const basis = { written: "written", premiered: "first performed", published: "first published", approximate: "approximate" }[w.date_basis] || "";
    return `<dl class="facts">
      <dt>${grouped.length > 1 ? "People" : "Playwright"}</dt><dd>${pplHTML}</dd>
      ${fmtDate(w) ? `<dt>Date</dt><dd>${esc(fmtDate(w))}${basis ? ` <small>${esc(basis)}${w.date_certain ? "" : ", conjectural"}</small>` : ""}</dd>` : ""}
      <dt>Tradition</dt><dd>${w.tradition ? `<button class="linkbtn" type="button" data-trad="${esc(w.tradition)}">${esc(trad[w.tradition]?.name)}</button>${w.tradition_rule ? ` <small>(inferred)</small>` : ""}` : "Unclassified"}</dd>
      <dt>Language</dt><dd>${w.languages.map((l) => esc(lang[l]?.name || l)).join(", ") || "—"}</dd>
      ${w.alt_titles.length ? `<dt>Also known as</dt><dd>${w.alt_titles.slice(0, 10).map((t) => `<span dir="auto">${esc(t)}</span>`).join("<br>")}</dd>` : ""}
      ${links.length ? `<dt>Links</dt><dd>${links.join(" · ")}</dd>` : ""}
    </dl><p class="src" style="margin-top:14px">Something wrong or missing? <button class="linkbtn" type="button" data-fix>Suggest a correction</button></p>`;
  }
  // Production history: filters (when, city, a search over theatres and people) and a sort,
  // for plays staged dozens of times; the list shows 10 at a time.
  const pv = { play: null, sort: "now", city: "", period: "", q: "", shown: 10 };
  const prodYear = (p) => Math.max(...p.runs.map((r) => (r.from ? parseInt(r.from, 10) : -99999)));
  const prodNow = (p) => p.runs.some((r) => listingStatus(r.checked, r.from, r.to));
  // 0 on now, 1 coming soon, 2 past (or undated): the play page's default order (owner, 16 Dec 2026)
  const prodPhase = (p) => { const s = p.runs.map((r) => listingStatus(r.checked, r.from, r.to)); return s.includes("now") ? 0 : s.includes("soon") ? 1 : 2; };
  const PHASE_NAME = ["On now", "Coming soon", "Past productions"];
  // on now, then coming soon, then past; within each, nearest first (within 15 km, one city give or take, the newest first)
  function prodOrder(list, at) {
    const dist = new Map(at ? list.map((p) => [p, prodKm(p, at)]) : []);
    const band = (p) => { const k = dist.get(p); return k == null || !isFinite(k) ? Infinity : Math.floor(k / 15); };
    return { dist, list: list.slice().sort((a, b) => prodPhase(a) - prodPhase(b) || band(a) - band(b) || prodYear(b) - prodYear(a)) };
  }
  function periodOf(p) {
    if (prodNow(p)) return "now";
    const y = prodYear(p);
    if (y < -9999) return "undated";
    if (y >= 1950) return `${Math.floor(y / 10) * 10}s`;
    if (y >= 1800) return `${Math.floor(y / 50) * 50}–${Math.floor(y / 50) * 50 + 49}`;
    return y < 0 ? "Antiquity" : `${Math.floor(y / 100) + 1}th century`.replace(/^(\d*1)th/, "$1st").replace(/^(\d*2)th/, "$1nd").replace(/^(\d*3)th/, "$1rd").replace(/^1([123])(st|nd|rd)/, "1$1th");
  }
  function periodRank(k) {
    if (k === "now") return 1e9;
    if (k === "undated") return -1e9;
    if (k === "Antiquity") return -1e6;
    const n = parseInt(k, 10);
    return /century/.test(k) ? (n - 1) * 100 : n;
  }
  const prodCity = (p) => places[p.runs.find((r) => r.place)?.place]?.name || "";
  const prodHay = (p) => fold([p.title, p.notes, ...p.runs.map((r) => `${venues[r.venue]?.name || ""} ${places[r.place]?.name || ""} ${r.district || ""}`),
    ...p.credits.map((c) => (c.person ? ppl[c.person]?.name : orgs[c.org]?.name) || "")].join(" "));
  function productionsHTML(w) {
    if (pv.play !== w.id) Object.assign(pv, { play: w.id, sort: "now", city: "", period: "", q: "", shown: 10 });
    const n = w.productions.length;
    const addBtn = `<button class="btn ghost sm" type="button" data-addprod>+ Add a production</button>`;
    if (!n) return `<div class="sec-head"><h2>Production history</h2>${addBtn}</div><p class="empty">No productions recorded yet. Seen one? Add it with its web page.</p>`;
    const nPlaces = new Set(w.productions.flatMap((p) => p.runs.map((r) => r.place).filter(Boolean))).size;
    // the filter choices, with counts
    const cities = {}, periods = {};
    w.productions.forEach((p) => { const c = prodCity(p); if (c) cities[c] = (cities[c] || 0) + 1; const k = periodOf(p); periods[k] = (periods[k] || 0) + 1; });
    const cityKeys = Object.keys(cities).sort((a, b) => cities[b] - cities[a] || a.localeCompare(b));
    const periodKeys = Object.keys(periods).sort((a, b) => periodRank(b) - periodRank(a));
    const periodName = (k) => ({ now: "On now", undated: "Undated" }[k] || k);
    const controls = n < 4 ? "" : `
      <div class="prod-tools">
        <label class="vh" for="pv-q">Search productions</label>
        <input id="pv-q" type="search" placeholder="Search theatres, directors, cast…" value="${esc(pv.q)}" autocomplete="off">
        <label class="sort">Sort
          <select id="pv-sort">${[["now", "On now, coming, past"], ["newest", "Newest first"], ["nearest", "Nearest to me"], ["oldest", "Oldest first"], ["city", "City"], ["cast", "Most cast listed"]].map(([k, l]) => `<option value="${k}"${pv.sort === k ? " selected" : ""}>${l}</option>`).join("")}</select>
        </label>
      </div>
      ${periodKeys.length > 1 ? `<div class="chips prod-chips" role="group" aria-label="When">${periodKeys.map((k) => `<button class="chip" type="button" data-pv-period="${esc(k)}" aria-pressed="${pv.period === k}">${esc(periodName(k))} <small>${periods[k]}</small></button>`).join("")}</div>` : ""}
      ${cityKeys.length > 1 ? `<div class="chips prod-chips" role="group" aria-label="City">${cityKeys.slice(0, 8).map((c) => `<button class="chip" type="button" data-pv-city="${esc(c)}" aria-pressed="${pv.city === c}">${esc(c)} <small>${cities[c]}</small></button>`).join("")}
        ${cityKeys.length > 8 ? `<label class="vh" for="pv-city">More cities</label><select id="pv-city"><option value="">More cities…</option>${cityKeys.slice(8).map((c) => `<option value="${esc(c)}"${pv.city === c ? " selected" : ""}>${esc(c)} (${cities[c]})</option>`).join("")}</select>` : ""}</div>` : ""}`;
    return `<div class="sec-head"><h2>Production history</h2>${addBtn}</div>
      <p class="count" style="margin:-6px 0 10px">${plural(n, "production")}${nPlaces ? ` in ${plural(nPlaces, "city", "cities")}` : ""}</p>
      ${stagingStrip(w)}${controls}
      <div id="prod-list">${prodListHTML(w)}</div>`;
  }
  function prodListHTML(w) {
    const q = fold(pv.q).split(/\s+/).filter(Boolean);
    let list = w.productions.filter((p) => (!pv.city || prodCity(p) === pv.city) && (!pv.period || periodOf(p) === pv.period) && (!q.length || q.every((t) => prodHay(p).includes(t))));
    const at = pv.sort === "nearest" || pv.sort === "now" ? hereGuess() : null, dist = new Map(at ? list.map((p) => [p, prodKm(p, at)]) : []);
    const cmp = {
      now: null,
      // within the same 15 km (one city, give or take), what's on now and then the newest first
      nearest: (a, b) => Math.floor((dist.get(a) ?? Infinity) / 15) - Math.floor((dist.get(b) ?? Infinity) / 15) || (prodNow(b) - prodNow(a)) || prodYear(b) - prodYear(a),
      newest: (a, b) => (prodNow(b) - prodNow(a)) || prodYear(b) - prodYear(a),
      oldest: (a, b) => { const ya = prodYear(a), yb = prodYear(b); return (ya < -9999) - (yb < -9999) || ya - yb; },
      city: (a, b) => prodCity(a).localeCompare(prodCity(b)) || prodYear(b) - prodYear(a),
      cast: (a, b) => b.credits.filter((c) => c.role === "cast").length - a.credits.filter((c) => c.role === "cast").length || prodYear(b) - prodYear(a),
    }[pv.sort];
    list = cmp ? list.sort(cmp) : prodOrder(list, at).list;
    const filtered = pv.city || pv.period || q.length;
    if (!list.length) return `<p class="empty">No productions match. <button class="linkbtn" type="button" data-pv-clear>Clear the filters</button></p>`;
    const shown = list.slice(0, pv.shown);
    const near = pv.sort === "now" ? (at ? `<p class="count">${at.rough ? `Nearest to ${esc(cityName(at.city))} first, your city on Billd` : "Nearest to where you are first"}</p>` : "")
      : pv.sort !== "nearest" ? "" : `<p class="count">${!at ? "Billd doesn't know where you are, so these are newest first. Choose your city on the On stage page."
      : at.rough ? `Nearest to ${esc(cityName(at.city))}, your city on Billd` : "Nearest to where you are"}</p>`;
    return `${filtered ? `<p class="count">${plural(list.length, "production")} match · <button class="linkbtn" type="button" data-pv-clear>Clear</button></p>` : ""}${near}
      <ol class="prods">${shown.map((p, i) => (pv.sort === "now" && (i === 0 || prodPhase(shown[i - 1]) !== prodPhase(p)) ? `<li class="prod-group"><h3>${PHASE_NAME[prodPhase(p)]}</h3></li>` : "")
        + prodItemHTML(w, p, i, at ? dist.get(p) : null)).join("")}</ol>
      ${list.length > shown.length ? `<button class="btn ghost sm more" type="button" data-pv-more>Show ${Math.min(list.length - shown.length, 20)} more (${list.length - shown.length} left)</button>` : ""}`;
  }
  // where a production's details came from, named by its site ("feverup.com"), for sources without a name of their own
  const siteOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; } };
  function prodItemHTML(w, p, i = 0, away = null) {
    const kindLabel = { premiere: "World premiere", revival: "Revival", tour: "Tour", transfer: "Transfer" };
    // a listing still on (or coming) links to its tickets here too, as in the On stage box
    const tix = prodNow(p) ? safeUrl(p.runs.find((r) => listingStatus(r.checked, r.from, r.to) && safeUrl(r.ticket_url))?.ticket_url) : null;
    const srcName = { wikipedia: "Wikipedia", idu: "IDU open data (CC BY 4.0)", ticketmaster: "Ticketmaster", kunstenpunt: "Kunstenpunt", theaterencyclopedie: "TheaterEncyclopedie (CC0)", member: "Suggested by a member, checked against this page" };
    const by = (role) => p.credits.filter((c) => c.role === role && !c.since);
    const name = (c) => esc(c.person ? (ppl[c.person]?.name || c.person) : (orgs[c.org]?.name || c.org));
    const line = (label, list) => list.length ? `<div class="pc"><span class="pc-l">${label}</span> ${list.map(name).join(", ")}</div>` : "";
    const cast = by("cast"), curCast = p.credits.filter((c) => c.role === "cast" && c.since);
    const shownCast = cast.slice(0, 8).map((c) => name(c) + (c.character ? ` <small>as ${esc(c.character)}</small>` : ""));
    const others = ["designer", "composer", "choreographer", "translator", "adapter"].flatMap((r) => by(r).map((c) => `${name(c)} <small>(${r})</small>`));
    const pl = p.language && p.language !== w.languages[0] ? (lang[p.language]?.name || p.language) : "";
    return `<li class="prod">
      <div class="prod-head">${prodNow(p) ? `<span class="badge now">${prodPhase(p) === 1 ? "Coming soon" : "On now"}</span>` : ""}${away != null && isFinite(away) ? `<span class="prod-dist">${esc(distText(away))}</span>` : ""}${kindLabel[p.kind] ? `<span class="badge">${kindLabel[p.kind]}</span>` : ""}${p.title ? `<em>${esc(p.title)}</em>` : ""}${pl ? ` <small>in ${esc(pl)}</small>` : ""}</div>
      <ul class="runs">${p.runs.map((r) => {
        const date = r.from ? fmtPartial(r.from) + (r.to && r.to !== r.from ? ` – ${fmtPartial(r.to)}` : "") : "date unknown";
        const where = [venues[r.venue]?.name, places[r.place]?.name].filter(Boolean).map(esc).join(", ");
        return `<li class="run"><span class="run-date">${r.certain === false ? "c. " : ""}${esc(date)}</span><span>${where}${r.district ? ` <span class="badge dist">${esc(r.district)}</span>` : ""}</span></li>`;
      }).join("")}</ul>
      ${line("Company", by("company"))}${line("Producer", by("producer"))}${line("Director", by("director"))}
      ${cast.length ? `<div class="pc"><span class="pc-l">${curCast.length ? "Original cast" : "Cast"}</span> ${shownCast.join(", ")}${cast.length > 8
        ? `<details class="np-more"><summary>and ${cast.length - 8} more</summary>, ${cast.slice(8).map((c) => name(c) + (c.character ? ` <small>as ${esc(c.character)}</small>` : "")).join(", ")}</details>` : ""}</div>` : ""}
      ${curCast.length ? `<div class="pc"><span class="pc-l">Cast as of ${esc(fmtPartial(curCast[0].since.slice(0, 7)))}</span> ${curCast.slice(0, 8).map((c) => name(c) + (c.character ? ` <small>as ${esc(c.character)}</small>` : "")).join(", ")}${curCast.length > 8 ? `, and ${curCast.length - 8} more` : ""}</div>` : ""}
      ${others.length ? `<div class="pc"><span class="pc-l">Also</span> ${others.join(", ")}</div>` : ""}
      ${p.notes ? `<p class="prod-notes">${esc(p.notes)}</p>` : ""}
      ${prodActsHTML(w, p, i)}
      <div class="prod-src">${isKopis(p) && safeUrl(p.citation) ? `<a href="${esc(safeUrl(p.citation))}" target="_blank" rel="noopener">출처: 공연예술통합전산망(KOPIS)</a>` : safeUrl(p.citation) ? `<a href="${esc(safeUrl(p.citation))}" target="_blank" rel="noopener">${esc(srcName[p.source] || (siteOf(p.citation) ? (tix === safeUrl(p.citation) ? "Tickets on " : "") + siteOf(p.citation) : "Source"))}</a>` : esc(srcName[p.source] || p.source)}${tix && tix !== safeUrl(p.citation) ? ` · <a href="${esc(aff(tix))}" target="_blank" rel="noopener nofollow sponsored" data-tix>Tickets</a>` : ""}${p.ids?.wikidata ? ` · <a href="https://www.wikidata.org/wiki/${esc(p.ids.wikidata)}" target="_blank" rel="noopener">Wikidata</a>` : ""}</div>
    </li>`;
  }
  function refreshProds(w, keepFocus) {
    const f = keepFocus && document.activeElement?.id;
    const box = $("#play-prods"); if (!box) return;
    box.innerHTML = productionsHTML(w);
    if (f) { const el = $("#" + f); if (el) { el.focus(); if (el.setSelectionRange && el.value) el.setSelectionRange(el.value.length, el.value.length); } }
  }
  function stagingStrip(w) {
    const pts = w.productions.map((p) => { const r = p.runs.find((x) => x.from); return r ? { y: parseInt(r.from, 10), kind: p.kind, d: r.district, where: places[r.place]?.name || "" } : null; }).filter((x) => x && !isNaN(x.y));
    if (pts.length < 2) return "";
    const lo = Math.min(...pts.map((p) => p.y)), hi = Math.max(...pts.map((p) => p.y)), span = Math.max(hi - lo, 1);
    return `<div class="strip" aria-hidden="true"><div class="st-line">${pts.map((p) => `<span class="st-tick${p.kind === "premiere" ? " prem" : ""}${p.d ? " dist" : ""}" style="left:${((p.y - lo) / span * 100).toFixed(2)}%" title="${esc(fy(p.y) + (p.where ? ", " + p.where : "") + (p.d ? " (" + p.d + ")" : ""))}"></span>`).join("")}</div><div class="st-ends"><span>${esc(fy(lo))}</span><span>${esc(fy(hi))}</span></div></div>`;
  }

  // the viewer's buttons for a play: seen, like, want to see, rating, log, lists
  function rateHTML(name, value, cls = "") {
    let h = `<div class="rate ${cls}" role="radiogroup" aria-label="Rating" data-rate="${value || 0}">`;
    for (let s = 1; s <= 5; s++) {
      const full = value >= s * 2, half = value === s * 2 - 1;
      h += `<span class="star${full ? " full" : half ? " half" : ""}">
        <input type="radio" name="${name}" id="${name}-${s * 2 - 1}" value="${s * 2 - 1}"${value === s * 2 - 1 ? " checked" : ""}><label class="l" for="${name}-${s * 2 - 1}"><span class="vh">${s - 0.5} stars</span></label>
        <input type="radio" name="${name}" id="${name}-${s * 2}" value="${s * 2}"${value === s * 2 ? " checked" : ""}><label class="r" for="${name}-${s * 2}"><span class="vh">${s} ${s === 1 ? "star" : "stars"}</span></label></span>`;
    }
    return h + `</div>`;
  }
  function paintRate(el, v) {
    el.dataset.rate = v || 0;
    $$(".star", el).forEach((s, i) => { s.classList.toggle("full", v >= (i + 1) * 2); s.classList.toggle("half", v === (i + 1) * 2 - 1); });
  }
  function wireRate(el, onSet) {
    el.addEventListener("mouseover", (e) => { const inp = e.target.closest("label")?.previousElementSibling; if (inp?.value) paintRate(el, +inp.value); });
    el.addEventListener("mouseleave", () => paintRate(el, +(el.dataset.value || 0)));
    // a tap on the rating already given clears it, as on Letterboxd
    el.addEventListener("click", (e) => {
      const lab = e.target.closest("label"); if (!lab) return;
      const v = +$("#" + CSS.escape(lab.htmlFor)).value;
      e.preventDefault();
      const next = +(el.dataset.value || 0) === v ? 0 : v;
      el.dataset.value = next; paintRate(el, next);
      $$("input", el).forEach((i) => (i.checked = +i.value === next));
      onSet(next);
    });
    el.addEventListener("change", (e) => { const v = +e.target.value; el.dataset.value = v; paintRate(el, v); onSet(v); });  // keyboard arrows
  }
  function renderPlayActions(w) {
    const s = myStatus[w.id] || {};
    const plan = signedIn() ? planOf(w.id) : null;
    const html = !signedIn() ? `<div class="actions"><div class="act-signin">Log, rate and review the shows you see, and keep a list of what you want to see.<button class="btn" type="button" data-auth-open="up">Create a free account</button><br><button class="linkbtn" type="button" data-auth-open="in" style="margin-top:10px">Log in</button></div></div>`
      : `<div class="actions">
        <div class="act-row">
          <button type="button" class="act seen" data-act="seen" aria-pressed="${!!s.seen}">${ICONS.eye}${s.seen ? "Seen" : "Seen it?"}</button>
          <button type="button" class="act like" data-act="liked" aria-pressed="${!!s.liked}">${ICONS.heart}${s.liked ? "Liked" : "Like"}</button>
          <button type="button" class="act want" data-act="want" aria-pressed="${!!s.want}">${ICONS.clock}${s.want ? "On my list" : "Want to see"}</button>
        </div>
        <div class="act-rate"><span class="label" id="rate-l">${s.rating ? "Rated" : "Rate"}</span>${rateHTML("prate", s.rating || 0)}</div>
        <button type="button" class="act-line" data-log-play>${(s.seen ? "Log again or review…" : "Log or review…")}</button>
        <button type="button" class="act-line" data-addlist>Add to lists…</button>
        <button type="button" class="act-line${plan ? " planned" : ""}" data-plan="${esc(w.id)}">${plan ? `Going ${esc(planWhen(plan))} · change` : "Plan a date to see it…"}</button>
        <button type="button" class="act-line" data-addprod>Add a production…</button>
        <button type="button" class="act-line" data-share>Share</button>
      </div>`;
    const box = matchMedia("(max-width: 860px)").matches ? $("#play-actions-sm") : $("#play-actions");
    ($("#play-actions-sm") === box ? $("#play-actions") : $("#play-actions-sm")).innerHTML = "";
    box.innerHTML = html;
    const rate = $(".rate", box);
    if (rate) { rate.dataset.value = s.rating || 0; wireRate(rate, (v) => markPlay(w, { rating: v || null })); }
  }
  async function setStatus(w, patch) {
    if (!requireMe("Log in to keep track of what you've seen.")) return;
    const before = myStatus[w.id];
    try {
      const s = await S.setStatus(w.id, patch);
      if (s) myStatus[w.id] = s; else delete myStatus[w.id];
      if (patch.seen === true && !before?.seen) toast("Marked as seen");
      if (patch.want === true) toast("Added to your want-to-see list");
      if (location.hash === playUrl(w.id)) {
        renderPlayActions(w); refreshStats(w);
        if ("rating" in patch && patch.rating) $("#prate-" + patch.rating)?.focus({ preventScroll: true });
      }
    } catch (e) { toast(e.message); }
  }
  async function renderPlaySocial(w, tok) {
    refreshStats(w, tok); refreshProdMarks(w, tok);
    if (me && S.kind !== "local") fillPlayFriends(w, tok);
    try {
      const logs = notBlocked((await S.logsForPlay(w.id)).filter((l) => l.review || l.rating));
      if (stale(tok)) return;
      const el = $("#play-rev-list"); if (!el) return;
      const withText = logs.filter((l) => l.review);
      el.innerHTML = withText.length ? withText.map((l) => reviewHTML(l, { poster: false })).join("")
        : `<li class="empty">No reviews yet. ${signedIn() ? `<button class="linkbtn" type="button" data-log-play>Be the first to write one.</button>` : ""}</li>`;
      const mine = await S.mySuggestions(w.id).catch(() => []);
      if (stale(tok)) return;
      if (mine.length && $("#play-suggest")) $("#play-suggest").innerHTML = suggestionsHTML(mine, "Productions you suggested for this play");
      const lists = notBlocked(await S.listsWithPlay(w.id));
      if (stale(tok)) return;
      if (lists.length && $("#play-lists")) {
        $("#play-lists").innerHTML = `<h3>In ${plural(lists.length, "list")}</h3><ul class="minilists">${lists.slice(0, 6).map((l) => `<li><a href="#/list/${l.id}">${esc(l.title)}</a><small>by ${who(l.profile)} · ${plural(l.count, "show")}</small></li>`).join("")}</ul>`;
        $("#play-lists").hidden = false;
      }
    } catch (e) { const el = !stale(tok) && $("#play-rev-list"); if (el) el.innerHTML = `<li class="empty">Reviews could not be loaded. ${esc(e.message)}</li>`; }
  }
  // the people the member follows who want to see this play, or have seen it: who to go with, who to ask
  async function fillPlayFriends(w, tok) {
    try {
      const ms = notBlocked(await S.friendsForPlay(w.id)).filter((m) => m.profile);
      const el = !stale(tok) && $("#play-friends");
      if (!el || !ms.length) return;
      const want = ms.filter((m) => m.want && !m.seen).map((m) => m.profile), seen = ms.filter((m) => m.seen);
      const meToo = !!myStatus[w.id]?.want && !myStatus[w.id]?.seen;
      const line = (ps) => `<span class="avs">${ps.slice(0, 6).map((p) => avatar(p, "sm")).join("")}</span> ${firstNames(ps, 3)}`;
      el.innerHTML = `<h3>Your friends</h3>`
        + (want.length ? `<p class="pf-line">${line(want)} ${want.length > 1 ? "want" : "wants"} to see it${meToo ? ", <b>like you</b>: go together?" : ""}</p>` : "")
        + (seen.length ? `<p class="pf-line">${line(seen.map((m) => m.profile))} ${seen.length > 1 ? "have" : "has"} seen it${seen.some((m) => m.rating) ? ` · <span class="stars">${stars(Math.round(seen.filter((m) => m.rating).reduce((a, m) => a + m.rating, 0) / seen.filter((m) => m.rating).length))}</span>` : ""}</p>` : "");
      el.hidden = false;
    } catch (e) { /* a nicety */ }
  }
  async function refreshStats(w, tok = routeSeq) {
    try {
      const st = await S.playStats(w.id);
      if (stale(tok)) return;
      const el = $("#play-stats"); if (!el) return;
      const max = Math.max(1, ...st.hist);
      el.innerHTML = `<h3>${S.kind === "local" ? "Your rating" : "Ratings"}</h3>${S.kind === "local" && !st.ratings ? `<p class="hint">Not rated yet.</p>` : ""}
        ${st.ratings ? `<div style="display:flex;align-items:flex-end;gap:14px"><div style="flex:1"><div class="hist" aria-hidden="true">${st.hist.map((n) => `<span style="height:${Math.round((n / max) * 100)}%"></span>`).join("")}</div><div class="hist-ends"><span>★</span><span>★★★★★</span></div></div>
          <div><div class="avg">${st.avg.toFixed(1)}</div><small class="hint">${plural(st.ratings, "rating")}</small></div></div>` : `${S.kind === "local" ? "" : `<p class="hint">No ratings yet.</p>`}`}
        ${S.kind !== "local" ? `<div class="stats"><span><b>${st.seen.toLocaleString()}</b> seen</span><span><b>${st.likes.toLocaleString()}</b> likes</span><span><b>${st.wants.toLocaleString()}</b> want to see</span></div>` : ""}`;
    } catch (e) { /* the stats are a nicety */ }
  }
  // ---------------------------------------------------------------- which production
  // Marking a play seen, liked or rated asks which production it was, the ones nearest the member in place
  // and time first. Each production keeps its own marks and totals; a mark on a production marks the play
  // too, so the play's totals still count each member once (production_status in supabase/schema.sql).
  const prodMarks = { play: null, mine: {}, stats: {} };
  // where the member is: from "Nearest to me" (asked only then, for this visit, never kept or sent), else their city on Billd
  let herePos = null;
  function hereGuess() {
    if (herePos) return herePos;
    const hc = homeCity(cityCounts(onNow())), c = hc && places[hc.id];
    return c?.lat != null && c?.lon != null ? { lat: c.lat, lon: c.lon, rough: true, city: hc.id } : null;
  }
  async function locate() {
    try { const p = await N.position({ timeout: 10000 }); herePos = { lat: p.lat, lon: p.lon }; } catch (e) { /* their city will do */ }
    return hereGuess();
  }
  const MILES = /^en-(US|GB)$/.test(navigator.language || "");
  const distText = (k) => k < 3 ? "near you" : MILES ? `${Math.round(k / 1.609).toLocaleString()} mi` : `${Math.round(k).toLocaleString()} km`;
  // km from a point to the nearest of a production's theatres (or towns, where the theatre's place isn't known)
  function prodKm(p, at) {
    let best = Infinity;
    for (const r of p.runs) {
      const v = venues[r.venue], c = places[r.place], pt = v?.lat != null && v?.lon != null ? v : c?.lat != null && c?.lon != null ? c : null;
      if (pt) best = Math.min(best, km(at.lat, at.lon, pt.lat, pt.lon));
    }
    return best;
  }
  // a date as a day number; a partial one ("1998", "2024-03") from the start of its year or month, or to its end
  function dayNum(d, end) {
    const m = /^(-?\d{1,4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(d || ""); if (!m) return null;
    const mo = m[2] ? +m[2] - 1 : end ? 11 : 0;
    const t = new Date(Date.UTC(2000, mo, m[3] ? +m[3] : end ? new Date(Date.UTC(2001, mo + 1, 0)).getUTCDate() : 1));
    t.setUTCFullYear(+m[1]);
    return t.getTime() / 864e5;
  }
  // days between today and the nearest of a production's runs: 0 while one is on
  const playingNow = (p) => p.runs.some((r) => listingStatus(r.checked, r.from, r.to) === "now");  // not just announced
  function prodDays(p) {
    if (playingNow(p)) return 0;
    const now = Date.parse(TODAY) / 864e5; let best = Infinity;
    for (const r of p.runs) {
      const a = dayNum(r.from, false), b = dayNum(r.to || r.from, true);
      if (a == null && b == null) continue;
      const lo = a ?? b, hi = b ?? a;
      best = Math.min(best, now < lo ? lo - now : now > hi ? now - hi : 0);
    }
    return best;
  }
  // the play's productions, likeliest first: one the member already marked, then by time (a month ≈ 80 km)
  // and place; one that hasn't opened yet can't have been seen, so it goes near the end
  function rankProds(w, at, mine) {
    const now = Date.parse(TODAY) / 864e5;
    return w.productions.map((p) => {
      const d = prodDays(p), k = at ? prodKm(p, at) : null;
      const future = p.runs.length && p.runs.every((r) => (dayNum(r.from, false) ?? -Infinity) > now);
      return { p, k, score: (mine[p.id] ? -1e6 : 0) + (isFinite(d) ? d / 30 : 600) + (k == null ? 0 : isFinite(k) ? k / 80 : 40) + (future ? 200 : 0) };
    }).sort((a, b) => a.score - b.score);
  }
  function prodLabel(p) {
    const r = p.runs.find((x) => listingStatus(x.checked, x.from, x.to)) || p.runs.find((x) => x.from) || p.runs[0] || {};
    return { where: [venues[r.venue]?.name, places[r.place]?.name].filter(Boolean).join(", ") || "Theatre not recorded",
             when: r.from ? fmtPartial(r.from) + (r.to && r.to !== r.from ? ` – ${fmtPartial(r.to)}` : "") : "Date unknown" };
  }
  // resolves to the production's id, "" for the play only, or null when the dialog is closed
  const pick = { w: null, all: [], done: null };
  function pickProduction(w, verb) {
    return new Promise((done) => {
      pick.w = w; pick.done = done;
      pick.all = rankProds(w, hereGuess(), prodMarks.play === w.id ? prodMarks.mine : {});
      $("#pp-title").textContent = `Which production ${verb}?`;
      $("#pp-play").textContent = w.title;
      $("#pp-q").value = "";
      drawPick();
      $("#prodpick").showModal();
      $("#pp-list button")?.focus();
    });
  }
  function drawPick() {
    const q = fold($("#pp-q").value).split(/\s+/).filter(Boolean);
    const mine = prodMarks.play === pick.w?.id ? prodMarks.mine : {};
    const list = (q.length ? pick.all.filter((x) => q.every((t) => prodHay(x.p).includes(t))) : pick.all).slice(0, q.length ? 40 : 8);
    $("#pp-list").innerHTML = list.map(({ p, k }) => {
      const l = prodLabel(p);
      const bits = [l.when, playingNow(p) ? "on now" : prodNow(p) && "coming soon", k != null && isFinite(k) && k < 800 && distText(k), mine[p.id]?.seen && "you saw this one"].filter(Boolean);
      return `<li><button type="button" data-pp="${esc(p.id)}"><span>${esc(l.where)}</span><small>${esc(bits.join(" · "))}</small></button></li>`;
    }).join("") || `<li class="hint">No production matches.</li>`;
  }
  const endPick = (v) => { const done = pick.done; pick.done = null; if ($("#prodpick").open) $("#prodpick").close(); done?.(v); };
  $("#pp-q").addEventListener("input", drawPick);
  $("#pp-list").addEventListener("click", (e) => { const b = e.target.closest("[data-pp]"); if (b) endPick(b.dataset.pp); });
  $("#pp-skip").addEventListener("click", () => endPick(""));
  $("#prodpick").addEventListener("close", () => endPick(null));
  // the play's seen, like or rating: turning one on asks which production first
  async function markPlay(w, patch) {
    if (!requireMe("Log in to keep track of what you've seen.")) return;
    const on = patch.seen === true || patch.liked === true || patch.rating > 0;
    if (!on) return setStatus(w, patch);
    try { await loadDetail(w); } catch (e) { return setStatus(w, patch); }
    if (!w.productions.length) return setStatus(w, patch);
    const pid = await pickProduction(w, "rating" in patch ? "are you rating" : patch.liked ? "did you like" : "did you see");
    if (pid === null) { if (location.hash === playUrl(w.id)) renderPlayActions(w); return; }  // closed: nothing changes, the stars go back
    return pid ? markProduction(w, pid, patch) : setStatus(w, patch);
  }
  async function markProduction(w, pid, patch) {
    if (!requireMe("Log in to keep track of what you've seen.")) return;
    try {
      if (prodMarks.play !== w.id) Object.assign(prodMarks, { play: w.id, mine: {}, stats: {} });
      const vis = myStatus[w.id]?.visibility;
      const ps = await S.setProductionStatus(w.id, pid, vis ? { ...patch, visibility: vis } : patch);
      if (ps) prodMarks.mine[pid] = ps; else delete prodMarks.mine[pid];
      // a production seen is the play seen; its stars and like are its own (owner, 16 Dec 2026: a member may love a play
      // and hate a production). Its stars become the play's only while the play has none.
      const up = {};
      if (ps?.seen && !myStatus[w.id]?.seen) up.seen = true;
      if (patch.rating && !myStatus[w.id]?.rating) up.rating = patch.rating;
      if (Object.keys(up).length) await setStatus(w, up);
      else if (location.hash === playUrl(w.id)) renderPlayActions(w);
      if (patch.seen === true || patch.liked === true || patch.rating) toast(`Saved for ${prodLabel(w.productions.find((p) => p.id === pid) || { runs: [] }).where}`);
      if ($("#prod-list")) $("#prod-list").innerHTML = prodListHTML(w);
      refreshProdMarks(w);
    } catch (e) { toast(e.message); }
  }
  async function refreshProdMarks(w, tok = routeSeq) {
    try {
      const [mine, stats] = await Promise.all([signedIn() ? S.myProductionStatuses(w.id) : {}, S.productionStats(w.id)]);
      if (stale(tok)) return;
      Object.assign(prodMarks, { play: w.id, mine, stats });
      if ($("#prod-list")) $("#prod-list").innerHTML = prodListHTML(w);
    } catch (e) { /* the marks are a nicety */ }
  }
  function prodActsHTML(w, p, i) {
    const own = prodMarks.play === w.id, mk = (own && prodMarks.mine[p.id]) || {}, st = own ? prodMarks.stats[p.id] : null;
    const tot = st && (st.seen || st.likes || st.ratings) ? [st.seen && `${st.seen.toLocaleString()} seen`, st.likes && `${st.likes.toLocaleString()} ♥`,
      st.ratings && st.avg != null && `★ ${st.avg.toFixed(1)} (${st.ratings.toLocaleString()})`].filter(Boolean).join(" · ") : "";
    return `<div class="prod-acts" data-prod="${esc(p.id)}">
      <button type="button" class="pa seen" data-pact="seen" aria-pressed="${!!mk.seen}" title="${mk.seen ? "You saw this production" : "I saw this production"}">${ICONS.eye}<span class="vh">Seen this production</span></button>
      <button type="button" class="pa like" data-pact="liked" aria-pressed="${!!mk.liked}" title="${mk.liked ? "You liked this production" : "Like this production"}">${ICONS.heart}<span class="vh">Like this production</span></button>
      ${rateHTML("pr" + i, mk.rating || 0, "sm").replace('class="rate sm"', `class="rate sm" data-prod-rate="${esc(p.id)}" data-value="${mk.rating || 0}"`)}
      <button type="button" class="pa rev" data-prod-review="${esc(p.id)}">Review</button>
      ${tot ? `<span class="prod-stats">${esc(tot)}</span>` : ""}</div>`;
  }
  // stars on a production light up under the pointer, as on the play
  pageEl().addEventListener("mouseover", (e) => {
    const el = e.target.closest("[data-prod-rate]"), inp = el && e.target.closest("label")?.previousElementSibling;
    if (inp?.value) paintRate(el, +inp.value);
  });
  pageEl().addEventListener("mouseout", (e) => { const el = e.target.closest("[data-prod-rate]"); if (el && !el.contains(e.relatedTarget)) paintRate(el, +(el.dataset.value || 0)); });

  // production history: search and sort
  let pvT;
  pageEl().addEventListener("input", (e) => {
    if (e.target.id !== "pv-q") return;
    const w = location.hash.startsWith("#/play/") ? byId[decodeURIComponent(location.hash.slice(7))] : null; if (!w) return;
    clearTimeout(pvT); pvT = setTimeout(() => { pv.q = e.target.value; pv.shown = 10; $("#prod-list").innerHTML = prodListHTML(w); }, 150);
  });
  pageEl().addEventListener("change", (e) => {
    const w = location.hash.startsWith("#/play/") ? byId[decodeURIComponent(location.hash.slice(7))] : null; if (!w) return;
    if (e.target.id === "pv-sort") {
      pv.sort = e.target.value; pv.shown = 10; $("#prod-list").innerHTML = prodListHTML(w);
      if (pv.sort === "nearest" && !herePos) locate().then(() => { if (pv.sort === "nearest" && $("#prod-list")) $("#prod-list").innerHTML = prodListHTML(w); });
    }
    const pr = e.target.closest("[data-prod-rate]");  // stars chosen with the keyboard
    if (pr) { const v = +e.target.value; pr.dataset.value = v; paintRate(pr, v); markProduction(w, pr.dataset.prodRate, { rating: v || null }); }
    if (e.target.id === "pv-city") { pv.city = e.target.value; pv.shown = 10; refreshProds(w, true); }
  });
  pageEl().addEventListener("click", async (e) => {
    const t = e.target;
    const w = location.hash.startsWith("#/play/") ? byId[decodeURIComponent(location.hash.slice(7))] : null;
    const act = t.closest("[data-act]");
    if (act && w) { const k = act.dataset.act, on = act.getAttribute("aria-pressed") !== "true"; return k === "want" ? setStatus(w, { want: on }) : markPlay(w, { [k]: on }); }
    // a production's own seen, like and rating, and a review of it (the diary entry, with this production chosen)
    const prv = t.closest("[data-prod-review]"); if (prv && w) return openLog(w.id, null, { production_id: prv.dataset.prodReview });
    const pa = t.closest("[data-pact]"); if (pa && w) return markProduction(w, pa.closest("[data-prod]").dataset.prod, { [pa.dataset.pact]: pa.getAttribute("aria-pressed") !== "true" });
    const prl = t.closest("[data-prod-rate] label");
    if (prl && w) {
      e.preventDefault();
      const el = prl.closest("[data-prod-rate]"), v = +$("#" + CSS.escape(prl.htmlFor)).value, next = +(el.dataset.value || 0) === v ? 0 : v;  // a tap on the rating given clears it
      el.dataset.value = next; paintRate(el, next);
      return markProduction(w, el.dataset.prodRate, { rating: next || null });
    }
    if (t.closest("[data-log-play]") && w) return openLog(w.id);
    if (t.closest("[data-addprod]") && w) return openAddProduction(w.id);
    const pc = t.closest("[data-pv-city]"); if (pc && w) { pv.city = pv.city === pc.dataset.pvCity ? "" : pc.dataset.pvCity; pv.shown = 10; return refreshProds(w); }
    const pp = t.closest("[data-pv-period]"); if (pp && w) { pv.period = pv.period === pp.dataset.pvPeriod ? "" : pp.dataset.pvPeriod; pv.shown = 10; return refreshProds(w); }
    if (t.closest("[data-pv-more]") && w) { pv.shown += 20; $("#prod-list").innerHTML = prodListHTML(w); return; }
    if (t.closest("[data-pv-clear]") && w) { Object.assign(pv, { city: "", period: "", q: "", shown: 10 }); return refreshProds(w); }
    if (t.closest("[data-addlist]") && w) return openListPicker(w.id);
    if (t.closest("[data-share]") && w) return share(`${w.title} on Billd`, playUrl(w.id));
    const sr = t.closest("[data-share-review]"); if (sr) return share(sr.dataset.title, `#/review/${sr.dataset.shareReview}`);
    const pl = t.closest("[data-plan]"); if (pl) return openPlan(pl.dataset.plan);
    const pi = t.closest("[data-plan-ics]"); if (pi) { const p = planOf(pi.dataset.planIcs); return p && calendarFile(p); }
    const pg = t.closest("[data-plan-log]"); if (pg) { const p = planOf(pg.dataset.planLog); return p && openLog(p.play_id, null, { seen_on: p.date, time: p.time, venue: p.venue, city: p.city, fromPlan: true }); }
    const pr = t.closest("[data-plan-rm]"); if (pr) { await removePlan(pr.dataset.planRm); toast("Plan removed"); return route(); }
    if (t.closest("[data-fix]") && w) return openFeedback({ id: w.id, title: w.title });
    const tr = t.closest("[data-trad]"); if (tr) return filterTradition(tr.dataset.trad);
    const pe = t.closest("[data-person]");
    if (pe) { $("#q").value = pe.dataset.person; state.q = fold(pe.dataset.person).split(/\s+/); for (const k in state.sel) state.sel[k].clear(); state.when = "ever"; totals(); location.hash = "#/browse"; return; }
    const lk = t.closest("[data-like-log]"); if (lk) return likeLog(lk);
    const sp = t.closest("[data-reveal]"); if (sp) { const b = sp.closest(".review").querySelector(".review-body"); b.hidden = false; sp.remove(); return; }
    const ed = t.closest("[data-edit-log]"); if (ed) { const l = await S.getLog(ed.dataset.editLog); if (l) openLog(l.play_id, l); return; }
    const fo = t.closest("[data-follow]"); if (fo) return follow(fo);
    const rp = t.closest("[data-report]"); if (rp) { const [k, id, uid] = rp.dataset.report.split(":"); return openReport(k, id, uid); }
    const bl = t.closest("[data-block]"); if (bl) return toggleBlock(bl.dataset.block, bl.dataset.name);
    const mr = t.closest("[data-mod-remove]"); if (mr) { const [k, id] = mr.dataset.modRemove.split(":"); if (k !== "list") return removePost(k, id);
      return removePost(k, id, () => { location.hash = "#/lists"; }); }
    const mg = t.closest("[data-manage]"); if (mg) { const p = await S.profileById(mg.dataset.manage); if (p) manageMember(p); return; }
    if (t.closest("[data-log]")) return openLog(null);
    if (t.closest("[data-invite]")) return share("Billd: a diary for theatregoers", "#/");
    const ao = t.closest("[data-auth-open]"); if (ao) return openAuth(ao.dataset.authOpen);
  });
  // the phone's share sheet in the app; Web Share or copy the link on the website. Links always
  // name the public site (inside the app the page's own address is a local one).
  async function share(title, hash) {
    const how = await N.share({ title, url: N.publicUrl(hash) });
    if (how === "copied") toast("Link copied");
  }

  // ---------------------------------------------------------------- reviews
  const VIS_LABEL = { friends: "Friends", private: "Only you" };
  // a post with a word on the filter list is saved but held: only its author and the Billd team see it
  const HELD_TEXT = "Waiting for the Billd team to approve — it contains a word that needs a check";
  const HELD_SAVED = "Saved. Only you and the Billd team can see it until the team approves it: it contains a word that needs a check.";
  const heldNote = (x, tag = "p") => (x?.held ? `<${tag} class="held-note">${HELD_TEXT}.${me && x.user_id && x.user_id !== me.id ? " Only its author and the Billd team can see it." : ""}</${tag}>` : "");
  const VIS_TITLE = { friends: "Only the people this member follows can see this", private: "Only you can see this" };
  // an entry made or changed offline, waiting on this device (outbox.js)
  const PENDING_TEXT = () => `Saved on this ${DEVICE} · will sync when you're online`;
  const isLocalId = (id) => String(id).startsWith("local-");
  // the production a review is about ("· Lyceum Theatre, 2025 production"), else the theatre typed
  function reviewProd(l) {
    const p = l.production_id && byId[l.play_id]?.productions?.find((x) => x.id === l.production_id);
    if (!p) return l.venue ? ` · ${esc(l.venue)}` : "";
    const y = prodYear(p);
    return ` · ${esc(l.venue || prodLabel(p).where)}${y > -9999 ? `, ${esc(fy(y))} production` : ""}`;
  }
  function reviewHTML(l, { poster: withPoster = true, full = false } = {}) {
    const w = byId[l.play_id];
    const mine = me && l.user_id === me.id;
    const body = l.review ? (l.spoilers && !mine && !full ? `<p class="spoiler">This review may contain spoilers. <button class="linkbtn" type="button" data-reveal>Read it anyway</button></p><p class="review-body" hidden>${esc(l.review)}</p>`
      : `<p class="review-body${full ? "" : " clamp"}">${esc(l.review)}</p>`) : "";
    return `<li class="review${withPoster && w ? "" : " noposter"}">${withPoster && w ? poster(w, { badge: false, cls: "sm" }) : ""}
      <div>${withPoster ? `<h3 class="review-title"><a href="${playUrl(l.play_id)}">${esc(w?.title || l.play_title)}</a>${w && fmtDate(w) ? `<small>${esc(fmtDate(w))}</small>` : ""}</h3>` : ""}
        <div class="review-head">${avatar(l.profile, "sm")}<a href="#/u/${esc(l.profile?.username)}">${who(l.profile)}</a>${l.rating ? `<span class="stars" aria-label="${starsLabel(l.rating)}">${stars(l.rating)}</span>` : ""}${l.liked ? `<span class="heart" title="Liked it">♥</span>` : ""}${l.rewatch ? `<span title="Seen before">↻</span>` : ""}
          <span>${l.seen_on ? `Seen ${esc(fmtPartial(l.seen_on))}${mine && l.seen_time ? `, ${esc(fmtTime(l.seen_time))}` : ""}` : ago(l.created_at)}${reviewProd(l)}</span>${VIS_LABEL[l.visibility] ? `<span class="vis" title="${VIS_TITLE[l.visibility]}">${VIS_LABEL[l.visibility]}</span>` : ""}</div>
        ${heldNote(l)}${l.pending ? `<p class="pending-note">${PENDING_TEXT()}</p>` : ""}${body}
        <div class="review-foot">
          ${S.kind !== "local" && !isLocalId(l.id) ? `<button type="button" data-like-log="${esc(l.id)}" aria-pressed="${!!l.liked_by_me}">♥ <span>${l.likes ? l.likes.toLocaleString() : ""}</span> ${l.liked_by_me ? "Liked" : "Like"}</button>
          <a href="#/review/${esc(l.id)}">${l.comments ? plural(l.comments, "comment") : "Comment"}</a>` : ""}
          ${full && S.kind !== "local" && !isLocalId(l.id) && (l.visibility || "public") === "public" && !l.held ? `<button type="button" data-share-review="${esc(l.id)}" data-title="${esc(`${l.profile?.display_name || cap(l.profile?.username) || "A member"}'s review of ${w?.title || l.play_title} on Billd`)}">Share</button>` : ""}
          ${mine ? `<button type="button" data-edit-log="${esc(l.id)}">Edit</button>` : l.review ? modButton("review", l.id, l.user_id) : ""}
        </div></div></li>`;
  }
  async function likeLog(btn) {
    if (!requireMe("Log in to like reviews.")) return;
    const on = btn.getAttribute("aria-pressed") !== "true";
    try {
      await S.likeLog(+btn.dataset.likeLog, on);
      btn.setAttribute("aria-pressed", String(on));
      const n = +($("span", btn).textContent || 0) + (on ? 1 : -1);
      btn.innerHTML = `♥ <span>${n > 0 ? n : ""}</span> ${on ? "Liked" : "Like"}`;
    } catch (e) { toast(e.message); }
  }
  async function renderReview(id) {
    const tok = routeSeq;
    const l = await S.getLog(id);
    if (stale(tok)) return;
    if (!l) return renderNotFound();
    if (isLocalId(l.id)) { location.replace(playUrl(l.play_id)); return; }  // not on the server yet: nothing to comment on
    const w = byId[l.play_id];
    document.title = `${l.profile?.display_name || l.profile?.username || "A member"}'s review of ${w?.title || l.play_title} · Billd`;
    pageEl().innerHTML = `<div class="wrap" style="max-width:820px;padding-top:30px"><ul class="reviews">${reviewHTML(l, { full: true })}</ul>
      <section class="sec"><div class="sec-head"><h2>Comments</h2></div><ul class="comments" id="cm-list"><li class="hint">Loading…</li></ul>
      ${signedIn() && S.kind !== "local" ? `<form class="comment-form" id="cm-form"><label class="vh" for="cm-body">Add a comment</label><input id="cm-body" maxlength="2000" placeholder="Add a comment…" required><button class="btn" type="submit">Post</button></form>` : S.kind !== "local" ? `<p class="hint"><button class="linkbtn" type="button" data-auth-open="in">Log in</button> to comment.</p>` : ""}</section>
      ${w ? `<p style="margin-top:30px"><a class="linkbtn" href="${playUrl(w.id)}">More about ${esc(w.title)} →</a></p>` : ""}</div>`;
    const draw = async () => {
      const cs = notBlocked(await S.comments(l.id));
      if (stale(tok)) return;
      $("#cm-list").innerHTML = cs.length ? cs.map((c) => `<li><a class="who" href="#/u/${esc(c.profile?.username)}">${who(c.profile)}</a>${esc(c.body)}${heldNote(c, "span")}<time datetime="${esc(c.created_at)}">${ago(c.created_at)}</time>${me && c.user_id === me.id ? ` <button class="linkbtn danger" type="button" data-del-c="${c.id}">Delete</button>` : ` ${modButton("comment", c.id, c.user_id, "linkbtn")}`}</li>`).join("") : `<li class="hint">No comments yet.</li>`;
    };
    draw();
    $("#cm-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const body = $("#cm-body").value.trim(); if (!body) { toast("Write your comment first."); $("#cm-body").focus(); return; }
      try { const c = await S.addComment(l.id, body); $("#cm-body").value = ""; draw(); if (c?.held) toast(HELD_SAVED); } catch (err) { toast(err.message); }
    });
    $("#cm-list").addEventListener("click", async (e) => {
      const d = e.target.closest("[data-del-c]"); if (d) { await S.deleteComment(+d.dataset.delC); draw(); }
      const r = e.target.closest("[data-mod-remove^='comment:']"); if (r) { e.stopPropagation(); removePost("comment", r.dataset.modRemove.split(":")[1], draw); }
    });
  }

  // ---------------------------------------------------------------- log dialog
  // prod: the production the entry is about (its own stars), playRating: the play's (owner, 16 Dec 2026: "I may love a play
  // but hate a certain production"); touched: the member has set the production's stars themselves
  const logState = { play: null, edit: null, liked: false, rating: 0, fromPlan: null, prod: null, prodPre: null, playRating: 0, touched: false };
  // prefill: the date and theatre of a plan (openPlan) being logged after the show
  function openLog(playId, edit, prefill) {
    if (!requireMe("Log in to keep a diary of the shows you see.")) return;
    const d = $("#logd");
    logState.edit = edit || null;
    logState.fromPlan = prefill?.fromPlan ? playId : null;
    // a new entry starts from the rating and like already given to the show
    const st = playId ? myStatus[playId] : null;
    logState.liked = edit ? !!edit.liked : !!st?.liked; logState.rating = edit ? (edit.rating || 0) : (st?.rating || 0);
    logState.prod = null; logState.prodPre = edit?.production_id || prefill?.production_id || null; logState.touched = !!edit;
    logState.playRating = st?.rating || 0;
    $("#log-prod-f").hidden = true; $("#log-prod").innerHTML = ""; $("#log-play-row").hidden = true; $("#log-rate-l").textContent = "Rating";
    $("#log-pick-f").hidden = !!playId;
    $("#log-form").hidden = !playId;
    $("#log-pick").value = ""; $("#log-pick-list").innerHTML = "";
    $("#log-note").hidden = true;
    if (playId) setLogPlay(playId); else { $("#log-title").textContent = "What did you see?"; $("#log-meta").textContent = ""; $("#log-poster").innerHTML = ""; $("#log-kicker").textContent = "Log a show"; }
    $("#log-date").value = edit ? (edit.seen_on || "") : prefill?.seen_on && prefill.seen_on <= localToday() ? prefill.seen_on : localToday();
    $("#log-date").max = localToday();
    $("#log-time").value = (edit ? edit.seen_time : prefill?.time || "")?.slice(0, 5) || "";  // the curtain-up time, for the member's own diary
    $("#log-venue").value = edit?.venue || prefill?.venue || ""; $("#log-city").value = edit?.city || prefill?.city || "";
    $("#log-review").value = edit?.review || "";
    $("#log-spoil").checked = !!edit?.spoilers; $("#log-rewatch").checked = !!edit?.rewatch;
    $("#log-del").hidden = !edit;
    $("#log-vis-f").hidden = S.kind === "local";
    let lastVis = "public"; try { lastVis = localStorage.getItem("billd-vis") || "public"; } catch (e) { /* default */ }
    $("#log-vis").value = edit?.visibility || lastVis;
    $("#log-save").textContent = edit ? "Save changes" : "Save";
    $("#log-rate").outerHTML = rateHTML("lrate", logState.rating, "big").replace('class="rate big"', 'class="rate big" id="log-rate"');
    const r = $("#log-rate"); r.dataset.value = logState.rating; wireRate(r, (v) => { logState.rating = v; logState.touched = true; });
    $("#log-prate").outerHTML = rateHTML("lprate", logState.playRating, "big").replace('class="rate big"', 'class="rate big" id="log-prate"');
    const pr = $("#log-prate"); pr.dataset.value = logState.playRating; wireRate(pr, (v) => (logState.playRating = v));
    $("#log-like").setAttribute("aria-pressed", String(logState.liked));
    if (!d.open) d.showModal();
    (playId ? $("#log-date") : $("#log-pick")).focus();
  }
  function setLogPlay(playId) {
    const w = byId[playId]; logState.play = w;
    $("#log-pick-f").hidden = true; $("#log-form").hidden = false;
    $("#log-kicker").textContent = logState.edit ? "Edit diary entry" : "I saw…";
    $("#log-title").textContent = w.title;
    $("#log-meta").textContent = [fmtDate(w), byText(w)].filter(Boolean).join(" · ");
    $("#log-poster").innerHTML = poster(w, { badge: false });
    if (!logState.edit && !logState.rating && myStatus[w.id]?.rating) { logState.rating = myStatus[w.id].rating; const r = $("#log-rate"); r.dataset.value = logState.rating; paintRate(r, logState.rating); }
    if (!logState.edit && !logState.liked && myStatus[w.id]?.liked) { logState.liked = true; $("#log-like").setAttribute("aria-pressed", "true"); }
    // the theatres where it is on now come first among the suggestions
    const run = (r) => [venues[r.venue]?.name, places[r.place]?.name];
    const fill = () => {
      const rs = w.productions.flatMap((p) => p.runs).sort((a, b) => (listingStatus(b.checked, b.from, b.to) ? 1 : 0) - (listingStatus(a.checked, a.from, a.to) ? 1 : 0) || (b.from || "").localeCompare(a.from || ""));
      const seen = new Set();
      $("#log-venues").innerHTML = rs.map(run).filter(([v]) => v && !seen.has(v) && seen.add(v)).slice(0, 30).map(([v, c]) => `<option value="${esc(v)}">${esc(c || "")}</option>`).join("");
      // which production: on now, coming, past, nearest first; the one to start from is the one asked for (a production's
      // Review button, the entry being edited), else the one the member marked, else the likeliest if it's on or just closed
      if (logState.play !== w) return;
      const order = prodOrder(w.productions, hereGuess()).list;
      const top = rankProds(w, hereGuess(), prodMarks.play === w.id ? prodMarks.mine : {})[0];
      const pre = logState.prodPre && w.productions.find((p) => p.id === logState.prodPre)
        || (!logState.edit && top && (prodMarks.play === w.id && prodMarks.mine[top.p.id] || prodDays(top.p) <= 60) ? top.p : null);
      if (order.length) {
        $("#log-prod").innerHTML = `<option value="">Not listed, or not sure</option>` + order.map((p) => {
          const l = prodLabel(p); return `<option value="${esc(p.id)}">${esc([prodPhase(p) < 2 ? PHASE_NAME[prodPhase(p)] : "", l.where, l.when].filter(Boolean).join(" · "))}</option>`;
        }).join("");
        $("#log-prod").value = pre ? pre.id : "";
        $("#log-prod-f").hidden = false;
      }
      setLogProd(pre || null, !logState.edit);
    };
    loadDetail(w).then(fill).catch(() => {});
  }
  // the entry is about one production: its own stars, and the play's in a second row; the theatre and city follow it
  function setLogProd(p, fillPlace) {
    const w = logState.play; logState.prod = p || null;
    $("#log-rate-l").textContent = p ? "This production" : "Rating";
    $("#log-play-row").hidden = !p;
    if (!logState.touched) {
      logState.rating = p ? (prodMarks.play === w?.id && prodMarks.mine[p.id]?.rating) || 0 : (myStatus[w?.id]?.rating || 0);
      const r = $("#log-rate"); r.dataset.value = logState.rating; paintRate(r, logState.rating); $$("input", r).forEach((i) => (i.checked = +i.value === logState.rating));
    }
    if (p && fillPlace) {
      const run = p.runs.find((x) => listingStatus(x.checked, x.from, x.to) && x.venue) || p.runs.find((x) => x.venue) || p.runs[0];
      if (run) { $("#log-venue").value = venues[run.venue]?.name || ""; $("#log-city").value = places[run.place]?.name || ""; }
    }
  }
  $("#log-prod").addEventListener("change", (e) => { const w = logState.play; if (w) setLogProd(w.productions.find((p) => p.id === e.target.value), true); });
  $("#log-nodate").addEventListener("click", () => { $("#log-date").value = ""; $("#log-time").value = ""; });
  $("#log-venue").addEventListener("change", () => {
    const w = logState.play; if (!w) return;
    const r = w.productions.flatMap((p) => p.runs).find((x) => venues[x.venue]?.name === $("#log-venue").value);
    if (r && places[r.place] && !$("#log-city").value) $("#log-city").value = places[r.place].name;
  });
  $("#log-pick").addEventListener("input", (e) => {
    const q = fold(e.target.value).split(/\s+/).filter(Boolean);
    if (!q.length) { $("#log-pick-list").innerHTML = ""; return; }
    const hits = works.filter((w) => q.every((t) => w._hay.includes(t))).sort((a, b) => b._pop - a._pop).slice(0, 12);
    $("#log-pick-list").innerHTML = hits.map((w) => `<li><button type="button" data-pick="${esc(w.id)}"><span>${esc(w.title)}</span><small>${esc([fmtDate(w), byText(w)].filter(Boolean).join(" · "))}</small></button></li>`).join("") || `<li class="hint">No match. Billd doesn't have it? <button class="linkbtn" type="button" data-suggest-play>Suggest a play</button></li>`;
  });
  $("#log-pick-list").addEventListener("click", (e) => { const b = e.target.closest("[data-pick]"); if (b) { setLogPlay(b.dataset.pick); $("#log-date").focus(); } });
  $("#log-like").addEventListener("click", (e) => { logState.liked = !logState.liked; e.currentTarget.setAttribute("aria-pressed", String(logState.liked)); });
  $("#log-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const w = logState.play;
    if (!w) { note("#log-note", "Choose the show first: type its title above and pick it from the list.", true); $("#log-pick")?.focus(); return; }
    const row = { play_id: w.id, play_title: w.title, seen_on: $("#log-date").value || null, seen_time: ($("#log-date").value && $("#log-time").value) || null, rating: logState.rating || null, liked: logState.liked,
                  review: $("#log-review").value.trim() || null, spoilers: $("#log-spoil").checked, rewatch: $("#log-rewatch").checked,
                  venue: $("#log-venue").value.trim() || null, city: $("#log-city").value.trim() || null };
    if (S.kind !== "local") { row.visibility = $("#log-vis").value; try { localStorage.setItem("billd-vis", row.visibility); } catch (e) { /* not kept */ } }
    if (row.seen_on && row.seen_on > localToday()) { note("#log-note", "The date seen can't be in the future.", true); return; }
    if (logState.edit) row.id = logState.edit.id;
    const picked = !!logState.prod;
    // "Not listed, or not sure" means no production; without the picker (no productions loaded), the theatre typed may name one
    const prod = logState.prod || (!$("#log-prod-f").hidden ? null : row.venue && w.productions.find((p) => p.runs.some((r) => venues[r.venue]?.name === row.venue)));
    if (prod) row.production_id = prod.id;
    $("#log-save").disabled = true;
    try {
      const saved = await S.saveLog(row);
      if (!logState.edit) track("event", row.review ? "review" : "log", w.id);
      // a production chosen: its stars and like are the production's, the second row of stars the play's
      const patch = { seen: true };
      if (picked) { if (logState.playRating) patch.rating = logState.playRating; }
      else { if (row.rating) patch.rating = row.rating; if (row.liked) patch.liked = true; }
      if (row.visibility) patch.visibility = row.visibility;  // the show's rating and marks follow the entry
      const s = await S.setStatus(w.id, patch); if (s) myStatus[w.id] = s;
      if (prod) await S.setProductionStatus(w.id, prod.id, { seen: true, ...(row.rating ? { rating: row.rating } : {}), ...(row.liked ? { liked: true } : {}), ...(row.visibility ? { visibility: row.visibility } : {}) }).catch(() => {});
      if (logState.fromPlan === w.id || (planOf(w.id) && planOf(w.id).date <= localToday())) await removePlan(w.id);  // seen: the plan (and its nudges) has done its job
      $("#logd").close();
      // no connection: kept on this device by outbox.js, and sent when it's back
      toast(saved?.pending ? `Saved on this ${DEVICE}. It will sync when you're back online.` : saved?.held ? HELD_SAVED
        : logState.edit ? "Entry updated" : row.review && S.kind !== "local" ? "Review posted" : "Added to your diary");
      route();
    } catch (err) { note("#log-note", err.message, true); }
    finally { $("#log-save").disabled = false; }
  });
  $("#log-del").addEventListener("click", async () => {
    if (!logState.edit || !confirm("Delete this diary entry? This can't be undone.")) return;
    try { const r = await S.deleteLog(logState.edit.id); $("#logd").close(); toast(r?.queued ? `Entry deleted. Billd will be told when this ${DEVICE} is back online.` : "Entry deleted"); route(); } catch (e) { note("#log-note", e.message, true); }
  });
  function note(sel, msg, isErr, ok) {
    const n = $(sel); n.textContent = msg || ""; n.hidden = !msg; n.classList.toggle("err", !!isErr); n.classList.toggle("ok", !!ok);
    if (msg && isErr) n.scrollIntoView?.({ block: "nearest", behavior: "smooth" });  // a long window: bring the message into view
  }


  // ---------------------------------------------------------------- plans: a date to see a show
  // "I'm going on…": a date (and curtain-up time) for a show, kept on this device (in the app, also in
  // its own storage). The app can remind the member (a local notification, no server); the app and the
  // website both make a calendar file (.ics). After the date, the home page asks how it was, to log it.
  // Plans don't reach Billd's server yet (that needs a column on play_status: docs/app-build.md).
  const planKey = () => `billd-plans-v1:${me?.id || "local"}`;
  // only well-formed plans are read back, so a damaged entry can't break the home page
  function plans() {
    const out = {};
    try {
      const all = JSON.parse(N.prefs.get(planKey()) || "{}");
      if (all && typeof all === "object") for (const [k, p] of Object.entries(all)) {
        if (p && typeof p === "object" && p.play_id === k && /^\d{4}-\d{2}-\d{2}$/.test(p.date || "") && (!p.time || /^\d{2}:\d{2}$/.test(p.time))) out[k] = p;
      }
    } catch (e) { /* damaged: none */ }
    return out;
  }
  // log out (website) or account deleted: the plans and their reminders go
  function clearPlans(key = planKey()) {
    let all = {}; try { all = JSON.parse(N.prefs.get(key) || "{}") || {}; } catch (e) { /* none */ }
    const ids = Object.values(all).filter((p) => p?.play_id && (p.remind || p.nudge)).flatMap((p) => [remindId(p.play_id), ...(p.nudge ? nudgeIds(p.play_id) : [])]);
    if (ids.length) N.reminders.cancel(ids).catch(() => {});
    N.prefs.remove(key);
  }
  const savePlans = (all) => N.prefs.set(planKey(), JSON.stringify(all));
  const planOf = (playId) => plans()[playId] || null;
  const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  function fmtTime(t) {
    const [h, m] = (t || "").split(":").map(Number);
    return Number.isFinite(h) ? `${((h + 11) % 12) + 1}${m ? ":" + String(m).padStart(2, "0") : ""} ${h < 12 ? "am" : "pm"}` : "";
  }
  function planWhen(p) {
    const dt = new Date(p.date + "T12:00:00Z");
    return `${WEEKDAYS[dt.getUTCDay()]} ${dt.getUTCDate()} ${MONTHS[dt.getUTCMonth()]}${p.time ? `, ${fmtTime(p.time)}` : ""}`;
  }
  // when each kind of reminder goes off, in the phone's own time
  function remindAt(p, kind) {
    const [y, m, d] = p.date.split("-").map(Number);
    if (kind === "eve") return new Date(y, m - 1, d - 1, 18, 0);
    if (kind === "morning") return new Date(y, m - 1, d, 9, 0);
    if (kind === "3h" && p.time) { const [hh, mm] = p.time.split(":").map(Number); return new Date(y, m - 1, d, hh - 3, mm || 0); }
    return null;
  }
  const remindId = (playId) => hash("plan:" + playId) || 1;  // one reminder per planned show
  // Check-in and review nudges (app only, opt-in on the plan): at curtain up (7:30 pm without a time)
  // "Tap to check in", and at 10 am the next day "How was it?", which opens the log. Local
  // notifications on the phone, nothing sent anywhere; no location is used.
  const nudgeIds = (playId) => [hash("checkin:" + playId) || 2, hash("review:" + playId) || 3];
  function nudgeTimes(p) {
    const [y, m, d] = p.date.split("-").map(Number);
    const [hh, mm] = (p.time || "19:30").split(":").map(Number);
    return { checkin: new Date(y, m - 1, d, hh, mm || 0), review: new Date(y, m - 1, d + 1, 10, 0) };
  }
  async function scheduleNudges(p, w) {
    const t = nudgeTimes(p), [ci, rv] = nudgeIds(w.id), soon = Date.now() + 60000;
    if (t.checkin.getTime() > soon) await N.reminders.schedule({ id: ci, at: t.checkin, title: `At ${w.title} tonight?`, body: "Tap to check in. Enjoy the show!", route: `#/nudge/checkin/${encodeURIComponent(w.id)}` });
    if (t.review.getTime() > soon) await N.reminders.schedule({ id: rv, at: t.review, title: `How was ${w.title}?`, body: "Log it and say what you thought, while it's fresh.", route: `#/nudge/review/${encodeURIComponent(w.id)}` });
  }
  // Check-in at the theatre (opt-in, this device): when Billd is opened or comes back to the front
  // within a planned show's window (90 min before curtain up to an hour after; 5-10:30 pm without a
  // time), it reads the phone's position once and, at the theatre (within 300 m), offers to check in.
  // Only theatres whose coordinates Billd knows (data/venue_coords.csv); nothing stored or sent.
  const GEO_KEY = "billd-checkin-geo";
  const geoOn = () => N.prefs.get(GEO_KEY) === "1";
  let geoBusy = false, geoLast = 0;
  function inShowWindow(p, now = new Date()) {
    const [y, m, d] = p.date.split("-").map(Number);
    if (p.time) {
      const [hh, mm] = p.time.split(":").map(Number), t = new Date(y, m - 1, d, hh, mm || 0).getTime();
      return now.getTime() >= t - 90 * 60e3 && now.getTime() <= t + 60 * 60e3;
    }
    return now >= new Date(y, m - 1, d, 17, 0) && now <= new Date(y, m - 1, d, 22, 30);
  }
  async function planVenue(p, w) {
    await loadDetail(w);
    const vs = [...new Set(w.productions.flatMap((x) => x.runs).filter((r) => listingStatus(r.checked, r.from, r.to)).map((r) => r.venue))]
      .map((id) => venues[id]).filter((v) => v && v.lat != null && v.lon != null);
    const norm = (x) => (x || "").trim().toLowerCase();
    if (p.venue) return vs.find((v) => norm(v.name) === norm(p.venue)) || null;
    return vs.length === 1 ? vs[0] : null;
  }
  async function maybeGeoCheckin() {
    if (!geoOn() || !me || geoBusy || Date.now() - geoLast < 10 * 60e3 || $("#checkin-bar:not([hidden])")) return;
    const cands = Object.values(plans()).filter((p) => p.date === localToday() && !p.checked_in && !p.geo_dismissed && inShowWindow(p));
    if (!cands.length) return;
    geoBusy = true; geoLast = Date.now();
    try {
      const targets = [];
      for (const p of cands) { const w = byId[p.play_id], v = w && await planVenue(p, w).catch(() => null); if (v) targets.push({ p, w, v }); }
      if (!targets.length) return;
      const pos = await N.position();
      const reach = Math.max(300, Math.min(pos.accuracy || 0, 800));
      const hit = targets.map((t) => ({ ...t, m: km(pos.lat, pos.lon, t.v.lat, t.v.lon) * 1000 })).filter((t) => t.m <= reach).sort((a, b) => a.m - b.m)[0];
      if (hit) showCheckinBar(hit);
    } catch (e) { /* no position: say nothing */ } finally { geoBusy = false; }
  }
  function showCheckinBar({ p, w, v }) {
    const bar = $("#checkin-bar");
    bar.innerHTML = `<p>You're at <b>${esc(v.name)}</b>. Checking in to <b>${esc(w.title)}</b>?</p>
      <div><button class="btn sm" type="button" id="ci-yes">Check in</button><button class="btn ghost sm" type="button" id="ci-no">Not now</button></div>`;
    bar.hidden = false;
    const done = (patch) => { const all = plans(); if (all[p.play_id]) { all[p.play_id] = { ...all[p.play_id], ...patch }; savePlans(all); } bar.hidden = true; };
    $("#ci-yes").addEventListener("click", () => {
      done({ checked_in: new Date().toISOString() });
      if (p.nudge) N.reminders.cancel([nudgeIds(p.play_id)[0]]).catch(() => {});  // no "tap to check in" later
      toast(`Checked in to ${w.title}. Enjoy the show!`);
    });
    $("#ci-no").addEventListener("click", () => done({ geo_dismissed: true }));
  }
  async function setGeo(on) {
    if (!on) { N.prefs.remove(GEO_KEY); return true; }
    try { await N.position({ timeout: 20000 }); } catch (e) { if (e.code === "denied" || e.code === "unsupported") { toast(e.message); return false; } }
    N.prefs.set(GEO_KEY, "1"); return true;
  }
  N.onResume(() => setTimeout(maybeGeoCheckin, 800));
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") setTimeout(maybeGeoCheckin, 800); });
  function nudgeTapped(kind, playId) {
    const p = planOf(playId), w = byId[playId];
    location.replace(playUrl(playId));
    if (!w) return;
    if (kind === "checkin") {
      if (p) { const all = plans(); all[playId] = { ...p, checked_in: new Date().toISOString() }; savePlans(all); }
      setTimeout(() => toast(`Checked in to ${w.title}. Enjoy the show!`), 300);
    } else if (kind === "review") {
      setTimeout(() => openLog(playId, null, p ? { seen_on: p.date, time: p.time, venue: p.venue, city: p.city, fromPlan: true } : undefined), 300);
    }
  }
  function reminderText(p, w) {
    const where = [p.time && `Curtain up ${fmtTime(p.time)}`, p.venue && `at ${p.venue}`].filter(Boolean).join(" ");
    const title = p.remind === "eve" ? `Tomorrow: ${w.title}` : p.remind === "3h" ? `Tonight: ${w.title}` : `Today: ${w.title}`;
    return { title, body: where ? where + "." : "Enjoy the show." };
  }
  async function removePlan(playId) {
    const all = plans(); if (!all[playId]) return;
    if (all[playId].remind) await N.reminders.cancel([remindId(playId)]);
    if (all[playId].nudge) await N.reminders.cancel(nudgeIds(playId));
    delete all[playId]; savePlans(all);
  }
  // an iCalendar file: a floating local time (the theatre's own clock), or the whole day without one
  const icsText = (t) => String(t || "").replace(/\\/g, "\\\\").replace(/[;,]/g, (c) => "\\" + c).replace(/\r?\n/g, "\\n");
  // RFC 5545: lines of at most 75 octets (UTF-8), continued with a space; never split inside a character
  const utf8 = new TextEncoder();
  function icsFold(line) {
    const out = []; let cur = "", size = 0;
    for (const ch of line) {
      const n = utf8.encode(ch).length;
      if (size + n > (out.length ? 74 : 75)) { out.push(cur); cur = ""; size = 0; }
      cur += ch; size += n;
    }
    out.push(cur);
    return out.join("\r\n ");
  }
  function icsFor(p) {
    const w = byId[p.play_id];
    const day = p.date.replace(/-/g, "");
    const next = new Date(p.date + "T12:00:00Z"); next.setUTCDate(next.getUTCDate() + 1);
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Billd//Theatre diary//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "BEGIN:VEVENT",
      `UID:${p.play_id.replace(/[^A-Za-z0-9_-]/g, "")}-${day}@billd.theater`, `DTSTAMP:${stamp}`];
    if (p.time) lines.push(`DTSTART:${day}T${p.time.replace(":", "").padEnd(4, "0")}00`, "DURATION:PT2H30M");
    else lines.push(`DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${next.toISOString().slice(0, 10).replace(/-/g, "")}`);
    lines.push(`SUMMARY:${icsText(w ? w.title : p.title)}`);
    if (p.venue || p.city) lines.push(`LOCATION:${icsText([p.venue, p.city].filter(Boolean).join(", "))}`);
    const url = N.publicUrl(playUrl(p.play_id));
    lines.push(`DESCRIPTION:${icsText(`${w ? byText(w) : ""}${w && byText(w) ? "\n" : ""}On Billd: ${url}`)}`, `URL:${url}`);
    if (p.time) lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsText(w ? w.title : p.title)}`, "TRIGGER:-PT3H", "END:VALARM");
    lines.push("END:VEVENT", "END:VCALENDAR");
    return lines.map(icsFold).join("\r\n") + "\r\n";
  }
  async function calendarFile(p) {
    const name = `${(byId[p.play_id]?.title || "show").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "show"}-${p.date}.ics`;
    try {
      const how = await N.saveFile(name, icsFor(p), "text/calendar");
      if (how === "downloaded") toast("Calendar file downloaded: open it to add the show to your calendar");
    } catch (e) { toast("Couldn't make the calendar file: " + e.message); }
  }
  let planPlay = null;
  function openPlan(playId) {
    if (!requireMe("Log in to plan the shows you'll see.")) return;
    const w = byId[playId]; if (!w) return;
    planPlay = w;
    const p = planOf(playId);
    $("#plan-title").textContent = w.title;
    $("#plan-date").min = localToday(); $("#plan-date").value = p?.date || "";
    $("#plan-time").value = p?.time || "";
    $("#plan-venue").value = p?.venue || ""; $("#plan-city").value = p?.city || "";
    $("#plan-remind-f").hidden = !N.reminders.available;
    $("#plan-remind").value = p?.remind || "";
    $("#plan-nudge-f").hidden = !N.reminders.available;
    $("#plan-nudge").checked = p ? !!p.nudge : true;
    $("#plan-geo-f").hidden = !N.position || !(APP || ("geolocation" in navigator && window.isSecureContext));
    $("#plan-geo").checked = geoOn();
    $("#plan-about").textContent = APP ? "Kept on this phone. After the date, Billd asks how it was, so you can log it."
      : "Kept in this browser. After the date, Billd asks how it was, so you can log it. In the Billd app, it can remind you too.";
    $("#plan-del").hidden = !p;
    note("#plan-note", "");
    // the theatres it's on at now, as for logging it
    loadDetail(w).then(() => {
      const runs = w.productions.flatMap((x) => x.runs).filter((r) => listingStatus(r.checked, r.from, r.to));
      const seen = new Set();
      $("#log-venues").innerHTML = runs.map((r) => [venues[r.venue]?.name, places[r.place]?.name]).filter(([v]) => v && !seen.has(v) && seen.add(v))
        .map(([v, c]) => `<option value="${esc(v)}">${esc(c || "")}</option>`).join("");
      if (!p && runs[0] && !$("#plan-venue").value) { $("#plan-venue").value = venues[runs[0].venue]?.name || ""; $("#plan-city").value = places[runs[0].place]?.name || ""; }
    }).catch(() => {});
    $("#pland").showModal();
    $("#plan-date").focus();
  }
  const planForm = () => ({ play_id: planPlay.id, title: planPlay.title, date: $("#plan-date").value, time: $("#plan-time").value,
    venue: $("#plan-venue").value.trim(), city: $("#plan-city").value.trim(), remind: N.reminders.available ? $("#plan-remind").value : "",
    nudge: N.reminders.available && $("#plan-nudge").checked });
  $("#plan-venue").addEventListener("change", () => {
    const w = planPlay; if (!w) return;
    const r = w.productions.flatMap((x) => x.runs).find((x) => venues[x.venue]?.name === $("#plan-venue").value);
    if (r && places[r.place] && !$("#plan-city").value) $("#plan-city").value = places[r.place].name;
  });
  $("#plan-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const w = planPlay; if (!w) return;
    const p = planForm();
    if (!p.date) return note("#plan-note", "Choose the date you're going.", true);
    if (p.date < localToday()) return note("#plan-note", "That date has passed. To log a show you've seen, use Log or review.", true);
    if (p.remind === "3h" && !p.time) return note("#plan-note", "Add the curtain-up time for a reminder 3 hours before.", true);
    const all = plans(), old = all[w.id];
    if (old?.remind) await N.reminders.cancel([remindId(w.id)]);
    if (old?.nudge) await N.reminders.cancel(nudgeIds(w.id));
    all[w.id] = { ...p, created_at: old?.created_at || new Date().toISOString() };
    savePlans(all);
    let msg = `Planned for ${planWhen(p)}`;
    if (p.remind) {
      try { await N.reminders.schedule({ id: remindId(w.id), at: remindAt(p, p.remind), ...reminderText(p, w), route: playUrl(w.id) }); msg += ". Billd will remind you."; }
      catch (err) { all[w.id].remind = ""; savePlans(all); note("#plan-note", `The plan is saved, but not the reminder: ${err.message}`, true); return; }
    }
    if ($("#plan-geo").checked !== geoOn() && !$("#plan-geo-f").hidden) await setGeo($("#plan-geo").checked);
    if (p.nudge) {
      try { await scheduleNudges(p, w); if (!p.remind) msg += ". Billd will check in with you on the night"; }
      catch (err) { all[w.id].nudge = false; savePlans(all); note("#plan-note", `The plan is saved, but not the check-in: ${err.message}`, true); return; }
    }
    // a show you're going to see is on your want-to-see list
    if (!myStatus[w.id]?.want && !myStatus[w.id]?.seen) S.setStatus(w.id, { want: true }).then((st) => { if (st) myStatus[w.id] = st; }).catch(() => {});
    track("event", "plan", w.id);
    $("#pland").close(); toast(msg); route();
  });
  $("#plan-ics").addEventListener("click", () => {
    if (!planPlay) return;
    const p = planForm();
    if (!p.date) return note("#plan-note", "Choose the date first.", true);
    calendarFile(p);
  });
  $("#plan-del").addEventListener("click", async () => {
    if (!planPlay) return;
    await removePlan(planPlay.id); $("#pland").close(); toast("Plan removed"); route();
  });
  // the home page's "Coming up": plans ahead, and those just past, to log
  function planStubHTML(p) {
    const w = byId[p.play_id]; if (!w) return "";
    const dt = new Date(p.date + "T12:00:00Z"), past = p.date < localToday();
    return `<li class="stub${past ? " past" : ""}"><div class="stub-d"><span>${past ? "Seen?" : WEEKDAYS[dt.getUTCDay()]}</span><b>${dt.getUTCDate()}</b><span>${MONTHS[dt.getUTCMonth()]}</span></div>
      <div class="stub-i"><h3><a href="${playUrl(w.id)}">${esc(w.title)}</a></h3><p>${esc([p.time && fmtTime(p.time), p.venue, p.city].filter(Boolean).join(" · ") || byText(w))}</p>
        <div class="stub-acts">${past ? `<button class="btn sm" type="button" data-plan-log="${esc(w.id)}">How was it? Log it</button><button class="btn ghost sm" type="button" data-plan-rm="${esc(w.id)}">I didn't go</button>`
          : `<button class="btn ghost sm" type="button" data-plan-ics="${esc(w.id)}">Add to calendar</button><button class="btn ghost sm" type="button" data-plan="${esc(w.id)}">${p.remind ? "Reminder set · change" : N.reminders.available ? "Remind me" : "Change"}</button>`}</div></div></li>`;
  }
  function comingUp() {
    const month = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    return Object.values(plans()).filter((p) => byId[p.play_id] && p.date >= month).sort((a, b) => a.date.localeCompare(b.date) || (a.time || "").localeCompare(b.time || ""));
  }

  // ---------------------------------------------------------------- add a production
  // A member pastes a production's page; the server function fetches it and web/extract.js
  // fills in the form. The member checks it, and it goes to a review queue, not onto the site.
  let apCtx = null;
  const ap = { play: null, page: null, extracted: null };
  function extractCtx() {
    if (apCtx) return apCtx;
    const weight = {};
    works.forEach((w) => w._runs.forEach((r) => { if (r.place) weight[r.place] = (weight[r.place] || 0) + 1; }));
    apCtx = {
      works: works.map((w) => ({ id: w.id, title: w.title, alt_titles: w.alt_titles, pop: w._pop, writers: writers(w).map((p) => ppl[p.person]?.name).filter(Boolean) })),
      venues: Object.values(venues).map((v) => ({ id: v.id, name: v.name, place: v.place })),
      places: Object.values(places).map((p) => ({ id: p.id, name: p.name, weight: Math.min(weight[p.id] || 0, 500) })),
      languages: D.languages,
      writersOf: (id) => (byId[id] ? byId[id].people.map((p) => ppl[p.person]?.name).filter(Boolean) : []),
    };
    return apCtx;
  }
  const SUGG_STATUS = { pending: "Waiting for review", approved: "Approved, coming soon", added: "Added, thank you", declined: "Not added" };
  function suggestionsHTML(list, heading) {
    return `<div class="sugg-box"><h3>${esc(heading)}</h3><ul>${list.map((x) => `<li>${x.play_title && heading.startsWith("Productions you suggested") && !heading.includes("this play") ? `<a href="${playUrl(x.play_id)}">${esc(x.play_title)}</a> · ` : ""}${esc([x.venue, x.city].filter(Boolean).join(", "))}${x.date_from ? `, ${esc(fmtPartial(x.date_from))}` : ""}
      <span class="badge${x.status === "added" ? " now" : ""}">${SUGG_STATUS[x.status] || x.status}</span>${x.review_note ? ` <small>${esc(x.review_note)}</small>` : ""} <small class="hint">sent ${ago(x.created_at)}</small></li>`).join("")}</ul>
      <p class="hint">Each suggestion is checked against its link before it's added to the production history.</p></div>`;
  }
  function openAddProduction(playId) {
    if (S.kind === "local") { toast("Adding productions needs Billd's server, which isn't connected on this copy."); return; }
    if (!requireMe("Log in to add a production.")) return;
    ap.play = byId[playId]; ap.page = null; ap.extracted = null;
    $("#ap-title").textContent = ap.play.title + (byText(ap.play) ? ` · ${byText(ap.play)}` : "");
    $("#ap-step1").hidden = false; $("#ap-form").hidden = true;
    $("#ap-url").value = ""; $("#ap-paste").value = ""; $("#ap-paste-box").open = false;
    note("#ap-note", "");
    if (!$("#addprod").open) $("#addprod").showModal();
    $("#ap-url").focus();
  }
  function apFill(x) {
    const set = (sel, val, key) => { const el = $(sel); el.value = val || ""; el.classList.toggle("auto", !!val); el.title = val && x.found?.[key] ? `From the page: “${x.found[key]}”` : ""; };
    set("#ap-from", x.date_from, "dates"); set("#ap-to", x.date_to, "dates");
    set("#ap-venue", x.venue, "venue"); set("#ap-city", x.city, "city");
    set("#ap-dir", (x.directors || []).join(", "), "directors"); set("#ap-cast", (x.cast || []).join(", "), "cast");
    set("#ap-adapt", (x.adapters || []).join(", "), "adapters"); set("#ap-lang", x.language_name, "language");
    $("#ap-link").value = x.url || $("#ap-url").value.trim();
    $("#ap-notes").value = x.creatives?.length ? `Creative team: ${x.creatives.join("; ")}` : "";
    $("#ap-notes").classList.toggle("auto", !!x.creatives?.length);
    $("#ap-people").innerHTML = (x.people || []).map((n) => `<button type="button" class="chip" data-person-add="${esc(n)}">+ ${esc(n)}</button>`).join("");
    $("#ap-people-f").hidden = !(x.people || []).length;
    const filled = ["date_from", "venue", "city", "directors", "cast"].some((k) => x[k] && (!Array.isArray(x[k]) || x[k].length));
    $("#ap-filled").hidden = !filled;
    const other = x.plays?.length && !x.plays.includes(ap.play.id) ? byId[x.plays[0]] : null;
    $("#ap-mismatch").hidden = !other;
    if (other) $("#ap-mismatch").innerHTML = `This page looks like it's about <b>${esc(other.title)}</b>${byText(other) ? ` by ${esc(byText(other))}` : ""}, not ${esc(ap.play.title)}. <button class="linkbtn" type="button" data-ap-switch="${esc(other.id)}">Add it to ${esc(other.title)} instead</button>`;
    // what members may pick from: theatres and cities Billd knows
    const city = places[x.place_id]?.id;
    $("#ap-venues").innerHTML = Object.values(venues).filter((v) => !city || v.place === city).slice(0, 400).map((v) => `<option value="${esc(v.name)}">${esc(places[v.place]?.name || "")}</option>`).join("");
    if (!$("#ap-cities").options.length) $("#ap-cities").innerHTML = Object.values(places).map((p) => `<option value="${esc(p.name)}">`).join("");
    if (!$("#ap-langs").options.length) $("#ap-langs").innerHTML = D.languages.map((l) => `<option value="${esc(l.name)}">`).join("");
    $("#ap-step1").hidden = true; $("#ap-form").hidden = false; note("#ap-note2", "");
    (x.venue ? $("#ap-from") : $("#ap-venue")).focus();
  }
  $("#ap-fetch").addEventListener("submit", async (e) => {
    e.preventDefault();
    const url = $("#ap-url").value.trim();
    if (!url) return note("#ap-note", "Paste the production's web address, or paste its text below.", true);
    $("#ap-go").disabled = true; note("#ap-note", "Reading the page…");
    try {
      const page = await S.fetchProductionPage(url);
      if (!page.ok) {
        note("#ap-note", page.error || "Billd couldn't read that page.", true);
        if (page.blocked) { $("#ap-paste-box").open = true; $("#ap-paste").focus(); }
        return;
      }
      ap.page = page;
      ap.extracted = BilldExtract.extract(page, { ...extractCtx(), playId: ap.play.id });
      apFill(ap.extracted);
    } catch (err) { note("#ap-note", err.message, true); $("#ap-paste-box").open = true; }
    finally { $("#ap-go").disabled = false; }
  });
  $("#ap-read").addEventListener("click", () => {
    const text = BilldExtract.pageTextFromPaste($("#ap-paste").value);
    if (text.length < 40) return note("#ap-note", "Paste the page's text first.", true);
    ap.page = { url: $("#ap-url").value.trim(), text };
    ap.extracted = BilldExtract.extract(ap.page, { ...extractCtx(), playId: ap.play.id });
    apFill(ap.extracted);
  });
  $("#ap-manual").addEventListener("click", () => { ap.extracted = null; apFill({ url: $("#ap-url").value.trim() }); });
  $("#ap-back").addEventListener("click", () => { $("#ap-form").hidden = true; $("#ap-step1").hidden = false; });
  $("#addprod").addEventListener("click", (e) => {
    const p = e.target.closest("[data-person-add]");
    if (p) { const c = $("#ap-cast"); c.value = [c.value.trim(), p.dataset.personAdd].filter(Boolean).join(", "); p.remove(); if (!$("#ap-people").children.length) $("#ap-people-f").hidden = true; return; }
    const sw = e.target.closest("[data-ap-switch]");
    if (sw) { ap.play = byId[sw.dataset.apSwitch]; $("#ap-title").textContent = ap.play.title + (byText(ap.play) ? ` · ${byText(ap.play)}` : ""); $("#ap-mismatch").hidden = true; }
  });
  $("#addprod").addEventListener("input", (e) => e.target.classList?.remove("auto"));
  $("#ap-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const v = (id) => $(id).value.trim();
    if (!v("#ap-venue") || !v("#ap-city")) return note("#ap-note2", "Say which theatre and city, at least.", true);
    if (!v("#ap-from") && !v("#ap-to")) return note("#ap-note2", "Add the opening date, or roughly when you saw it.", true);
    if (v("#ap-from") && v("#ap-to") && v("#ap-to") < v("#ap-from")) return note("#ap-note2", "The closing date is before the opening.", true);
    const lang = D.languages.find((l) => fold(l.name) === fold(v("#ap-lang")));
    const row = { play_id: ap.play.id, play_title: ap.play.title, url: v("#ap-link") || null, venue: v("#ap-venue"), city: v("#ap-city"),
      date_from: v("#ap-from") || null, date_to: v("#ap-to") || null, directors: v("#ap-dir"), cast_list: v("#ap-cast"), adapters: v("#ap-adapt"),
      language: lang ? lang.id : v("#ap-lang"), notes: v("#ap-notes"),
      extracted: ap.extracted ? { ...ap.extracted, plays: (ap.extracted.plays || []).slice(0, 3) } : null };
    if (ap.sending) return;  // a second tap while the first is on its way
    ap.sending = true; $("#ap-send").disabled = true;
    try {
      await S.suggestProduction(row);
      notifyOwner(row);
      $("#addprod").close();
      toast("Sent for review. Its status shows on this play's page and in Settings.");
      if (location.hash === playUrl(ap.play.id)) route();
    } catch (err) { note("#ap-note2", err.message, true); }
    finally { ap.sending = false; $("#ap-send").disabled = false; }
  });
  // the owner hears about each suggestion by email, through the same form service as feedback
  function notifyOwner(row) {
    if (!web) return;
    const body = { ...(web.fields || {}), from_name: "Billd", subject: `Billd: production suggested for ${row.play_title}`,
      message: [`${row.play_title} at ${row.venue}, ${row.city}`, [row.date_from, row.date_to].filter(Boolean).join(" to "),
        row.directors && `Director: ${row.directors}`, row.cast_list && `Cast: ${row.cast_list}`, row.adapters && `Adapted by: ${row.adapters}`,
        row.notes, row.url && `Link: ${row.url}`, "", "Review it with: python3 scripts/production_suggestions.py"].filter((x) => x !== null && x !== undefined && x !== false).join("\n"),
      name: me ? `${me.display_name || ""} @${me.username}`.trim() : "", play_link: N.publicUrl(playUrl(row.play_id)) };
    fetch(web.endpoint, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(body) }).catch(() => { /* the suggestion is saved either way */ });
  }
  $("#log-addprod").addEventListener("click", () => {
    if (!logState.play) return;
    const id = logState.play.id;
    $("#logd").close(); openAddProduction(id);
  });

  // ---------------------------------------------------------------- lists
  let listPlay = null;
  async function openListPicker(playId) {
    if (!requireMe("Log in to make lists.")) return;
    listPlay = playId;
    $("#listd-play").textContent = byId[playId]?.title || "";
    $("#listd-items").innerHTML = `<li class="hint">Loading…</li>`;
    $("#listd").showModal();
    drawListPicker();
  }
  async function drawListPicker() {
    const ls = await S.listsForUser(me.id);
    $("#listd-items").innerHTML = ls.length ? ls.map((l) => `<li><label><input type="checkbox" data-lid="${l.id}"${l.items.some((i) => i.play_id === listPlay) ? " checked" : ""}> <span>${esc(l.title)} <small class="hint">${plural(l.count, "show")}</small></span></label></li>`).join("")
      : `<li class="hint">You have no lists yet. Name one below.</li>`;
    $("#listd-items").dataset.lists = JSON.stringify(ls.map((l) => ({ id: l.id, items: l.items })));
  }
  $("#listd-items").addEventListener("change", async (e) => {
    const cb = e.target.closest("[data-lid]"); if (!cb) return;
    const ls = JSON.parse($("#listd-items").dataset.lists || "[]");
    const l = ls.find((x) => x.id === +cb.dataset.lid); if (!l) return;
    const items = l.items.filter((i) => i.play_id !== listPlay);
    if (cb.checked) items.push({ play_id: listPlay });
    try { await S.setListItems(l.id, items); toast(cb.checked ? "Added to list" : "Removed from list"); drawListPicker(); } catch (err) { toast(err.message); cb.checked = !cb.checked; }
  });
  $("#listd-new").addEventListener("submit", async (e) => {
    e.preventDefault();
    const title = $("#listd-name").value.trim(); if (!title) { toast("Give the new list a name first."); $("#listd-name").focus(); return; }
    try { const l = await S.saveList({ title }); await S.setListItems(l.id, [{ play_id: listPlay }]); $("#listd-name").value = ""; toast("List created"); drawListPicker(); } catch (err) { toast(err.message); }
  });
  function listCard(l) {
    const ps = l.items.slice(0, 5).map((i) => byId[i.play_id]).filter(Boolean);
    return `<a class="lcard" href="#/list/${l.id}"><div class="lcard-stack">${ps.map((w) => poster(w, { badge: false, tag: "span" })).join("")}${Array(Math.max(0, 5 - ps.length)).fill(`<span class="ph"></span>`).join("")}</div>
      <h3>${esc(l.title)}</h3><p>${who(l.profile)} · ${plural(l.count, "show")}${l.likes ? ` · ♥ ${l.likes}` : ""}</p>${l.held ? `<p class="held-note sm">Waiting for approval</p>` : ""}</a>`;
  }
  async function renderLists() {
    const tok = routeSeq;
    document.title = "Lists · Billd";
    pageEl().innerHTML = `<div class="wrap" style="padding-top:30px"><div class="results-head"><h1 class="h1">Lists</h1>${signedIn() ? `<button class="btn" type="button" id="new-list">New list</button>` : ""}</div>
      <p class="count" style="margin-top:8px">Collect, rank and share the shows you love, want to see, or think everyone should know.</p>
      ${signedIn() ? `<section class="sec"><div class="sec-head"><h2>Your lists</h2></div><div class="lists-grid" id="my-lists"><p class="hint">Loading…</p></div></section>` : ""}
      ${S.kind !== "local" ? `<section class="sec"><div class="sec-head"><h2>Recently updated</h2></div><div class="lists-grid" id="all-lists"><p class="hint">Loading…</p></div></section>` : ""}</div>`;
    $("#new-list")?.addEventListener("click", () => editList(null));
    if (signedIn()) { const ls = await S.listsForUser(me.id); if (stale(tok)) return; $("#my-lists").innerHTML = ls.map(listCard).join("") || `<p class="empty">No lists yet. Start one from any show with “Add to lists”, or with New list.</p>`; }
    if (S.kind !== "local") { const ls = notBlocked(await S.recentLists()); if (stale(tok)) return; $("#all-lists").innerHTML = ls.map(listCard).join("") || `<p class="empty">No lists yet.</p>`; }
  }
  async function renderList(id) {
    const tok = routeSeq;
    const l = await S.getList(id);
    if (stale(tok)) return;
    if (!l) return renderNotFound();
    document.title = `${l.title} · Billd`;
    const mine = me && l.user_id === me.id;
    pageEl().innerHTML = `<div class="wrap" style="padding-top:30px">
      <p class="kicker">List by <a href="#/u/${esc(l.profile?.username)}">${who(l.profile)}</a></p>
      <h1 class="h1" style="margin-top:6px">${esc(l.title)}</h1>
      ${heldNote(l)}${l.description ? `<p class="lead" style="margin-top:12px;max-width:62ch">${esc(l.description)}</p>` : ""}
      <div class="toolbar">
        ${mine ? `<button class="btn ghost sm" type="button" id="edit-list">Edit list</button>` : ""}
        ${S.kind !== "local" && !mine ? `<button class="btn ghost sm" type="button" id="like-list" aria-pressed="${l.liked_by_me}">♥ ${l.liked_by_me ? "Liked" : "Like"} ${l.likes ? `· ${l.likes}` : ""}</button>` : ""}
        <button class="btn ghost sm" type="button" id="share-list">Share</button>
        ${mine ? "" : modButton("list", l.id, l.user_id, "btn ghost sm")}
        <span class="count">${plural(l.count, "show")}</span>
      </div>
      <ul class="list-items${l.ranked ? " ranked" : ""}">${l.items.map((i) => byId[i.play_id] ? `<li>${cell(byId[i.play_id], i.note ? `<div class="cell-cap">${esc(i.note)}</div>${heldNote({ held: i.held, user_id: l.user_id }, "div")}` : "")}</li>` : "").join("") || `<li class="empty">This list is empty.</li>`}</ul></div>`;
    $("#edit-list")?.addEventListener("click", () => editList(l));
    $("#share-list").addEventListener("click", () => share(`${l.title}, a list on Billd`, `#/list/${l.id}`));
    $("#like-list")?.addEventListener("click", async (e) => {
      if (!requireMe("Log in to like lists.")) return;
      try { await S.likeList(l.id, !l.liked_by_me); route(); } catch (err) { toast(err.message); }
    });
  }
  // the list and profile editors redraw their form; this puts focus back on the same control
  function refocus(attrs) {
    if (!attrs) return;
    for (const [k, v] of attrs) {
      const el = $(`#edit-form [${k}="${CSS.escape(v)}"]`) || $(`#edit-form [${k}]`);
      if (el) { el.focus(); return; }
    }
    $("#edit-form input")?.focus();
  }
  const focusKey = (e) => { const b = e.target.closest("button"); return b ? [...b.attributes].filter((a) => a.name.startsWith("data-")).map((a) => [a.name, a.value]) : null; };
  function editList(l) {
    const items = l ? [...l.items] : [];
    $("#edit-title").textContent = l ? "Edit list" : "New list";
    const draw = () => {
      $("#edit-form").innerHTML = `
        <div class="field"><label for="el-title">Name</label><input id="el-title" maxlength="100" required value="${esc(l?.title || "")}"></div>
        <div class="field"><label for="el-desc">Description <span class="opt">(optional)</span></label><textarea id="el-desc" maxlength="2000" style="min-height:5em">${esc(l?.description || "")}</textarea></div>
        <label class="check"><input type="checkbox" id="el-ranked"${l?.ranked ? " checked" : ""}> Ranked list (numbered in order)</label>
        <div class="field"><label for="el-add">Add a show</label><input id="el-add" type="search" placeholder="Start typing a title" autocomplete="off"><ul class="pick" id="el-pick"></ul></div>
        <ol class="list-edit" id="el-items">${items.map((it, i) => `<li><span>${esc(byId[it.play_id]?.title || it.play_id)}</span><button type="button" data-up="${i}" aria-label="Move up">↑</button><button type="button" data-down="${i}" aria-label="Move down">↓</button><button type="button" data-rm="${i}" aria-label="Remove">×</button></li>`).join("")}</ol>
        <p class="note" id="el-note" hidden></p>
        <div class="acts">${l ? `<button class="linkbtn danger" type="button" id="el-del">Delete list</button>` : ""}<button class="btn" type="submit">${l ? "Save" : "Create list"}</button></div>`;
    };
    draw();
    const form = $("#edit-form");
    form.oninput = (e) => {
      if (e.target.id !== "el-add") return;
      const q = fold(e.target.value).split(/\s+/).filter(Boolean);
      $("#el-pick").innerHTML = q.length ? works.filter((w) => q.every((t) => w._hay.includes(t))).sort((a, b) => b._pop - a._pop).slice(0, 8)
        .map((w) => `<li><button type="button" data-addp="${esc(w.id)}"><span>${esc(w.title)}</span><small>${esc(fmtDate(w))}</small></button></li>`).join("") : "";
    };
    form.onclick = async (e) => {
      const add = e.target.closest("[data-addp]");
      const snap = { title: $("#el-title").value, desc: $("#el-desc").value, ranked: $("#el-ranked").checked };
      const restore = () => { $("#el-title").value = snap.title; $("#el-desc").value = snap.desc; $("#el-ranked").checked = snap.ranked; };
      if (add) { if (!items.some((i) => i.play_id === add.dataset.addp)) items.push({ play_id: add.dataset.addp }); draw(); restore(); $("#el-add").focus(); return; }
      const up = e.target.closest("[data-up]"), dn = e.target.closest("[data-down]"), rm = e.target.closest("[data-rm]");
      if (up && +up.dataset.up > 0) { const i = +up.dataset.up; [items[i - 1], items[i]] = [items[i], items[i - 1]]; draw(); restore(); refocus([["data-up", String(i - 1)]]); return; }
      if (dn && +dn.dataset.down < items.length - 1) { const i = +dn.dataset.down; [items[i + 1], items[i]] = [items[i], items[i + 1]]; draw(); restore(); refocus([["data-down", String(i + 1)]]); return; }
      if (rm) { const k = focusKey(e); items.splice(+rm.dataset.rm, 1); draw(); restore(); refocus(k); return; }
      if (e.target.closest("#el-del")) {
        if (!confirm("Delete this list? This can't be undone.")) return;
        try { await S.deleteList(l.id); $("#editd").close(); toast("List deleted"); location.hash = "#/lists"; } catch (err) { note("#el-note", err.message, true); }
      }
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      const title = $("#el-title").value.trim(); if (!title) { note("#el-note", "Give the list a name.", true); return; }
      try {
        const saved = await S.saveList({ id: l?.id, title, description: $("#el-desc").value.trim() || null, ranked: $("#el-ranked").checked });
        await S.setListItems(saved.id, items);
        $("#editd").close(); toast(saved.held ? HELD_SAVED : l ? "List saved" : "List created");
        if (location.hash === `#/list/${saved.id}`) route(); else location.hash = `#/list/${saved.id}`;
      } catch (err) { note("#el-note", err.message, true); }
    };
    $("#editd").showModal();
    $("#el-title").focus();
  }

  // ---------------------------------------------------------------- profiles
  function renderMe() {
    if (me) { location.replace("#/u/" + encodeURIComponent(me.username)); return; }
    document.title = "Billd";
    pageEl().innerHTML = `<div class="wrap" style="padding-top:40px;max-width:640px"><h1 class="h1">Your theatre diary</h1>
      <p class="lead" style="margin-top:12px">Create a free account to log the shows you see, rate and review them, make lists, and follow friends.</p>
      <div class="acts" style="margin-top:20px;justify-content:flex-start"><button class="btn" type="button" data-auth-open="up">Create account</button><button class="btn ghost" type="button" data-auth-open="in">Log in</button></div></div>`;
  }
  let followingSet = null;
  async function myFollowing() {
    if (!me || S.kind === "local") return new Set();
    if (!followingSet) followingSet = new Set((await S.following(me.id)).map((p) => p.id));
    return followingSet;
  }
  async function renderProfile(username, tab = "") {
    const tok = routeSeq;
    const p = await S.getProfile(username);
    if (stale(tok)) return;
    if (!p) return renderNotFound();
    const mine = me && p.id === me.id;
    document.title = `${p.display_name || p.username} · Billd`;
    const [logs, statuses, lists] = await Promise.all([S.logsForUser(p.id), S.statusesFor(p.id), S.listsForUser(p.id)]);
    const [following, followers] = S.kind === "local" ? [[], []] : (await Promise.all([S.following(p.id), S.followers(p.id)])).map((ps) => notBlocked(ps, "id"));
    const blocked = !mine && blockedSet.has(p.id);
    const fset = await myFollowing();
    if (stale(tok)) return;
    const seen = statuses.filter((s) => s.seen), want = statuses.filter((s) => s.want && !s.seen), liked = statuses.filter((s) => s.liked);
    const year = logs.filter((l) => (l.seen_on || l.created_at).startsWith(String(THIS_YEAR))).length;
    const base = "#/u/" + encodeURIComponent(p.username);
    const tabs = [["", "Profile"], ["diary", "Diary"], ["reviews", "Reviews"], ["seen", "Seen"], ["want", "Want to see"], ["lists", "Lists"], ["likes", "Likes"]]
      .concat(S.kind !== "local" ? [["following", "Following"], ["followers", "Followers"]] : []);
    let body = "";
    const grid = (rows, extra) => `<div class="grid">${rows.map((s) => byId[s.play_id] ? cell(byId[s.play_id], extra ? extra(s) : `<div class="cell-meta">${s.rating ? `<span class="stars">${stars(s.rating)}</span>` : ""}${s.liked ? `<span class="heart">♥</span>` : ""}</div>`) : "").join("")}</div>`;
    if (!tab) {
      const favs = (p.favorites || []).map((id) => byId[id]);
      // diary entries and shows marked seen without one, newest first, each play once
      const loggedPlays = new Set(logs.map((l) => l.play_id));
      const recent = logs.map((l) => ({ ...l, _log: true, when: l.seen_on || l.created_at.slice(0, 10), at: l.created_at }))
        .concat(seen.filter((s) => !loggedPlays.has(s.play_id)).map((s) => ({ ...s, when: (s.updated_at || "").slice(0, 10), at: s.updated_at || "" })))
        .filter((x) => byId[x.play_id])
        .sort((a, b) => b.when.localeCompare(a.when) || String(b.at).localeCompare(String(a.at)));
      const onStage = want.map((s) => byId[s.play_id]).filter((w) => w && w._now).slice(0, 4);
      const critics = following.slice(0, 4);
      const lines = critics.length ? await Promise.all(critics.map((c) => S.logsForUser(c.id, { limit: 40 }).catch(() => []))) : [];
      if (stale(tok)) return;
      const thisYear = logs.filter((l) => (l.seen_on || l.created_at).startsWith(String(THIS_YEAR)));
      const rated = thisYear.filter((l) => l.rating);
      const venues = new Set(thisYear.map((l) => (l.venue || "").trim().toLowerCase()).filter(Boolean));
      const aside = `${onStage.length ? `<section class="sec"><div class="sec-head"><h2>${mine ? "Tickets to get" : "Wants to see"}</h2><a href="${base}/want">All →</a></div>
          <ul class="stubs">${onStage.map(stubHTML).join("")}</ul></section>` : ""}
        ${critics.length ? `<section class="sec"><div class="sec-head"><h2>${mine ? "Critics I follow" : "Follows"}</h2><a href="${base}/following">All →</a></div>
          <ul class="critics">${critics.map((c, i) => criticHTML(c, lines[i], fset)).join("")}</ul></section>` : ""}
        <div class="season-card"><b>${mine ? "Your" : who(p) + "’s"} ${THIS_YEAR} season</b><p>${plural(thisYear.length, "show")}${venues.size ? ` · ${plural(venues.size, "theatre")}` : ""}${rated.length ? ` · ${(rated.reduce((a, l) => a + l.rating, 0) / rated.length / 2).toFixed(1)}★ average` : ""}</p>
          <a class="btn brass sm" href="${base}/diary">Open the diary</a></div>`;
      body = `<div class="prof-cols"><div>
        <section class="sec"><div class="sec-head"><h2>Recently in the diary</h2><a href="${base}/diary">Diary →</a></div>
          ${recent.length ? `<div class="scraps">${recent.slice(0, 8).map((l) => scrapHTML(l, mine)).join("")}</div>` : `<p class="empty">${mine ? `Nothing logged yet. <button class="linkbtn" type="button" data-log>Log the last show you saw.</button>` : "Nothing logged yet."}</p>`}</section>
        <section class="sec"><div class="sec-head"><h2>Favourite shows</h2>${mine ? `<button type="button" id="edit-favs">Edit</button>` : ""}</div>
          <div class="favs">${[0, 1, 2, 3].map((i) => favs[i] ? `<div>${poster(favs[i], { badge: false })}</div>` : `<div class="fav-empty">${mine ? "Pick a favourite in Edit profile" : ""}</div>`).join("")}</div></section>
        ${logs.some((l) => l.review) ? `<section class="sec"><div class="sec-head"><h2>Recent reviews</h2><a href="${base}/reviews">All →</a></div><ul class="reviews">${logs.filter((l) => l.review).slice(0, 3).map((l) => reviewHTML(l)).join("")}</ul></section>` : ""}
        </div><aside aria-label="Tickets, critics and season">${aside}</aside></div>`;
    } else if (tab === "diary") {
      body = diaryHTML(logs, mine);
    } else if (tab === "reviews") {
      const rv = logs.filter((l) => l.review);
      body = rv.length ? `<ul class="reviews">${rv.map((l) => reviewHTML(l)).join("")}</ul>` : `<p class="empty">No reviews yet.</p>`;
    } else if (tab === "seen") body = seen.length ? grid(seen) : `<p class="empty">No shows marked as seen yet.</p>`;
    else if (tab === "want") body = want.length ? grid(want, () => "") : `<p class="empty">Nothing on the want-to-see list. Tap “Want to see” on any show.</p>`;
    else if (tab === "likes") body = liked.length ? grid(liked) : `<p class="empty">No liked shows yet.</p>`;
    else if (tab === "lists") body = `${mine ? `<p><button class="btn sm" type="button" id="new-list2">New list</button></p>` : ""}<div class="lists-grid">${lists.map(listCard).join("") || `<p class="empty">No lists yet.</p>`}</div>`;
    else if (tab === "following" || tab === "followers") {
      const ps = tab === "following" ? following : followers;
      body = ps.length ? `<ul class="members">${ps.map((m) => memberHTML(m, fset)).join("")}</ul>` : `<p class="empty">${tab === "following" ? "Not following anyone yet." : "No followers yet."}</p>`;
    }
    pageEl().innerHTML = `<div class="prof-mast"><div class="wrap">
      <header class="prof">${avatar(p, "lg")}
        <div class="prof-main"><h1>${who(p)}’s Show Diary</h1><div class="handle">@${esc(p.username)}${S.kind === "local" ? " · saved on this device" : ""} ${roleBadge(p.id)}</div>${p.bio ? `<p class="bio">${esc(p.bio)}</p>` : ""}
          <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">${mine ? `<a class="btn ghost sm" href="#/settings">Edit profile</a>${S.kind !== "local" ? `<button class="btn ghost sm" type="button" data-logout>Log out</button>` : ""}` : S.kind !== "local" && !blocked ? `<button class="btn sm${fset.has(p.id) ? " on" : ""}" type="button" data-follow="${p.id}" data-on="${fset.has(p.id)}">${fset.has(p.id) ? "Following" : "Follow"}</button>` : ""}
            ${!mine && me && S.kind !== "local" ? (outranks(p.id) ? `<button class="btn ghost sm" type="button" data-manage="${p.id}">Manage</button>` : `<button class="btn ghost sm" type="button" data-report="profile:${p.id}:${p.id}">Report</button>${avatarSrc(p) ? `<button class="btn ghost sm" type="button" data-report="photo:${p.id}:${p.id}">Report photo</button>` : ""}`) : ""}
            ${!mine && me && S.kind !== "local" ? `<button class="btn ghost sm${blocked ? "" : " danger"}" type="button" data-block="${p.id}" data-name="${esc(p.display_name || p.username)}">${blocked ? "Unblock" : "Block"}</button>` : ""}
            <button class="btn ghost sm" type="button" id="share-prof">Share</button></div></div>
        <div class="prof-stats"><a href="${base}/seen"><b>${seen.length.toLocaleString()}</b><span>Shows</span></a><a href="${base}/diary"><b>${year.toLocaleString()}</b><span>This year</span></a><a href="${base}/lists"><b>${lists.length}</b><span>Lists</span></a>
          ${S.kind !== "local" ? `<a href="${base}/following"><b>${following.length}</b><span>Following</span></a><a href="${base}/followers"><b>${followers.length}</b><span>Followers</span></a>` : ""}</div>
      </header></div></div><div class="wrap">
      ${blocked ? `<p class="banner" style="margin:0 0 16px"><b>You've blocked ${who(p)}.</b> You don't see their diary, reviews, comments or lists, and they can't follow you or like or comment on your reviews.</p>` : ""}
      <nav class="tabs" aria-label="Profile">${tabs.map(([k, n]) => `<a href="${base}${k ? "/" + k : ""}"${k === (tab || "") ? ' aria-current="page"' : ""}>${n}</a>`).join("")}</nav>
      ${body}</div>`;
    $('.tabs a[aria-current="page"]')?.scrollIntoView({ inline: "center", block: "nearest" });
    $("#share-prof").addEventListener("click", () => share(`${p.display_name || p.username} on Billd`, "#/u/" + encodeURIComponent(p.username)));
    $("#edit-favs")?.addEventListener("click", () => editProfile());
    $("#new-list2")?.addEventListener("click", () => editList(null));
  }
  // A diary entry as a programme pasted into a scrapbook: the cover, the night, the stars and the
  // member's own words in pen. Works for a log and for a show marked seen without one.
  function scrapHTML(l, mine) {
    const w = byId[l.play_id];
    const d = l.seen_on || (l.created_at || "").slice(0, 10) || l.when || "";
    const dt = /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + "T12:00:00Z") : null;
    const day = dt ? `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][dt.getUTCDay()]} ${dt.getUTCDate()} ${MONTHS[dt.getUTCMonth()]}${mine && l.seen_time ? `, ${fmtTime(l.seen_time)}` : ""}` : "";
    const note = (l.review || "").trim().replace(/\s+/g, " ");
    const isLog = !!l._log || "seen_on" in l;
    return `<article class="scrap"><a href="${playUrl(l.play_id)}" aria-label="${esc(w?.title || l.play_title || "")}">${w ? poster(w, { tag: "span", badge: false }) : ""}</a>
      <div class="scrap-meta">${day ? `<time datetime="${esc(d)}">${esc(day)}</time>` : "<span></span>"}${l.rating ? `<span class="stars" aria-label="${starsLabel(l.rating)}">${stars(l.rating)}</span>` : ""}</div>
      ${note ? `<p class="scrap-note">${isLocalId(l.id) ? esc(note.length > 110 ? note.slice(0, 108).trimEnd() + "…" : note) : `<a href="#/review/${esc(l.id)}">${esc(note.length > 110 ? note.slice(0, 108).trimEnd() + "…" : note)}</a>`}</p>` : ""}
      ${l.venue ? `<p class="scrap-venue">${esc(l.venue)}</p>` : ""}${l.held ? `<p class="held-note sm" title="${HELD_TEXT}">Waiting for approval</p>` : ""}${l.pending ? `<p class="pending-note sm" title="${PENDING_TEXT()}">Saved on this ${DEVICE} · will sync</p>` : ""}
      <div class="scrap-foot">${l.liked ? `<span class="heart" title="Liked" aria-label="Liked">♥</span>` : ""}${l.rewatch ? `<span title="Seen before" aria-label="Seen before">↻</span>` : ""}${note && !isLocalId(l.id) ? `<a href="#/review/${esc(l.id)}">Review</a>` : ""}${mine && isLog && l.id ? `<button class="end" type="button" data-edit-log="${esc(l.id)}" aria-label="Edit entry">✎</button>` : ""}</div></article>`;
  }
  // A show on the want-to-see list that is on stage: a ticket stub dated by its closing or opening night
  function stubHTML(w) {
    const rs = w._runs.filter((r) => r.st);
    const soon = w._now === "soon";
    const d = soon ? rs.map((r) => r.from).filter((x) => x && x.length === 10).sort()[0] : rs.map((r) => r.to).filter((x) => x && x.length === 10).sort().pop();
    const dt = d ? new Date(d + "T12:00:00Z") : null;
    const block = dt ? `<span>${soon ? "Opens" : "Until"}</span><b>${dt.getUTCDate()}</b><span>${MONTHS[dt.getUTCMonth()]}</span>` : `<span>On</span><b>now</b>`;
    return `<li class="stub"><div class="stub-d">${block}</div><div class="stub-i"><h3><a href="${playUrl(w.id)}">${esc(w.title)}</a></h3><p>${esc(nowWhere(w))}</p>
      <a class="btn ghost sm" href="${playUrl(w.id)}">Tickets →</a></div></li>`;
  }
  function criticHTML(c, logs, fset) {
    const last = (logs || []).find((l) => l.review);
    const line = last ? last.review.trim().replace(/\s+/g, " ") : "";
    return `<li class="critic">${avatar(c)}<div class="critic-i"><a href="#/u/${esc(c.username)}">${who(c)}</a><small>${plural((logs || []).length, "diary entry", "diary entries")}</small>
      ${line ? `<q>${esc(line.length > 60 ? line.slice(0, 58).trimEnd() + "…" : line)}</q>` : ""}</div>
      ${me && c.id !== me.id ? `<button class="btn ghost sm${fset.has(c.id) ? " on" : ""}" type="button" data-follow="${c.id}" data-on="${fset.has(c.id)}">${fset.has(c.id) ? "Following" : "Follow"}</button>` : ""}</li>`;
  }
  function diaryHTML(logs, mine) {
    if (!logs.length) return `<p class="empty">The diary is empty.${mine ? ` <button class="linkbtn" type="button" data-log>Log a show</button>` : ""}</p>`;
    const dOf = (l) => l.seen_on || l.created_at.slice(0, 10);
    const sorted = [...logs].sort((a, b) => dOf(b).localeCompare(dOf(a)));
    const months = [];
    for (const l of sorted) {
      const m = dOf(l).slice(0, 7);
      if (!months.length || months[months.length - 1].m !== m) months.push({ m, logs: [] });
      months[months.length - 1].logs.push(l);
    }
    return months.map(({ m, logs: ls }) => `<h2 class="month">${new Date(m + "-15T12:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })} <small>${plural(ls.length, "show")}</small></h2>
      <div class="scraps">${ls.map((l) => scrapHTML(l, mine)).join("")}</div>`).join("");
  }
  function memberHTML(m, fset) {
    const isMe = me && m.id === me.id;
    return `<li class="member">${avatar(m)}<div><a class="name" href="#/u/${esc(m.username)}">${who(m)}</a><small>@${esc(m.username)}</small></div>
      ${!isMe && S.kind !== "local" ? `<button class="btn sm${fset.has(m.id) ? " on" : ""}" type="button" data-follow="${m.id}" data-on="${fset.has(m.id)}">${fset.has(m.id) ? "Following" : "Follow"}</button>` : ""}</li>`;
  }
  async function follow(btn) {
    if (!requireMe("Log in to follow members.")) return;
    const on = btn.dataset.on !== "true";
    try {
      await S.follow(btn.dataset.follow, on);
      const fs = await myFollowing(); on ? fs.add(btn.dataset.follow) : fs.delete(btn.dataset.follow);
      btn.dataset.on = String(on); btn.textContent = on ? "Following" : "Follow"; btn.classList.toggle("on", on);
    } catch (e) { toast(e.message); }
  }
  async function renderMembers() {
    document.title = "Members · Billd";
    if (S.kind === "local") {
      pageEl().innerHTML = `<div class="wrap" style="padding-top:30px"><h1 class="h1">Members</h1><p class="banner"><b>Preview mode.</b> Members and following switch on when Billd's server is connected. Until then your diary is saved on this device.</p></div>`;
      return;
    }
    pageEl().innerHTML = `<div class="wrap" style="padding-top:30px"><h1 class="h1">Members</h1>
      <p class="count" style="margin:8px 0 16px">Follow friends and other theatregoers to see what they've seen and what they thought.</p>
      <form id="mem-form" role="search" style="max-width:420px;margin-bottom:20px"><label class="vh" for="mem-q">Find members</label><input id="mem-q" type="search" placeholder="Find members by name or username"></form>
      <ul class="members" id="mem-list"><li class="hint">Loading…</li></ul></div>`;
    const tok = routeSeq;
    const draw = async (q) => { const fset = await myFollowing(); const ms = notBlocked(await S.members(q), "id"); if (stale(tok)) return; $("#mem-list").innerHTML = ms.map((m) => memberHTML(m, fset)).join("") || `<li class="empty">No members found.</li>`; };
    draw();
    let t; $("#mem-q").addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => draw(e.target.value.trim()), 250); });
    $("#mem-form").addEventListener("submit", (e) => e.preventDefault());
  }
  async function renderActivity(which) {
    const tok = routeSeq;
    document.title = "Activity · Billd";
    const everyone = which === "everyone" || !me || S.kind === "local";
    pageEl().innerHTML = `<div class="wrap" style="padding-top:30px;max-width:860px"><h1 class="h1">Activity</h1>
      ${S.kind !== "local" ? `<nav class="tabs" aria-label="Activity"><a href="#/activity"${!everyone ? ' aria-current="page"' : ""}>Friends</a><a href="#/activity/everyone"${everyone ? ' aria-current="page"' : ""}>Everyone</a></nav>` : `<p class="banner"><b>Preview mode.</b> This is your own activity. Friends' activity appears once Billd's server is connected.</p>`}
      <ul class="feed" id="feed"><li class="hint">Loading…</li></ul></div>`;
    try {
      const [lg, mk] = await Promise.all([everyone ? S.recentLogs(60) : S.feed(60), S.recentMarks(60, { friends: !everyone }).catch(() => [])]);
      const logs = notBlocked(withMarks(lg.filter((l) => byId[l.play_id]), mk)).slice(0, 80);
      if (stale(tok)) return;
      $("#feed").innerHTML = logs.length ? logs.map(feedItem).join("") : `<li class="empty">${everyone ? `Nothing yet. <button class="linkbtn" type="button" data-log>Log a show</button> to get things started.` : `Nothing from people you follow yet. <a class="linkbtn" href="#/members">Find members to follow</a>.`}</li>`;
    } catch (e) { if (!stale(tok)) $("#feed").innerHTML = `<li class="empty">${esc(e.message)}</li>`; }
  }
  // Diary entries plus shows marked on a play's page without one (Letterboxd shows both). Logging
  // also marks the show, so a mark is left out when the same member logged that play around then.
  function withMarks(logs, marks) {
    const logged = new Map();
    logs.forEach((l) => { const k = l.user_id + "|" + l.play_id; logged.set(k, [...(logged.get(k) || []), Date.parse(l.created_at)]); });
    const extra = marks.filter((m) => byId[m.play_id] && !(logged.get(m.user_id + "|" + m.play_id) || []).some((t) => Math.abs(t - Date.parse(m.updated_at)) < 864e5))
      .map((m) => ({ ...m, mark: true, created_at: m.updated_at }));
    return logs.concat(extra).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  }
  function feedItem(l) {
    const w = byId[l.play_id];
    if (l.mark) {
      const verb = !l.seen ? "wants to see" : l.rating ? "rated" : l.liked ? "liked" : "saw";
      return `<li>${poster(w, { badge: false })}<div class="what"><a href="#/u/${esc(l.profile?.username)}">${who(l.profile)}</a> ${verb} <a href="${playUrl(w.id)}">${esc(w.title)}</a>
        ${l.seen && l.rating ? ` <span class="stars" aria-label="${starsLabel(l.rating)}">${stars(l.rating)}</span>` : ""}${l.seen && l.liked ? ` <span class="heart">♥</span>` : ""}</div><time datetime="${esc(l.created_at)}">${ago(l.created_at)}</time></li>`;
    }
    const verb = l.review ? "reviewed" : l.rewatch ? "saw again" : "saw";
    return `<li>${poster(w, { badge: false })}<div class="what"><a href="#/u/${esc(l.profile?.username)}">${who(l.profile)}</a> ${verb} <a href="${l.review ? `#/review/${esc(l.id)}` : playUrl(w.id)}">${esc(w.title)}</a>
      ${l.rating ? ` <span class="stars" aria-label="${starsLabel(l.rating)}">${stars(l.rating)}</span>` : ""}${l.liked ? ` <span class="heart">♥</span>` : ""}${l.venue ? ` <small class="hint">at ${esc(l.venue)}</small>` : ""}${heldNote(l)}</div><time datetime="${esc(l.created_at)}">${ago(l.created_at)}</time></li>`;
  }


  // ---------------------------------------------------------------- the offline diary (outbox.js)
  // Changes made without a connection wait on this device; a bar says so until they're sent.
  const OP_TEXT = { insert: "Logged", update: "Edited your entry for", delete: "Deleted a diary entry", status: "Marked" };
  const opTitle = (o) => byId[o.play_id || o.row?.play_id || o.prev?.play_id]?.title || o.row?.play_title || o.prev?.play_title || "";
  const opLine = (o) => `${OP_TEXT[o.kind] || "Changed"}${o.kind === "delete" ? "" : ` <b>${esc(opTitle(o))}</b>`} <small>${ago(o.at)} on this ${DEVICE}</small>`;
  function renderSyncBar() {
    const el = $("#sync-bar");
    let n = 0, bad = 0;
    try { if (me && S.kind !== "local") { n = OB.count(); bad = OB.problems().length; } } catch (e) { console.warn(e); }  // never in the way of opening
    el.hidden = !n && !bad;
    if (el.hidden) return;
    el.innerHTML = n && OB.waitingForLogin?.() ? `${plural(n, "change")} saved on this ${DEVICE}, waiting for your login to renew: ${n === 1 ? "it's" : "they're"} sent as soon as it does.`
      : n ? `${plural(n, "change")} saved on this ${DEVICE}${navigator.onLine ? `, waiting to sync. <button class="linkbtn" type="button" id="sync-now">Sync now</button>` : `: ${n === 1 ? "it" : "they"}'ll sync when you're back online.`}${bad ? ` <a class="linkbtn" href="#/settings">${plural(bad, "change")} need${bad === 1 ? "s" : ""} a look</a>` : ""}`
      : `${plural(bad, "change")} made on this ${DEVICE} couldn't be saved to Billd. <a class="linkbtn" href="#/settings">Have a look</a>`;
  }
  $("#sync-bar").addEventListener("click", (e) => { if (e.target.closest("#sync-now")) OB.flush(); });
  OB.onChange((info) => {
    renderSyncBar();
    if (info.sent) {
      toast(`${plural(info.sent, "change")} from this ${DEVICE} synced to Billd${info.notices?.includes("held") ? ". " + HELD_SAVED : ""}`);
      S.myStatuses().then((m) => { myStatus = m; }).catch(() => {});
      route();
    }
    if (info.notices?.includes("readded")) setTimeout(() => toast("An entry you edited offline had been deleted on another device, so it was saved again as a new entry."), 3000);
  });
  window.addEventListener("online", renderSyncBar);
  window.addEventListener("offline", renderSyncBar);
  function syncSettingsHTML() {
    if (!me || S.kind === "local") return "";
    const items = OB.items(), probs = OB.problems();
    if (!items.length && !probs.length) return "";
    return `<section class="sec" id="st-sync"><div class="sec-head"><h2>Saved on this ${DEVICE}</h2></div>
      ${items.length ? `<p class="hint">Made without a connection; sent to Billd when it's back.</p><ul class="outbox-list">${items.map((o) => `<li><span>${opLine(o)}</span></li>`).join("")}</ul>
        <p style="margin-top:10px"><button class="btn ghost sm" type="button" data-ob-flush>Sync now</button></p>` : ""}
      ${probs.length ? `<p class="hint" style="margin-top:14px">These changes couldn't be saved as they were. Nothing has been thrown away: choose what to do with each.</p><ul class="outbox-list">${probs.map((o) => `<li><span>${opLine(o)}<small>${esc(o.note || "")}</small></span>
        ${o.problem === "conflict" ? `<button class="btn sm" type="button" data-ob-mine="${esc(o.id)}">Use this ${DEVICE}'s version</button><button class="btn ghost sm" type="button" data-ob-drop="${esc(o.id)}">Keep the other</button>`
          : `<button class="btn sm" type="button" data-ob-retry="${esc(o.id)}">Try again</button><button class="btn ghost sm danger" type="button" data-ob-drop="${esc(o.id)}">Discard</button>`}</li>`).join("")}</ul>` : ""}</section>`;
  }
  pageEl().addEventListener("click", async (e) => {
    const t = e.target;
    if (t.closest("[data-ob-flush]")) { await OB.flush(); return renderSettings(); }
    const r = t.closest("[data-ob-retry]"); if (r) { await OB.retry(r.dataset.obRetry); return renderSettings(); }
    const m = t.closest("[data-ob-mine]"); if (m) { await OB.keepMine(m.dataset.obMine); return renderSettings(); }
    const d = t.closest("[data-ob-drop]"); if (d && confirm("Discard this change? It hasn't reached Billd, and it can't be brought back.")) { OB.discard(d.dataset.obDrop); renderSettings(); }
  });

  // ---------------------------------------------------------------- settings
  function renderSettings() {
    document.title = "Settings · Billd";
    let theme = "light"; try { theme = localStorage.getItem("billd-theme") || "light"; } catch (e) { /* default */ }
    const local = S.local && S.kind !== "local" && S.local.isLocalData();
    pageEl().innerHTML = `<div class="wrap" style="padding-top:30px;max-width:720px"><h1 class="h1">Settings</h1>
      ${me ? `<section class="sec"><div class="sec-head"><h2>Profile</h2></div><button class="btn ghost" type="button" id="st-prof">Edit profile and favourites</button></section>` : ""}
      ${me ? `<section class="sec"><div class="sec-head"><h2>Your diary</h2></div><p class="hint" style="margin-bottom:10px">A short tour of logging, rating and reviewing the shows you see.</p><button class="btn ghost" type="button" id="st-tour">Take the diary tour</button></section>` : ""}
      ${myRank() ? `<section class="sec"><div class="sec-head"><h2>Billd team</h2></div><p class="hint" style="margin-bottom:10px">You're ${myRank() === 1 ? "a moderator" : myRank() === 2 ? "an admin" : "the owner"}.</p><a class="btn ghost" href="#/admin">Open Admin</a></section>` : ""}
      ${syncSettingsHTML()}
      ${canInstall() ? `<section class="sec"><div class="sec-head"><h2>The app</h2></div><p class="hint" style="margin-bottom:10px">Put Billd on your home screen and open it like an app.</p><button class="btn ghost" type="button" data-install>Install the app</button></section>` : ""}
      ${APP ? `<section class="sec"><div class="sec-head"><h2>The catalogue</h2></div><p class="hint" style="margin-bottom:10px">The plays and what's on stage are kept on this phone, so Billd works offline. This copy was made ${esc(fmtPartial((D.meta.generated || "").slice(0, 10)))}${N.catalogue.using?.from === "downloaded" ? ", downloaded from billd.theater" : ", when the app was built"}. Newer copies download by themselves on Wi-Fi.</p><button class="btn ghost" type="button" id="st-data">Check for a newer catalogue</button></section>` : ""}
      ${me && (APP || ("geolocation" in navigator && window.isSecureContext)) ? `<section class="sec"><div class="sec-head"><h2>Check-in at the theatre</h2></div>
        <label class="check"><input type="checkbox" id="st-geo"${geoOn() ? " checked" : ""}> Offer to check in when I'm at the theatre for a show I planned</label>
        <p class="hint" style="margin-top:8px;max-width:62ch">On the day of a planned show, around curtain up, Billd looks at your location once when you open it (never in the background) and, if you're at the theatre, asks whether you're checking in. Your location stays on this ${DEVICE}.</p></section>` : ""}
      <section class="sec"><div class="sec-head"><h2>Appearance</h2></div>
        <div class="seg" role="radiogroup" aria-label="Theme">${[["light", "Programme (light)"], ["dark", "Velvet (dark)"]].map(([k, n]) => `<button type="button" role="radio" data-theme-set="${k}" aria-selected="${theme === k}" aria-checked="${theme === k}">${n}</button>`).join("")}</div></section>
      ${local && me ? `<section class="sec"><div class="sec-head"><h2>Diary saved on this device</h2></div><p>This device has shows you logged before you had an account. <button class="btn sm" type="button" id="st-import">Move them to my account</button></p></section>` : ""}
      ${me && S.kind !== "local" ? `<section class="sec" id="st-sugg" hidden></section>` : ""}
      <section class="sec"><div class="sec-head"><h2>Your data</h2></div><p class="hint" style="margin-bottom:10px">Download everything you've logged, rated, reviewed and listed, as a JSON file.</p><button class="btn ghost" type="button" id="st-export"${me ? "" : " disabled"}>Download my data</button></section>
      ${me && S.kind !== "local" ? `<section class="sec" id="st-blocks"><div class="sec-head"><h2>Blocked members</h2></div><p class="hint">Loading…</p></section>` : ""}
      ${me && S.kind !== "local" ? `<section class="sec"><div class="sec-head"><h2>Account</h2></div><form id="st-pw" style="display:flex;gap:8px;flex-wrap:wrap;max-width:460px"><label class="vh" for="st-pass">New password</label><input id="st-pass" type="password" minlength="8" placeholder="New password" autocomplete="new-password" style="flex:1"><button class="btn ghost" type="submit">Change password</button></form>
        <p style="margin-top:18px"><button class="btn ghost" type="button" id="st-out">Log out</button></p></section>` : ""}
      ${S.kind === "local" ? `<section class="sec"><div class="sec-head"><h2>Preview mode</h2></div><p class="hint">Billd isn't connected to its server yet, so your diary lives in this browser. Clearing your browser data would erase it; download it above to keep a copy.</p></section>` : ""}
      ${me ? `<section class="sec"><div class="sec-head"><h2>${S.kind === "local" ? "Delete my data" : "Delete my account"}</h2></div><div class="danger-zone">
        <p>${S.kind === "local" ? "Erase every show, rating, review and list saved on this device." : "Delete your account and everything you've posted on Billd: your diary, reviews, ratings, comments, lists, likes and follows. This can't be undone."} <a href="#/delete-account">What happens</a></p>
        <button class="btn ghost danger" type="button" id="st-delete">${S.kind === "local" ? "Erase the diary on this device" : "Delete my account"}</button></div></section>` : ""}
      <section class="sec"><div class="sec-head"><h2>Terms and policies</h2></div><p class="foot-links" style="margin:0"><a href="#/terms">Terms of Use</a> · <a href="#/privacy">Privacy Policy</a> · <a href="#/guidelines">Community Guidelines</a></p></section>
    </div>`;
    $("#st-prof")?.addEventListener("click", editProfile);
    if ($("#st-sugg")) Promise.all([S.mySuggestions(), S.myPlaySuggestions().catch(() => [])]).then(([list, plays]) => {
      if (!$("#st-sugg") || !(list.length || plays.length)) return;
      $("#st-sugg").innerHTML = (list.length ? suggestionsHTML(list, "Productions you suggested") : "")
        + (plays.length ? `<div class="sugg-box"><h3>Plays you suggested</h3><ul>${plays.map((x) => `<li><b>${esc(x.title)}</b>${x.playwright ? ` · ${esc(x.playwright)}` : ""}
            <span class="badge${x.status === "added" ? " now" : ""}">${SUGG_STATUS[x.status] || x.status}</span>${x.review_note ? ` <small>${esc(x.review_note)}</small>` : ""} <small class="hint">sent ${ago(x.created_at)}</small></li>`).join("")}</ul></div>` : "");
      $("#st-sugg").hidden = false;
    }).catch(() => {});
    $$("[data-theme-set]").forEach((b) => b.addEventListener("click", () => {
      const t = b.dataset.themeSet; document.documentElement.dataset.theme = t;
      try { localStorage.setItem("billd-theme", t); } catch (e) { /* not kept */ }
      renderSettings();
    }));
    $("#st-export")?.addEventListener("click", exportData);
    $("#st-geo")?.addEventListener("change", async (e) => {
      const ok = await setGeo(e.target.checked);
      if (!ok) e.target.checked = false; else toast(e.target.checked ? "Billd will offer to check you in at the theatre" : "Check-in at the theatre is off");
    });
    $("#st-data")?.addEventListener("click", async (e) => {
      e.target.disabled = true; e.target.textContent = "Checking…";
      try { const gen = await N.catalogue.refresh({ force: true }); toast(gen ? `Downloaded the catalogue of ${fmtPartial(gen.slice(0, 10))}. Billd uses it the next time you open it.` : navigator.onLine ? "You have the latest catalogue." : "You're offline. Try again with a connection."); }
      catch (err) { toast("The catalogue couldn't be downloaded: " + err.message); }
      finally { e.target.disabled = false; e.target.textContent = "Check for a newer catalogue"; }
    });
    $("#st-out")?.addEventListener("click", logOut);
    $("#st-pw")?.addEventListener("submit", async (e) => { e.preventDefault(); try { await S.setPassword($("#st-pass").value); $("#st-pass").value = ""; toast("Password changed"); } catch (err) { toast(err.message); } });
    $("#st-delete")?.addEventListener("click", openDeleteAccount);
    $("#st-tour")?.addEventListener("click", () => openTour(1));
    if ($("#st-blocks")) S.blocks().then((rows) => {
      const el = $("#st-blocks"); if (!el) return;
      blockedSet = new Set(rows.map((r) => r.blocked));
      el.innerHTML = `<div class="sec-head"><h2>Blocked members</h2></div>${rows.length ? `<ul class="blocked-list">${rows.map((r) => `<li>${avatar(r.profile, "sm")}<div><a href="#/u/${esc(r.profile?.username || "")}">${who(r.profile)}</a><small>@${esc(r.profile?.username || "")} · blocked ${ago(r.created_at)}</small></div>
          <button class="btn ghost sm" type="button" data-unblock="${esc(r.blocked)}" data-name="${esc(r.profile?.display_name || r.profile?.username || "")}">Unblock</button></li>`).join("")}</ul>`
        : `<p class="hint">You haven't blocked anyone. To block a member, open their profile and choose Block. Blocked members can't follow you or comment on or like your reviews, and you won't see their posts.</p>`}`;
      el.onclick = async (e) => {
        const b = e.target.closest("[data-unblock]"); if (!b) return;
        b.disabled = true;
        try { await S.block(b.dataset.unblock, false); blockedSet.delete(b.dataset.unblock); toast(`Unblocked ${b.dataset.name}`); renderSettings(); } catch (err) { toast(err.message); b.disabled = false; }
      };
    }).catch(() => { if ($("#st-blocks")) $("#st-blocks").hidden = true; });
    $("#st-import")?.addEventListener("click", async (e) => {
      e.target.disabled = true;
      try { await S.importLocal(S.local.exportLocal()); S.local.clearLocal(); myStatus = await S.myStatuses(); toast("Moved to your account"); route(); }
      catch (err) { toast(err.message); e.target.disabled = false; }
    });
  }
  // Log out: changes made without a connection that haven't reached Billd are sent first if possible;
  // otherwise the member chooses (they're cleared with the rest of the member's copy on this device).
  async function logOut(e) {
    const b = e?.currentTarget; if (b) b.disabled = true;
    try {
      let n = OB.count();
      if (n && navigator.onLine) { await OB.flush().catch(() => {}); n = OB.count(); }
      const bad = OB.problems().length;  // refused or conflicting changes waiting in Settings for the member to choose
      const what = [n ? `${n === 1 ? "A change" : `${n} changes`} you made without a connection ${n === 1 ? "hasn't" : "haven't"} reached Billd yet.` : "",
        bad ? `${bad === 1 ? "A change" : `${bad} changes`} made on this ${APP ? "phone" : "device"} couldn't be saved and ${bad === 1 ? "is" : "are"} waiting for you in Settings.` : ""].filter(Boolean).join(" ");
      if ((n || bad) && !confirm(`${what} Logging out discards ${n + bad === 1 ? "it" : "them"}.\n\nOK: log out and discard. Cancel: stay logged in${n ? `; waiting changes are sent when you're back online` : ""}.`)) return;
      if (!APP) clearPlans();  // a shared computer keeps nothing of the member's (the app keeps plans and their reminders)
      await S.signOut(); toast("Logged out"); location.hash = "#/";
    } finally { if (b) b.disabled = false; }
  }
  async function exportData() {
    const [logs, statuses, lists] = await Promise.all([S.logsForUser(me.id, { limit: 5000 }), S.statusesFor(me.id), S.listsForUser(me.id)]);
    await N.saveFile(`billd-${me.username}-${TODAY}.json`, JSON.stringify({ profile: me, exported: new Date().toISOString(), statuses, logs, lists }, null, 2), "application/json");
  }
  // ---- delete my account (Apple 5.1.1(v), Google Play): explained, then confirmed by typing the username
  function openDeleteAccount() {
    if (!me) return;
    const local = S.kind === "local";
    const word = local ? "erase" : me.username;
    $("#edit-title").textContent = local ? "Erase the diary on this device?" : "Delete your account?";
    const step1 = () => {
      $("#edit-form").innerHTML = local
        ? `<p style="margin:0">Every show, rating, review and list saved in this browser will be erased. Nothing of yours is kept anywhere else.</p>
          <p class="hint">Download a copy first if you might want it: <button class="linkbtn" type="button" data-del="export">Download my data</button></p>
          <div class="acts"><button class="btn ghost" type="button" data-close>Cancel</button><button class="btn danger" type="button" data-del="next">Continue</button></div>`
        : `<p style="margin:0">This deletes your Billd account <b>@${esc(me.username)}</b> straight away, and with it:</p>
          <ul class="del-steps"><li>your diary, ratings and reviews, and the likes and comments on them;</li><li>your comments, likes and lists;</li>
            <li>who you follow and who follows you, and anyone you blocked;</li><li>your profile, suggestions and messages to the team.</li></ul>
          <p class="hint">Reports you sent stay with the Billd team without your name, and the team's log notes that an account was deleted, not whose. It can't be undone, and you can join again later with the same email. <a href="#/delete-account" target="_blank" rel="noopener">More about deleting</a></p>
          <p class="hint">Want a copy first? <button class="linkbtn" type="button" data-del="export">Download my data</button></p>
          <div class="acts"><button class="btn ghost" type="button" data-close>Cancel</button><button class="btn danger" type="button" data-del="next">Continue</button></div>`;
    };
    const step2 = () => {
      $("#edit-form").innerHTML = `<p style="margin:0">${local ? "To confirm, type <b>erase</b> below." : `To confirm, type your username, <b>${esc(me.username)}</b>, below. Your account and everything you posted are deleted at once, and this can't be undone.`}</p>
        <div class="field"><label for="del-confirm">${local ? "Confirm" : "Your username"}</label>
          <input id="del-confirm" autocomplete="off" autocapitalize="none" spellcheck="false"></div>
        <p class="note err" id="del-note" hidden></p>
        <div class="acts"><button class="btn ghost" type="button" data-close>Cancel</button><button class="btn danger" type="submit" id="del-go" disabled>${local ? "Erase everything" : "Delete my account"}</button></div>`;
      const inp = $("#del-confirm");
      inp.addEventListener("input", () => { $("#del-go").disabled = inp.value.trim().replace(/^@/, "").toLowerCase() !== word; });
      inp.focus();
    };
    step1();
    const form = $("#edit-form");
    form.oninput = null;
    form.onclick = (e) => {
      const b = e.target.closest("[data-del]"); if (!b) return;
      if (b.dataset.del === "export") exportData();
      if (b.dataset.del === "next") step2();
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      const typed = $("#del-confirm")?.value.trim().replace(/^@/, "").toLowerCase();
      if (typed !== word) return note("#del-note", local ? "Type erase in the box to confirm." : `Type your username, ${word}, in the box to confirm.`, true);
      $("#del-go").disabled = true; note("#del-note", "");
      try {
        const planned = planKey();
        const done = await S.deleteAccount(typed);
        clearPlans(planned);
        myStatus = {}; blockedSet = new Set(); followingSet = null;
        $("#editd").close();
        if (local) { me = S.me(); toast("Erased"); location.hash = "#/"; route(); return; }
        me = null; renderAcct(); renderStanding(); renderTermsBar();
        location.hash = done?.apple && !done.appleRevoked ? "#/delete-account/done-apple" : "#/delete-account/done";
      } catch (err) { note("#del-note", err.message, true); $("#del-go").disabled = false; }
    };
    $("#editd").showModal();
  }
  // #/delete-account: how to delete an account, for everyone (Google Play asks for a web page)
  function renderDeleteAccount(sub) {
    document.title = "Delete your account · Billd";
    const mail = CFG.contact?.support || CFG.contact?.privacy || "";
    if (sub === "done" || sub === "done-apple") {
      pageEl().innerHTML = `<div class="wrap prose" style="padding-top:30px"><h1 class="h1">Your account has been deleted</h1>
        <p>Your Billd account and everything you posted are gone, and you've been logged out on this device. Thank you for using Billd.</p>
        ${sub === "done-apple" ? `<p>You used Sign in with Apple. To remove Billd from the apps that use your Apple Account, open your Apple Account settings (on iPhone: Settings → your name → Sign-In &amp; Security → Sign in with Apple), choose Billd and stop using it.</p>` : ""}
        <p>You can keep browsing the plays, and you're welcome to join again any time.</p><p><a class="btn ghost" href="#/">Go to the home page</a></p></div>`;
      return;
    }
    const local = S.kind === "local";
    pageEl().innerHTML = `<div class="wrap prose" style="padding-top:30px"><h1 class="h1">Deleting your Billd account</h1>
      ${local ? `<p>On this copy of Billd there are no accounts: your diary is saved only in this browser. Erase it in <a href="#/settings">Settings</a> → <b>Delete my data</b>, or by clearing this site's data in your browser.</p>`
      : `<p>You can delete your account yourself, at any time, on the website or in the app:</p>
      <ol class="steps"><li>Log in to Billd.</li><li>Open <a href="#/settings">Settings</a> (from your profile picture, or the Profile tab).</li><li>Choose <b>Delete my account</b>, then type your username to confirm.</li></ol>
      ${me ? `<p><button class="btn danger" type="button" id="da-go">Delete my account</button></p>` : `<p><button class="btn ghost" type="button" data-auth-open="in">Log in</button></p>`}
      <h2>What's deleted</h2>
      <p>Straight away: your account and login, your profile, your diary entries, ratings and reviews (with the likes and comments other members left on them), your comments, likes and lists, who you follow and who follows you, the members you blocked, the plays and productions you suggested, and the feedback you sent.</p>
      <h2>What's kept</h2>
      <ul><li>Reports you sent about other members' posts stay with the Billd team, without your name, so the team can still act on them.</li>
        <li>The team's moderation log keeps a line saying an account was deleted, without your name, and drops the words of any of your posts it had recorded.</li>
        <li>Facts you suggested that were already added to Billd's catalogue (a production's dates or cast) stay, without your name.</li>
        <li>Our database provider's backups are overwritten on their normal schedule.</li></ul>
      <h2>Can't log in?</h2>
      <p>${mail ? `Email <a href="mailto:${esc(mail)}?subject=${encodeURIComponent("Delete my Billd account")}">${esc(mail)}</a> from the address on your account, with your username, or` : "Reset your password from the Log in window, or"} <button class="linkbtn" type="button" id="da-ask">ask the Billd team to delete it</button>${mail ? "" : " (include your username and the email address on the account)"}. We'll confirm it with you by email and delete it within 30 days, usually much sooner.</p>`}
    </div>`;
    $("#da-go")?.addEventListener("click", openDeleteAccount);
    $("#da-ask")?.addEventListener("click", () => {
      openFeedback(null);
      $("#fb-title").textContent = "Delete my account";
      $("#fb-text").value = "Please delete my Billd account.\nUsername: \nEmail address on the account: ";
    });
  }
  // A profile photo, made ready in the browser before it leaves the device: cropped to a centred
  // square and scaled to 256 x 256, then re-encoded as JPEG, which leaves out the camera's EXIF data
  // (including where it was taken).
  const PHOTO_MAX_MB = 15, PHOTO_PX = 256;
  async function squarePhoto(file) {
    if (!file || !(/^image\//.test(file.type || "") || (!file.type && /\.(jpe?g|png|gif|webp|heic|heif|avif|bmp)$/i.test(file.name || "")))) throw new Error("Choose a picture: a photo or an image file.");
    if (file.size > PHOTO_MAX_MB * 1024 * 1024) throw new Error(`That picture is over ${PHOTO_MAX_MB} MB. Choose a smaller one.`);
    let img;
    try { img = await createImageBitmap(file, { imageOrientation: "from-image" }); }
    catch (e) {  // older browsers; a data URL, since the page's rules don't allow blob: pictures
      const url = await new Promise((ok, fail) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = fail; r.readAsDataURL(file); });
      img = await new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = url; })
        .catch(() => { throw new Error("Billd can't read that picture. Try a JPEG or PNG."); });
    }
    const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, side = Math.min(w, h);
    if (!side) throw new Error("Billd can't read that picture. Try a JPEG or PNG.");
    // halve in steps for a smooth result from a large photo
    let src = img, sx = (w - side) / 2, sy = (h - side) / 2, sz = side;
    while (sz / 2 >= PHOTO_PX * 2) {
      const c = document.createElement("canvas"); c.width = c.height = Math.round(sz / 2);
      const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(src, sx, sy, sz, sz, 0, 0, c.width, c.height);
      src = c; sx = sy = 0; sz = c.width;
    }
    const out = document.createElement("canvas"); out.width = out.height = PHOTO_PX;
    const g = out.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, PHOTO_PX, PHOTO_PX);  // a transparent picture gets a white background
    g.imageSmoothingQuality = "high"; g.drawImage(src, sx, sy, sz, sz, 0, 0, PHOTO_PX, PHOTO_PX);
    img.close?.();
    const blob = await new Promise((ok) => out.toBlob(ok, "image/jpeg", 0.85));
    if (!blob) throw new Error("Billd can't read that picture. Try a JPEG or PNG.");
    return { blob, url: out.toDataURL("image/jpeg", 0.85) };
  }
  function editProfile() {
    const favs = [...(me.favorites || [])];
    // the photo as it will be after Save: unchanged, a new one (blob and its preview), or removed
    const photo = { blob: null, url: avatarSrc(me), busy: false };
    $("#edit-title").textContent = "Edit profile";
    const draw = (vals) => {
      const face = { ...me, ...vals, avatar_url: photo.url };
      $("#edit-form").innerHTML = `
        <div class="field"><span class="label">Photo <span class="opt">(optional)</span></span>
          <div class="photo-edit"><span class="avatar lg${photo.url ? " has-photo" : ""}" style="--hue:${hash(me.username || "") % 360}" data-initial="${esc((face.display_name || cap(face.username) || "?").trim()[0] || "?")}">${avatarFace(face, "lg")}</span>
            <div class="photo-acts"><div class="photo-btns"><button class="btn ghost sm" type="button" data-photo-pick${photo.busy ? " disabled" : ""}>${photo.busy ? "Preparing…" : photo.url ? "Change photo" : "Add a photo"}</button>
              ${photo.url ? `<button class="btn ghost sm" type="button" data-photo-rm>Remove photo</button>` : ""}</div>
              <input id="ep-photo" type="file" accept="image/*" hidden>
              <p class="hint">${S.kind === "local" ? "Kept in this browser with your diary." : "Everyone can see it. Billd crops it to a square and removes the camera details and location."}</p></div></div></div>
        ${S.kind !== "local" ? `<div class="field"><label for="ep-user">Username</label><input id="ep-user" maxlength="20" value="${esc(vals.username)}" autocapitalize="none" spellcheck="false"></div>` : ""}
        <div class="field"><label for="ep-name">Display name</label><input id="ep-name" maxlength="50" value="${esc(vals.display_name)}"></div>
        <div class="field"><label for="ep-bio">Bio <span class="opt">(optional)</span></label><textarea id="ep-bio" maxlength="500" style="min-height:5em">${esc(vals.bio)}</textarea></div>
        <div class="field"><span class="label">Favourite shows <span class="opt">(up to four)</span></span>
          <ol class="list-edit">${favs.map((id, i) => `<li><span>${esc(byId[id]?.title || id)}</span><button type="button" data-frm="${i}" aria-label="Remove">×</button></li>`).join("")}</ol>
          ${favs.length < 4 ? `<input id="ep-add" type="search" placeholder="Add a favourite" autocomplete="off"><ul class="pick" id="ep-pick"></ul>` : ""}</div>
        <p class="note" id="ep-note" hidden></p>
        <div class="acts"><button class="btn" type="submit">Save</button></div>`;
    };
    const vals = () => ({ username: $("#ep-user")?.value ?? me.username, display_name: $("#ep-name").value, bio: $("#ep-bio").value });
    $("#edit-form").onchange = async (e) => {
      if (e.target.id !== "ep-photo") return;
      const file = e.target.files?.[0]; if (!file) return;
      const v = vals();
      photo.busy = true; draw(v);
      try { Object.assign(photo, await squarePhoto(file)); note("#ep-note", ""); photo.busy = false; draw(vals()); refocus([["data-photo-pick", ""]]); }
      catch (err) { photo.busy = false; draw(vals()); note("#ep-note", err.message, true); }
    };
    draw({ username: me.username, display_name: me.display_name || "", bio: me.bio || "" });
    const form = $("#edit-form");
    form.oninput = (e) => {
      if (e.target.id !== "ep-add") return;
      const q = fold(e.target.value).split(/\s+/).filter(Boolean);
      $("#ep-pick").innerHTML = q.length ? works.filter((w) => q.every((t) => w._hay.includes(t))).sort((a, b) => b._pop - a._pop).slice(0, 8)
        .map((w) => `<li><button type="button" data-fadd="${esc(w.id)}"><span>${esc(w.title)}</span><small>${esc(fmtDate(w))}</small></button></li>`).join("") : "";
    };
    form.onclick = (e) => {
      const a = e.target.closest("[data-fadd]"), r = e.target.closest("[data-frm]");
      if (a && favs.length < 4 && !favs.includes(a.dataset.fadd)) { const v = vals(); favs.push(a.dataset.fadd); draw(v); $("#ep-add")?.focus(); }
      if (r) { const v = vals(); favs.splice(+r.dataset.frm, 1); draw(v); refocus([["data-frm", r.dataset.frm]]); }
      if (e.target.closest("[data-photo-pick]")) { const f = $("#ep-photo"); f.value = ""; f.click(); }
      if (e.target.closest("[data-photo-rm]")) { const v = vals(); photo.blob = null; photo.url = ""; draw(v); refocus([["data-photo-pick", ""]]); }
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      const v = vals();
      try {
        const patch = { display_name: v.display_name.trim() || null, bio: v.bio.trim() || null, favorites: favs };
        if (S.kind !== "local" && v.username.trim().toLowerCase() !== me.username) patch.username = v.username.trim().toLowerCase();
        if (photo.busy) return note("#ep-note", "Wait a moment: the photo is still being prepared.", true);
        me = await S.updateProfile(patch);
        if (photo.blob) { me = await S.setAvatar(photo.blob); photo.blob = null; }
        else if (!photo.url && me.avatar_url) me = await S.removeAvatar();
        $("#editd").close(); toast("Profile saved"); renderAcct();
        if (location.hash.startsWith("#/u/")) location.hash = "#/u/" + encodeURIComponent(me.username); else route();
      } catch (err) { note("#ep-note", /duplicate|unique/i.test(err.message) ? "That username is taken." : err.message, true); }
    };
    $("#editd").showModal();
  }
  function renderAbout() {
    document.title = "About the data · Billd";
    pageEl().innerHTML = `<div class="wrap prose" style="padding-top:30px"><h1 class="h1">About the data</h1>
      <p>Billd lists ${works.length.toLocaleString()} plays and musicals with ${works.reduce((a, w) => a + w._n, 0).toLocaleString()} recorded productions. Every production names its source and links to it; where a fact isn't known, it's left blank rather than guessed.</p>
      <h2>Sources</h2>
      <ul><li>Curated entries compiled for Billd from standard reference works.</li>
        <li><a href="https://www.wikidata.org" target="_blank" rel="noopener">Wikidata</a> (CC0).</li>
        <li><a href="https://en.wikipedia.org" target="_blank" rel="noopener">English</a> and <a href="https://ru.wikipedia.org" target="_blank" rel="noopener">Russian</a> Wikipedia: article summaries and stagings, CC BY-SA 4.0, credited on each play.</li>
        <li><a href="https://opendata.idu.cz" target="_blank" rel="noopener">Institut umění – Divadelní ústav</a>: Czech productions, CC BY 4.0.</li>
        <li><a href="https://theaterencyclopedie.nl" target="_blank" rel="noopener">TheaterEncyclopedie</a>: Dutch and Flemish productions, CC0.</li>
        <li><a href="https://www.kunsten.be" target="_blank" rel="noopener">Kunstenpunt – Flanders Arts Institute</a> open data.</li>
        <li>What's on now: Wikipedia's Broadway and West End theatre lists, with ticket links to each theatre's own site, and the <a href="https://developer.ticketmaster.com" target="_blank" rel="noopener">Ticketmaster Discovery API</a>.</li>
        <li>Plays and musicals in Seoul: the Open API of KOPIS, Korea's Performing Arts Box Office Information System. ${KOPIS_CREDIT}.</li></ul>
      <h2>On stage now</h2><p>A show counts as on now or coming soon only if a listing confirmed it in the last ${STALE_DAYS} days and its closing date hasn't passed. Ticket links go to the theatre's own box office or to ticket sellers (Ticketmaster, TodayTix, Broadway Direct). Billd doesn't sell tickets${Object.keys(CFG.affiliates || {}).length ? "; it may earn a commission when you buy through these links, at no extra cost to you" : " and isn't paid for links"}.</p>
      <h2>Reusing Billd's data</h2><p>Facts from Wikidata are CC0; play summaries drawn from Wikipedia stay under <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener license">CC BY-SA 4.0</a>, credited on each play; Czech productions are CC BY 4.0 (Institut umění – Divadelní ústav). Pictures keep their own licences: see <a href="#/credits">image credits</a>. Reviews and lists belong to the members who wrote them. To report a copyright problem, see <a href="#/copyright">Copyright</a>.</p>
      <h2>Found a mistake?</h2><p>Use “Suggest a correction” on any show, or <button class="linkbtn" type="button" id="ab-fb">send feedback</button>.</p></div>`;
    $("#ab-fb").addEventListener("click", () => openFeedback(null));
  }

  // ---------------------------------------------------------------- auth dialog
  let authMode = "in";
  function openAuth(mode = "in", why) {
    if (S.kind === "local") { toast("Accounts arrive when Billd's server is connected. Your diary is saved on this device."); return; }
    setAuthMode(mode);
    $("#auth-terms").checked = false;
    note("#auth-note", why || "");
    $("#auth").showModal();
    (mode === "up" ? $("#auth-user") : $("#auth-email")).focus();
  }
  function setAuthMode(mode) {
    authMode = mode;
    $$("[data-auth]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.auth === mode)));
    $("#auth-title").textContent = mode === "up" ? "Join Billd" : mode === "reset" ? "Reset your password" : "Welcome back";
    $("#auth-user-f").hidden = mode !== "up";
    $("#auth-name-f").hidden = mode !== "up";
    $("#auth-pass-f").hidden = mode === "reset";
    $("#auth-pass").autocomplete = mode === "up" ? "new-password" : "current-password";
    $("#auth-go").textContent = mode === "up" ? "Create account" : mode === "reset" ? "Email me a reset link" : "Log in";
    $("#auth-forgot").hidden = mode !== "in";
    $("#auth-terms-f").hidden = !(mode === "up" && termsState().live);
    $("#auth-alt").hidden = mode === "reset";
    showProviders();
    note("#auth-note", "");
  }
  // Continue with Google / Apple, each once it's switched on in Supabase (S.providers). The iPhone app
  // shows Google only beside Apple (App Store guideline 4.8); before then, email only.
  let provs = null;
  async function showProviders() {
    if (!S.providers) return;
    if (!provs) { $("#auth-google").hidden = true; $("#auth-apple").hidden = true; provs = await S.providers(); }
    const ios = N.platform === "ios";
    $("#auth-apple").hidden = !provs.apple;
    $("#auth-google").hidden = !provs.google || (ios && !provs.apple);
    $("#auth-alt").hidden = authMode === "reset" || ($("#auth-google").hidden && $("#auth-apple").hidden);
  }
  // Google refuses sign-in inside apps' built-in browsers (Instagram, Facebook, TikTok…: "disallowed_useragent"),
  // so there Billd explains and offers a way out to the real browser instead of sending people to Google's error
  const IN_APP = /Instagram|FBAN|FBAV|FB_IAB|FBIOS|Messenger|musical_ly|TikTok|Bytedance|Snapchat|LinkedInApp|Pinterest|Line\//i.test(navigator.userAgent || "");
  function inAppHelp() {
    const box = $("#auth-inapp"), url = location.href;
    const chrome = `intent://${location.host}${location.pathname}${location.search}${location.hash}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(url)};end`;
    box.innerHTML = `<p><b>Google sign-in doesn't work inside this app's browser.</b> ${ANDROID ? "Open Billd in Chrome to continue with Google:" : "To continue with Google, tap <b>⋯</b> (top right) and choose <b>Open in external browser</b> (or Open in Safari), or copy the link into Safari:"}</p>
      <p class="inapp-acts">${ANDROID ? `<a class="btn sm" href="${esc(chrome)}">Open in Chrome</a>` : ""}<button class="btn sm ghost" type="button" id="inapp-copy">Copy link</button></p>
      <p class="hint">Or join with your email below: that works here.</p>`;
    box.hidden = false;
    $("#inapp-copy").addEventListener("click", async (ev) => {
      try { await navigator.clipboard.writeText(url); ev.target.textContent = "Link copied"; }
      catch (err) { prompt("Copy this link:", url); }
    });
  }
  async function providerSignIn(provider, btn) {
    const terms = termsState();
    if (authMode === "up" && terms.live && !$("#auth-terms").checked) return note("#auth-note", "Tick the box to agree to the Terms of Use and Community Guidelines.", true);
    btn.disabled = true;
    // the website leaves for the provider's page; the app opens it in the in-app browser (or Apple's
    // sheet on iPhone), so the button comes back for another try
    try { await S.signInWith(provider); if (APP) { btn.disabled = false; if (me) { $("#auth").close(); toast("You're signed in. Welcome to Billd"); } } }
    catch (err) { if (err.message) note("#auth-note", err.message, true); btn.disabled = false; }
  }
  $("#auth-google").addEventListener("click", (e) => (IN_APP ? inAppHelp() : providerSignIn("google", e.currentTarget)));
  $("#auth-apple").addEventListener("click", (e) => providerSignIn("apple", e.currentTarget));
  // ---- a member who joined with Google or Apple chooses a username (asked again on each visit until they do)
  let askedName = false;
  function maybePickName() {
    if (askedName || !me || S.kind === "local" || !S.needsUsername?.() || $("#pickname").open) return;
    askedName = true;
    const guess = fold(me.display_name || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 20);
    $("#pn-user").value = guess.length >= 3 ? guess : "";
    $("#pn-name").value = me.display_name || "";
    $("#pn-show").textContent = $("#pn-user").value || "yourname";
    // the Terms box sits in this window: a member who joined with Google or Apple accepts them here, in one step.
    // Never two windows at once: the one on top makes the other untouchable on a phone.
    $("#pn-terms-f").hidden = !needsTerms(); $("#pn-terms").checked = false;
    if ($("#termsd").open) $("#termsd").close();
    note("#pn-note", "");
    $("#pickname").showModal(); $("#pn-user").focus(); $("#pn-user").select();
  }
  $("#pn-user").addEventListener("input", (e) => { $("#pn-show").textContent = e.target.value.trim().toLowerCase() || "yourname"; });
  $("#pn-later").addEventListener("click", () => $("#pickname").close());
  $("#pn-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const user = $("#pn-user").value.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,20}$/.test(user) || /^member_[0-9a-f]{8}$/.test(user)) return note("#pn-note", "Usernames are 3 to 20 lowercase letters, numbers or _.", true);
    // the Terms may have loaded after this window opened: ask for them here rather than let the save fail
    const terms = needsTerms();
    if (terms && $("#pn-terms-f").hidden) { $("#pn-terms-f").hidden = false; $("#pn-terms").checked = false; }
    if (terms && !$("#pn-terms").checked) return note("#pn-note", "Tick the box to accept the Terms of Use and Community Guidelines.", true);
    $("#pn-go").disabled = true;
    try {
      if (!(await S.usernameFree(user))) return note("#pn-note", "That username is taken. Try another.", true);
      if (terms) { await S.acceptTerms(termsState().version); me = S.me(); renderTermsBar(); }
      await S.updateProfile({ username: user, display_name: $("#pn-name").value.trim().slice(0, 50) || null });
      $("#pickname").close(); toast(`Welcome to Billd, ${$("#pn-name").value.trim() || cap(user)}`);
      if (location.hash.startsWith("#/u/")) location.hash = `#/u/${user}`;
      setTimeout(maybeOfferTour, 900);
    } catch (err) { note("#pn-note", /duplicate|unique|23505/i.test(err.message + (err.code || "")) ? "That username is taken. Try another." : err.message, true); }
    finally { $("#pn-go").disabled = false; }
  });
  $$("[data-auth]").forEach((b) => b.addEventListener("click", () => setAuthMode(b.dataset.auth)));
  $("#auth-forgot").addEventListener("click", () => setAuthMode("reset"));
  $("#auth-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = $("#auth-email").value.trim(), pass = $("#auth-pass").value, user = $("#auth-user").value.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) return note("#auth-note", "Enter your email address.", true);
    if (authMode !== "reset" && pass.length < 8) return note("#auth-note", "Passwords are at least 8 characters.", true);
    const terms = termsState();
    if (authMode === "up" && terms.live && !$("#auth-terms").checked) return note("#auth-note", "Tick the box to agree to the Terms of Use and Community Guidelines.", true);
    $("#auth-go").disabled = true;
    try {
      if (authMode === "up") {
        const r = await S.signUp(email, pass, user, $("#auth-name").value, terms.live ? terms.version : null);
        track("event", "signup");
        if (r.confirm) { note("#auth-note", "Almost there: open the link we emailed you to confirm your address, then log in.", false, true); return; }
        $("#auth").close(); toast(`Welcome to Billd, ${$("#auth-name").value.trim() || cap(user)}`); setTimeout(maybeOfferTour, 900);
      } else if (authMode === "reset") {
        await S.resetPassword(email); note("#auth-note", "If there's an account for that email, a reset link is on its way.", false, true); return;
      } else {
        await S.signIn(email, pass); $("#auth").close(); toast("Welcome back");
      }
    } catch (err) { note("#auth-note", err.message, true); }
    finally { $("#auth-go").disabled = false; }
  });

  // ---------------------------------------------------------------- dialogs: shared behaviour
  // A click in the dialog's own padding also targets the dialog, so the pointer must be outside
  // its box, both when pressed and when released (a drag out of the review box keeps the text).
  $$("dialog").forEach((d) => {
    const outside = (e) => { const r = d.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
    let downOutside = false;
    d.addEventListener("pointerdown", (e) => { downOutside = e.target === d && outside(e); });
    d.addEventListener("click", (e) => {
      if (e.target.closest("[data-close]")) return d.close();
      if (e.target === d && downOutside && outside(e)) d.close();
      downOutside = false;
    });
  });

  // ---------------------------------------------------------------- suggest a play
  function openSuggestPlay(title = "") {
    if (S.kind === "local") { toast("Suggesting plays needs Billd's server, which isn't connected on this copy."); return; }
    if (!requireMe("Log in to suggest a play.")) return;
    if ($("#logd").open) $("#logd").close();
    $("#sp-form").reset(); $("#sp-name").value = title; note("#sp-note", "");
    $("#suggplay").showModal(); (title ? $("#sp-by") : $("#sp-name")).focus();
  }
  document.addEventListener("click", (e) => {
    if (!e.target.closest("[data-suggest-play]")) return;
    openSuggestPlay(($("#logd").open ? $("#log-pick").value : $("#q").value).trim());
  });
  $("#sp-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const row = { title: $("#sp-name").value.trim(), playwright: $("#sp-by").value.trim(), year: $("#sp-year").value.trim(), url: $("#sp-url").value.trim(), notes: $("#sp-notes").value.trim() };
    if (!row.title) return note("#sp-note", "What's the play called?", true);
    try { await S.suggestPlay(row); $("#suggplay").close(); toast("Thanks! The team will look at it. You'll see its status in Settings"); }
    catch (err) { note("#sp-note", err.message, true); }
  });

  // ---------------------------------------------------------------- the Billd team
  // Roles: owner, admin, mod. The buttons shown here follow the same rules the database enforces
  // (supabase/schema.sql): a person acts only on people ranked below them, admins add and remove
  // mods, only the owner adds and removes admins, and no one can act on the owner.
  const RANK = { owner: 3, admin: 2, mod: 1 };
  const ROLE_NAME = { owner: "Owner", admin: "Admin", mod: "Moderator" };
  let team = {};  // user id -> role
  const myRank = () => (me && S.kind !== "local" ? RANK[S.role()] || 0 : 0);
  const rankOf = (uid) => RANK[team[uid]] || 0;
  const outranks = (uid) => !!me && uid !== me.id && myRank() > rankOf(uid);
  async function loadTeam() {
    try { const t = {}; (await S.team()).forEach((r) => (t[r.user_id] = r.role)); team = t; } catch (e) { /* no team yet */ }
  }
  const roleBadge = (uid) => (team[uid] ? `<span class="badge role">${ROLE_NAME[team[uid]]}</span>` : "");
  // under a post: Remove for the team (on posts by people ranked below them), Report for other members
  function modButton(kind, id, uid, cls = "") {
    if (!me || S.kind === "local" || uid === me.id) return "";
    return outranks(uid) ? `<button type="button" class="${cls}" data-mod-remove="${kind}:${id}">Remove</button>`
                         : `<button type="button" class="${cls}" data-report="${kind}:${id}:${esc(uid || "")}">Report</button>`;
  }
  // ---- the Terms of Use: on when the published site config (terms.live) or the database setting says so
  // (Admin -> Settings); the database setting is what stops members who haven't accepted from posting
  function termsState() {
    const c = CFG.terms || {}, d = dbSettings.terms || {};
    return { live: c.live === true || d.live === true, version: String((d.live === true ? d.version : c.version || d.version) || "") };
  }
  const needsTerms = () => { const t = termsState(); return !!(me && S.kind !== "local" && t.live && t.version && me.terms_version !== t.version); };
  function renderTermsBar() {
    const el = $("#terms-bar");
    // the username window shows the Terms box once they're known (they can load after it opened)
    if ($("#pickname").open && needsTerms() && $("#pn-terms-f").hidden) { $("#pn-terms-f").hidden = false; $("#pn-terms").checked = false; }
    if (!needsTerms()) { el.hidden = true; el.innerHTML = ""; return; }
    el.innerHTML = S.needsUsername?.()
      ? `<b>Finish joining Billd.</b> Choose your username and accept the Terms of Use to log, review and follow. <button class="linkbtn" type="button" data-terms-open>Finish</button>`
      : `<b>Please accept Billd's Terms of Use.</b> You can read everything, but you can't post, comment or follow until you do. <button class="linkbtn" type="button" data-terms-open>Read and accept</button>`;
    el.hidden = false;
    // asked once a visit; the bar stays until they accept
    let asked = false; try { asked = sessionStorage.getItem("billd-terms-asked") === termsState().version; sessionStorage.setItem("billd-terms-asked", termsState().version); } catch (e) { /* ask */ }
    // a member who still needs a username accepts in that window instead (maybePickName), in one step
    if (!asked && !document.querySelector("dialog[open]") && !S.needsUsername?.()) openTerms();
  }
  // ---- the diary tour: how to keep a diary on Billd, in a few short steps. Offered once to a new member
  // (after the username window), and any time from Settings. The same on the website and in the apps.
  const TOUR_KEY = "billd-tour-offered";
  const tourSteps = () => [
    { t: "Welcome to your diary", b: `<p>Billd keeps every show you see in one place: what you saw, when and where, and what you thought.</p><p>Take a one-minute tour of how to keep it?</p>`, next: "Show me", back: "Not now" },
    { t: "Log a show", b: `<p>Tap <b>${APP ? "the gold +" : "Log a show"}</b>${APP ? " at the bottom of the screen" : " (on a phone, the gold + at the bottom)"}, start typing the title and pick it from the list.</p><p>Billd knows tens of thousands of plays and musicals. If one is missing, suggest it from the same list.</p>` },
    { t: "When and where", b: `<p>Add the date you saw it, and the theatre and city. Seen it before? Tick <b>I'd seen it before</b>.</p><p>Not sure of the exact date? Leave it blank and add it later.</p>` },
    { t: "Rate and review", b: `<p>Give it stars, <b>Like</b> it if you loved it, and add a line or a full review. Tick <b>Contains spoilers</b> if it gives the ending away.</p><p>You choose who sees each entry: everyone, the people you follow, or only you.</p>` },
    { t: "Plan ahead", b: `<p>Going to something? On the show's page, <b>Plan a date to see it</b> keeps the date${APP ? " and can remind you" : ""}, and can add it to your calendar.</p><p>Afterwards Billd asks how it was, so logging it takes a tap.</p>` },
    { t: "Your diary", b: `<p>Everything you log is in your diary on your profile, newest first, with your ratings, reviews and lists.</p><p>You can download all of it from Settings at any time. Start with the last show you saw.</p>`, next: "Log my first show", back: "Done" },
  ];
  let tourAt = 0;
  function drawTour() {
    const steps = tourSteps(), s = steps[tourAt];
    $("#tour-step").textContent = tourAt ? `${tourAt} of ${steps.length - 1}` : "New to Billd";
    $("#tour-title").textContent = s.t; $("#tour-body").innerHTML = s.b;
    $("#tour-dots").innerHTML = steps.slice(1).map((_, i) => `<li${i + 1 === tourAt ? ' class="on"' : ""}></li>`).join("");
    $("#tour-dots").hidden = !tourAt;
    $("#tour-next").textContent = s.next || "Next"; $("#tour-back").textContent = s.back || "Back";
  }
  function openTour(from = 1) {
    try { localStorage.setItem(TOUR_KEY, "1"); } catch (e) { /* offered again next time */ }
    for (const d of $$("dialog[open]")) if (d.id !== "tourd") d.close();
    tourAt = from; drawTour(); if (!$("#tourd").open) $("#tourd").showModal();
  }
  $("#tour-next").addEventListener("click", () => {
    if (tourAt < tourSteps().length - 1) { tourAt++; drawTour(); $("#tour-next").focus(); return; }
    $("#tourd").close(); openLog(null);
  });
  $("#tour-back").addEventListener("click", () => {
    if (tourAt === 0 || tourAt === tourSteps().length - 1) { $("#tourd").close(); return; }
    tourAt--; drawTour();
  });
  // a member who joined in the last few days, has finished joining and hasn't been offered the tour yet
  function maybeOfferTour() {
    if (!me || S.kind === "local" || S.needsUsername?.() || needsTerms() || document.querySelector("dialog[open]")) return;
    try { if (localStorage.getItem(TOUR_KEY)) return; } catch (e) { return; }
    const joined = Date.parse(me.created_at || "");
    if (!(Date.now() - joined < 3 * 864e5)) return;
    openTour(0);
  }

  function openTerms() { if ($("#pickname").open) return; $("#terms-agree").checked = false; note("#terms-note", ""); $("#termsd").showModal(); }
  // a member who still needs a username accepts in the username window (one window, one step)
  $("#terms-bar").addEventListener("click", (e) => {
    if (!e.target.closest("[data-terms-open]")) return;
    if (S.needsUsername?.()) { askedName = false; maybePickName(); } else openTerms();
  });
  $("#terms-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!$("#terms-agree").checked) return note("#terms-note", "Tick the box to accept.", true);
    try { await S.acceptTerms(termsState().version); me = S.me(); $("#termsd").close(); renderTermsBar(); toast("Thank you. You're all set"); setTimeout(maybeOfferTour, 900); }
    catch (err) { note("#terms-note", err.message, true); }
  });
  function renderStanding() {
    const el = $("#standing");
    const st = me && S.kind !== "local" ? S.standing() : null;
    if (!st || st.status === "active") { el.hidden = true; el.innerHTML = ""; return; }
    el.innerHTML = st.status === "pending"
      ? `<b>Your account is waiting for approval.</b> Look around as much as you like; you can log, review and follow once the Billd team approves it.`
      : `<b>Your account is suspended.</b> ${st.note ? `${esc(st.note)} ` : ""}You can still read Billd, but not post.`;
    el.hidden = false;
  }

  // a confirmation with an optional or required note, for every team action
  function teamAction({ title, body = "", go, why = "Note", required = false, danger = false, run }) {
    const d = $("#modd");
    $("#modd-title").textContent = title;
    $("#modd-body").innerHTML = body;
    $("#modd-why-f").hidden = !why;
    $("#modd-why-l").innerHTML = why ? `${esc(why)}${required ? "" : ` <span class="opt">(optional)</span>`}` : "";
    $("#modd-why").value = "";
    note("#modd-note", "");
    const b = $("#modd-go");
    b.textContent = go; b.classList.toggle("danger", danger); b.disabled = false;
    $("#modd-form").onsubmit = async (e) => {
      e.preventDefault();
      const w = $("#modd-why").value.trim();
      if (required && !w) return note("#modd-note", "Add a note first.", true);
      b.disabled = true;
      try { await run(w); d.close(); } catch (err) { note("#modd-note", err.message, true); b.disabled = false; }
    };
    if (!d.open) d.showModal();
  }
  function removePost(kind, id, after) {
    const what = { review: "the review's text (the diary entry and rating stay)", comment: "the comment", list: "the whole list" }[kind];
    teamAction({ title: `Remove this ${kind}?`, body: `<p class="hint">This removes ${what}. It's recorded in the team log.</p>`,
      go: "Remove", danger: true, why: "Reason, for the team log",
      run: async (w) => { await S.removeContent(kind, id, w); toast("Removed"); after ? after() : route(); } });
  }

  // the team removes a member's profile photo (the file is deleted; their initial shows again)
  function removePhoto(p, after = route) {
    teamAction({ title: `Remove ${p.display_name || p.username}'s photo?`, go: "Remove", danger: true, why: "Reason, for the team log",
      body: `<p class="hint">The photo is deleted and their initial shows instead. They can add another. It's recorded in the team log.</p>`,
      run: async (w) => { await S.removeAvatarOf(p.id, w); toast("Photo removed"); after(); } });
  }

  const REPORT_REASONS = ["Spam or advertising", "Harassment or hate", "Spoilers without a warning", "Offensive or explicit", "Copyright infringement", "Something else"];
  const KIND_NAME = { review: "review", comment: "comment", list: "list", profile: "member", photo: "profile photo" };
  function openReport(kind, id, uid) {
    if (!requireMe("Log in to report something.")) return;
    const canBlock = !!uid && uid !== me.id && !blockedSet.has(uid);
    $("#rep-block-f").hidden = !canBlock; $("#rep-block").checked = false;
    $("#rep-title").textContent = `Report this ${KIND_NAME[kind]}`;
    $("#rep-what").textContent = "Reports go to the Billd team. Only the team sees them.";
    $("#rep-reasons").innerHTML = REPORT_REASONS.map((r) => `<label><input type="radio" name="rep-r" value="${esc(r)}"> ${esc(r)}</label>`).join("");
    $("#rep-more").value = "";
    note("#rep-note", "");
    $("#rep-form").onsubmit = async (e) => {
      e.preventDefault();
      const r = $("input[name=rep-r]:checked")?.value;
      if (!r) return note("#rep-note", "Choose what's wrong.", true);
      const more = $("#rep-more").value.trim();
      try {
        await S.report(kind, id, more ? `${r}: ${more}` : r);
        const alsoBlock = canBlock && $("#rep-block").checked;
        if (alsoBlock) { await S.block(uid, true); blockedSet.add(uid); followingSet = null; }
        $("#reportd").close(); toast(alsoBlock ? "Reported and blocked. Thank you" : "Reported. Thank you");
        if (alsoBlock) route();
      } catch (err) { note("#rep-note", err.message, true); }
    };
    $("#reportd").showModal();
  }

  // ---- blocking: confirmed, since it also ends following both ways
  async function loadBlocks() {
    try { blockedSet = new Set(me && S.kind !== "local" ? (await S.blocks()).map((r) => r.blocked) : []); } catch (e) { blockedSet = new Set(); }
  }
  function toggleBlock(uid, name) {
    if (!requireMe("Log in to block members.")) return;
    if (blockedSet.has(uid)) {
      return S.block(uid, false).then(() => { blockedSet.delete(uid); toast(`Unblocked ${name}`); route(); }, (e) => toast(e.message));
    }
    teamAction({ title: `Block ${name}?`, go: "Block", danger: true, why: "",
      body: `<ul class="del-steps"><li>You won't see their diary, reviews, comments or lists anywhere on Billd.</li>
        <li>They can't follow you, or like or comment on your reviews and lists.</li>
        <li>You stop following each other.</li><li>They aren't notified, though they may notice they can no longer follow you or comment. You can unblock them from their profile or in Settings.</li></ul>
        <p class="hint" style="margin-top:10px">If they're breaking the <a href="#/guidelines" target="_blank" rel="noopener">Community Guidelines</a>, report them too, so the Billd team can act.</p>`,
      run: async () => { await S.block(uid, true); blockedSet.add(uid); followingSet = null; toast(`Blocked ${name}`); route(); } });
  }

  const STANDING_NAME = { active: "Active", pending: "Waiting for approval", suspended: "Suspended" };
  // a member's standing and role, from their profile or the admin page
  async function manageMember(p, after = route) {
    const st = (await S.standingsFor([p.id]))[p.id] || { status: "active", note: null };
    const role = team[p.id] || "", mr = myRank();
    const roles = mr >= 2 && outranks(p.id) ? [["", "Member"], ["mod", "Moderator"]].concat(mr >= 3 ? [["admin", "Admin"]] : []) : [];
    $("#edit-title").textContent = `Manage ${p.display_name || p.username}`;
    $("#edit-form").innerHTML = `
      <p style="margin:0">@${esc(p.username)} ${roleBadge(p.id)} · <b>${STANDING_NAME[st.status]}</b>${st.note ? ` <small class="hint">${esc(st.note)}</small>` : ""}</p>
      <div class="mod-acts">
        ${st.status === "pending" ? `<button class="btn sm" type="button" data-mm="approve">Approve</button>` : ""}
        ${st.status === "suspended" ? `<button class="btn sm" type="button" data-mm="reinstate">Reinstate</button>` : `<button class="btn ghost sm danger" type="button" data-mm="suspend">Suspend</button>`}
        <button class="btn ghost sm" type="button" data-mm="clear">Clear name and bio</button>
        ${avatarSrc(p) ? `<button class="btn ghost sm" type="button" data-mm="photo">Remove photo</button>` : ""}
      </div>
      ${roles.length ? `<div class="field"><label for="mm-role">Role on the Billd team</label>
        <div style="display:flex;gap:8px"><select id="mm-role">${roles.map(([k, n]) => `<option value="${k}"${k === role ? " selected" : ""}>${n}</option>`).join("")}</select>
        <button class="btn ghost sm" type="button" data-mm="role">Save role</button></div>
        <p class="hint" style="margin:6px 0 0">${mr >= 3 ? "Admins can approve, moderate and add moderators. Only you can add or remove admins." : "Admins add and remove moderators; only the owner adds admins."}</p></div>` : ""}
      <p class="note err" id="mm-note" hidden></p>`;
    const done = (msg) => { $("#editd").close(); toast(msg); after(); };
    $("#edit-form").onsubmit = (e) => e.preventDefault();
    $("#edit-form").onclick = async (e) => {
      const b = e.target.closest("[data-mm]"); if (!b) return;
      const k = b.dataset.mm;
      try {
        if (k === "approve") { await S.setStanding(p.id, "active", null); return done("Approved"); }
        if (k === "reinstate") { await S.setStanding(p.id, "active", null); return done("Reinstated"); }
        if (k === "role") { await S.setStaffRole(p.id, $("#mm-role").value); await loadTeam(); return done("Role saved"); }
        $("#editd").close();
        if (k === "suspend") teamAction({ title: `Suspend ${p.display_name || p.username}?`, go: "Suspend", danger: true, required: true,
          body: `<p class="hint">They'll be able to read Billd but not post, comment, rate or follow. Their posts stay up; remove any that break the rules separately.</p>`,
          why: "Reason (they'll see this)", run: async (w) => { await S.setStanding(p.id, "suspended", w); toast("Suspended"); after(); } });
        if (k === "clear") teamAction({ title: "Clear their display name and bio?", go: "Clear", danger: true, why: "Reason, for the team log",
          body: `<p class="hint">Their username stays. It's recorded in the team log.</p>`, run: async (w) => { await S.clearProfile(p.id, w); toast("Cleared"); after(); } });
        if (k === "photo") removePhoto(p, after);
      } catch (err) { note("#mm-note", err.message, true); }
    };
    $("#editd").showModal();
  }

  // ---- the admin page: #/admin, #/admin/members, /team, /log, /settings
  async function reportTarget(r) {
    if (r.kind === "review") { const l = await S.getLog(r.target_id); return l && { who: l.profile, uid: l.user_id, title: l.play_title, text: l.review, link: `#/review/${l.id}` }; }
    if (r.kind === "comment") { const c = await S.getComment(r.target_id); return c && { who: c.profile, uid: c.user_id, text: c.body, link: `#/review/${c.log_id}` }; }
    if (r.kind === "list") { const l = await S.getList(r.target_id); return l && { who: l.profile, uid: l.user_id, title: l.title, text: l.description, link: `#/list/${l.id}` }; }
    const p = await S.profileById(r.target_id);
    if (r.kind === "photo") return p && avatarSrc(p) && { who: p, uid: p.id, photo: avatarSrc(p), link: `#/u/${encodeURIComponent(p.username)}` };
    return p && { who: p, uid: p.id, title: p.display_name, text: p.bio, link: `#/u/${encodeURIComponent(p.username)}` };
  }
  const nameLink = (p) => (p ? `<a href="#/u/${esc(p.username)}">${who(p)}</a>` : "a former member");
  // ---- Traffic: the anonymous visit counts (see "visit counts" above), for the team
  let trafficDays = 30;
  const PAGE_NAME = { home: "Home", play: "Play pages", onstage: "On stage", browse: "Shows (browse)", spooky: "Spooky season", u: "Member profiles", me: "My diary",
    activity: "Activity", lists: "Lists", list: "A list", review: "A review", members: "Members", settings: "Settings", about: "About", admin: "Admin",
    terms: "Terms of Use", privacy: "Privacy Policy", guidelines: "Community Guidelines", credits: "Picture credits", copyright: "Copyright" };
  const EVENT_NAME = { signup: "Sign-ups", log: "Shows logged", review: "Reviews written", plan: "Plans made", tickets: "Ticket links opened" };
  const SOURCE_NAME = { instagram: "Instagram", facebook: "Facebook", threads: "Threads", x: "X (Twitter)", tiktok: "TikTok", reddit: "Reddit", linkedin: "LinkedIn",
    google: "Google", bing: "Bing", duckduckgo: "DuckDuckGo", yahoo: "Yahoo", "Direct or app": "Direct, bookmarks or the app" };
  async function renderTraffic(el, tok) {
    el.innerHTML = `<p class="hint">Loading…</p>`;
    let t;
    try { t = await S.traffic(trafficDays); }
    catch (e) {
      if (stale(tok)) return;
      el.innerHTML = /traffic_summary|schema cache|does not exist/i.test(e.message || "")
        ? `<p class="note err">Visit counting isn't switched on in the database yet. Run <code>supabase/updates/2026-10-15-visits.sql</code> in Supabase's SQL Editor.</p>`
        : `<p class="note err">${esc(e.message || String(e))}</p>`;
      return;
    }
    if (stale(tok)) return;
    const n = (x) => Number(x || 0).toLocaleString();
    const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : "–");
    const dayName = (k) => new Date(k + "T12:00:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
    const byDay = Object.fromEntries((t.daily || []).map((r) => [r.d, r]));
    const days = [...new Map(Array.from({ length: trafficDays }, (_, i) => {
      const k = new Date(Date.now() - (trafficDays - 1 - i) * 864e5).toLocaleDateString("en-CA", { timeZone: "America/Detroit" });
      return [k, { k, visits: byDay[k]?.visits || 0, views: byDay[k]?.views || 0 }];
    })).values()];
    const byHour = Object.fromEntries((t.hours || []).map((r) => [r.h, r.n]));
    const hours = Array.from({ length: 24 }, (_, h) => ({ h, n: byHour[h] || 0 }));
    const hourName = (h) => `${h % 12 || 12}${h < 12 ? "am" : "pm"}`;
    const bars = (rows, val, tip, label) => {
      const max = Math.max(1, ...rows.map(val));
      return `<div class="tr-chart" role="img" aria-label="${esc(label)}">${rows.map((r) => `<span class="tr-bar${val(r) ? "" : " z"}" tabindex="0" style="--h:${(100 * val(r)) / max}%" data-tip="${esc(tip(r))}"></span>`).join("")}</div>`;
    };
    const list = (title, rows, label = esc, hint = "") => {
      const max = Math.max(1, ...(rows || []).map((r) => r.n));
      return `<section class="tr-sec"><h3>${title}</h3>${hint ? `<p class="hint">${hint}</p>` : ""}${rows?.length
        ? `<table class="tr-list"><tbody>${rows.map((r) => `<tr><td>${label(r.k, r)}</td><td class="tr-n">${n(r.n)}</td><td class="tr-w"><i style="width:${(100 * r.n) / max}%"></i></td></tr>`).join("")}</tbody></table>`
        : `<p class="hint">None yet.</p>`}</section>`;
    };
    const play = (id) => (byId[id] ? `<a href="${playUrl(id)}">${esc(byId[id].title)}</a>` : esc(id));
    const pageLabel = (k) => { const [pg, ...rest] = String(k).split("/"); const it = rest.join("/");
      return pg === "play" && it ? play(it) : pg === "onstage" && it ? `On stage in ${esc(cityName(it))}` : esc(PAGE_NAME[pg] || pg) + (it ? ` <small>${esc(it)}</small>` : ""); };
    const langName = (k) => { try { return esc(new Intl.DisplayNames(["en"], { type: "language" }).of(k)) + ` <small>${esc(k)}</small>`; } catch (e) { return esc(k); } };
    const zone = (k) => (k.includes("/") ? `${esc(k.split("/").pop().replace(/_/g, " "))} <small>${esc(k)}</small>` : esc(k));
    const visits = Number(t.visits || 0);
    el.innerHTML = `<div class="chips tr-range" role="group" aria-label="Period">${[[7, "7 days"], [30, "30 days"], [90, "90 days"], [365, "A year"]].map(([d, l]) =>
        `<button class="chip" type="button" data-tr-days="${d}" aria-pressed="${d === trafficDays}">${l}</button>`).join("")}</div>
      <div class="tr-tiles">${[[n(visits), "Visits"], [n(t.views), "Pages viewed"], [visits ? (t.views / visits).toFixed(1) : "–", "Pages per visit"],
        [pct(t.one_page, visits), "Left after one page"], [pct(t.member_visits, visits), "Visits by members"]].map(([v, l]) => `<div class="tr-tile"><b>${v}</b><span>${l}</span></div>`).join("")}</div>
      <section class="tr-sec"><h3>Visits per day</h3>
        ${bars(days, (r) => r.visits, (r) => `${dayName(r.k)}: ${n(r.visits)} visits, ${n(r.views)} pages`, `Visits per day for the last ${trafficDays} days`)}
        <div class="tr-axis"><span>${dayName(days[0].k)}</span><span>Today</span></div></section>
      <div class="tr-grid">
        ${list("Where visits came from", t.sources, (k) => esc(SOURCE_NAME[k] || k), "The site that sent each visit, or the <code>utm_source</code> tag on the link.")}
        ${list("Campaigns", t.campaigns, esc, "Visits from links tagged with <code>utm_</code> tags: source · medium · campaign.")}
        ${list("First page of the visit", t.landing, pageLabel)}
        ${list("Pages viewed", t.pages, (k) => esc(PAGE_NAME[k] || k))}
        ${list("Plays viewed", t.plays, play)}
        ${list("Cities browsed", t.cities, (k) => esc(cityName(k)))}
        ${list("Things people did", t.events, (k, r) => `${esc(EVENT_NAME[k] || k)} <small>in ${n(r.visits)} visits</small>`)}
        ${list("Ticket sites opened", t.ticket_sites)}
        ${list("Where visitors are", t.zones, zone, "From the device's time zone, so roughly a region, not a city.")}
        ${list("Languages", t.langs, langName)}
        ${list("Devices", t.devices)}
        ${list("Systems", t.systems)}
      </div>
      <section class="tr-sec"><h3>Time of day <small class="hint">(Detroit time)</small></h3>
        ${bars(hours, (r) => r.n, (r) => `${hourName(r.h)}: ${n(r.n)} visits`, "Visits by hour of the day, Detroit time")}
        <div class="tr-axis"><span>12am</span><span>6am</span><span>12pm</span><span>6pm</span><span>11pm</span></div></section>
      <p class="hint" style="max-width:66ch;margin-top:22px">Counts are anonymous: a random id for each browser tab, no names, accounts, IP addresses or cookies. The Billd team and visitors with Do Not Track on aren't counted.
        To see a post's effect, tag its link, for example <code>https://billd.theater/?utm_source=instagram&amp;utm_medium=social&amp;utm_campaign=bio</code>, and it shows under Campaigns.</p>`;
    el.querySelectorAll("[data-tr-days]").forEach((b) => b.addEventListener("click", () => { trafficDays = Number(b.dataset.trDays); renderTraffic(el, tok); }));
  }
  function admSection(title, n, items, empty) {
    return `<section class="sec"><div class="sec-head"><h2>${esc(title)}${n ? ` <span class="badge now">${n}</span>` : ""}</h2></div>
      ${items.length ? `<ul class="adm-list">${items.join("")}</ul>` : `<p class="hint">${esc(empty)}</p>`}</section>`;
  }
  function admMember(p, st) {
    return `<li class="adm-item adm-row">${avatar(p, "sm")}<div class="adm-who">${nameLink(p)} <small>@${esc(p.username)}</small> ${roleBadge(p.id)}
        ${st && st.status !== "active" ? `<span class="badge">${STANDING_NAME[st.status]}</span>` : ""}${p.created_at ? `<small class="hint"> · joined ${ago(p.created_at)}</small>` : ""}
        ${st?.note && st.status === "suspended" ? `<div class="hint">${esc(st.note)}</div>` : ""}</div>
      <div class="adm-acts">${st?.status === "pending" && outranks(p.id) ? `<button class="btn sm" type="button" data-adm="approve" data-uid="${p.id}">Approve</button>` : ""}
        ${outranks(p.id) ? `<button class="btn ghost sm" type="button" data-adm="member" data-uid="${p.id}">Manage</button>` : ""}</div></li>`;
  }
  function logLine(x) {
    const a = x.actor_p ? who(x.actor_p) : "A former team member", t = nameLink(x.target_p), d = x.detail || {};
    const noteTxt = d.note ? ` <small class="hint">“${esc(d.note)}”</small>` : "";
    let s;
    if (x.action === "role") s = `${a} changed ${t}'s role from ${esc(d.from)} to ${esc(d.to)}`;
    else if (x.action === "status") s = `${a} ${d.to === "suspended" ? "suspended" : d.to === "pending" ? "set back to waiting for approval:" : d.from === "pending" ? "approved" : "reinstated"} ${t}`;
    else if (x.action.startsWith("remove ")) s = `${a} removed ${t}'s ${esc(x.action.slice(7))}${d.text || d.title ? ` <small class="hint">${esc(String(d.title || d.text).slice(0, 120))}</small>` : ""}`;
    else if (x.action === "clear profile") s = `${a} cleared ${t}'s name and bio`;
    else if (x.action.startsWith("report ")) s = `${a} marked report #${esc(d.id)} ${esc(x.action.slice(7))}`;
    else if (x.action.startsWith("feedback ")) s = `${a} marked feedback #${esc(d.id)} ${esc(x.action.slice(9))}`;
    else if (x.action.startsWith("play ")) s = `${a} ${esc(x.action.slice(5))} ${t}'s suggested play #${esc(d.id)}`;
    else if (x.action.startsWith("suggestion ")) s = `${a} ${esc(x.action.slice(11))} ${t}'s production suggestion #${esc(d.id)}`;
    else if (x.action.startsWith("import ")) s = `${a} ${x.action === "import pending" ? "sent back to waiting" : esc(x.action.slice(7))} the imported show ${d.title ? `<b>${esc(d.title)}</b>` : `#${esc(d.id)}`}${d.writer ? ` (by ${esc(d.writer)})` : ""}`;
    else if (x.action === "setting" && d.terms) s = `${a} ${d.terms.live ? "switched on" : "switched off"} the Terms of Use (version ${esc(d.terms.version)})`;
    else if (x.action === "setting") s = `${a} ${d.require_approval ? "turned on" : "turned off"} approval for new members`;
    else if (x.action === "account deleted") s = `${d.team ? "A member of the Billd team" : "A member"} deleted their account`;
    else if (x.action === "word block") s = `${a} added “${esc(d.term)}” to the word filter`;
    else if (x.action === "word allow") s = `${a} allowed “${esc(d.term)}” as an exception to the word filter`;
    else if (x.action === "word removed") s = `${a} removed “${esc(d.term)}” from the word filter`;
    else if (x.action === "held approve" || x.action === "held remove") s = `${a} ${x.action === "held approve" ? "approved" : "removed"} ${t}'s held ${esc((HELD_KIND[d.kind] || "post").toLowerCase())}${d.text || d.title ? ` <small class="hint">${esc(String(d.title || d.text).slice(0, 120))}</small>` : ""}`;
    else s = `${a}: ${esc(x.action)}`;
    return `<li class="adm-log">${s}${noteTxt} <time class="hint" datetime="${esc(x.created_at)}">${ago(x.created_at)}</time></li>`;
  }
  const admSugg = { status: "pending" };
  // posts held because they contain a word on the filter list (Queue tab)
  const HELD_KIND = { log: "Diary entry", comment: "Comment", list: "List", list_item: "List note" };
  const HELD_FIELD = { review: "the review", venue: "the theatre", city: "the town", play_title: "the title", body: "the comment", title: "the title", description: "the description", note: "the note" };
  function heldItem(x) {
    const where = String(x.reason || "").replace(/^listed word in /, "").split(/,\s*/).filter(Boolean).map((f) => HELD_FIELD[f] || f);
    const mine = x.uid === me.id;
    return `<li class="adm-item"><div class="adm-meta"><span class="badge">${HELD_KIND[x.kind] || esc(x.kind)}</span> by ${nameLink(x.who)} ${roleBadge(x.uid)} · held ${ago(x.at)}${x.vis === "friends" ? ` <span class="vis" title="${VIS_TITLE.friends}">Friends</span>` : ""}</div>
      <blockquote class="adm-quote held-text">${x.title ? `<b>${esc(x.title)}</b>${x.kind === "list_item" && byId[x.play_id] ? ` · ${esc(byId[x.play_id].title)}` : ""}<br>` : ""}${x.text ? esc(String(x.text).slice(0, 1500)) : "<i>Nothing written.</i>"}</blockquote>
      <div class="hint">${where.length ? `A listed word in ${esc(where.join(" and "))}` : "A listed word"} · <a href="${x.link}">Open</a></div>
      <div class="adm-acts">${outranks(x.uid) ? `<button class="btn sm" type="button" data-adm="held-approve" data-kind="${x.kind}" data-id="${esc(x.id)}">Approve</button>` : mine ? `<span class="hint">Your own post: someone else on the team approves it.</span>` : ""}
        ${outranks(x.uid) || mine ? `<button class="btn ghost sm danger" type="button" data-adm="held-remove" data-kind="${x.kind}" data-id="${esc(x.id)}">Remove</button>` : ""}</div></li>`;
  }
  const FB_KIND = { feedback: "Feedback", correction: "Correction", copyright: "Copyright report" };
  function feedbackItem(x) {
    return `<li class="adm-item"><div class="adm-meta"><span class="badge">${FB_KIND[x.kind] || esc(x.kind)}</span>${x.play_id ? ` <a href="${playUrl(x.play_id)}"><b>${esc(x.play_title || x.play_id)}</b></a>` : ""}
        · ${x.profile ? nameLink(x.profile) : esc(x.name || "someone without an account")} · ${ago(x.created_at)}${x.status !== "open" ? ` <span class="badge">${esc(x.status)}</span>` : ""}</div>
      <p class="adm-quote">${esc(x.body)}</p>${x.rating ? `<div class="hint">Rated Billd ${x.rating}/5</div>` : ""}
      <div class="adm-acts">${x.status === "open" ? `<button class="btn sm" type="button" data-adm="fb-done" data-id="${x.id}">Done</button><button class="btn ghost sm" type="button" data-adm="fb-dismiss" data-id="${x.id}">Dismiss</button>`
        : `<button class="btn ghost sm" type="button" data-adm="fb-open" data-id="${x.id}">Reopen</button>`}</div></li>`;
  }
  async function renderAdmin(tab = "") {
    const tok = routeSeq;
    if (!me || !myRank()) return renderNotFound();
    document.title = "Admin · Billd";
    const tabs = [["", "Queue"], ["suggestions", "Suggestions"], ["imports", "New shows"], ["members", "Members"], ["team", "Team"], ["log", "Log"], ["traffic", "Traffic"], ["settings", "Settings"]];
    pageEl().innerHTML = `<div class="wrap admin" style="padding-top:30px;max-width:900px"><p class="kicker">Billd team · ${ROLE_NAME[S.role()]}</p><h1 class="h1">Admin</h1>
      <nav class="tabs" aria-label="Admin">${tabs.map(([k, n]) => `<a href="#/admin${k ? "/" + k : ""}"${k === tab ? ' aria-current="page"' : ""}>${n}</a>`).join("")}</nav>
      <div id="adm"><p class="hint">Loading…</p></div></div>`;
    const el = $("#adm");
    const people = {};  // user id -> profile, for Manage
    const again = () => { if (!stale(tok)) renderAdmin(tab); };
    await loadTeam();
    if (stale(tok)) return;
    try { await renderAdminTab(); }
    catch (e) { console.error(e); if (!stale(tok)) el.innerHTML = `<p class="note err">This part of Admin couldn't load: ${esc(e.message || String(e))}. Try again, or send this message to the owner.</p>`; }
    async function renderAdminTab() {
    if (!tab) {
      const [pending, reports, suggs, approved, plays, notes, held] = await Promise.all([S.standings("pending"), S.reports("open"), S.suggestionsFor("pending"), S.suggestionsFor("approved"),
        S.playSuggestionsFor("pending").catch(() => []), S.feedbackFor("open").catch(() => []), S.heldPosts().catch(() => [])]);
      const targets = await Promise.all(reports.map((r) => reportTarget(r).catch(() => null)));
      if (stale(tok)) return;
      pending.forEach((x) => x.profile && (people[x.user_id] = x.profile));
      held.forEach((x) => x.who && (people[x.uid] = x.who));
      const rep = reports.map((r, i) => {
        const t = targets[i];
        if (t?.who) people[t.uid] = t.who;
        return `<li class="adm-item"><div class="adm-meta"><span class="badge">${KIND_NAME[r.kind]}</span> reported by ${nameLink(r.reporter_p)} · ${ago(r.created_at)}</div>
          <p class="adm-reason">${esc(r.reason)}</p>
          ${t ? `<blockquote class="adm-quote">${t.photo ? `<img class="adm-photo" src="${esc(t.photo)}" alt="The reported photo" width="128" height="128" loading="lazy">` : `${t.title ? `<b>${esc(t.title)}</b> ` : ""}${t.text ? esc(String(t.text).slice(0, 600)) : `<i>${r.kind === "review" ? "The review's text has been removed." : "Nothing written."}</i>`}`}</blockquote>
            <div class="hint">by ${nameLink(t.who)} ${roleBadge(t.uid)} · <a href="${t.link}">Open</a></div>` : `<p class="hint">It's already gone.</p>`}
          <div class="adm-acts">
            ${t && r.kind === "photo" && outranks(t.uid) ? `<button class="btn sm danger" type="button" data-adm="remove-photo" data-uid="${t.uid}" data-rep="${r.id}">Remove photo</button>` : ""}
            ${t && r.kind !== "profile" && r.kind !== "photo" && (t.text || r.kind !== "review") && (outranks(t.uid) || t.uid === me.id) ? `<button class="btn sm danger" type="button" data-adm="remove" data-kind="${r.kind}" data-id="${esc(r.target_id)}" data-rep="${r.id}">Remove ${KIND_NAME[r.kind]}</button>` : ""}
            ${t && outranks(t.uid) ? `<button class="btn ghost sm" type="button" data-adm="member" data-uid="${t.uid}">Manage member</button>` : ""}
            <button class="btn ghost sm" type="button" data-adm="resolve" data-rep="${r.id}">Done</button>
            <button class="btn ghost sm" type="button" data-adm="dismiss" data-rep="${r.id}">Dismiss</button></div></li>`;
      });
      const field = (k, v) => (v ? `<dt>${k}</dt><dd>${esc(v)}</dd>` : "");
      const sug = suggs.map((x) => `<li class="adm-item"><div class="adm-meta"><a href="${playUrl(x.play_id)}"><b>${esc(x.play_title)}</b></a> · from ${nameLink(x.profile)} · ${ago(x.created_at)}</div>
          <dl class="adm-dl">${field("Theatre", x.venue)}${field("City", x.city)}${field("Dates", [x.date_from, x.date_to].filter(Boolean).map(fmtPartial).join(" to "))}
            ${field("Director", x.directors)}${field("Cast", x.cast_list)}${field("Adapter", x.adapters)}${field("Language", x.language)}${field("Notes", x.notes)}
            ${x.url ? `<dt>Link</dt><dd><a href="${esc(/^https?:\/\//i.test(x.url) ? x.url : "https://" + x.url)}" target="_blank" rel="noopener nofollow">${esc(x.url)}</a></dd>` : ""}</dl>
          <div class="adm-acts"><button class="btn sm" type="button" data-adm="approve-s" data-id="${x.id}">Approve</button><button class="btn ghost sm" type="button" data-adm="decline-s" data-id="${x.id}">Decline</button></div></li>`);
      el.innerHTML = admSection("Members waiting for approval", pending.length, pending.filter((x) => x.profile).map((x) => admMember(x.profile, x)), "No one is waiting.")
        + admSection("Held posts", held.length, held.map(heldItem), "No posts are waiting for a check.")
        + (held.length ? `<p class="hint" style="max-width:62ch;margin-top:-6px">These contain a word on the word filter's list, so only their authors and the team can see them. Approve one and it goes live; remove one and its words go (a diary entry keeps its date and rating).</p>` : "")
        + admSection("Reports", reports.length, rep, "No open reports.")
        + admSection("Feedback and corrections", notes.length, notes.map(feedbackItem), "Nothing new.")
        + admSection("Suggested plays", plays.length, plays.map((x) => `<li class="adm-item"><div class="adm-meta"><b>${esc(x.title)}</b> · from ${nameLink(x.profile)} · ${ago(x.created_at)}</div>
            <dl class="adm-dl">${field("Playwright", x.playwright)}${field("Year", x.year)}${field("Notes", x.notes)}
              ${x.url ? `<dt>Link</dt><dd><a href="${esc(/^https?:\/\//i.test(x.url) ? x.url : "https://" + x.url)}" target="_blank" rel="noopener nofollow">${esc(x.url)}</a></dd>` : ""}</dl>
            <div class="adm-acts"><button class="btn sm" type="button" data-adm="approve-p" data-id="${x.id}">Approve</button><button class="btn ghost sm" type="button" data-adm="decline-p" data-id="${x.id}">Decline</button></div></li>`), "No plays waiting.")
        + admSection("Suggested productions", suggs.length, sug, "No suggestions waiting.")
        + (approved.length ? `<p class="hint">${plural(approved.length, "approved production")} will be added to the plays' histories at the next data update.</p>` : "");
    } else if (tab === "suggestions") {
      // every suggestion and message, whatever its status
      const status = admSugg.status;
      const map = { pending: ["pending", "open"], approved: ["approved", null], added: ["added", "done"], declined: ["declined", "dismissed"], all: ["all", "all"] };
      const [ss, fs] = map[status];
      const [prods, plays, notes] = await Promise.all([S.suggestionsFor(ss), S.playSuggestionsFor(ss).catch(() => []), fs ? S.feedbackFor(fs).catch(() => []) : []]);
      if (stale(tok)) return;
      const badge = (st) => `<span class="badge${st === "added" || st === "done" ? " now" : ""}">${esc(st)}</span>`;
      const field = (k, v) => (v ? `<dt>${k}</dt><dd>${esc(v)}</dd>` : "");
      const link = (u) => (u ? `<dt>Link</dt><dd><a href="${esc(/^https?:\/\//i.test(u) ? u : "https://" + u)}" target="_blank" rel="noopener nofollow">${esc(u)}</a></dd>` : "");
      const acts = (k, x) => x.status === "pending" ? `<div class="adm-acts"><button class="btn sm" type="button" data-adm="approve-${k}" data-id="${x.id}">Approve</button><button class="btn ghost sm" type="button" data-adm="decline-${k}" data-id="${x.id}">Decline</button></div>`
        : x.status === "added" ? "" : `<div class="adm-acts"><button class="btn ghost sm" type="button" data-adm="reopen-${k}" data-id="${x.id}">Back to waiting</button></div>`;
      el.innerHTML = `<div class="seg" role="radiogroup" aria-label="Status" style="margin-bottom:6px">${["pending", "approved", "added", "declined", "all"].map((k) =>
          `<button type="button" role="radio" data-sugg-status="${k}" aria-checked="${k === status}" aria-selected="${k === status}">${{ pending: "Waiting", approved: "Approved", added: "Added", declined: "Declined", all: "All" }[k]}</button>`).join("")}</div>
        ${admSection("Plays", plays.length, plays.map((x) => `<li class="adm-item"><div class="adm-meta"><b>${esc(x.title)}</b> ${badge(x.status)} · from ${nameLink(x.profile)} · ${ago(x.created_at)}</div>
            <dl class="adm-dl">${field("Playwright", x.playwright)}${field("Year", x.year)}${field("Notes", x.notes)}${link(x.url)}${field("Team note", x.review_note)}</dl>${acts("p", x)}</li>`), "None.")}
        ${admSection("Productions", prods.length, prods.map((x) => `<li class="adm-item"><div class="adm-meta"><a href="${playUrl(x.play_id)}"><b>${esc(x.play_title)}</b></a> ${badge(x.status)} · from ${nameLink(x.profile)} · ${ago(x.created_at)}</div>
            <dl class="adm-dl">${field("Theatre", x.venue)}${field("City", x.city)}${field("Dates", [x.date_from, x.date_to].filter(Boolean).map(fmtPartial).join(" to "))}${field("Director", x.directors)}${field("Cast", x.cast_list)}${link(x.url)}${field("Team note", x.review_note)}</dl>${acts("s", x)}</li>`), "None.")}
        ${fs ? admSection("Feedback and corrections", notes.length, notes.map(feedbackItem), "None.") : ""}`;
      el.querySelectorAll("[data-sugg-status]").forEach((b) => b.addEventListener("click", () => { admSugg.status = b.dataset.suggStatus; again(); }));
    } else if (tab === "imports") {
      // shows the box-office importers found that Billd can't match to a play it knows (scripts/import_review.py)
      let waiting, decided;
      try { [waiting, decided] = await Promise.all([S.importReviewFor("pending"), S.importReviewFor("decided")]); }
      catch (err) {
        if (stale(tok)) return;
        el.innerHTML = `<p class="hint">${err.code === "no_server" ? "The queue of imported shows needs Billd's server." : `The queue couldn't be loaded: ${esc(err.message)}`}</p>`;
        return;
      }
      if (stale(tok)) return;
      const field = (k, v) => (v ? `<dt>${k}</dt><dd>${esc(v)}</dd>` : "");
      const dates = (x) => [x.date_from, x.date_to].filter(Boolean).map(fmtPartial).join(" to ");
      const link = (u) => (safeUrl(u) ? `<dt>Source</dt><dd><a href="${esc(safeUrl(u))}" target="_blank" rel="noopener nofollow">${esc(safeUrl(u).replace(/^https?:\/\/(www\.)?/i, "").slice(0, 80))}</a></dd>` : "");
      const where = (x) => [x.theatre, x.city].filter(Boolean).map(esc).join(", ");
      const item = (x, acts) => `<li class="adm-item"><div class="adm-meta"><b>${esc(x.title)}</b>${where(x) ? ` · ${where(x)}` : ""}${x.status !== "pending" ? ` <span class="badge${x.status === "approved" ? " now" : ""}">${esc(x.status)}</span>` : ""}</div>
          <dl class="adm-dl">${x.venue && x.venue !== x.theatre ? field("Venue", x.venue) : ""}${field("Dates", dates(x))}${link(x.source_url)}${field("Found by", x.origin)}
            ${x.status === "pending" ? field("First seen", fmtPartial(x.first_seen || "")) : ""}${x.status === "approved" ? field("Writer", x.playwright || "not known yet") : ""}${x.status === "pending" && x.notes ? field("Note", x.notes) : ""}
            ${x.status !== "pending" ? `${field("Note", x.notes)}<dt>Decided</dt><dd>${x.decider ? nameLink(x.decider) + " · " : ""}${x.decided_at ? ago(x.decided_at) : ""}</dd>` : ""}</dl>${acts}</li>`;
      el.innerHTML = `<p class="hint" style="max-width:62ch;margin-bottom:6px">Box-office calendars mix plays with stand-up, concerts and classes. Shows that match a play Billd knows are listed automatically;
          these didn't match, so they wait here. Approve a play (add its writer if the page names one) and it's listed after the next data update; reject anything that isn't a play and it's never listed.</p>
        ${admSection("Waiting for review", waiting.length, waiting.map((x) => item(x, `<div class="adm-acts"><button class="btn sm" type="button" data-adm="approve-i" data-id="${x.id}">Approve</button><button class="btn ghost sm" type="button" data-adm="reject-i" data-id="${x.id}">Reject</button></div>`)), "Nothing waiting.")}
        ${admSection("Recently decided", 0, decided.map((x) => item(x, `<div class="adm-acts"><button class="btn ghost sm" type="button" data-adm="reopen-i" data-id="${x.id}">Back to waiting</button></div>`)), "Nothing decided yet.")}`;
    } else if (tab === "members") {
      el.innerHTML = `<form id="adm-find" class="inline-new" role="search"><label class="vh" for="adm-q">Find a member</label><input id="adm-q" type="search" placeholder="Find a member by name or username" autocomplete="off"><button class="btn" type="submit">Find</button></form>
        <ul class="adm-list" id="adm-res"></ul><div id="adm-susp"></div>`;
      const find = async (q) => {
        const ms = await S.members(q);
        const st = await S.standingsFor(ms.map((m) => m.id));
        if (stale(tok)) return;
        ms.forEach((m) => (people[m.id] = m));
        $("#adm-res").innerHTML = ms.length ? ms.map((m) => admMember(m, st[m.id])).join("") : `<li class="hint">No members found.</li>`;
      };
      $("#adm-find").addEventListener("submit", (e) => { e.preventDefault(); find($("#adm-q").value.trim()); });
      const susp = await S.standings("suspended");
      if (stale(tok)) return;
      susp.forEach((x) => x.profile && (people[x.user_id] = x.profile));
      $("#adm-susp").innerHTML = admSection("Suspended", 0, susp.filter((x) => x.profile).map((x) => admMember(x.profile, x)), "No one is suspended.");
      find("");
    } else if (tab === "team") {
      const rows = await S.team();
      if (stale(tok)) return;
      rows.forEach((r) => r.profile && (people[r.user_id] = r.profile));
      const order = rows.slice().sort((a, b) => RANK[b.role] - RANK[a.role]);
      const mr = myRank();
      el.innerHTML = `<p class="hint" style="max-width:62ch;margin-bottom:16px">Moderators approve members and suggested productions, handle reports, remove posts and suspend members.
          Admins can also add and remove moderators and change site settings. Only the owner adds and removes admins, and no one can change the owner.</p>
        <ul class="adm-list">${order.map((r) => `<li class="adm-item adm-row">${avatar(r.profile, "sm")}<div class="adm-who">${nameLink(r.profile)} <span class="badge role">${ROLE_NAME[r.role]}</span>
            <small class="hint">${r.role === "owner" ? "" : `added ${ago(r.added_at)}${r.adder ? ` by @${esc(r.adder.username)}` : ""}`}</small></div>
            <div class="adm-acts">${outranks(r.user_id) && mr >= 2 ? `<button class="btn ghost sm" type="button" data-adm="member" data-uid="${r.user_id}">Change</button>` : ""}</div></li>`).join("")}</ul>
        ${mr >= 2 ? `<section class="sec"><div class="sec-head"><h2>Add to the team</h2></div>
          <form id="adm-add" class="inline-new"><label class="vh" for="adm-user">Username</label><input id="adm-user" placeholder="Their username" autocapitalize="none" spellcheck="false" required>
            <label class="vh" for="adm-role">Role</label><select id="adm-role"><option value="mod">Moderator</option>${mr >= 3 ? `<option value="admin">Admin</option>` : ""}</select>
            <button class="btn" type="submit">Add</button></form><p class="note err" id="adm-add-note" hidden></p></section>` : ""}`;
      $("#adm-add")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const u = $("#adm-user").value.trim().replace(/^@/, "").toLowerCase();
        try {
          const p = await S.getProfile(u);
          if (!p) return note("#adm-add-note", `No member is called @${u}.`, true);
          await S.setStaffRole(p.id, $("#adm-role").value);
          toast(`@${p.username} is now ${$("#adm-role").value === "admin" ? "an admin" : "a moderator"}`);
          again();
        } catch (err) { note("#adm-add-note", err.message, true); }
      });
    } else if (tab === "traffic") {
      await renderTraffic(el, tok);
    } else if (tab === "log") {
      const rows = await S.modLog(150);
      if (stale(tok)) return;
      el.innerHTML = rows.length ? `<ul class="adm-list">${rows.map(logLine).join("")}</ul>` : `<p class="hint">Nothing yet.</p>`;
    } else if (tab === "settings") {
      const cfg = await S.settings();
      if (stale(tok)) return;
      el.innerHTML = `<section class="sec"><div class="sec-head"><h2>New members</h2></div>
        <label class="check"><input type="checkbox" id="adm-appr"${cfg.require_approval ? " checked" : ""}${myRank() >= 2 ? "" : " disabled"}> New members need approval before they can post</label>
        <p class="hint" style="max-width:62ch;margin-top:8px">When this is on, new accounts can look around but can't log, review, comment or follow until a moderator approves them in the Queue. It doesn't affect members who joined earlier.${myRank() >= 2 ? "" : " Only admins can change this."}</p></section>
        ${myRank() >= 2 ? `<section class="sec"><div class="sec-head"><h2>Listings refresh</h2></div>
        <p class="hint" style="max-width:62ch">The data was last updated ${esc(fmtPartial((D.meta.generated || "").slice(0, 10)))}. Two scheduled Claude routines keep it current:
          <b>Billd weekly refresh</b> (Mondays: Ticketmaster and re-checking every listing and cast list) and
          <b>Billd monthly refresh</b> (the 1st: research for newly announced shows and casts). Open them in Claude Code to run one now, change its schedule or pause it.</p>
        <p style="margin-top:10px"><a class="btn sm" href="https://claude.ai/code" target="_blank" rel="noopener">Open routines in Claude Code</a></p></section>` : ""}
        <section class="sec"><div class="sec-head"><h2>Terms of Use</h2></div>
          <label class="check"><input type="checkbox" id="adm-terms"${cfg.terms?.live ? " checked" : ""}${myRank() >= 2 ? "" : " disabled"}> Members must accept the Terms to post</label>
          <div class="inline-new" style="margin-top:10px;max-width:420px"><label class="vh" for="adm-terms-v">Version</label><input id="adm-terms-v" value="${esc(cfg.terms?.version || "")}" placeholder="Version, e.g. 2026-11-01"${myRank() >= 2 ? "" : " disabled"}></div>
          <p class="hint" style="max-width:62ch;margin-top:8px">When this is on, new members tick a box to accept the <a href="#/terms">Terms</a> and <a href="#/guidelines">Community Guidelines</a> when they join, and existing members are asked once; until they accept they can read but not post.
            Change the version when the Terms change, and everyone is asked again. Turn it on only once the Terms are final, together with <code>terms.live</code> in the published site settings (the site config ${CFG.terms?.live ? "has it on" : "has it off"}).${myRank() >= 2 ? "" : " Only admins can change this."}</p></section>
        <section class="sec" id="adm-words"><div class="sec-head"><h2>Word filter</h2></div>
          <p class="hint" style="max-width:62ch">A review or diary entry (with its theatre, town and title), comment, list title or description, or list note that contains one of these words is saved but <b>held</b>: only its author and the team see it, with a note that it's waiting for a check, until a moderator approves or removes it in the <a href="#/admin">Queue</a>. An approved post that's edited to add a listed word is held again. Usernames, display names and bios can't be held (everyone sees them), so those are refused with a message asking for other words.
            Words match whole, ignoring capitals, accents, spacing (s p a c e d) and numbers for letters (n0t). Keep it to unambiguous slurs: ordinary words found in play titles (kill, hell, bastard) would hold every post about those plays. Play titles on Billd show listed words masked (“N****r”), from <code>data/masked_words.txt</code> at the next data update; keep that file in step with this list. <b>Allowed</b> phrases are exceptions that are never held. Existing posts aren't changed.</p>
          <div id="adm-words-body"><p class="hint">${myRank() >= 2 ? "Loading…" : "Only admins can see and change the list."}</p></div></section>`;
      $("#adm-appr").addEventListener("change", async (e) => {
        try { await S.setSetting("require_approval", e.target.checked); toast(e.target.checked ? "New members now need approval" : "New members can post straight away"); }
        catch (err) { e.target.checked = !e.target.checked; toast(err.message); }
      });
      const saveTerms = async () => {
        const live = $("#adm-terms").checked, version = $("#adm-terms-v").value.trim();
        if (!/^[A-Za-z0-9._-]{1,40}$/.test(version)) { toast("Give the Terms a version: letters, numbers, dots or dashes"); $("#adm-terms").checked = !!cfg.terms?.live; return; }
        try {
          await S.setSetting("terms", { version, live });
          if (live) await S.acceptTerms(version).catch(() => {});  // the admin who switches them on accepts them too
          cfg.terms = dbSettings.terms = { version, live };
          S.setTermsVersion(live ? version : null); me = S.me(); renderTermsBar();
          toast(live ? "Members must now accept the Terms to post" : "The Terms are switched off");
        } catch (err) { $("#adm-terms").checked = !!cfg.terms?.live; toast(err.message); }
      };
      $("#adm-terms").addEventListener("change", saveTerms);
      $("#adm-terms-v").addEventListener("change", () => { if (cfg.terms?.live) saveTerms(); });
      if (myRank() >= 2) {
        const words = async () => {
          let rows;
          try { rows = await S.moderationTerms(); } catch (err) { if (!stale(tok)) $("#adm-words-body").innerHTML = `<p class="hint">${esc(err.message)}</p>`; return; }
          if (stale(tok)) return;
          const chips = (sev) => rows.filter((r) => r.severity === sev).map((r) => `<li class="${sev}">${esc(r.term)}<button type="button" data-word-rm="${esc(r.term)}" aria-label="Remove ${esc(r.term)}">×</button></li>`).join("");
          $("#adm-words-body").innerHTML = `<h3 class="label" style="margin:14px 0 8px">Not allowed (${rows.filter((r) => r.severity === "block").length})</h3><ul class="term-list">${chips("block") || `<li>None</li>`}</ul>
            <h3 class="label" style="margin:14px 0 8px">Allowed exceptions</h3><ul class="term-list">${chips("allow") || `<li>None</li>`}</ul>
            <form id="adm-word-add" class="inline-new" style="margin-top:14px"><label class="vh" for="adm-word">Word or phrase</label><input id="adm-word" maxlength="60" placeholder="Word or phrase" autocomplete="off" autocapitalize="none" spellcheck="false" required>
              <label class="vh" for="adm-word-sev">Kind</label><select id="adm-word-sev"><option value="block">Not allowed</option><option value="allow">Allowed exception</option></select><button class="btn" type="submit">Add</button></form>`;
          $("#adm-word-add").addEventListener("submit", async (e) => {
            e.preventDefault();
            try { const t = await S.setModerationTerm($("#adm-word").value, $("#adm-word-sev").value, false); toast(`Added “${t}”`); words(); } catch (err) { toast(err.message); }
          });
        };
        $("#adm-words").addEventListener("click", async (e) => {
          const b = e.target.closest("[data-word-rm]"); if (!b) return;
          if (!confirm(`Remove “${b.dataset.wordRm}” from the word filter?`)) return;
          try { await S.setModerationTerm(b.dataset.wordRm, "block", true); toast("Removed"); words(); } catch (err) { toast(err.message); }
        });
        words();
      }
    } else return renderNotFound();
    el.onclick = async (e) => {
      const b = e.target.closest("[data-adm]"); if (!b) return;
      const k = b.dataset.adm, rid = b.dataset.rep ? +b.dataset.rep : null;
      try {
        if (k === "approve") { b.disabled = true; await S.setStanding(b.dataset.uid, "active", null); toast("Approved"); return again(); }
        if (k === "member") { const p = people[b.dataset.uid] || (await S.profileById(b.dataset.uid)); if (p) manageMember(p, again); return; }
        if (k === "resolve" || k === "dismiss") { b.disabled = true; await S.resolveReport(rid, k === "resolve" ? "resolved" : "dismissed"); toast(k === "resolve" ? "Marked done" : "Dismissed"); return again(); }
        if (k === "remove") return removePost(b.dataset.kind, b.dataset.id, async () => { await S.resolveReport(rid, "resolved"); again(); });
        if (k === "remove-photo") { const p = people[b.dataset.uid] || (await S.profileById(b.dataset.uid)); if (p) removePhoto(p, async () => { await S.resolveReport(rid, "resolved"); again(); }); return; }
        if (k === "held-approve") { b.disabled = true; await S.reviewHeld(b.dataset.kind, b.dataset.id, "approve"); toast("Approved: it's live"); return again(); }
        if (k === "held-remove") return teamAction({ title: "Remove this post?", go: "Remove", danger: true, why: "Note for the team",
          body: `<p class="hint">${{ log: "The review is deleted, and the theatre or town if the word is there; the diary entry and rating stay.", comment: "The comment is deleted.", list: "The whole list is deleted.", list_item: "The note is deleted; the show stays on the list." }[b.dataset.kind] || ""}</p>`,
          run: async (w) => { await S.reviewHeld(b.dataset.kind, b.dataset.id, "remove", w); toast("Removed"); again(); } });
        if (k === "approve-s") return teamAction({ title: "Approve this production?", go: "Approve", why: "Note for the member",
          body: `<p class="hint">Check it against its link first. It's added to the play's history at the next data update.</p>`,
          run: async (w) => { await S.reviewSuggestion(+b.dataset.id, "approved", w || "Approved. It'll appear at the next update. Thank you!"); toast("Approved"); again(); } });
        if (k === "approve-p") return teamAction({ title: "Approve this play?", go: "Approve", why: "Note for the member",
          body: `<p class="hint">Check that it's a real play and isn't on Billd under another title. It's added at the next data update.</p>`,
          run: async (w) => { await S.reviewPlaySuggestion(+b.dataset.id, "approved", w || "Approved. It'll be on Billd after the next update. Thank you!"); toast("Approved"); again(); } });
        if (k === "decline-p") return teamAction({ title: "Decline this play?", go: "Decline", danger: true, required: true, why: "Reason (the member sees this)",
          run: async (w) => { await S.reviewPlaySuggestion(+b.dataset.id, "declined", w); toast("Declined"); again(); } });
        if (k === "reopen-s" || k === "reopen-p") { b.disabled = true; await (k === "reopen-s" ? S.reviewSuggestion(+b.dataset.id, "pending", null) : S.reviewPlaySuggestion(+b.dataset.id, "pending", null)); toast("Back to waiting"); return again(); }
        if (k === "fb-done" || k === "fb-dismiss" || k === "fb-open") { b.disabled = true; await S.resolveFeedback(+b.dataset.id, { "fb-done": "done", "fb-dismiss": "dismissed", "fb-open": "open" }[k]); toast("Saved"); return again(); }
        if (k === "approve-i") return teamAction({ title: "Approve this show?", go: "Approve", why: "Writer, as the source credits it",
          body: `<p class="hint">Check on the source page that it's a play (not stand-up, a concert or a class) and isn't on Billd under another title. It's added and listed at the next data update.</p>`,
          run: async (w) => { await S.reviewImport(+b.dataset.id, "approved", w, null); toast("Approved"); again(); } });
        if (k === "reject-i") return teamAction({ title: "Reject this show?", go: "Reject", danger: true, why: "Note for the team",
          body: `<p class="hint">It won't be listed, now or when the calendars show it again.</p>`,
          run: async (w) => { await S.reviewImport(+b.dataset.id, "rejected", null, w); toast("Rejected"); again(); } });
        if (k === "reopen-i") { b.disabled = true; await S.reviewImport(+b.dataset.id, "pending", null, null); toast("Back to waiting"); return again(); }
        if (k === "decline-s") return teamAction({ title: "Decline this production?", go: "Decline", danger: true, required: true, why: "Reason (the member sees this)",
          run: async (w) => { await S.reviewSuggestion(+b.dataset.id, "declined", w); toast("Declined"); again(); } });
      } catch (err) { toast(err.message); b.disabled = false; }
    };
    }
  }

  // ---------------------------------------------------------------- feedback
  const fb = { ctx: null, busy: false };
  const web = CFG.feedback?.endpoint ? CFG.feedback : null;
  function openFeedback(ctx) {
    fb.ctx = ctx || null;
    const cr = ctx?.id === "copyright";
    $("#fb-title").textContent = cr ? "Copyright report" : ctx ? "Suggest a correction" : "Feedback";
    $("#fb-about").textContent = cr ? "Tell us what on Billd uses your work. We'll look at it promptly." : ctx ? ctx.title : "Tell us what works, what is missing, or what looks wrong.";
    $("#fb-text").placeholder = cr ? "The Billd page's address, what on it is yours, where the original is, and how to reach you (email). Say that you own the rights or act for the owner."
      : ctx ? "What is wrong or missing? A date, a playwright, a production…" : "";
    $("#fb-rate").hidden = !!ctx;
    $("#fb-form").hidden = false; $("#fb-done").hidden = true;
    const canSend = !!web || S.kind === "supabase";
    note("#fb-note", canSend ? "" : "Feedback can't be sent from this copy of Billd. Copy your text and send it to the owner another way.", !canSend);
    $("#fb-send").disabled = !canSend; $("#fb-copy").hidden = canSend;
    $("#fb").showModal(); $("#fb-text").focus();
  }
  $("#fb-open").addEventListener("click", () => openFeedback(null));
  $("#fb-copy").addEventListener("click", () => {
    const text = (fb.ctx ? `Correction for "${fb.ctx.title}" (${fb.ctx.id}):\n` : "Billd feedback:\n") + $("#fb-text").value.trim();
    navigator.clipboard?.writeText(text).then(() => note("#fb-note", "Copied. Paste it into a message to the owner.", false, true), () => { $("#fb-text").select(); });
  });
  $("#fb-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (fb.busy || !(web || S.kind === "supabase")) return;
    const comment = $("#fb-text").value.trim();
    if (!comment) { note("#fb-note", "Write a comment before sending.", true); return; }
    const rating = document.querySelector('input[name="fb-rating"]:checked')?.value;
    // a form service (Web3Forms, Formspree) that emails each submission to the owner
    const body = { ...(web?.fields || {}), from_name: "Billd", subject: fb.ctx ? `Billd correction: ${fb.ctx.title}` : "Billd feedback", message: comment };
    const name = $("#fb-name").value.trim() || (me ? `${me.display_name || ""} @${me.username}`.trim() : "");
    if (name) body.name = name;
    if (!fb.ctx && rating) body.rating = rating;
    if (fb.ctx) { body.play = fb.ctx.title; body.play_link = N.publicUrl(playUrl(fb.ctx.id)); }
    fb.busy = true; $("#fb-send").disabled = true; note("#fb-note", "Sending…");
    try {
      // kept for the Billd team's Admin page, and emailed to the owner; sent if either works
      const kind = fb.ctx?.id === "copyright" ? "copyright" : fb.ctx ? "correction" : "feedback";
      const saved = S.kind === "supabase" ? S.saveFeedback({ kind, body: comment, name: $("#fb-name").value.trim(), rating: !fb.ctx && rating ? +rating : null,
        play_id: kind === "correction" ? fb.ctx.id : null, play_title: kind === "correction" ? fb.ctx.title : null, page: location.hash.slice(0, 500) })
        .then(() => true, () => false) : Promise.resolve(false);
      const mailed = web ? fetch(web.endpoint, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(body) })
        .then((r) => (r.ok ? true : r.status === 429 ? "busy" : false), () => false) : Promise.resolve(false);
      const [db, mail] = await Promise.all([saved, mailed]);
      if (db !== true && mail !== true) throw new Error(mail === "busy" ? "Too many messages at once. Wait a minute, then send again." : "Your feedback was not sent. Try again in a moment.");
      $("#fb-text").value = ""; $("#fb-r0").checked = true; note("#fb-note", "");
      $("#fb-form").hidden = true; $("#fb-done").hidden = false; $("#fb-thanks").focus();
    } catch (err) { note("#fb-note", err.message.startsWith("Too") || err.message.startsWith("Your") ? err.message : "Your feedback was not sent because the connection failed. Try again in a moment.", true); }
    finally { fb.busy = false; $("#fb-send").disabled = false; }
  });

  // ---------------------------------------------------------------- installable app
  // not inside the app: its files are already on the phone (Android's web view would otherwise register it)
  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol) && !window.claude && window.top === window && !APP) {
    window.addEventListener("load", () => { navigator.serviceWorker.register("sw.js").catch(() => { /* offline support is optional */ }); });
  }
  // Android's Chrome offers to install the site (beforeinstallprompt); iPhones never do, so
  // there the steps are shown instead: Share, then Add to Home Screen.
  let installPrompt = null;
  const UA = navigator.userAgent;
  const IOS = /iPhone|iPad|iPod/.test(UA) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const ANDROID = /Android/.test(UA);
  const PHONE = IOS || ANDROID || matchMedia("(max-width: 860px) and (pointer: coarse)").matches;
  const installed = () => APP || matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const canInstall = () => !installed() && (PHONE || !!installPrompt);
  function showInstallLinks() { $("#install-wrap").hidden = !canInstall(); }
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installPrompt = e; showInstallLinks(); if (location.hash === "" || location.hash === "#/") route(); });
  window.addEventListener("appinstalled", () => { installPrompt = null; showInstallLinks(); toast("Billd is on your home screen"); });
  showInstallLinks();
  const SHARE_ICON = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" style="vertical-align:-3px"><path fill="currentColor" d="M12 2 7.5 6.5l1.4 1.4L11 5.8V15h2V5.8l2.1 2.1 1.4-1.4zM5 10v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V10h-3v2h1v8H7v-8h1v-2z"/></svg>`;
  async function install() {
    if (installPrompt) {
      installPrompt.prompt();
      try { await installPrompt.userChoice; } catch (e) { /* dismissed */ }
      installPrompt = null; showInstallLinks(); return;
    }
    const steps = IOS
      ? `<ol class="steps"><li>Tap the <b>Share</b> button ${SHARE_ICON} in Safari's toolbar (at the bottom on iPhone, at the top on iPad). In Chrome, it's at the top right.</li><li>Scroll down and tap <b>Add to Home Screen</b>.</li><li>Tap <b>Add</b>. Billd opens from its icon, full screen, like an app.</li></ol>`
      : ANDROID
      ? `<ol class="steps"><li>Tap the <b>⋮</b> menu at the top right of Chrome.</li><li>Tap <b>Install app</b> (or <b>Add to Home screen</b>).</li><li>Tap <b>Install</b>. In Samsung Internet: menu <b>≡</b> → <b>Add page to</b> → <b>Home screen</b>.</li></ol>`
      : `<ol class="steps"><li>On a phone, open this page and choose <b>Add to Home Screen</b> from the browser's Share or ⋮ menu.</li><li>On a computer, in Chrome or Edge, click the install icon at the right of the address bar.</li></ol>`;
    $("#inst-steps").innerHTML = steps + `<p class="hint">No app store needed. It's free, and works offline for browsing.</p>`;
    $("#installd").showModal();
  }
  document.addEventListener("click", (e) => {
    const out = e.target.closest("[data-logout]"); if (out) logOut({ currentTarget: out });
    if (e.target.closest("[data-install]")) { e.preventDefault(); install(); }
    const d = e.target.closest("[data-install-dismiss]");
    if (d) { try { localStorage.setItem("billd-install-dismissed", "1"); } catch (err) { /* not kept */ } d.closest(".install-card")?.remove(); }
  });
  function installCardHTML() {
    let dismissed = false; try { dismissed = localStorage.getItem("billd-install-dismissed") === "1"; } catch (e) { /* show it */ }
    if (!canInstall() || dismissed) return "";
    return `<div class="install-card"><span class="logo-mark" aria-hidden="true">B</span><div><b>Get the Billd app</b><span>Add it to your home screen: free, no app store.</span></div>
      <button class="btn sm" type="button" data-install>Install</button><button class="x" type="button" data-install-dismiss aria-label="Not now">×</button></div>`;
  }
  document.body.addEventListener("click", (e) => {  // buttons outside the page area (home hero, footer)
    if (e.target.closest("#page")) return;
    if (e.target.closest("[data-log]") && !e.target.closest("#acct")) openLog(null);
  });

  // ---------------------------------------------------------------- start
  async function loadSocial() {
    try { await S.ready; } catch (e) { console.warn(e); toast(e.message); }
    me = S.me();
    // opened without a connection (signed in from the kept session): only what this device holds
    const offline = !!S.isOffline?.();
    try { dbSettings = S.kind !== "local" && !offline ? await S.settings() : {}; } catch (e) { dbSettings = {}; }
    S.setTermsVersion(termsState().live ? termsState().version : null);
    if (!offline) await Promise.all([loadTeam(), loadBlocks()]);
    renderAcct(); renderStanding(); renderTermsBar(); renderSyncBar(); maybePickName(); maybeOfferTour();
    try { myStatus = me ? await S.myStatuses() : {}; } catch (e) { myStatus = {}; }
    if (offline) return;
    try { (await S.popular(60)).forEach((r, i) => (popular[r.play_id] = 1000 - i)); } catch (e) { /* none yet */ }
    try { (await S.ratedPlays()).forEach((r) => (rated[r.play_id] = { avg: r.avg_rating != null ? Number(r.avg_rating) : null, n: r.ratings, seen: r.seen })); } catch (e) { /* none yet */ }
  }
  // An email link (confirm your address, reset your password) that opened the app: web/native.js
  // catches https://billd.theater/auth/… and social.js signs in from it.
  N.onAuthLink(async (url) => {
    try {
      const r = await S.handleAuthLink(url);
      if ($("#auth").open) $("#auth").close();
      if (r.type === "recovery") { location.hash = "#/settings"; setTimeout(() => toast("Choose a new password below"), 400); }
      else if (r.type === "oauth") { location.hash = "#/"; toast("You're signed in. Welcome to Billd"); }
      else { location.hash = "#/"; toast("Your email address is confirmed. Welcome to Billd"); }
    } catch (e) { if (e.message) toast(e.message); }
  });
  // web/auth/confirm.html verified a password-reset link and sent the member here
  try { if (sessionStorage.getItem("billd-recovery")) { sessionStorage.removeItem("billd-recovery"); setTimeout(() => toast("Choose a new password below"), 1200); } } catch (e) { /* storage blocked */ }
  S.onAuth(async (p) => {
    me = p; followingSet = null; await Promise.all([loadTeam(), loadBlocks()]); renderAcct(); renderStanding(); renderTermsBar(); renderSyncBar(); maybePickName(); maybeOfferTour();
    try { myStatus = me ? await S.myStatuses() : {}; } catch (e) { myStatus = {}; }
    if (D) { if (FACETS.length) totals(); route(); }
  });
  renderAcct();
  // The plays never wait more than a few seconds for members' data: if Supabase is slow or its
  // free project is paused, the site opens anyway and fills in accounts when they arrive.
  const social = loadSocial().then(() => { if (D) { renderAcct(); totals(); route(); } });
  Promise.all([load(), Promise.race([social, new Promise((ok) => setTimeout(ok, 5000))])]).then(([data]) => init(data)).catch((err) => {
    $("#loading").innerHTML = `Could not load the plays (${esc(err.message)}). Run <code>python3 build_db.py</code>, or serve the <code>web/</code> folder with <code>python3 -m http.server</code>.`;
  });
}

// A visitor on a weak connection can lose one of the scripts the page needs. Rather than stopping on
// "Raising the curtain…" with an error, each missing one is fetched once more, in the order index.html
// loads them, and the page starts when they're all there; if one still can't load, the page says so.
(function boot() {
  const NEED = [["DQ_CONFIG", "config.js"], ["BilldNative", "native.js"], ["BilldSocial", "social.js"],
    ["BilldOutbox", "outbox.js"], ["BilldExtract", "extract.js"]];
  const missing = NEED.filter(([name]) => !window[name]);
  if (!missing.length) { billdMain(); return; }
  const load = (src) => new Promise((ok) => {
    const el = document.createElement("script");
    el.src = src; el.onload = ok; el.onerror = ok;  // a second failure is reported below, not thrown
    document.head.appendChild(el);
  });
  missing.reduce((p, [, src]) => p.then(() => load(src)), Promise.resolve()).then(() => {
    if (NEED.every(([name]) => window[name])) { billdMain(); return; }
    const box = document.getElementById("loading");
    if (!box) return;
    box.textContent = "Billd couldn't finish loading. Check your connection, then ";
    const again = document.createElement("button");
    again.type = "button"; again.className = "btn sm"; again.textContent = "Reload";
    again.addEventListener("click", () => location.reload());
    box.appendChild(again);
  });
})();
