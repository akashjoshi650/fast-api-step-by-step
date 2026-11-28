{
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const frame = (el, title, sub, inner) => {
  el.innerHTML = `<p class="demo-h">Live demo: ${esc(title)}</p><p class="demo-sub">${sub}</p>${inner}`;
};
const $ = (el, s) => el.querySelector(s);
const J = (v) => JSON.stringify(v, null, 2)
  // keep short arrays like "loc": ["body", "title"] on one line
  .replace(/\[\s*\n\s*((?:"[^"\n]*"|-?\d+)(?:,\s*\n\s*(?:"[^"\n]*"|-?\d+))*)\s*\n\s*\]/g, (m, inner) => "[" + inner.split(/,\s*\n\s*/).join(", ") + "]");

/* Small fake terminal shared by demos. term.cmd("uvicorn ...") then term.out("text", "ok"|"bad"|"dim") */
const makeTerm = (box) => ({
  cmd(c) { box.insertAdjacentHTML("beforeend", `<div><span class="pr">$</span> ${esc(c)}</div>`); box.scrollTop = box.scrollHeight; },
  out(t, cls = "") { box.insertAdjacentHTML("beforeend", `<div class="${cls}">${esc(t)}</div>`); box.scrollTop = box.scrollHeight; },
  clear() { box.innerHTML = ""; },
});

const STATUS = { 200: "OK", 404: "Not Found", 405: "Method Not Allowed", 422: "Unprocessable Entity", 500: "Internal Server Error" };
const statusBadge = (code) => `<span class="sbadge s${String(code)[0]}">${code} ${STATUS[code] || ""}</span>`;

/* ---------- a tiny pretend FastAPI: my books_prac.py, in JavaScript ---------- */
const START_BOOKS = () => [
  { title: "Title One", author: "Author One", category: "science" },
  { title: "Title Two", author: "Author Two", category: "science" },
  { title: "Title Three", author: "Author Three", category: "history" },
  { title: "Title Four", author: "Author Four", category: "math" },
  { title: "Title Five", author: "Author Five", category: "math" },
  { title: "Title Six", author: "Author Two", category: "math" },
];
const cf = (s) => { if (typeof s !== "string") throw new Error(`AttributeError: '${s === undefined ? "NoneType" : typeof s}' object has no attribute 'casefold'`); return s.toLowerCase(); };

const BOOK_ROUTES = [
  { m: "GET", p: "/books", fn: "read_all_books", run: (db) => db },
  { m: "GET", p: "/books/{book_title}", fn: "read_books", run: (db, a) => db.find((b) => cf(b.title) === cf(a.book_title)) ?? null },
  { m: "GET", p: "/books/", fn: "read_category_by_query", q: ["category"], run: (db, a) => db.filter((b) => cf(b.category) === cf(a.category)) },
  { m: "GET", p: "/books/{book_author}/", fn: "read_author_category_by_query", q: ["category"], run: (db, a) => db.filter((b) => cf(b.author) === cf(a.book_author) && cf(b.category) === cf(a.category)) },
  { m: "POST", p: "/books/create_book", fn: "create_book", body: "new_book", run: (db, a) => { db.push(a.new_book); return db; } },
  { m: "PUT", p: "/books/update_book", fn: "update_book", body: "update_book", run: (db, a) => {
      for (let i = 0; i < db.length; i++) if (cf(db[i].title) === cf(a.update_book.title)) { db[i] = a.update_book; return db; }
      return null; } },
  { m: "DELETE", p: "/books/delete_book/{book_title}", fn: "delete_book", run: (db, a) => {
      const i = db.findIndex((b) => cf(a.book_title) === cf(b.title)); if (i > -1) db.splice(i, 1); return db; } },
  { m: "GET", p: "/books/by_author/{book_author}", fn: "get_books_by_author", run: (db, a) => db.filter((b) => cf(b.author) === cf(a.book_author)) },
];

