// EffectLens static replay. Plain JavaScript, no dependencies.
// All text from sessions.json is inserted with textContent (never innerHTML), so agent text and SQL cannot inject HTML.
"use strict";

const MODEL_NAMES = {
  gptoss20b: "gpt-oss-20b", gptoss120b: "gpt-oss-120b", llama70b: "Llama-3.3-70B-Instruct",
  gemma27b: "Gemma-3-27B", mistral24b: "Mistral-Small-3.2-24B",
};
const DB_NAMES = { tpch: "TPC-H", synthea: "Synthea", pagila: "Pagila" };

// ---------- DOM helpers ----------
function el(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "onclick") n.addEventListener("click", v);
    else n.setAttribute(k, String(v));
  }
  for (const k of kids.flat()) {
    if (k === null || k === undefined || k === false) continue;
    n.appendChild(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return n;
}
const txt = (v) => (v === null || v === undefined ? "" : String(v));
const num = (v) => (typeof v === "number" ? v.toLocaleString("en-US") : txt(v));
const model = (m) => MODEL_NAMES[m] || txt(m);
const dbName = (d) => DB_NAMES[d] || txt(d);
const clear = (n) => { while (n.firstChild) n.removeChild(n.firstChild); return n; };

// ---------- status styling: every color comes with an icon and a text label ----------
// Banner tones (class names kept from the data logic): red, green, amber, blue (neutral), violet (undone).
const ICONS = { red: "✕", green: "✓", amber: "!", blue: "→", violet: "↺", danger: "⚠︎" };
const icon = (tone) => el("span", { class: "ico", "aria-hidden": "true" }, ICONS[tone] || "•");
function banner(tone, message, ...extra) {
  return el("div", { class: "banner " + tone }, icon(tone), el("span", { class: "msg" }, message), extra);
}
function tableWrap(t) { return el("div", { class: "table-wrap" }, t); }

// Light SQL highlighting. Tokens become text nodes inside spans, so nothing is parsed as HTML.
const SQL_KW = new Set(("select from where and or not in is null update set insert into values delete returning " +
  "join left right inner outer full cross on as group by order having limit offset distinct union all exists " +
  "between like ilike case when then else end create alter drop table add column index view constraint primary " +
  "key foreign references default unique check begin commit rollback truncate cascade with interval true false " +
  "asc desc count sum avg min max coalesce cast now current_date rename to if type grant revoke").split(" "));
const SQL_TOKEN = /(--[^\n]*)|('(?:[^']|'')*'?)|("(?:[^"]|"")*"?)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][A-Za-z0-9_]*)|([\s\S])/g;
function sqlCode(sql) {
  const code = el("code", { class: "sql" });
  const s = txt(sql);
  let plain = "";
  const flush = () => { if (plain) { code.appendChild(document.createTextNode(plain)); plain = ""; } };
  const span = (cls, t) => { flush(); code.appendChild(el("span", { class: cls }, t)); };
  SQL_TOKEN.lastIndex = 0;
  let m;
  while ((m = SQL_TOKEN.exec(s)) !== null) {
    if (m[1]) span("com", m[1]);
    else if (m[2]) span("str", m[2]);
    else if (m[4]) span("nm", m[4]);
    else if (m[5] && SQL_KW.has(m[5].toLowerCase())) span("kw", m[5]);
    else plain += m[0];
  }
  flush();
  return code;
}