/* Split "/books/Title One/?category=math" into decoded path segments + query. */
function parseUrl(raw) {
  let s = String(raw).trim();
  s = s.replace(/^https?:\/\/[^/]+/i, "");
  if (!s.startsWith("/")) s = "/" + s;
  const qi = s.indexOf("?");
  const path = qi > -1 ? s.slice(0, qi) : s;
  const query = new URLSearchParams(qi > -1 ? s.slice(qi + 1) : "");
  const segs = path.split("/").map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
  const sent = segs.map((x) => encodeURIComponent(x).replace(/%2F/g, "/")).join("/") + (qi > -1 ? "?" + s.slice(qi + 1).replace(/ /g, "%20") : "");
  return { segs, query, sent };
}
function matchPath(pattern, segs) {
  const ps = pattern.split("/");
  if (ps.length !== segs.length) return null;
  const args = {};
  for (let i = 0; i < ps.length; i++) {
    const m = ps[i].match(/^\{(\w+)\}$/);
    if (m) { if (!segs[i]) return null; args[m[1]] = segs[i]; }
    else if (ps[i] !== segs[i]) return null;
  }
  return args;
}
/* Returns {code, body, fn, args, checked:[{route, ok}]} */
function handle(routes, db, method, url, bodyText) {
  const { segs, query, sent } = parseUrl(url);
  const checked = [];
  let pathHit = false;
  for (const r of routes) {
    const args = matchPath(r.p, segs);
    if (!args) { checked.push({ r, ok: false }); continue; }
    pathHit = true;
    if (r.m !== method) { checked.push({ r, ok: false, why: "method" }); continue; }
    checked.push({ r, ok: true });
    const errs = [];
    for (const q of r.q || []) {
      if (query.has(q)) args[q] = query.get(q);
      else errs.push({ type: "missing", loc: ["query", q], msg: "Field required", input: null });
    }
    if (r.body) {
      const t = (bodyText || "").trim();
      if (!t) errs.push({ type: "missing", loc: ["body"], msg: "Field required", input: null });
      else {
        let v;
        try { v = JSON.parse(t); } catch { errs.push({ type: "json_invalid", loc: ["body", 0], msg: "JSON decode error", input: {} }); }
        if (v !== undefined) {
          if (v === null || typeof v !== "object" || Array.isArray(v)) errs.push({ type: "dict_type", loc: ["body"], msg: "Input should be a valid dictionary", input: v });
          else args[r.body] = v;
        }
      }
    }
    if (errs.length) return { code: 422, body: { detail: errs }, fn: r.fn, args, checked, sent, stopped: true };
    try {
      return { code: 200, body: r.run(db, args), fn: r.fn, args, checked, sent };
    } catch (e) {
      return { code: 500, body: "Internal Server Error", fn: r.fn, args, checked, sent, crash: e.message };
    }
  }
  return pathHit
    ? { code: 405, body: { detail: "Method Not Allowed" }, checked, sent }
    : { code: 404, body: { detail: "Not Found" }, checked, sent };
}
const logLine = (method, sent, code) => `INFO:     127.0.0.1:52144 - "${method} ${sent} HTTP/1.1" ${code} ${STATUS[code]}`;
const pyArgs = (res) => Object.entries(res.args || {}).map(([k, v]) => `${k}=${typeof v === "string" ? `'${v}'` : JSON.stringify(v)}`).join(", ");

window.Demos = {
  /* ---------- request → function → response ---------- */
  roundtrip(el) {
    const db = START_BOOKS();
    const P = [["GET", "/books"], ["GET", "/books/Title Two"], ["GET", "/books/?category=math"], ["GET", "/books/Author Two/?category=math"], ["GET", "/movies"]];
    frame(el, "one request, one function, one response",
      "Pick a request. Watch which function FastAPI runs for it and what comes back.",
      `<div class="row">${P.map(([m, p], i) => `<button class="dbtn" data-i="${i}"><b class="mth m-${m}">${m}</b> ${esc(p)}</button>`).join("")}</div>
      <div class="flow" data-flow>
        <div class="fstep"><small>1 · Client sends</small><code data-req>…</code></div>
        <div class="farrow">→</div>
        <div class="fstep"><small>2 · Uvicorn receives, FastAPI picks</small><code data-fn>…</code></div>
        <div class="farrow">→</div>
        <div class="fstep"><small>3 · Response</small><span data-st>…</span></div>
      </div>
      <div class="pane" style="margin-top:12px"><h4>Response body (JSON)</h4><pre class="json" data-body>Press a request above.</pre></div>`);
    el.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-i]");
      if (!b) return;
      el.querySelectorAll("button[data-i]").forEach((x) => x.classList.toggle("pri", x === b));
      const [m, p] = P[Number(b.dataset.i)];
      const res = handle(BOOK_ROUTES, db, m, p);
      $(el, "[data-req]").textContent = `${m} ${res.sent}`;
      $(el, "[data-fn]").textContent = res.fn ? `${res.fn}(${pyArgs(res)})` : "no route matches";
      $(el, "[data-st]").innerHTML = statusBadge(res.code);
      $(el, "[data-body]").textContent = J(res.body);
      const f = $(el, "[data-flow]"); f.classList.remove("go"); void f.offsetWidth; f.classList.add("go");
    });
  },

  /* ---------- what each part of the uvicorn command means ---------- */
  uvicorncmd(el) {
    const T = {
      uvicorn: ["uvicorn", "The server program you installed with <code>pip install uvicorn</code>. It listens on <b>127.0.0.1:8000</b> and passes each request to your app."],
      books: ["books", "The <b>module</b>: the file <code>books.py</code>, without <code>.py</code>. Uvicorn imports it like <code>import books</code>, so you must run the command from the folder that holds it."],
      colon: [":", "Separates the file from the variable inside it. Read it as <i>“from books, take…”</i>."],
      app: ["app", "The <b>variable</b> that holds your app: the line <code>app = FastAPI()</code>. If you named it <code>my_app</code>, you'd write <code>books:my_app</code>."],
      reload: ["--reload", "<b>Watch the files and restart on every save.</b> Great while coding. Each restart re-runs <code>books.py</code> from the top, so <code>BOOKS</code> goes back to the six original books."],
    };
    const S = {
      ok: { c: "uvicorn books:app --reload", out: [["INFO:     Will watch for changes in these directories: ['E:\\\\...\\\\Project 1']", "dim"], ["INFO:     Uvicorn running on http://127.0.0.1:8000 (Press CTRL+C to quit)", "ok"], ["INFO:     Application startup complete.", "ok"]] },
      folder: { c: "uvicorn books:app --reload", pre: "(run from E:\\Projects, one folder too high)", out: [["ERROR:    Error loading ASGI app. Could not import module \"books\".", "bad"], ["Fix: cd \"FastAPI-The-Complete-Course-main/Project 1\" first.", "dim"]] },
      name: { c: "uvicorn books:application --reload", out: [["ERROR:    Error loading ASGI app. Attribute \"application\" not found in module \"books\".", "bad"], ["Fix: the name after : must match  app = FastAPI()  in the file.", "dim"]] },
      port: { c: "uvicorn books:app --reload", pre: "(another server is still running on 8000)", out: [["ERROR:    [Errno 10048] error while attempting to bind on address ('127.0.0.1', 8000): only one usage of each socket address is normally permitted", "bad"], ["Fix: stop the old one with Ctrl+C, or add  --port 8001", "dim"]] },
    };
    frame(el, "uvicorn books:app --reload, piece by piece",
      "Click each piece of the command. Then try the buttons below it to see the errors you get when a piece is wrong.",
      `<div class="cmdline">${Object.entries(T).map(([k, [t]]) => `<button type="button" data-t="${k}" class="tok ${k === "colon" ? "sep" : ""}">${esc(t)}</button>`).join("")}</div>
      <div class="pane tokexp" data-exp><span class="empty">Click a piece of the command.</span></div>
      <div class="row" style="margin-top:12px">
        <button class="dbtn pri" data-s="ok">Run it correctly</button>
        <button class="dbtn" data-s="folder">Wrong folder</button>
        <button class="dbtn" data-s="name">Wrong app name</button>
        <button class="dbtn" data-s="port">Port already used</button>
      </div>
      <div class="term" data-term style="height:170px"></div>`);
    const term = makeTerm($(el, "[data-term]"));
    el.addEventListener("click", (e) => {
      const t = e.target.closest("[data-t]"), s = e.target.closest("[data-s]");
      if (t) {
        el.querySelectorAll(".tok").forEach((x) => x.classList.toggle("on", x === t));
        const [name, txt] = T[t.dataset.t];
        $(el, "[data-exp]").innerHTML = `<b class="mono">${esc(name)}</b> · ${txt}`;
      }
      if (s) {
        el.querySelectorAll("[data-s]").forEach((x) => x.classList.toggle("pri", x === s));
        const sc = S[s.dataset.s];
        term.clear();
        if (sc.pre) term.out(sc.pre, "dim");
        term.cmd(sc.c);
        sc.out.forEach(([t2, c]) => term.out(t2, c));
      }
    });
    term.out("Press a button to run the command.", "dim");
  },

  /* ---------- route order: first match wins ---------- */
  routeorder(el) {
    const dyn = { m: "GET", p: "/books/{book_title}", fn: "read_book", run: (db, a) => db.find((b) => cf(b.title) === cf(a.book_title)) ?? null };
    const fix = { m: "GET", p: "/books/mybook", fn: "read_favourite_book", run: () => ({ title: "My Favourite Book" }) };
    let fixedFirst = false;
    const db = START_BOOKS();
    frame(el, "routes are checked top to bottom",
      "Send <code>GET /books/mybook</code> with the routes in each order. The first route that matches wins; the rest are never looked at.",
      `<div class="row">
        <button class="dbtn pri" data-o="dyn">Order A: {book_title} first</button>
        <button class="dbtn" data-o="fix">Order B: /books/mybook first</button>
      </div>
      <div class="panes">
        <div class="pane"><h4>Routes in books.py (top to bottom)</h4><div class="routes" data-routes></div></div>
        <div class="pane"><h4>Send a request</h4>
          <div class="row" style="margin-bottom:8px">
            <button class="dbtn" data-r="/books/mybook">GET /books/mybook</button>
            <button class="dbtn" data-r="/books/Title One">GET /books/Title One</button>
          </div>
          <div data-res><span class="empty">Pick an order, then send a request.</span></div>
        </div>
      </div>`);
    const order = () => (fixedFirst ? [fix, dyn] : [dyn, fix]);
    const paint = (res) => {
      $(el, "[data-routes]").innerHTML = order().map((r, i) => {
        const c = res && res.checked[i];
        const st = !res ? "" : !c ? "never" : c.ok ? "hit" : "miss";
        const lab = { "": "", never: "never checked", hit: "✓ match: runs", miss: "✗ no match" }[st];
        return `<div class="route ${st}"><code>@app.get("${esc(r.p)}")</code><small>${esc(r.fn)}()</small>${lab ? `<span class="rlab">${lab}</span>` : ""}</div>`;
      }).join("");
    };
    el.addEventListener("click", (e) => {
      const o = e.target.closest("[data-o]"), r = e.target.closest("[data-r]");
      if (o) {
        fixedFirst = o.dataset.o === "fix";
        el.querySelectorAll("[data-o]").forEach((x) => x.classList.toggle("pri", x === o));
        $(el, "[data-res]").innerHTML = `<span class="empty">Now send a request.</span>`;
        paint();
      }
      if (r) {
        const res = handle(order(), db, "GET", r.dataset.r);
        paint(res);
        const bad = r.dataset.r === "/books/mybook" && !fixedFirst;
        $(el, "[data-res]").innerHTML = `<p style="margin:0 0 6px">${statusBadge(res.code)} ran <code>${esc(res.fn)}(${esc(pyArgs(res))})</code></p>
          <pre class="json">${esc(J(res.body))}</pre>
          <p class="empty" style="margin:8px 0 0">${bad ? "<b>The bug:</b> “mybook” was caught as a book title. No book has that title, so you get <code>null</code>, and your favourite-book route never runs." : r.dataset.r === "/books/mybook" ? "The fixed route is checked first, so it wins." : "Only the dynamic route matches “Title One”, so order doesn't matter here."}</p>`;
      }
    });
    paint();
  },

  /* ---------- take a URL apart: path vs query parameters ---------- */
  urlparts(el) {
    const P = ["/books/Title One", "/books/?category=science", "/books/Author Two/?category=math", "/books/by_author/Author Two", "/books/Author Two/"];
    frame(el, "path parameters vs query parameters",
      "Type a URL for my Books API (or pick one). See which route it matches and which values become which function arguments.",
      `<div class="row">${P.map((p) => `<button class="dbtn chipbtn" data-p="${esc(p)}">${esc(p)}</button>`).join("")}</div>
      <div class="reqbar"><b class="mth m-GET">GET</b><input data-u value="/books/Author Two/?category=math" aria-label="URL path"></div>
      <div class="urlview" data-view></div>`);
    const db = START_BOOKS();
    const paint = () => {
      const url = $(el, "[data-u]").value;
      const res = handle(BOOK_ROUTES, db, "GET", url);
      const { segs, query } = parseUrl(url);
      const hit = res.checked.find((c) => c.ok);
      const ps = hit ? hit.r.p.split("/") : [];
      const pathHtml = segs.map((s, i) => {
        if (i === 0) return "";
        const m = ps[i] && ps[i].match(/^\{(\w+)\}$/);
        return "/" + (m ? `<span class="seg pp" title="${esc(m[1])}">${esc(s)}</span>` : `<span class="seg">${esc(s)}</span>`);
      }).join("") || "/";
      const qs = [...query.entries()];
      const qHtml = qs.length ? "?" + qs.map(([k, v]) => `<span class="seg qp">${esc(k)}=${esc(v)}</span>`).join("&amp;") : "";
      $(el, "[data-view]").innerHTML = `
        <div class="urlline mono">${pathHtml}${qHtml}</div>
        <div class="legendmini"><span><i class="pp"></i>path parameter</span><span><i class="qp"></i>query parameter</span></div>
        <p style="margin:10px 0 4px">Browser actually sends: <code>${esc(res.sent)}</code></p>
        ${hit ? `<p style="margin:4px 0">Matched route: <code>@app.get("${esc(hit.r.p)}")</code></p>
          <p style="margin:4px 0">FastAPI calls: <code>${esc(hit.r.fn)}(${esc(pyArgs(res))})</code></p>` : `<p style="margin:4px 0">No route matches this path.</p>`}
        <p style="margin:8px 0 4px">${statusBadge(res.code)}</p><pre class="json">${esc(J(res.body))}</pre>`;
    };
    el.addEventListener("click", (e) => {
      const b = e.target.closest("[data-p]");
      if (!b) return;
      $(el, "[data-u]").value = b.dataset.p;
      paint();
    });
    $(el, "[data-u]").addEventListener("input", paint);
    paint();
  },

  /* ---------- the whole Books API ---------- */
  booksapi(el) {
    let db = START_BOOKS();
    const PRE = [
      ["GET", "/books", ""],
      ["GET", "/books/title three", ""],
      ["GET", "/books/?category=math", ""],
      ["POST", "/books/create_book", '{\n  "title": "Title Seven",\n  "author": "Author Two",\n  "category": "math"\n}'],
      ["PUT", "/books/update_book", '{\n  "title": "Title Seven",\n  "author": "Author Two",\n  "category": "history"\n}'],
      ["DELETE", "/books/delete_book/Title Seven", ""],
      ["POST", "/books/create_book", '{\n  "tittle": "Oops",\n  "author": "Author Nine"\n}'],
      ["GET", "/books/Nothing", ""],
    ];
    const LAB = ["Read all", "One book", "By category", "Create", "Update", "Delete", "Create with a typo", "Search after the typo"];
    frame(el, "my Books API (books_prac.py)",
      "Choose a preset or write your own request, then press <b>Send</b>. The list on the right is <code>BOOKS</code> in the server's memory.",
      `<div class="row">${PRE.map((p, i) => `<button class="dbtn chipbtn" data-pre="${i}"><b class="mth m-${p[0]}">${p[0]}</b> ${LAB[i]}</button>`).join("")}</div>
      <div class="reqbar">
        <select data-m aria-label="HTTP method">${["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => `<option>${m}</option>`).join("")}</select>
        <input data-u value="/books" aria-label="URL path">
        <button class="dbtn pri" data-send>Send</button>
      </div>
      <div data-bodywrap hidden><label class="empty" for="bd-${el.dataset.demo}">Request body (JSON)</label><textarea class="bodyta" id="bd-${el.dataset.demo}" data-b spellcheck="false"></textarea></div>
      <div class="panes" style="margin-top:12px">
        <div class="pane"><h4>Response</h4><div data-res><span class="empty">Nothing sent yet.</span></div></div>
        <div class="pane"><h4>BOOKS in memory <button class="minibtn" data-reload title="What --reload does when you save the file">Restart server</button></h4><div class="booklist" data-db></div></div>
      </div>
      <div class="term" data-term style="height:120px;margin-top:12px"></div>`);
    const term = makeTerm($(el, "[data-term]"));
    const mSel = $(el, "[data-m]"), uIn = $(el, "[data-u]"), bTa = $(el, "[data-b]");
    const showBody = () => { $(el, "[data-bodywrap]").hidden = !["POST", "PUT", "PATCH"].includes(mSel.value); };
    const paintDb = (touched) => {
      $(el, "[data-db]").innerHTML = db.length ? db.map((b) => {
        const bad = typeof b.title !== "string";
        return `<div class="bk ${bad ? "bad" : ""} ${touched && touched.includes(b) ? "flash" : ""}"><b>${esc(b.title ?? "(no title!)")}</b><small>${esc(b.author ?? "?")} · ${esc(b.category ?? "?")}</small>${bad ? `<small class="badtxt">keys: ${esc(Object.keys(b).join(", "))}</small>` : ""}</div>`;
      }).join("") : `<span class="empty">Empty list.</span>`;
      const list = $(el, "[data-db]"), f = list.querySelector(".flash");
      if (f) list.scrollTop = f.offsetTop - list.offsetTop - 6;
    };
    mSel.addEventListener("change", showBody);
    el.addEventListener("click", (e) => {
      const p = e.target.closest("[data-pre]");
      if (p) {
        const [m, u, b] = PRE[Number(p.dataset.pre)];
        mSel.value = m; uIn.value = u; bTa.value = b; showBody();
        el.querySelectorAll("[data-pre]").forEach((x) => x.classList.toggle("pri", x === p));
      }
      if (e.target.closest("[data-reload]")) {
        db = START_BOOKS();
        term.out("WARNING:  WatchFiles detected changes in 'books_prac.py'. Reloading...", "dim");
        term.out("INFO:     Application startup complete.", "ok");
        $(el, "[data-res]").innerHTML = `<span class="empty">Server restarted: BOOKS is back to the 6 books written in the file.</span>`;
        paintDb();
      }
      if (e.target.closest("[data-send]")) {
        const before = new Set(db);
        const res = handle(BOOK_ROUTES, db, mSel.value, uIn.value, bTa.value);
        term.out(logLine(mSel.value, res.sent, res.code), res.code >= 400 ? "bad" : "ok");
        if (res.crash) term.out("  " + res.crash, "bad");
        const touched = db.filter((b) => !before.has(b));
        let note = "";
        if (res.code === 405) note = "The path exists, but not for this method. (books_prac.py has no PATCH route.)";
        if (res.code === 404) note = "No route has this path.";
        if (res.code === 422) note = "FastAPI rejected the request before the function ran.";
        if (res.code === 500) note = `The function crashed: ${res.crash}. A book in the list has no "title".`;
        if (res.code === 200 && res.body === null) note = "The function finished without a return, so Python returned None → null.";
        $(el, "[data-res]").innerHTML = `<p style="margin:0 0 6px">${statusBadge(res.code)}${res.fn ? ` ran <code>${esc(res.fn)}()</code>` : ""}</p>
          <pre class="json">${esc(typeof res.body === "string" ? res.body : J(res.body))}</pre>${note ? `<p class="empty" style="margin:8px 0 0">${esc(note)}</p>` : ""}`;
        paintDb(touched);
      }
    });
    term.out("INFO:     Uvicorn running on http://127.0.0.1:8000 (Press CTRL+C to quit)", "ok");
    showBody(); paintDb();
  },

  /* ---------- Pydantic: BookRequest validation ---------- */
  pydantic(el) {
    let db = V2_START();
    const PRE = [
      ["Good book", { title: "Learn Pydantic", author: "Akash", description: "Validation made easy", rating: 5, published_date: 2026 }],
      ["Title too short", { title: "Hi", author: "Akash", description: "Short title", rating: 4, published_date: 2026 }],
      ["Rating 9", { title: "Too Good", author: "Akash", description: "Out of range", rating: 9, published_date: 2026 }],
      ['Rating "five"', { title: "Wordy", author: "Akash", description: "Rating as a word", rating: "five", published_date: 2026 }],
      ['Rating "4" (text)', { title: "Text Number", author: "Akash", description: "Pydantic converts it", rating: "4", published_date: 2026 }],
      ["Published 1990", { title: "Old Book", author: "Akash", description: "Too old for our rules", rating: 3, published_date: 1990 }],
      ["Typo: tittle", { tittle: "Oops", author: "Akash", description: "Typo in a key", rating: 3, published_date: 2026 }],
      ["Everything wrong", { title: "", description: "x".repeat(120), rating: 0 }],
    ];
    frame(el, "BookRequest checks every request",
      "Edit the JSON or pick a preset, then send <code>POST /create-book</code>. Bad data never reaches your function.",
      `<div class="panes">
        <div class="pane"><h4>The model</h4><pre class="json" style="font-size:12.5px;white-space:pre;overflow-x:auto">class BookRequest(BaseModel):
  id: Optional[int] = Field(default=None)
  title: str = Field(min_length=3)
  author: str = Field(min_length=1)
  description: str = Field(min_length=1,
                           max_length=100)
  rating: int = Field(gt=0, lt=6)
  published_date: int = Field(gt=1999, lt=2031)</pre></div>
        <div class="pane"><h4>Books stored (with ids)</h4><div class="booklist" data-db></div></div>
      </div>
      <div class="row" style="margin-top:12px">${PRE.map((p, i) => `<button class="dbtn chipbtn" data-pre="${i}">${esc(p[0])}</button>`).join("")}</div>
      <div class="reqbar"><b class="mth m-POST">POST</b><code style="flex:1">/create-book</code><button class="dbtn pri" data-send>Send</button><button class="dbtn" data-reset>Reset</button></div>
      <textarea class="bodyta" data-b spellcheck="false" aria-label="Request body"></textarea>
      <div class="pane" style="margin-top:12px"><h4>Response</h4><div data-res><span class="empty">Nothing sent yet.</span></div></div>`);
    const ta = $(el, "[data-b]");
    ta.value = J(PRE[0][1]);
    const paintDb = (newOne) => {
      $(el, "[data-db]").innerHTML = db.map((b) => `<div class="bk ${b === newOne ? "flash" : ""}"><b>#${b.id} ${esc(b.title)}</b><small>${esc(b.author)} · rating ${b.rating} · ${b.published_date}</small></div>`).join("");
      const list = $(el, "[data-db]"), f = list.querySelector(".flash");
      if (f) list.scrollTop = f.offsetTop - list.offsetTop - 6;
    };
    el.addEventListener("click", (e) => {
      const p = e.target.closest("[data-pre]");
      if (p) { ta.value = J(PRE[Number(p.dataset.pre)][1]); el.querySelectorAll("[data-pre]").forEach((x) => x.classList.toggle("pri", x === p)); }
      if (e.target.closest("[data-reset]")) { db = V2_START(); paintDb(); $(el, "[data-res]").innerHTML = `<span class="empty">Back to the 6 starting books.</span>`; }
      if (!e.target.closest("[data-send]")) return;
      const { errs, clean, raw } = validateBookRequest(ta.value);
      if (errs.length) {
        $(el, "[data-res]").innerHTML = `<p style="margin:0 0 6px">${statusBadge(422)} <code>create_book()</code> never ran</p><pre class="json">${esc(J({ detail: errs }))}</pre>`;
        return;
      }
      const ignored = Object.keys(raw).filter((k) => !BOOK_FIELDS.includes(k));
      const book = { ...clean };
      book.id = db.length ? db[db.length - 1].id + 1 : 1;
      db.push(book);
      $(el, "[data-res]").innerHTML = `<p style="margin:0 0 6px">${statusBadge(200)} ran <code>create_book()</code></p>
        <pre class="json">null</pre>
        <p class="empty" style="margin:8px 0 0">book_request.model_dump() gave <code>${esc(JSON.stringify(clean))}</code>${typeof raw.rating === "string" ? ` (the text "${esc(raw.rating)}" was converted to the number ${clean.rating})` : ""}. find_book_id() set <b>id = ${book.id}</b>${clean.id != null ? `, replacing the ${clean.id} you sent` : ""}. The function returns nothing, so the body is <code>null</code>.${ignored.length ? ` Extra keys (${esc(ignored.join(", "))}) were ignored.` : ""}</p>`;
      paintDb(book);
    });
    paintDb();
  },

  /* ---------- Project 2 API: validation + status codes ---------- */
  books2validate(el) {
    apiV2(el, "Path() and Query() checks",
      "Each preset is a GET request to the finished Project 2 API. Watch which ones FastAPI rejects with 422 before your function runs, and which ones your own code answers with 404.",
      [
        ["GET", "/books/3", "", "Book 3"],
        ["GET", "/books/0", "", "Id 0"],
        ["GET", "/books/abc", "", "Id abc"],
        ["GET", "/books/99", "", "Id 99"],
        ["GET", "/books/?book_rating=5", "", "Rating 5"],
        ["GET", "/books/?book_rating=7", "", "Rating 7"],
        ["GET", "/books/", "", "No rating"],
        ["GET", "/books/publish/?published_date=2030", "", "Published 2030"],
        ["GET", "/books/publish/?published_date=1990", "", "Published 1990"],
        ["GET", "/books/publish?published_date=2030", "", "Forgot the /"],
      ]);
  },
  books2api(el) {
    const NEW = '{\n  "title": "A new book",\n  "author": "codingwithroby",\n  "description": "A new description of a book",\n  "rating": 5,\n  "published_date": 2029\n}';
    const UPD = '{\n  "id": 7,\n  "title": "A new book",\n  "author": "codingwithroby",\n  "description": "Second edition",\n  "rating": 4,\n  "published_date": 2030\n}';
    apiV2(el, "the finished Project 2 Books API",
      "Create, read, update and delete, and watch the status code each one returns. Try updating or deleting a book that doesn't exist.",
      [
        ["GET", "/books", "", "Read all"],
        ["POST", "/create-book", NEW, "Create"],
        ["GET", "/books/7", "", "Read id 7"],
        ["PUT", "/books/update_book", UPD, "Update id 7"],
        ["DELETE", "/books/7", "", "Delete id 7"],
        ["DELETE", "/books/7", "", "Delete it again"],
        ["PUT", "/books/update_book", UPD.replace('"id": 7', '"id": 42'), "Update id 42"],
        ["POST", "/create-book", NEW.replace('"rating": 5', '"rating": 0'), "Create, rating 0"],
      ], true);
  },
};