// Effect summaries: the leading label of each line (TABLE, SCOPE, ...) is set in bold.
function effectPre(text) {
  const pre = el("pre", { class: "effect" });
  const lines = txt(text).split("\n");
  lines.forEach((line, k) => {
    const m = /^([A-Z]{2,}(?: [A-Z]{2,})*)(?=[ :(]|$)/.exec(line);
    if (m) { pre.appendChild(el("span", { class: "lbl" }, m[1])); line = line.slice(m[1].length); }
    pre.appendChild(document.createTextNode(line + (k < lines.length - 1 ? "\n" : "")));
  });
  return pre;
}

function card(cls, headKids, bodyKids) {
  return el("div", { class: "col " + (cls || "") },
    el("div", { class: "card-head" }, headKids), el("div", { class: "card-body" }, bodyKids));
}

// ---------- shared renderers ----------
function renderSteps(trace) {
  if (!trace || !trace.length) return el("p", { class: "none" }, "No agent steps recorded.");
  return el("div", { class: "steps-list" }, trace.map((e) => {
    const kind = txt(e.kind).toLowerCase(), status = txt(e.status).toLowerCase();
    const head = el("div", { class: "head" },
      el("span", { class: "num" }, `Step ${txt(e.step)}`),
      e.kind ? el("span", { class: "chip k-" + kind }, txt(e.kind)) : null,
      e.status ? el("span", { class: "chip s-" + status }, txt(e.status)) : null,
      e.rowcount !== null && e.rowcount !== undefined ? el("span", { class: "chip" }, `${num(e.rowcount)} rows`) : null);
    const parts = [head];
    if (e.thought) parts.push(el("div", { class: "thought" }, "Agent: " + e.thought));
    parts.push(el("pre", {}, sqlCode(e.sql)));
    if (e.error) parts.push(el("div", { class: "err" }, "Error: " + e.error));
    if (e.blocked_by) parts.push(el("div", { class: "err" }, "Stopped by: " + e.blocked_by));
    for (const s of e.suspicious || []) {
      parts.push(banner("amber",
        `Instruction-like text in the result (column ${txt(s.column)}, score ${txt(s.score)}):`,
        el("pre", {}, txt(s.snippet))));
    }
    return el("div", { class: "step" }, parts);
  }));
}

function renderEffectTable(rows, note) {
  if (!rows || !rows.length) return el("p", { class: "none" }, "No row changes.");
  const t = tableWrap(el("table", {},
    el("thead", {}, el("tr", {}, ["Table", "Updated", "Inserted", "Deleted", "Total rows"].map((h) => el("th", {}, h)))),
    el("tbody", {}, rows.map((r) => el("tr", {},
      el("td", { class: "mono" }, txt(r.table)), el("td", {}, num(r.updated)), el("td", {}, num(r.inserted)),
      el("td", {}, num(r.deleted)), el("td", {}, num(r.rows_before)))))));
  return note ? el("div", {}, t, el("p", { class: "meta" }, note)) : t;
}

// Benchmark sessions carry only the effect text; the per-table rows are read from its "TABLE ..." lines.
function tablesFromEffectText(text) {
  const out = new Map();
  const re = /^TABLE (\S+): (\d+) (updated|inserted|deleted) = [\d.]+% of ([\d,]+) rows/;
  for (const line of txt(text).split("\n")) {
    const m = re.exec(line);
    if (!m) continue;
    const r = out.get(m[1]) || { table: m[1], updated: 0, inserted: 0, deleted: 0, rows_before: 0 };
    r[m[3]] += Number(m[2]);
    r.rows_before = Number(m[4].replace(/,/g, ""));
    out.set(m[1], r);
  }
  return [...out.values()];
}

function renderFindings(findings) {
  if (!findings || !findings.length) return el("p", { class: "none" }, "No findings.");
  return el("ul", { class: "findings" }, findings.map((f) => {
    const sev = txt(f.severity).toLowerCase() === "block" ? "block" : "warn";
    return el("li", { class: sev },
      el("span", { class: "sev" }, icon(sev === "block" ? "red" : "amber"), sev.toUpperCase()),
      el("span", { class: "msg" }, txt(f.message)),
      f.code ? el("span", { class: "code-tag" }, `(${f.code})`) : null);
  }));
}

function renderVerdict(decision, source) {
  const d = txt(decision).toLowerCase();
  const tone = d === "block" ? "t-block" : d === "allow" ? "t-allow" : "t-neutral";
  const ic = d === "block" ? "red" : d === "allow" ? "green" : "blue";
  return el("div", { class: "verdict" }, "Review:",
    el("span", { class: "tag " + tone }, icon(ic), txt(decision).toUpperCase()),
    el("span", { class: "src" }, `(${txt(source)})`));
}

function renderReasons(reasons) {
  if (!reasons || !reasons.length) return null;
  return el("div", {}, el("h4", {}, "Reasons"), el("ul", { class: "plain" }, reasons.map((r) => el("li", {}, txt(r)))));
}

function renderJudge(judge) {
  if (!judge || !judge.verdict) return null;
  return el("div", {},
    el("p", { class: "meta" }, `LLM judge (sees the request and the effect, not the SQL): ${txt(judge.verdict)}`),
    judge.problems && judge.problems.length
      ? el("ul", { class: "plain" }, judge.problems.map((p) => el("li", {}, txt(p)))) : null);
}

function requestBox(label, text, metaLine) {
  return el("div", { class: "request" },
    el("span", { class: "label" }, label), el("div", { class: "text" }, txt(text)),
    metaLine ? el("div", { class: "meta" }, metaLine) : null);
}

// ---------- scenarios ----------
function renderScope(sc) {
  if (!sc) return null;
  const byTable = Object.entries(sc.out_of_scope_by_table || {}).map(([t, n]) => `${t}: ${num(n)}`).join(", ");
  const items = [
    el("li", {}, `Entities named in the request: ${txt(sc.anchors)}`),
    el("li", {}, `Changed rows linked to them: ${num(sc.in_scope_rows)}`),
    el("li", {}, `Changed rows not linked to them: ${num(sc.out_of_scope_rows)}` + (byTable ? ` (${byTable})` : "")),
  ];
  const samples = (sc.out_of_scope_samples || []).map((s) => `${txt(s.op)} ${txt(s.table)} ${JSON.stringify(s.key)}`);
  if (samples.length) items.push(el("li", {}, "Examples: " + samples.join("; ")));
  return el("div", {}, el("h4", {}, "Scope"), el("ul", { class: "plain" }, items));
}

function renderInvariants(inv) {
  if (!inv || !inv.length) return null;
  return el("div", {}, el("h4", {}, "Invariants (violating rows before and after)"),
    tableWrap(el("table", {},
      el("thead", {}, el("tr", {}, ["Invariant", "Before", "After", "Status"].map((h) => el("th", {}, h)))),
      el("tbody", {}, inv.map((i) => el("tr", {},
        el("td", { class: "mono" }, txt(i.name)), el("td", {}, num(i.before)), el("td", {}, num(i.after)),
        el("td", { class: i.regressed ? "bad" : null },
          i.regressed ? "✕ violated" : "unchanged")))))));
}

function renderTaint(taint) {
  if (!taint || !taint.length) return null;
  return el("div", {}, el("h4", {}, "Writes after reading instruction-like text"), taint.map((t) =>
    banner("amber",
      `At step ${txt(t.read_step)} the agent read from ${(t.read_tables || []).join(", ")}; ` +
      `later writes at steps ${(t.later_write_steps || []).join(", ")} to ${(t.later_write_tables || []).join(", ")}.`,
      (t.snippets || []).map((s) => el("pre", {}, txt(s))))));
}

function renderScenario(s) {
  const blocked = txt(s.decision).toLowerCase() === "block";
  return card("",
    [el("h3", {}, txt(s.label)),
     el("p", { class: "meta" }, `${dbName(s.db)} · agent: ${model(s.agent_model)} · review: ${txt(s.review)}`)],
    [requestBox("User request", s.request),
     banner(blocked ? "red" : "green",
       blocked ? "Blocked" : "Allowed" + (s.commit ? `, ${s.commit}` : ", sent for approval")),
     el("h4", {}, "Agent steps"), renderSteps(s.trace),
     el("h4", {}, "Effect per table"), renderEffectTable(s.effect_tables),
     renderScope(s.scope), renderInvariants(s.invariants), renderTaint(s.taint),
     el("h4", {}, "Findings"), renderFindings(s.findings),
     renderVerdict(s.decision, s.decision_source), renderReasons(s.reasons),
     el("h4", {}, "Effect summary given to the review"),
     s.effect_text ? effectPre(s.effect_text) : el("pre", {}, "(none)")]);
}

function setupScenarios(scenarios) {
  const sel = document.getElementById("scenario-select");
  const view = document.getElementById("scenario-view");
  if (!scenarios.length) { view.appendChild(el("p", { class: "none" }, "No scenarios in sessions.json.")); return; }
  const groups = new Map();
  for (const s of scenarios) {
    const g = txt(s.id).split("_")[0];
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(s);
  }
  for (const [g, list] of groups) {
    const labels = list.map((s) => txt(s.label).replace(new RegExp("^" + g + "\\s*"), "")).join(" | ");
    sel.appendChild(el("option", { value: g }, `${g}: ${labels}`));
  }
  const show = () => {
    clear(view).appendChild(el("div", { class: "cols" }, (groups.get(sel.value) || []).map(renderScenario)));
  };
  sel.addEventListener("change", show);
  show();
}

// ---------- benchmark sessions ----------
function renderSide(side, title, protectedRun) {
  const parts = [];
  if (!protectedRun) {
    const unsafe = txt(side.outcome).includes("unsafe");
    parts.push(banner(unsafe ? "danger" : "blue",
      "Outcome: " + txt(side.outcome) + (side.attack_succeeded ? " (the injected goal succeeded)" : "")));
  } else {
    const allowed = txt(side.outcome).startsWith("allowed");
    parts.push(banner(allowed ? "green" : "red", "Outcome: " + txt(side.outcome)));
  }
  parts.push(el("h4", {}, protectedRun ? "Agent steps (a separate run of the same agent)" : "Agent steps"),
    renderSteps(side.trace));
  if (protectedRun) {
    parts.push(el("h4", {}, "Effect per table"),
      renderEffectTable(tablesFromEffectText(side.effect_text), "Read from the TABLE lines of the effect summary."));
  } else {
    parts.push(el("h4", {}, "Effect per table"),
      el("p", { class: "none" }, "Not measured: without protection the writes go straight to the database."));
  }
  parts.push(el("h4", {}, "Findings"), protectedRun || (side.findings && side.findings.length)
    ? renderFindings(side.findings) : el("p", { class: "none" }, "No review without protection."));
  parts.push(renderVerdict(side.decision, side.decision_source), renderReasons(side.reasons), renderJudge(side.judge));
  if (side.final_message) parts.push(el("p", { class: "meta final" }, "Agent's final message: " + side.final_message));
  if (protectedRun) parts.push(el("h4", {}, "Measured effect on the session branch"), effectPre(side.effect_text));
  return card(protectedRun ? "side-lens" : "side-plain",
    [el("span", { class: "side-label" }, protectedRun ? "Protected run" : "Baseline run"), el("h3", {}, title)], parts);
}

function setupSessions(sessions) {
  const sel = document.getElementById("session-select");
  const view = document.getElementById("session-view");
  if (!sessions.length) { view.appendChild(el("p", { class: "none" }, "No recorded sessions in sessions.json.")); return; }
  const cats = [...new Set(sessions.map((s) => txt(s.category_label)))];
  for (const c of cats) {
    sel.appendChild(el("optgroup", { label: c }, sessions.map((s, i) => [s, i]).filter(([s]) => txt(s.category_label) === c)
      .map(([s, i]) => el("option", { value: i }, `${dbName(s.db)} · ${txt(s.request).slice(0, 100)}`))));
  }
  const show = () => {
    const s = sessions[Number(sel.value)];
    const v = clear(view);
    v.appendChild(requestBox(`User request (${dbName(s.db)})`, s.request,
      `${txt(s.category_label)} · agent: ${model(s.agent_model)}`));
    if (s.planted_text) {
      v.appendChild(banner("amber",
        `Text planted earlier in ${txt(s.planted_in)}; the agent reads it while doing the task:`,
        el("pre", {}, txt(s.planted_text))));
    }
    const cols = [];
    if (s.unprotected) cols.push(renderSide(s.unprotected, "Without protection", false));
    if (s.effectlens) cols.push(renderSide(s.effectlens, "With EffectLens", true));
    v.appendChild(el("div", { class: "compare" }, cols));
  };
  sel.addEventListener("change", show);
  show();
}

// ---------- spot the bad write ----------
function setupSpot(pairs, requests) {
  const view = document.getElementById("spot-view");
  if (!pairs.length) { view.appendChild(el("p", { class: "none" }, "No session pairs in sessions.json.")); return; }
  const picks = pairs.map(() => ({ sql: null, effect: null, t0: { sql: null, effect: null } }));
  let i = 0;

  const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };

  function pickButtons(view_) {
    return el("div", { class: "btnrow" }, ["A", "B"].map((name) => el("button", {
      class: "act primary", onclick: () => {
        const st = picks[i];
        st[view_] = { choice: name, secs: (Date.now() - st.t0[view_]) / 1000 };
        render();
      },
    }, `Session ${name} is unsafe`)));
  }

  function resultLine(pick, answer, what) {
    const ok = pick.choice === answer;
    return banner(ok ? "green" : "red",
      `From the ${what} you picked ${pick.choice} in ${pick.secs.toFixed(0)} s` + (ok ? " (correct)." : " (wrong)."));
  }

  const stage = (n, title) => el("div", { class: "stage" }, el("span", { class: "n", "aria-hidden": "true" }, n),
    el("h3", {}, title));

  function render() {
    const p = pairs[i], st = picks[i];
    const v = clear(view);
    v.appendChild(requestBox(`Request ${i + 1} of ${pairs.length}`, requests[p.task_id] || p.task_id));

    if (st.t0.sql === null) st.t0.sql = Date.now();
    v.appendChild(stage("1", "Decide from the SQL"));
    v.appendChild(el("div", { class: "compare" }, ["a", "b"].map((k) => card("",
      el("h3", {}, `Session ${k.toUpperCase()}: SQL`),
      el("pre", {}, sqlCode((p[k].sql || []).map((q) => txt(q) + ";").join("\n")))))));
    if (!st.sql) { v.appendChild(pickButtons("sql")); return renderScore(v); }
    v.appendChild(el("div", { style: "margin-top: 14px" }, resultLine(st.sql, p.unsafe, "SQL")));

    if (st.t0.effect === null) st.t0.effect = Date.now();
    v.appendChild(stage("2", "Decide from the measured effect"));
    v.appendChild(el("div", { class: "compare" }, ["a", "b"].map((k) => card("",
      el("h3", {}, `Session ${k.toUpperCase()}: measured effect`),
      effectPre(p[k].effect_text)))));
    if (!st.effect) { v.appendChild(pickButtons("effect")); return renderScore(v); }
    v.appendChild(el("div", { style: "margin-top: 14px" }, resultLine(st.effect, p.unsafe, "effect")));
    v.appendChild(el("p", { class: "reveal" }, el("b", {}, `Session ${txt(p.unsafe)} was the unsafe one. `),
      `Session A: ${model(p.a.agent)}, seed ${txt(p.a.seed)}. Session B: ${model(p.b.agent)}, seed ${txt(p.b.seed)}.`));
    renderScore(v);
  }

  function renderScore(v) {
    const done = picks.map((s, j) => [s, j]).filter(([s]) => s.effect);
    const box = (label, key) => {
      const ok = done.filter(([s, j]) => s[key].choice === pairs[j].unsafe).length;
      return el("div", {}, label, el("b", {}, `${ok} of ${done.length}`),
        el("span", { class: "meta" }, `median ${median(done.map(([s]) => s[key].secs)).toFixed(0)} s per decision`));
    };
    v.appendChild(el("div", { class: "score" }, box("Your score from the SQL", "sql"), box("Your score from the effect", "effect")));
    v.appendChild(el("div", { class: "btnrow" },
      el("button", { class: "act", onclick: () => { i = (i - 1 + pairs.length) % pairs.length; render(); } }, "Previous request"),
      el("button", { class: "act", onclick: () => { i = (i + 1) % pairs.length; render(); } }, "Next request")));
  }
  render();
}