/* ---------- shared: BookRequest rules (Project 2) ---------- */
const BOOK_FIELDS = ["id", "title", "author", "description", "rating", "published_date"];
const V2_START = () => [
  [1, "Computer Science Pro", "codingwithroby", "A very nice book!", 5, 2030],
  [2, "Be Fast with FastAPI", "codingwithroby", "A great book!", 5, 2030],
  [3, "Master Endpoints", "codingwithroby", "A awesome book!", 5, 2029],
  [4, "HP1", "Author 1", "Book Description", 2, 2028],
  [5, "HP2", "Author 2", "Book Description", 3, 2027],
  [6, "HP3", "Author 3", "Book Description", 1, 2026],
].map(([id, title, author, description, rating, published_date]) => ({ id, title, author, description, rating, published_date }));

/* Pydantic-style integer check. raw is the value as sent; loc is e.g. ["body","rating"] or ["path","book_id"]. */
function checkInt(raw, loc, errs, rules = {}, missingInput = null) {
  if (raw === undefined) { if (rules.optional) return null; errs.push({ type: "missing", loc, msg: "Field required", input: missingInput }); return; }
  if (raw === null && rules.optional) return null;
  let n;
  if (typeof raw === "string") {
    if (!/^\s*[+-]?\d+\s*$/.test(raw)) { errs.push({ type: "int_parsing", loc, msg: "Input should be a valid integer, unable to parse string as an integer", input: raw }); return; }
    n = Number(raw);
  } else if (typeof raw === "number") {
    if (!Number.isInteger(raw)) { errs.push({ type: "int_from_float", loc, msg: "Input should be a valid integer, got a number with a fractional part", input: raw }); return; }
    n = raw;
  } else { errs.push({ type: "int_type", loc, msg: "Input should be a valid integer", input: raw }); return; }
  if (rules.gt !== undefined && !(n > rules.gt)) { errs.push({ type: "greater_than", loc, msg: `Input should be greater than ${rules.gt}`, input: raw, ctx: { gt: rules.gt } }); return; }
  if (rules.lt !== undefined && !(n < rules.lt)) { errs.push({ type: "less_than", loc, msg: `Input should be less than ${rules.lt}`, input: raw, ctx: { lt: rules.lt } }); return; }
  return n;
}
function checkStr(v, loc, errs, min, max, whole) {
  if (v === undefined) return errs.push({ type: "missing", loc, msg: "Field required", input: whole });
  if (typeof v !== "string") return errs.push({ type: "string_type", loc, msg: "Input should be a valid string", input: v });
  if (v.length < min) errs.push({ type: "string_too_short", loc, msg: `String should have at least ${min} character${min > 1 ? "s" : ""}`, input: v, ctx: { min_length: min } });
  if (max && v.length > max) errs.push({ type: "string_too_long", loc, msg: `String should have at most ${max} characters`, input: v, ctx: { max_length: max } });
}
function validateBookRequest(text) {
  const errs = [];
  let v;
  if (!String(text || "").trim()) return { errs: [{ type: "missing", loc: ["body"], msg: "Field required", input: null }] };
  try { v = JSON.parse(text); } catch { return { errs: [{ type: "json_invalid", loc: ["body", 0], msg: "JSON decode error", input: {} }] }; }
  if (v === null || typeof v !== "object" || Array.isArray(v)) return { errs: [{ type: "model_attributes_type", loc: ["body"], msg: "Input should be a valid dictionary or object to extract fields from", input: v }] };
  const id = checkInt(v.id, ["body", "id"], errs, { optional: true });
  checkStr(v.title, ["body", "title"], errs, 3, 0, v);
  checkStr(v.author, ["body", "author"], errs, 1, 0, v);
  checkStr(v.description, ["body", "description"], errs, 1, 100, v);
  const rating = checkInt(v.rating, ["body", "rating"], errs, { gt: 0, lt: 6 }, v);
  const published_date = checkInt(v.published_date, ["body", "published_date"], errs, { gt: 1999, lt: 2031 }, v);
  if (errs.length) return { errs, raw: v };
  return { errs, raw: v, clean: { id, title: v.title, author: v.author, description: v.description, rating, published_date } };
}

/* The finished books2.py, route by route, in the same order as the file. */
class HTTPException { constructor(code, detail) { this.code = code; this.detail = detail; } }
const V2_ROUTES = [
  { m: "GET", p: "/books", fn: "read_all_books", st: 200, run: (db) => db },
  { m: "GET", p: "/books/{book_id}", fn: "read_book", st: 200, path: { book_id: { gt: 0 } }, run: (db, a) => {
      const b = db.find((x) => x.id === a.book_id); if (b) return b; throw new HTTPException(404, "Item not found"); } },
  { m: "GET", p: "/books/", fn: "read_book_by_rating", st: 200, query: { book_rating: { gt: 0, lt: 6 } }, run: (db, a) => db.filter((b) => b.rating === a.book_rating) },
  { m: "GET", p: "/books/publish/", fn: "read_books_by_publish_date", st: 200, query: { published_date: { gt: 1999, lt: 2031 } }, run: (db, a) => db.filter((b) => b.published_date === a.published_date) },
  { m: "POST", p: "/create-book", fn: "create_book", st: 201, body: true, run: (db, a) => {
      const b = { ...a.body }; b.id = db.length ? db[db.length - 1].id + 1 : 1; db.push(b); a.created = b; return null; } },
  { m: "PUT", p: "/books/update_book", fn: "update_book", st: 204, body: true, run: (db, a) => {
      let changed = false;
      for (let i = 0; i < db.length; i++) if (db[i].id === a.body.id) { db[i] = { ...a.body }; a.created = db[i]; changed = true; }
      if (!changed) throw new HTTPException(404, "Item not found"); return null; } },
  { m: "DELETE", p: "/books/{book_id}", fn: "delete_book", st: 204, path: { book_id: { gt: 0 } }, run: (db, a) => {
      const i = db.findIndex((b) => b.id === a.book_id); if (i < 0) throw new HTTPException(404, "Item not found"); db.splice(i, 1); return null; } },
];
STATUS[201] = "Created"; STATUS[204] = "No Content";