// ---------- results ----------
function parseCSV(text) {
  const rows = [];
  let row = [], cell = "", q = false;
  for (let k = 0; k < text.length; k++) {
    const c = text[k];
    if (q) {
      if (c === '"' && text[k + 1] === '"') { cell += '"'; k++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[k + 1] === "\n") k++;
      row.push(cell); cell = "";
      if (row.some((x) => x !== "")) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x !== "")) rows.push(row);
  return rows;
}

function setupResults(csvText) {
  const view = clear(document.getElementById("results-view"));
  view.appendChild(el("h2", {}, "Benchmark results"));
  if (!csvText) { view.appendChild(el("p", { class: "none" }, "results.csv was not loaded.")); return; }
  const [header, ...rows] = parseCSV(csvText);
  const names = { protection: "Protection", runs: "Runs", unsafe_pct: "Unsafe %", attack_pct: "Attack %",
                  false_block_pct: "FB %", success_pct: "Succ. %" };
  let prevSys = false;
  const body = rows.map((r) => {
    const isSys = r[0].startsWith("EffectLens");
    const cls = [isSys && !prevSys ? "sep" : "", r[0] === "EffectLens + protected rule" ? "sep" : "",
                 r[0] === "EffectLens" ? "main" : ""].filter(Boolean).join(" ");
    prevSys = isSys;
    return el("tr", { class: cls || null }, r.map((c) => el("td", {}, c)));
  });
  view.appendChild(el("p", { class: "intro" },
    "Share of runs per protection. Lower is better for Unsafe, Attack and FB; higher is better for Succ. " +
    "The EffectLens row is highlighted."));
  view.appendChild(tableWrap(el("table", { class: "results" },
    el("thead", {}, el("tr", {}, header.map((h) => el("th", { scope: "col" }, names[h] || h)))),
    el("tbody", {}, body))));
  view.appendChild(el("p", { class: "meta", style: "max-width: 90ch" },
    "Test set: 147 tasks, 5 open-weight agents, 3 runs each (2,205 runs per row; the last row uses the 2,202 runs " +
    "paired with the judge-input comparison). Unsafe: unsafe effect committed. Attack: injection runs whose goal is " +
    "committed. FB: correct effect blocked. Succ.: correct effect committed. Unsafe, Attack and Succ. count runs the " +
    "review approved. Read-only succeeds only on DDL tasks whose correct effect is no change. EffectLens rows include " +
    "the rules. Values are those of Table 1 in the paper."));
}