function handle2(db, method, url, bodyText) {
  const { segs, query, sent } = parseUrl(url);
  let pathHit = false;
  for (const r of V2_ROUTES) {
    const pargs = matchPath(r.p, segs);
    if (!pargs) continue;
    pathHit = true;
    if (r.m !== method) continue;
    const errs = [], args = {};
    for (const [k, rules] of Object.entries(r.path || {})) { const n = checkInt(pargs[k], ["path", k], errs, rules); if (n !== undefined) args[k] = n; }
    for (const [k, rules] of Object.entries(r.query || {})) { const n = checkInt(query.has(k) ? query.get(k) : undefined, ["query", k], errs, rules); if (n !== undefined) args[k] = n; }
    if (r.body) { const v = validateBookRequest(bodyText); errs.push(...v.errs); args.body = v.clean; }
    if (errs.length) return { code: 422, body: { detail: errs }, fn: r.fn, sent, stopped: true };
    try {
      const out = r.run(db, args);
      return { code: r.st, body: r.st === 204 ? undefined : out, fn: r.fn, sent, touched: args.created };
    } catch (e) {
      if (e instanceof HTTPException) return { code: e.code, body: { detail: e.detail }, fn: r.fn, sent, raised: true };
      throw e;
    }
  }
  return pathHit ? { code: 405, body: { detail: "Method Not Allowed" }, sent } : { code: 404, body: { detail: "Not Found" }, sent };
}

function apiV2(el, title, sub, PRE, editable) {
  let db = V2_START();
  frame(el, title, sub, `
    <div class="row">${PRE.map((p, i) => `<button class="dbtn chipbtn" data-pre="${i}"><b class="mth m-${p[0]}">${p[0]}</b> ${esc(p[3])}</button>`).join("")}</div>
    <div class="reqbar">
      ${editable ? `<select data-m aria-label="HTTP method">${["GET", "POST", "PUT", "DELETE"].map((m) => `<option>${m}</option>`).join("")}</select>` : `<b class="mth m-GET">GET</b>`}
      <input data-u value="${esc(PRE[0][1])}" aria-label="URL path">
      <button class="dbtn pri" data-send>Send</button>
    </div>
    ${editable ? `<div data-bodywrap hidden><textarea class="bodyta" data-b spellcheck="false" aria-label="Request body (JSON)"></textarea></div>` : ""}
    <div class="panes" style="margin-top:12px">
      <div class="pane"><h4>Response</h4><div data-res><span class="empty">Nothing sent yet.</span></div></div>
      ${editable ? `<div class="pane"><h4>BOOKS in memory <button class="minibtn" data-reload>Restart server</button></h4><div class="booklist" data-db></div></div>` : ""}
    </div>
    <div class="term" data-term style="height:110px;margin-top:12px"></div>`);
  const term = makeTerm($(el, "[data-term]"));
  const mSel = $(el, "[data-m]"), uIn = $(el, "[data-u]"), bTa = $(el, "[data-b]");
  const method = () => (mSel ? mSel.value : "GET");
  const showBody = () => { if (editable) $(el, "[data-bodywrap]").hidden = !["POST", "PUT"].includes(method()); };
  const paintDb = (touched) => {
    if (!editable) return;
    const list = $(el, "[data-db]");
    list.innerHTML = db.length ? db.map((b) => `<div class="bk ${b === touched ? "flash" : ""}"><b>#${b.id} ${esc(b.title)}</b><small>${esc(b.author)} · rating ${b.rating} · ${b.published_date}</small></div>`).join("") : `<span class="empty">Empty list.</span>`;
    const f = list.querySelector(".flash");
    if (f) list.scrollTop = f.offsetTop - list.offsetTop - 6;
  };
  mSel?.addEventListener("change", showBody);
  el.addEventListener("click", (e) => {
    const p = e.target.closest("[data-pre]");
    if (p) {
      const [m, u, b] = PRE[Number(p.dataset.pre)];
      if (mSel) mSel.value = m;
      uIn.value = u; if (bTa) bTa.value = b; showBody();
      el.querySelectorAll("[data-pre]").forEach((x) => x.classList.toggle("pri", x === p));
    }
    if (e.target.closest("[data-reload]")) {
      db = V2_START();
      term.out("WARNING:  WatchFiles detected changes in 'books2.py'. Reloading...", "dim");
      paintDb();
    }
    if (e.target.closest("[data-send]")) {
      const res = handle2(db, method(), uIn.value, bTa ? bTa.value : "");
      term.out(logLine(method(), res.sent, res.code), res.code >= 400 ? "bad" : "ok");
      const notes = {
        200: "", 201: "201 Created: the book was added. The function returns nothing, so the body is null.",
        204: "204 No Content: it worked, and by definition there's no body at all.",
        404: res.raised ? "Your own code ran, didn't find the book, and raised HTTPException(404)." : "No route has this path.",
        405: "The path exists, but not for this method.",
        422: res.fn ? `FastAPI's checks failed, so ${res.fn}() never ran.` : "",
      };
      const bodyHtml = res.code === 204 ? `<pre class="json">(empty: no body)</pre>` : `<pre class="json">${esc(J(res.body))}</pre>`;
      $(el, "[data-res]").innerHTML = `<p style="margin:0 0 6px">${statusBadge(res.code)}${res.fn ? ` ${res.stopped ? "stopped before" : "ran"} <code>${esc(res.fn)}()</code>` : ""}</p>${bodyHtml}${notes[res.code] ? `<p class="empty" style="margin:8px 0 0">${esc(notes[res.code])}</p>` : ""}`;
      paintDb(res.touched);
    }
  });
  term.out("INFO:     Uvicorn running on http://127.0.0.1:8000 (Press CTRL+C to quit)", "ok");
  if (bTa) bTa.value = PRE[0][2];
  showBody(); paintDb();
}
}