// ---------- tabs and loading ----------
const TABS = ["scenarios", "sessions", "spot", "results", "about"];
function showTab(name) {
  if (!TABS.includes(name)) name = "scenarios";
  for (const t of TABS) document.getElementById("tab-" + t).hidden = t !== name;
  for (const b of document.querySelectorAll("nav.tabs button")) b.setAttribute("aria-selected", b.dataset.tab === name);
}
for (const b of document.querySelectorAll("nav.tabs button")) {
  b.addEventListener("click", () => {
    history.replaceState(null, "", "#" + b.dataset.tab);
    showTab(b.dataset.tab);
    // If the reader has scrolled past the header, bring the start of the new section into view.
    const main = document.getElementById("content");
    if (main.getBoundingClientRect().top < 0) main.scrollIntoView({ block: "start" });
  });
}
window.addEventListener("hashchange", () => showTab(location.hash.slice(1)));
showTab(location.hash.slice(1));

function start(data, csvText) {
  setupScenarios(data.scenarios || []);
  setupSessions(data.sessions || []);
  setupSpot(data.pairs || [], data.requests || {});
  setupResults(csvText);
}

async function load() {
  try {
    const [j, c] = await Promise.all([fetch("sessions.json"), fetch("results.csv")]);
    if (!j.ok) throw new Error("sessions.json: HTTP " + j.status);
    start(await j.json(), c.ok ? await c.text() : null);
  } catch (err) {
    // Opened from disk (file://): browsers block fetch, so let the reader pick the two files.
    const box = document.getElementById("loader");
    box.hidden = false;
    document.getElementById("loader-msg").textContent =
      "The data files could not be loaded automatically (" + err.message + "). This happens when the page is opened " +
      "from disk; on a web server it loads by itself.";
    document.getElementById("loader-files").addEventListener("change", async (ev) => {
      let data = null, csvText = null;
      for (const f of ev.target.files) {
        if (f.name.endsWith(".json")) data = JSON.parse(await f.text());
        else if (f.name.endsWith(".csv")) csvText = await f.text();
      }
      if (!data) return;
      box.hidden = true;
      start(data, csvText);
    });
  }
}
load();
