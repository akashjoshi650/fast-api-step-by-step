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

/* ==================== Project 3 demos ==================== */
STATUS[401] = "Unauthorized"; STATUS[403] = "Forbidden";

/* ---------- real SQLite in the browser (sql.js, cached for offline) ---------- */
let sqlReady;
function loadSql() {
  if (!sqlReady) {
    sqlReady = new Promise((resolve, reject) => {
      const go = () => window.initSqlJs().then(resolve, reject);
      if (window.initSqlJs) return go();
      const s = document.createElement("script");
      s.src = "vendor/sql-wasm-inline.js";
      s.onload = go;
      s.onerror = () => reject(new Error("Couldn't load the SQL engine"));
      document.head.appendChild(s);
    });
    sqlReady.catch(() => { sqlReady = null; });
  }
  return sqlReady;
}
const SEED_SQL = `
CREATE TABLE users (id INTEGER PRIMARY KEY, email VARCHAR UNIQUE, username VARCHAR UNIQUE, first_name VARCHAR, last_name VARCHAR, hashed_password VARCHAR, is_active BOOLEAN, role VARCHAR);
CREATE TABLE todos (id INTEGER PRIMARY KEY, title VARCHAR, description VARCHAR, priority INTEGER, complete BOOLEAN, owner_id INTEGER REFERENCES users(id));
INSERT INTO users VALUES (1,'akash@mail.com','akash','Akash','Joshi','$2b$12$Kx8ZJ3fQf1x0p3Q2tHk6XO8gq6c0Zb4m9eYz2wG0r1L3n5p7s9u1W',1,'admin');
INSERT INTO users VALUES (2,'riya@mail.com','riya','Riya','Sharma','$2b$12$Qm2Lp7vY9cX1aB3dE5fG7uH9jK1lM3nO5pQ7rS9tU1vW3xY5zA7bC',1,'user');
INSERT INTO todos (title, description, priority, complete, owner_id) VALUES
 ('Go to the store','Pick up eggs',5,0,1),
 ('Cut the lawn','Grass is getting long',3,0,1),
 ('Feed the dog','He is getting hungry',5,1,1),
 ('Finish FastAPI','Project 3 notes',4,0,2),
 ('Call mom','Sunday evening',2,0,2);`;
async function freshDb() { const SQL = await loadSql(); const db = new SQL.Database(); db.run(SEED_SQL); return db; }
const resultTable = (res) => {
  if (!res || !res.columns) return "";
  if (!res.values.length) return `<p class="empty">0 rows</p>`;
  return `<div class="sqltable"><table><thead><tr>${res.columns.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${res.values.map((r) => `<tr>${r.map((v) => `<td>${v === null ? '<i class="empty">NULL</i>' : esc(String(v).length > 28 ? String(v).slice(0, 26) + "…" : v)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
};
function runSqlHtml(db, sql) {
  const parts = [];
  try {
    const before = db.getRowsModified ? 0 : 0;
    const res = db.exec(sql);
    const changed = db.getRowsModified();
    if (res.length) res.forEach((r) => parts.push(resultTable(r) + `<p class="empty">${r.values.length} row${r.values.length === 1 ? "" : "s"}</p>`));
    else parts.push(`<p class="okline">Done. ${changed} row${changed === 1 ? "" : "s"} changed.</p>`);
    void before;
  } catch (e) { parts.push(`<p class="badline">${esc(e.message)}</p>`); }
  return parts.join("");
}
const tableSnapshot = (db, name, where = "") => { try { return resultTable(db.exec(`SELECT * FROM ${name} ${where}`)[0] || { columns: [], values: [] }); } catch (e) { return `<p class="badline">${esc(e.message)}</p>`; } };

Object.assign(window.Demos, {
  /* ---------- SQL playground ---------- */
  async sqlplay(el) {
    const PRE = [
      ["All todos", "SELECT * FROM todos;"],
      ["Akash's todos", "SELECT * FROM todos WHERE owner_id = 1;"],
      ["Not done, by priority", "SELECT title, priority FROM todos\nWHERE complete = 0\nORDER BY priority DESC;"],
      ["Insert", "INSERT INTO todos (title, description, priority, complete, owner_id)\nVALUES ('Learn SQL', 'Four commands', 5, 0, 1);\nSELECT * FROM todos;"],
      ["Update", "UPDATE todos SET complete = 1 WHERE id = 2;\nSELECT * FROM todos WHERE id = 2;"],
      ["Delete one", "DELETE FROM todos WHERE id = 5;\nSELECT * FROM todos;"],
      ["Join users", "SELECT todos.title, users.username\nFROM todos JOIN users ON todos.owner_id = users.id;"],
      ["Duplicate username", "INSERT INTO users (email, username, role)\nVALUES ('x@mail.com', 'akash', 'user');"],
      ["DELETE with no WHERE", "DELETE FROM todos;\nSELECT * FROM todos;"],
    ];
    frame(el, "a real SQLite database", "This is <code>todosapp.db</code> with two users and five todos. Pick a query or write your own, then <b>Run</b>. Nothing leaves your browser; <b>Reset</b> brings the data back.",
      `<div class="row">${PRE.map((p, i) => `<button class="dbtn chipbtn" data-pre="${i}">${esc(p[0])}</button>`).join("")}</div>
      <textarea class="bodyta sqlta" data-sql spellcheck="false" aria-label="SQL"></textarea>
      <div class="row" style="margin-top:8px"><button class="dbtn pri" data-run>Run ▶</button><button class="dbtn" data-reset>Reset database</button><button class="dbtn" data-schema>.schema</button></div>
      <div class="pane" style="margin-top:10px"><h4>Result</h4><div data-out><span class="empty">Loading the SQL engine…</span></div></div>`);
    let db;
    const ta = $(el, "[data-sql]"); ta.value = PRE[0][1];
    try { db = await freshDb(); $(el, "[data-out]").innerHTML = `<span class="empty">Ready. Press Run.</span>`; }
    catch (e) { $(el, "[data-out]").innerHTML = `<p class="badline">${esc(e.message)}</p>`; return; }
    const run = () => { $(el, "[data-out]").innerHTML = runSqlHtml(db, ta.value); };
    el.addEventListener("click", async (e) => {
      const p = e.target.closest("[data-pre]");
      if (p) { ta.value = PRE[Number(p.dataset.pre)][1]; el.querySelectorAll("[data-pre]").forEach((x) => x.classList.toggle("pri", x === p)); run(); }
      if (e.target.closest("[data-run]")) run();
      if (e.target.closest("[data-reset]")) { db.close(); db = await freshDb(); $(el, "[data-out]").innerHTML = `<p class="okline">Database reset: 2 users, 5 todos.</p>`; }
      if (e.target.closest("[data-schema]")) { const r = db.exec("SELECT sql FROM sqlite_master WHERE type='table'"); $(el, "[data-out]").innerHTML = `<pre class="json">${esc(r[0].values.map((v) => v[0]).join(";\n\n"))};</pre>`; }
    });
    ta.addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); run(); } });
  },

  /* ---------- ORM call → SQL ---------- */
  async ormsql(el) {
    const OPS = [
      { t: "All todos", py: "db.query(Todos).all()", sql: "SELECT * FROM todos;", ret: "a list of Todos objects" },
      { t: "One by id", py: "db.query(Todos).filter(Todos.id == 2).first()", sql: "SELECT * FROM todos WHERE id = 2 LIMIT 1;", ret: "one Todos object, or None" },
      { t: "Id 99", py: "db.query(Todos).filter(Todos.id == 99).first()", sql: "SELECT * FROM todos WHERE id = 99 LIMIT 1;", ret: "None → your code raises 404" },
      { t: "Mine only", py: "db.query(Todos).filter(Todos.id == 4)\\\n  .filter(Todos.owner_id == 1).first()", sql: "SELECT * FROM todos WHERE id = 4 AND owner_id = 1 LIMIT 1;", ret: "None: todo 4 belongs to user 2" },
      { t: "Filter by owner", py: "db.query(Todos).filter(Todos.owner_id == 2).all()", sql: "SELECT * FROM todos WHERE owner_id = 2;", ret: "a list (maybe empty)" },
      { t: "db.add(...)", py: "todo_model = Todos(title='Learn ORM', description='Python, not SQL',\n                   priority=4, complete=False, owner_id=1)\ndb.add(todo_model)", pend: "INSERT INTO todos (title, description, priority, complete, owner_id) VALUES ('Learn ORM', 'Python, not SQL', 4, 0, 1);", ret: "nothing yet: waiting for commit" },
      { t: "Update", py: "todo_model = db.query(Todos).filter(Todos.id == 1).first()\ntodo_model.complete = True\ndb.add(todo_model)", pend: "UPDATE todos SET complete = 1 WHERE id = 1;", ret: "nothing yet: waiting for commit" },
      { t: "Delete", py: "db.query(Todos).filter(Todos.id == 3).delete()", pend: "DELETE FROM todos WHERE id = 3;", ret: "nothing yet: waiting for commit" },
      { t: "db.commit()", py: "db.commit()", commit: true },
      { t: "db.close()", py: "db.close()   # get_db's finally", close: true },
    ];
    frame(el, "ORM calls and the SQL they become", "Click a SQLAlchemy call. See the SQL it sends and what comes back. Changes wait in the session until <code>db.commit()</code>.",
      `<div class="row">${OPS.map((o, i) => `<button class="dbtn chipbtn" data-o="${i}">${esc(o.t)}</button>`).join("")}<button class="dbtn" data-reset>Reset</button></div>
      <div class="panes">
        <div class="pane"><h4>Python (SQLAlchemy)</h4><pre class="json" data-py>…</pre><h4 style="margin-top:10px">SQL sent</h4><pre class="json" data-sqlout>…</pre><p class="empty" data-ret></p></div>
        <div class="pane"><h4>Session: waiting to commit <span class="pendn" data-pn>0</span></h4><div data-pend class="pendlist"><span class="empty">Nothing pending.</span></div><h4 style="margin-top:10px">todos table (in the database)</h4><div data-tbl></div></div>
      </div>
      <div class="pane" style="margin-top:10px"><h4>Returned to your code</h4><div data-res><span class="empty">Loading…</span></div></div>`);
    let db, pending = [];
    const paint = () => {
      $(el, "[data-tbl]").innerHTML = tableSnapshot(db, "todos");
      $(el, "[data-pn]").textContent = pending.length;
      $(el, "[data-pend]").innerHTML = pending.length ? pending.map((s) => `<code class="pendsql">${esc(s)}</code>`).join("") : `<span class="empty">Nothing pending.</span>`;
    };
    try { db = await freshDb(); } catch (e) { $(el, "[data-res]").innerHTML = `<p class="badline">${esc(e.message)}</p>`; return; }
    paint(); $(el, "[data-res]").innerHTML = `<span class="empty">Click a call above.</span>`;
    el.addEventListener("click", async (e) => {
      if (e.target.closest("[data-reset]")) { db.close(); db = await freshDb(); pending = []; paint(); $(el, "[data-res]").innerHTML = `<span class="empty">Fresh database.</span>`; return; }
      const b = e.target.closest("[data-o]"); if (!b) return;
      el.querySelectorAll("[data-o]").forEach((x) => x.classList.toggle("pri", x === b));
      const o = OPS[Number(b.dataset.o)];
      $(el, "[data-py]").textContent = o.py;
      if (o.sql) {
        $(el, "[data-sqlout]").textContent = o.sql;
        const r = db.exec(o.sql)[0];
        $(el, "[data-res]").innerHTML = (r && r.values.length ? resultTable(r) : `<pre class="json">${o.sql.includes("LIMIT 1") ? "None" : "[]"}</pre>`);
      } else if (o.pend) {
        pending.push(o.pend);
        $(el, "[data-sqlout]").textContent = "(nothing yet: queued in the session)";
        $(el, "[data-res]").innerHTML = `<p class="empty">The change is queued. The table on the right hasn't changed. Press <b>db.commit()</b>.</p>`;
      } else if (o.commit) {
        $(el, "[data-sqlout]").textContent = pending.length ? "BEGIN;\n" + pending.join("\n") + "\nCOMMIT;" : "(nothing to commit)";
        pending.forEach((s) => db.run(s)); const n = pending.length; pending = [];
        $(el, "[data-res]").innerHTML = `<p class="okline">${n ? `Committed ${n} change${n === 1 ? "" : "s"}: now they're really in the database.` : "Nothing was pending."}</p>`;
      } else if (o.close) {
        $(el, "[data-sqlout]").textContent = pending.length ? "ROLLBACK;" : "(connection returned)";
        const n = pending.length; pending = [];
        $(el, "[data-res]").innerHTML = n ? `<p class="badline">Session closed with ${n} uncommitted change${n === 1 ? "" : "s"}: thrown away. That's the "forgot db.commit()" bug.</p>` : `<p class="okline">Session closed cleanly.</p>`;
      }
      $(el, "[data-ret]").textContent = o.ret ? "Returns: " + o.ret : "";
      paint();
    });
  },

  /* ---------- get_db: yield and finally ---------- */
  getdb(el) {
    const CODE = [
      "def get_db():",
      "    db = SessionLocal()",
      "    try:",
      "        yield db",
      "    finally:",
      "        db.close()",
      "",
      "@app.get(\"/todo/{todo_id}\")",
      "async def read_todo(db: db_dependency, todo_id: int):",
      "    todo = db.query(Todos).filter(Todos.id == todo_id).first()",
      "    if todo is None:",
      "        raise HTTPException(404, 'Todo not found.')",
      "    return todo",
    ];
    const RUNS = {
      ok: [[null, "Request arrives: GET /todo/1. FastAPI sees db: db_dependency and calls get_db() first."], [1, "A new session is opened.", 1], [3, "yield hands db to the endpoint. get_db pauses right here."], [9, "The endpoint queries with the session."], [12, "Todo found: return it. FastAPI builds the 200 response."], [5, "Now FastAPI resumes get_db: the finally block closes the session.", -1], [null, "Done. Open sessions are back to 0."]],
      err: [[null, "Request arrives: GET /todo/99."], [1, "A new session is opened.", 1], [3, "yield hands db to the endpoint."], [9, "Query: nothing with id 99."], [11, "raise HTTPException(404). The endpoint stops."], [5, "finally still runs: the session is closed even though the endpoint raised.", -1], [null, "Client gets 404, and no session was left open."]],
    };
    frame(el, "one session per request", "Step through a request. Watch where <code>get_db</code> pauses, and that <code>finally</code> always closes the session.",
      `<div class="row"><button class="dbtn pri" data-r="ok">GET /todo/1 (found)</button><button class="dbtn" data-r="err">GET /todo/99 (404)</button><button class="dbtn" data-next>Next step ▶</button></div>
      <div class="panes"><div class="pane"><pre class="codeview" data-code></pre></div>
      <div class="pane"><h4>Open sessions: <span class="pendn" data-open>0</span></h4><p data-msg class="stepmsg">Pick a request, then press Next step.</p><ol class="steplog" data-log></ol></div></div>`);
    let run = "ok", i = -1, open = 0;
    const paint = (line) => {
      $(el, "[data-code]").innerHTML = CODE.map((l, k) => `<span class="cl ${k === line ? "on" : ""}">${esc(l) || " "}</span>`).join("");
      $(el, "[data-open]").textContent = open;
    };
    el.addEventListener("click", (e) => {
      const r = e.target.closest("[data-r]");
      if (r) { run = r.dataset.r; i = -1; open = 0; el.querySelectorAll("[data-r]").forEach((x) => x.classList.toggle("pri", x === r)); $(el, "[data-log]").innerHTML = ""; $(el, "[data-msg]").textContent = "Press Next step."; paint(-1); }
      if (e.target.closest("[data-next]")) {
        const steps = RUNS[run];
        if (i >= steps.length - 1) { i = -1; open = 0; $(el, "[data-log]").innerHTML = ""; }
        i++;
        const [line, msg, d] = steps[i];
        if (d) open += d;
        $(el, "[data-msg]").textContent = msg;
        $(el, "[data-log]").insertAdjacentHTML("beforeend", `<li>${esc(msg)}</li>`);
        paint(line);
      }
    });
    paint(-1);
  },

  /* ---------- routers: prefix + path ---------- */
  routermap(el) {
    const R = {
      auth: { prefix: "/auth", tags: "auth", eps: [["POST", "/", "create_user"], ["POST", "/token", "login_for_access_token"]] },
      todos: { prefix: "", tags: "default", eps: [["GET", "/", "read_all"], ["GET", "/todo/{todo_id}", "read_todo"], ["POST", "/todo", "create_todo"], ["PUT", "/todo/{todo_id}", "update_todo"], ["DELETE", "/todo/{todo_id}", "delete_todo"]] },
      admin: { prefix: "/admin", tags: "admin", eps: [["GET", "/todo", "read_all"], ["DELETE", "/todo/{todo_id}", "delete_todo"]] },
      users: { prefix: "/user", tags: "user", eps: [["GET", "/", "get_user"], ["PUT", "/password", "change_password"]] },
    };
    const inc = { auth: true, todos: true, admin: true, users: true };
    frame(el, "include_router and prefixes", "Untick a router to remove its <code>app.include_router(...)</code> line. Then type a path to see who answers it.",
      `<div class="panes">
        <div class="pane"><h4>main.py</h4><pre class="codeview" data-main></pre><div class="row" style="margin-top:8px">${Object.keys(R).map((k) => `<label class="tick"><input type="checkbox" data-inc="${k}" checked> ${k}</label>`).join("")}</div></div>
        <div class="pane"><h4>What /docs shows</h4><div data-docs></div></div>
      </div>
      <div class="reqbar" style="margin-top:12px"><select data-m aria-label="Method">${["GET", "POST", "PUT", "DELETE"].map((m) => `<option>${m}</option>`).join("")}</select><input data-u value="/admin/todo" aria-label="Path"><button class="dbtn pri" data-go>Who answers?</button></div>
      <div data-who class="pane"><span class="empty">Type a path and press the button.</span></div>`);
    const paint = () => {
      $(el, "[data-main]").innerHTML = esc("app = FastAPI()\n\n") + Object.keys(R).map((k) => `<span class="${inc[k] ? "" : "struck"}">${esc(`app.include_router(${k}.router)`)}</span>`).join("\n");
      $(el, "[data-docs]").innerHTML = Object.entries(R).filter(([k]) => inc[k]).map(([k, r]) => `<div class="docgrp"><b>${esc(r.tags)}</b>${r.eps.map(([m, p, f]) => `<div class="docep"><b class="mth m-${m}">${m}</b> <code><span class="pfx">${esc(r.prefix)}</span>${esc(p === "/" && r.prefix ? "/" : p)}</code> <small>${esc(f)}</small></div>`).join("")}</div>`).join("") || `<p class="empty">No routers included: the app has no endpoints.</p>`;
    };
    const who = () => {
      const m = $(el, "[data-m]").value, url = $(el, "[data-u]").value.split("?")[0];
      const segs = url.split("/");
      for (const [k, r] of Object.entries(R)) {
        for (const [em, p, f] of r.eps) {
          const full = (r.prefix + p);
          if (em !== m) continue;
          const args = matchPath(full, segs);
          if (args) {
            $(el, "[data-who]").innerHTML = inc[k]
              ? `<p style="margin:0">${statusBadge(200)} <code>routers/${k}.py</code> → <code>${esc(f)}()</code>. Full path = prefix <code>${esc(r.prefix || '""')}</code> + <code>${esc(p)}</code> = <code>${esc(full)}</code>${Object.keys(args).length ? ` with ${esc(Object.entries(args).map(([a, v]) => `${a}=${v}`).join(", "))}` : ""}</p>`
              : `<p style="margin:0">${statusBadge(404)} <code>${esc(f)}()</code> is written in <code>routers/${k}.py</code>, but that router isn't included, so the app doesn't know this path.</p>`;
            return;
          }
        }
      }
      $(el, "[data-who]").innerHTML = `<p style="margin:0">${statusBadge(404)} No router has <code>${esc(m)} ${esc(url)}</code>.</p>`;
    };
    el.addEventListener("change", (e) => { const c = e.target.closest("[data-inc]"); if (c) { inc[c.dataset.inc] = c.checked; paint(); who(); } });
    el.addEventListener("click", (e) => { if (e.target.closest("[data-go]")) who(); });
    $(el, "[data-u]").addEventListener("keydown", (e) => { if (e.key === "Enter") who(); });
    paint();
  },

  /* ---------- real bcrypt ---------- */
  bcrypt(el) {
    frame(el, "bcrypt: salted, slow, one-way", "This is real bcrypt (the bcrypt.js library). Hash the same password twice: the hashes differ because each gets a new salt. Then try logging in.",
      `<div class="reqbar"><input data-pw value="secret123" aria-label="Password"><select data-cost aria-label="Cost"><option value="4">cost 4</option><option value="8">cost 8</option><option value="10" selected>cost 10</option><option value="12">cost 12 (passlib default)</option></select><button class="dbtn pri" data-hash>bcrypt_context.hash()</button></div>
      <div class="pane"><h4>Stored hashes</h4><div data-list><span class="empty">Nothing hashed yet.</span></div></div>
      <div class="reqbar" style="margin-top:12px"><input data-try value="secret123" aria-label="Login attempt"><button class="dbtn" data-verify>bcrypt_context.verify(attempt, newest hash)</button></div>
      <div data-vout></div>`);
    const list = [];
    const lib = () => (window.dcodeIO && window.dcodeIO.bcrypt);
    const load = () => new Promise((res, rej) => { if (lib()) return res(lib()); const s = document.createElement("script"); s.src = "vendor/bcrypt.min.js"; s.onload = () => res(lib()); s.onerror = () => rej(new Error("Couldn't load bcrypt")); document.head.appendChild(s); });
    const paint = () => {
      $(el, "[data-list]").innerHTML = list.length ? list.map((h) => `<div class="hashrow"><code><span class="hv">${esc(h.h.slice(0, 4))}</span><span class="hc">${esc(h.h.slice(4, 7))}</span><span class="hs">${esc(h.h.slice(7, 29))}</span><span class="hh">${esc(h.h.slice(29))}</span></code><small>password "${esc(h.pw)}" · ${h.ms} ms</small></div>`).join("") + `<div class="legendmini" style="margin-top:6px"><span><i style="background:var(--muted)"></i>version</span><span><i style="background:var(--amber)"></i>cost</span><span><i style="background:var(--blue)"></i>salt</span><span><i style="background:var(--green)"></i>hash</span></div>` : `<span class="empty">Nothing hashed yet.</span>`;
      if (list.length) $(el, "[data-list]").insertAdjacentHTML("beforeend", `<p class="empty" style="margin:6px 0 0">bcrypt.js writes <code>$2a$</code>; passlib writes <code>$2b$</code>. Same algorithm, a newer version label.</p>`);
    };
    el.addEventListener("click", async (e) => {
      if (e.target.closest("[data-hash]")) {
        const b = await load().catch((x) => { $(el, "[data-list]").innerHTML = `<p class="badline">${esc(x.message)}</p>`; });
        if (!b) return;
        const pw = $(el, "[data-pw]").value, cost = Number($(el, "[data-cost]").value);
        $(el, "[data-list]").insertAdjacentHTML("afterbegin", `<p class="empty" data-wait>Hashing with 2^${cost} = ${(2 ** cost).toLocaleString()} rounds…</p>`);
        await new Promise((r) => setTimeout(r, 30));
        const t = performance.now(); const h = b.hashSync(pw, cost); const ms = Math.round(performance.now() - t);
        list.unshift({ pw, h, ms }); if (list.length > 5) list.pop(); paint();
      }
      if (e.target.closest("[data-verify]")) {
        if (!list.length) { $(el, "[data-vout]").innerHTML = `<p class="empty">Hash a password first.</p>`; return; }
        const b = await load(); const ok = b.compareSync($(el, "[data-try]").value, list[0].h);
        $(el, "[data-vout]").innerHTML = ok ? `<p class="okline">True: the attempt matches. verify() read the cost and salt from the stored hash, hashed the attempt the same way, and got the same result.</p>` : `<p class="badline">False: wrong password. authenticate_user returns False → login gets 401.</p>`;
      }
    });
  },

  /* ---------- real JWT (HS256 with WebCrypto) ---------- */
  jwt(el) {
    frame(el, "make, read and attack a JWT", "Create a real HS256 token, see its three parts, then try to cheat. Verification uses the same maths as python-jose.",
      `<div class="jwtform">
        <label>sub<input data-f="sub" value="akash"></label><label>id<input data-f="id" value="1"></label>
        <label>role<input data-f="role" value="user"></label><label>expires in (min)<input data-f="min" value="20"></label>
        <label class="wide">SECRET_KEY<input data-f="key" value="197b2c37c391bed93fe80344fe73b806947a65e36206e05a1a23c2fa12702fe3"></label>
      </div>
      <div class="row" style="margin-top:8px"><button class="dbtn pri" data-make>create_access_token()</button><button class="dbtn" data-tamper>Edit payload: role → admin</button><button class="dbtn" data-wrongkey>Sign with a guessed key</button><button class="dbtn" data-time>Jump 21 minutes ahead</button><button class="dbtn" data-verify>get_current_user()</button><button class="dbtn" data-example>Load the example token from section 5</button></div>
      <div class="pane" style="margin-top:10px"><h4>Token</h4><div class="jwttok" data-tok><span class="empty">Press create_access_token().</span></div></div>
      <div class="panes" style="margin-top:10px"><div class="pane"><h4>Header (anyone can read)</h4><pre class="json" data-h>…</pre></div><div class="pane"><h4>Payload (anyone can read)</h4><pre class="json" data-p>…</pre></div></div>
      <div data-out style="margin-top:10px"></div>`);
    const enc = new TextEncoder();
    const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const b64uStr = (s) => b64u(enc.encode(s));
    const unb64u = (s) => { s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; return decodeURIComponent(escape(atob(s))); };
    const sign = async (data, key) => { const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); return b64u(await crypto.subtle.sign("HMAC", k, enc.encode(data))); };
    let token = "", clockSkew = 0, note = "";
    const f = (n) => $(el, `[data-f="${n}"]`).value;
    const paint = () => {
      if (!token) return;
      const [h, p, s] = token.split(".");
      $(el, "[data-tok]").innerHTML = `<code class="tok"><span class="th">${esc(h)}</span><b class="tdot">.</b><span class="tp">${esc(p)}</span><b class="tdot">.</b><span class="ts">${esc(s)}</span></code>${note ? `<p class="empty" style="margin:6px 0 0">${esc(note)}</p>` : ""}`;
      try { $(el, "[data-h]").textContent = J(JSON.parse(unb64u(h))); const pl = JSON.parse(unb64u(p)); $(el, "[data-p]").textContent = J(pl) + (pl.exp ? `\n\n// exp = ${new Date(pl.exp * 1000).toLocaleTimeString()}` : ""); } catch { $(el, "[data-p]").textContent = "(can't decode)"; }
    };
    const make = async (key) => {
      const now = Math.floor(Date.now() / 1000) + clockSkew;
      const payload = { sub: f("sub"), id: Number(f("id")) || f("id"), role: f("role"), exp: now + Math.round(Number(f("min")) * 60) };
      const h = b64uStr(JSON.stringify({ alg: "HS256", typ: "JWT" })), p = b64uStr(JSON.stringify(payload));
      return `${h}.${p}.${await sign(`${h}.${p}`, key)}`;
    };
    const verify = async () => {
      if (!token) return;
      const [h, p, s] = token.split(".");
      const good = (await sign(`${h}.${p}`, f("key"))) === s;
      let out;
      if (!good) out = `${statusBadge(401)} <b>JWTError: Signature verification failed.</b> → <code>{"detail": "Could not validate user."}</code>`;
      else {
        const pl = JSON.parse(unb64u(p)); const now = Math.floor(Date.now() / 1000) + clockSkew;
        if (pl.exp && now >= pl.exp) out = `${statusBadge(401)} <b>JWTError: Signature has expired.</b> The token was genuine, but its <code>exp</code> has passed.`;
        else out = `<span class="sbadge s2">valid</span> get_current_user returns <code>${esc(JSON.stringify({ username: pl.sub, id: pl.id, user_role: pl.role }))}</code>`;
      }
      $(el, "[data-out]").innerHTML = `<p style="margin:0">${out}</p>`;
    };
    el.addEventListener("click", async (e) => {
      if (!crypto.subtle) { $(el, "[data-out]").innerHTML = `<p class="badline">This demo needs https or localhost (WebCrypto).</p>`; return; }
      if (e.target.closest("[data-make]")) { clockSkew = 0; token = await make(f("key")); note = ""; paint(); await verify(); }
      if (e.target.closest("[data-example]")) { clockSkew = 0; $(el, '[data-f="key"]').value = "197b2c37c391bed93fe80344fe73b806947a65e36206e05a1a23c2fa12702fe3"; token = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJha2FzaCIsImlkIjoxLCJyb2xlIjoiYWRtaW4iLCJleHAiOjE3OTg3NjE2MDB9.REbLQiYmfy6aqJaZxq7fPgBTS71s5LsAQtKrt44jHq0"; note = "The hand-built token from section 5 (expires 1 Jan 2027)."; paint(); await verify(); return; }
      if (!token) { if (e.target.closest("button")) $(el, "[data-out]").innerHTML = `<p class="empty">Create a token first.</p>`; return; }
      if (e.target.closest("[data-tamper]")) {
        const [h, p, s] = token.split("."); const pl = JSON.parse(unb64u(p)); pl.role = "admin";
        token = `${h}.${b64uStr(JSON.stringify(pl))}.${s}`; note = "Payload edited to role: admin, but the signature is still the old one (we don't know SECRET_KEY)."; paint();
        $(el, "[data-out]").innerHTML = `<p class="empty">Now press get_current_user().</p>`;
      }
      if (e.target.closest("[data-wrongkey]")) {
        const [h, p] = token.split("."); const pl = JSON.parse(unb64u(p)); pl.role = "admin";
        const np = b64uStr(JSON.stringify(pl)); token = `${h}.${np}.${await sign(`${h}.${np}`, "password123")}`; note = 'Re-signed with the guessed key "password123". The signature is self-consistent, but made with the wrong key.'; paint();
        $(el, "[data-out]").innerHTML = `<p class="empty">Now press get_current_user().</p>`;
      }
      if (e.target.closest("[data-time]")) { clockSkew += 21 * 60; note = `The server clock is now ${Math.round(clockSkew / 60)} minutes ahead.`; paint(); await verify(); }
      if (e.target.closest("[data-verify]")) await verify();
    });
  },

  /* ---------- the whole Todo app with login ---------- */
  todoapp(el) {
    const HASH = "$2b$12$Kx8ZJ3fQf1x0p3Q2tHk6XO8gq6c0Zb4m9eYz2wG0r1L3n5p7s9u1W";
    let S;
    const reset = () => {
      S = {
        users: [
          { id: 1, email: "akash@mail.com", username: "akash", first_name: "Akash", last_name: "Joshi", hashed_password: HASH, is_active: true, role: "admin", pw: "secret123" },
          { id: 2, email: "riya@mail.com", username: "riya", first_name: "Riya", last_name: "Sharma", hashed_password: HASH.replace("Kx8", "Qm2"), is_active: true, role: "user", pw: "secret123" },
        ],
        todos: [
          { id: 1, title: "Go to the store", description: "Pick up eggs", priority: 5, complete: false, owner_id: 1 },
          { id: 2, title: "Cut the lawn", description: "Grass is getting long", priority: 3, complete: false, owner_id: 1 },
          { id: 3, title: "Finish FastAPI", description: "Project 3 notes", priority: 4, complete: false, owner_id: 2 },
        ],
        nextTodo: 4, nextUser: 3, token: null, who: null,
      };
    };
    reset();
    const TODO_BODY = '{\n  "title": "Learn JWT",\n  "description": "Tokens and signatures",\n  "priority": 4,\n  "complete": false\n}';
    const PRE = [
      ["GET", "/", "", "My todos"],
      ["GET", "/todo/1", "", "Todo 1"],
      ["GET", "/todo/3", "", "Todo 3"],
      ["POST", "/todo", TODO_BODY, "Create todo"],
      ["PUT", "/todo/1", TODO_BODY.replace("false", "true"), "Update todo 1"],
      ["DELETE", "/todo/2", "", "Delete todo 2"],
      ["GET", "/admin/todo", "", "Admin: all todos"],
      ["DELETE", "/admin/todo/3", "", "Admin: delete 3"],
      ["GET", "/user/", "", "My profile"],
      ["PUT", "/user/password", '{\n  "password": "secret123",\n  "new_password": "newpass99"\n}', "Change password"],
      ["POST", "/auth/", '{\n  "username": "dev",\n  "email": "dev@mail.com",\n  "first_name": "Dev",\n  "last_name": "Patel",\n  "password": "secret123",\n  "role": "user"\n}', "Sign up"],
    ];
    frame(el, "the finished Todo app", "Log in first (akash = admin, riya = user, password <code>secret123</code>), then send requests. Untick <b>send token</b> to see what happens without one.",
      `<div class="loginbar"><b>POST /auth/token</b> <input data-lu value="akash" aria-label="username"> <input data-lp value="secret123" aria-label="password"> <button class="dbtn pri" data-login>Log in</button> <button class="dbtn" data-as="riya">as riya</button> <span data-whoami class="whoami">not logged in</span></div>
      <div class="row" style="margin-top:10px">${PRE.map((p, i) => `<button class="dbtn chipbtn" data-pre="${i}"><b class="mth m-${p[0]}">${p[0]}</b> ${esc(p[3])}</button>`).join("")}</div>
      <div class="reqbar"><select data-m aria-label="Method">${["GET", "POST", "PUT", "DELETE"].map((m) => `<option>${m}</option>`).join("")}</select><input data-u value="/" aria-label="Path"><label class="tick"><input type="checkbox" data-sendtok checked> send token</label><button class="dbtn pri" data-send>Send</button><button class="dbtn" data-reset>Reset</button></div>
      <div data-bodywrap hidden><textarea class="bodyta" data-b spellcheck="false" aria-label="Request body"></textarea></div>
      <div class="panes" style="margin-top:10px">
        <div class="pane"><h4>Response</h4><div data-res><span class="empty">Nothing sent yet.</span></div></div>
        <div class="pane"><h4>todos table</h4><div data-tbl></div><h4 style="margin-top:10px">users table</h4><div data-utbl></div></div>
      </div>
      <div class="term" data-term style="height:110px;margin-top:10px"></div>`);
    const term = makeTerm($(el, "[data-term]"));
    const mSel = $(el, "[data-m]"), uIn = $(el, "[data-u]"), bTa = $(el, "[data-b]");
    const showBody = () => { $(el, "[data-bodywrap]").hidden = !["POST", "PUT"].includes(mSel.value); };
    const fakeTok = (u) => { const b = (o) => btoa(JSON.stringify(o)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_"); return `${b({ alg: "HS256", typ: "JWT" })}.${b({ sub: u.username, id: u.id, role: u.role, exp: Math.floor(Date.now() / 1000) + 1200 })}.${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 12)}`; };
    const tbl = (rows, cols, hl) => `<div class="sqltable"><table><thead><tr>${cols.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr class="${hl && hl(r) ? "mine" : ""}">${cols.map((c) => `<td>${esc(c === "hashed_password" ? String(r[c]).slice(0, 12) + "…" : String(r[c]))}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${cols.length}" class="empty">empty</td></tr>`}</tbody></table></div>`;
    const paint = () => {
      $(el, "[data-tbl]").innerHTML = tbl(S.todos, ["id", "title", "priority", "complete", "owner_id"], (r) => S.who && r.owner_id === S.who.id);
      $(el, "[data-utbl]").innerHTML = tbl(S.users, ["id", "username", "role", "hashed_password"], (r) => S.who && r.id === S.who.id);
      $(el, "[data-whoami]").innerHTML = S.who ? `logged in as <b>${esc(S.who.username)}</b> (${esc(S.who.role)}) · token <code>${esc(S.token.slice(0, 18))}…</code>` : "not logged in";
    };
    const todoReq = (txt) => {
      const errs = []; let v;
      try { v = JSON.parse(txt || ""); } catch { return { errs: [{ type: "json_invalid", loc: ["body", 0], msg: "JSON decode error" }] }; }
      checkStr(v.title, ["body", "title"], errs, 3, 0, v); checkStr(v.description, ["body", "description"], errs, 3, 100, v);
      const pr = checkInt(v.priority, ["body", "priority"], errs, { gt: 0, lt: 6 }, v);
      if (v.complete === undefined) errs.push({ type: "missing", loc: ["body", "complete"], msg: "Field required", input: v });
      else if (typeof v.complete !== "boolean") errs.push({ type: "bool_type", loc: ["body", "complete"], msg: "Input should be a valid boolean", input: v.complete });
      return { errs, v: errs.length ? null : { title: v.title, description: v.description, priority: pr, complete: v.complete } };
    };
    const E = (code, detail) => ({ code, body: { detail } });
    const login = (u, p) => {
      const user = S.users.find((x) => x.username === u);
      term.out(`INFO:     127.0.0.1:52144 - "POST /auth/token HTTP/1.1" ${user && user.pw === p ? "200 OK" : "401 Unauthorized"}`, user && user.pw === p ? "ok" : "bad");
      if (!user || user.pw !== p) { $(el, "[data-res]").innerHTML = `<p style="margin:0 0 6px">${statusBadge(401)} ran <code>login_for_access_token()</code></p><pre class="json">${esc(J({ detail: "Could not validate user." }))}</pre><p class="empty">authenticate_user returned False (wrong username or password).</p>`; return; }
      S.who = user; S.token = fakeTok(user);
      $(el, "[data-res]").innerHTML = `<p style="margin:0 0 6px">${statusBadge(200)} ran <code>login_for_access_token()</code></p><pre class="json">${esc(J({ access_token: S.token, token_type: "bearer" }))}</pre><p class="empty">The token's payload says sub=${esc(user.username)}, id=${user.id}, role=${esc(user.role)}. It's now sent as <code>Authorization: Bearer …</code>.</p>`;
      paint();
    };
    const route = (m, path, body, user) => {
      const segs = path.split("?")[0].split("/");
      const R = [
        ["POST", "/auth/", "create_user", false, () => {
          let v; try { v = JSON.parse(body); } catch { return E(422, [{ type: "json_invalid", loc: ["body", 0], msg: "JSON decode error" }]); }
          const errs = []; for (const k of ["username", "email", "first_name", "last_name", "password", "role"]) if (typeof v[k] !== "string") errs.push({ type: "missing", loc: ["body", k], msg: "Field required", input: v });
          if (errs.length) return E(422, errs);
          if (S.users.some((x) => x.username === v.username || x.email === v.email)) return { code: 500, body: "Internal Server Error", note: "sqlite3.IntegrityError: UNIQUE constraint failed: users.username. The course code doesn't check for duplicates first, so it crashes." };
          S.users.push({ id: S.nextUser++, email: v.email, username: v.username, first_name: v.first_name, last_name: v.last_name, hashed_password: "$2b$12$" + Math.random().toString(36).slice(2).padEnd(53, "x"), is_active: true, role: v.role, pw: v.password });
          return { code: 201, body: null, note: `User created. The password was hashed; now log in as "${v.username}".` };
        }],
        ["GET", "/", "read_all", true, () => ({ code: 200, body: S.todos.filter((t) => t.owner_id === user.id) })],
        ["GET", "/todo/{todo_id}", "read_todo", true, (a) => { const t = S.todos.find((x) => x.id === a.todo_id && x.owner_id === user.id); return t ? { code: 200, body: t } : E(404, "Todo not found."); }],
        ["POST", "/todo", "create_todo", true, () => { const r = todoReq(body); if (r.errs.length) return E(422, r.errs); S.todos.push({ id: S.nextTodo++, ...r.v, owner_id: user.id }); return { code: 201, body: null, note: `Saved with owner_id = ${user.id} (from the token).` }; }],
        ["PUT", "/todo/{todo_id}", "update_todo", true, (a) => { const r = todoReq(body); if (r.errs.length) return E(422, r.errs); const t = S.todos.find((x) => x.id === a.todo_id && x.owner_id === user.id); if (!t) return E(404, "Todo not found."); Object.assign(t, r.v); return { code: 204 }; }],
        ["DELETE", "/todo/{todo_id}", "delete_todo", true, (a) => { const i = S.todos.findIndex((x) => x.id === a.todo_id && x.owner_id === user.id); if (i < 0) return E(404, "Todo not found."); S.todos.splice(i, 1); return { code: 204 }; }],
        ["GET", "/admin/todo", "admin.read_all", true, () => user.role !== "admin" ? E(401, "Authentication Failed") : { code: 200, body: S.todos, note: "Admin sees everyone's todos: no owner filter." }],
        ["DELETE", "/admin/todo/{todo_id}", "admin.delete_todo", true, (a) => { if (user.role !== "admin") return E(401, "Authentication Failed"); const i = S.todos.findIndex((x) => x.id === a.todo_id); if (i < 0) return E(404, "Todo not found."); S.todos.splice(i, 1); return { code: 204 }; }],
        ["GET", "/user/", "get_user", true, () => { const { pw, ...row } = S.users.find((x) => x.id === user.id); return { code: 200, body: row, note: "Notice hashed_password is in the response: a response model should leave it out." }; }],
        ["PUT", "/user/password", "change_password", true, () => {
          let v; try { v = JSON.parse(body); } catch { return E(422, [{ type: "json_invalid", loc: ["body", 0], msg: "JSON decode error" }]); }
          const errs = []; checkStr(v.password, ["body", "password"], errs, 0, 0, v); checkStr(v.new_password, ["body", "new_password"], errs, 6, 0, v); if (errs.length) return E(422, errs);
          const u = S.users.find((x) => x.id === user.id); if (u.pw !== v.password) return E(401, "Error on password change");
          u.pw = v.new_password; u.hashed_password = "$2b$12$" + Math.random().toString(36).slice(2).padEnd(53, "y"); return { code: 204, note: "Password changed (hash replaced). Log in with the new one next time." };
        }],
      ];
      let pathHit = false;
      for (const [rm, rp, fn, prot, run] of R) {
        const a = matchPath(rp, segs); if (!a) continue; pathHit = true; if (rm !== m) continue;
        const errs = []; const args = {};
        if (a.todo_id !== undefined) { const n = checkInt(a.todo_id, ["path", "todo_id"], errs, { gt: 0 }); if (n !== undefined) args.todo_id = n; }
        if (prot && !user) return { fn, ...E(401, $(el, "[data-sendtok]").checked ? "Not authenticated" : "Not authenticated"), note: "No Authorization header: OAuth2PasswordBearer rejected the request before your code ran." };
        if (errs.length) return { fn, ...E(422, errs) };
        return { fn, ...run(args) };
      }
      return pathHit ? E(405, "Method Not Allowed") : E(404, "Not Found");
    };
    el.addEventListener("click", (e) => {
      if (e.target.closest("[data-login]")) login($(el, "[data-lu]").value, $(el, "[data-lp]").value);
      const as = e.target.closest("[data-as]"); if (as) { $(el, "[data-lu]").value = as.dataset.as; $(el, "[data-lp]").value = "secret123"; login(as.dataset.as, "secret123"); }
      const p = e.target.closest("[data-pre]");
      if (p) { const [m, u, b] = PRE[Number(p.dataset.pre)]; mSel.value = m; uIn.value = u; bTa.value = b; showBody(); el.querySelectorAll("[data-pre]").forEach((x) => x.classList.toggle("pri", x === p)); }
      if (e.target.closest("[data-reset]")) { reset(); $(el, "[data-res]").innerHTML = `<span class="empty">Back to the start: logged out, 2 users, 3 todos.</span>`; paint(); }
      if (e.target.closest("[data-send]")) {
        const user = $(el, "[data-sendtok]").checked ? S.who : null;
        const res = route(mSel.value, uIn.value, bTa.value, user);
        term.out(`INFO:     127.0.0.1:52144 - "${mSel.value} ${uIn.value.replace(/ /g, "%20")} HTTP/1.1" ${res.code} ${STATUS[res.code] || ""}`, res.code >= 400 ? "bad" : "ok");
        const bodyHtml = res.code === 204 ? `<pre class="json">(empty: no body)</pre>` : `<pre class="json">${esc(typeof res.body === "string" ? res.body : J(res.body))}</pre>`;
        const extra = res.code === 404 && res.fn && /todo/.test(res.fn) && !/admin/.test(res.fn) && S.todos.some((t) => String(t.id) === uIn.value.split("/").pop()) ? "That todo exists, but it isn't yours: the owner_id filter hides it." : "";
        const adminNote = res.code === 401 && res.fn && /admin/.test(res.fn) ? "You're logged in, but your role isn't admin. (403 Forbidden would be the more correct code.)" : "";
        $(el, "[data-res]").innerHTML = `<p style="margin:0 0 6px">${statusBadge(res.code)}${res.fn ? ` <code>${esc(res.fn)}()</code>` : ""}${user ? ` as <b>${esc(user.username)}</b>` : " with no token"}</p>${bodyHtml}${[res.note, extra, adminNote].filter(Boolean).map((n) => `<p class="empty" style="margin:6px 0 0">${esc(n)}</p>`).join("")}`;
        paint();
      }
    });
    mSel.addEventListener("change", showBody);
    term.out("INFO:     Uvicorn running on http://127.0.0.1:8000 (Press CTRL+C to quit)", "ok");
    showBody(); paint();
  },

  /* ---------- database URL builder ---------- */
  dburl(el) {
    const D = {
      sqlite: { label: "SQLite", pre: "sqlite:///", port: "", pip: "(nothing: built into Python)", ca: true },
      postgres: { label: "PostgreSQL", pre: "postgresql://", port: "5432", pip: "pip install psycopg2-binary", user: "postgres" },
      mysql: { label: "MySQL", pre: "mysql+pymysql://", port: "3306", pip: "pip install pymysql", user: "root" },
    };
    frame(el, "build a database URL", "Pick a database and fill in your details. The URL, the driver and the engine line update as you type.",
      `<div class="row">${Object.entries(D).map(([k, d], i) => `<button class="dbtn ${i === 1 ? "pri" : ""}" data-d="${k}">${d.label}</button>`).join("")}</div>
      <div class="jwtform" data-fields>
        <label>username<input data-f="user" value="postgres"></label><label>password<input data-f="pw" value="test1234!"></label>
        <label>host<input data-f="host" value="localhost"></label><label>port<input data-f="port" value="5432"></label>
        <label class="wide">database name<input data-f="db" value="TodoApplicationDatabase"></label>
      </div>
      <div class="jwtform" data-sqlfields hidden><label class="wide">file<input data-f="file" value="./todosapp.db"></label></div>
      <pre class="json" data-out style="margin-top:10px"></pre><div data-warn></div>`);
    let kind = "postgres";
    const f = (n) => $(el, `[data-f="${n}"]`).value;
    const paint = () => {
      const d = D[kind];
      $(el, "[data-fields]").hidden = kind === "sqlite"; $(el, "[data-sqlfields]").hidden = kind !== "sqlite";
      let url, warn = "";
      if (kind === "sqlite") url = d.pre + f("file");
      else {
        const pw = f("pw"), enc = encodeURIComponent(pw);
        if (enc !== pw && /[@/:#?%]/.test(pw)) warn = `Your password has characters that break URLs, so it was encoded: <code>${esc(pw)}</code> → <code>${esc(enc)}</code>.`;
        url = `${d.pre}${f("user")}:${/[@/:#?%]/.test(pw) ? enc : pw}@${f("host")}${f("port") ? ":" + f("port") : ""}/${f("db")}`;
      }
      $(el, "[data-out]").textContent = `# ${d.pip}\n\nSQLALCHEMY_DATABASE_URL = '${url}'\n\nengine = create_engine(SQLALCHEMY_DATABASE_URL${d.ca ? ", connect_args={'check_same_thread': False}" : ""})`;
      $(el, "[data-warn]").innerHTML = warn ? `<p class="empty" style="margin:8px 0 0">${warn}</p>` : "";
    };
    el.addEventListener("click", (e) => {
      const b = e.target.closest("[data-d]"); if (!b) return;
      kind = b.dataset.d; el.querySelectorAll("[data-d]").forEach((x) => x.classList.toggle("pri", x === b));
      if (D[kind].user) { $(el, '[data-f="user"]').value = D[kind].user; $(el, '[data-f="port"]').value = D[kind].port; $(el, '[data-f="host"]').value = kind === "mysql" ? "127.0.0.1" : "localhost"; }
      paint();
    });
    el.addEventListener("input", paint);
    paint();
  },
});


/* ==================== Projects 3.5 – 5 demos ==================== */
STATUS[302] = "Found"; STATUS[307] = "Temporary Redirect";

Object.assign(window.Demos, {
  /* ---------- Alembic: model vs database vs alembic_version ---------- */
  alembic(el) {
    const REVS = [
      { id: "aeff25f89db0", msg: "create phone number for user col", down: null, col: "phone_number", up: "op.add_column('users', sa.Column('phone_number', sa.String(), nullable=True))", dn: "op.drop_column('users', 'phone_number')" },
      { id: "5c1e9b7d2a40", msg: "add city to users (example)", down: "aeff25f89db0", col: "city", up: "op.add_column('users', sa.Column('city', sa.String(), nullable=True))", dn: "op.drop_column('users', 'city')" },
    ];
    let S;
    const reset = () => { S = { model: new Set(), dbCols: ["id", "username", "email", "role"], at: null, revs: 0, created: true }; };
    reset();
    frame(el, "migrations step by step", "Add a column to the model, try restarting, then write and run migrations. Watch the real table, the model and <code>alembic_version</code>.",
      `<div class="row">
        <button class="dbtn" data-a="model">1 · Add phone_number to Users model</button>
        <button class="dbtn" data-a="restart">Restart server (create_all)</button>
        <button class="dbtn" data-a="get">GET /user/</button>
        <button class="dbtn" data-a="rev">alembic revision -m "…"</button>
        <button class="dbtn pri" data-a="up">alembic upgrade head</button>
        <button class="dbtn" data-a="down">alembic downgrade -1</button>
        <button class="dbtn" data-a="cur">alembic current</button>
        <button class="dbtn" data-a="hist">alembic history</button>
        <button class="dbtn" data-a="reset">Reset</button>
      </div>
      <div class="panes">
        <div class="pane"><h4>models.py · class Users</h4><pre class="codeview" data-model></pre><h4 style="margin-top:10px">alembic/versions/</h4><div data-files></div></div>
        <div class="pane"><h4>Database: users table</h4><div data-tbl></div><h4 style="margin-top:10px">alembic_version table</h4><div data-ver></div></div>
      </div>
      <div class="term" data-term style="height:150px;margin-top:10px"></div>`);
    const term = makeTerm($(el, "[data-term]"));
    const rows = [["1", "akash", "akash@mail.com", "admin"], ["2", "riya", "riya@mail.com", "user"]];
    const paint = () => {
      const mcols = ["id", "username", "email", "role", ...["phone_number", "city"].filter((c) => S.model.has(c))];
      $(el, "[data-model]").innerHTML = mcols.map((c) => `<span class="cl ${S.dbCols.includes(c) ? "" : "on"}">    ${esc(c)} = Column(${c === "id" ? "Integer, primary_key=True" : "String"})${S.dbCols.includes(c) ? "" : "   # not in the DB yet!"}</span>`).join("");
      $(el, "[data-files]").innerHTML = S.revs ? REVS.slice(0, S.revs).map((r) => `<div class="hashrow"><code>${esc(r.id)}_${esc(r.msg.replace(/\W+/g, "_").replace(/_+$/, "").toLowerCase())}.py</code><small>revision = '${r.id}' · down_revision = ${r.down ? `'${r.down}'` : "None"}<br>upgrade(): ${esc(r.up)}<br>downgrade(): ${esc(r.dn)}</small></div>`).join("") : `<span class="empty">No migrations yet.</span>`;
      $(el, "[data-tbl]").innerHTML = `<div class="sqltable"><table><thead><tr>${S.dbCols.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${S.dbCols.map((c, i) => `<td>${i < 4 ? esc(r[i]) : '<i class="empty">NULL</i>'}</td>`).join("")}</tr>`).join("")}</tbody></table></div><p class="empty" style="margin:6px 0 0">The 2 existing users are never deleted.</p>`;
      $(el, "[data-ver]").innerHTML = `<div class="sqltable"><table><thead><tr><th>version_num</th></tr></thead><tbody><tr><td>${S.at ? esc(S.at) : '<i class="empty">(empty: no migrations applied)</i>'}</td></tr></tbody></table></div>`;
    };
    el.addEventListener("click", (e) => {
      const b = e.target.closest("[data-a]"); if (!b) return;
      const a = b.dataset.a;
      if (a === "reset") { reset(); term.clear(); term.out("Fresh start: todosapp.db has users(id, username, email, role).", "dim"); }
      if (a === "model") {
        const next = !S.model.has("phone_number") ? "phone_number" : !S.model.has("city") ? "city" : null;
        if (next) { S.model.add(next); term.out(`# models.py: added  ${next} = Column(String)`, "dim"); b.textContent = S.model.has("city") ? "Model has both columns" : "2 · Add city to Users model"; }
      }
      if (a === "restart") {
        term.cmd("uvicorn main:app --reload"); term.out("INFO:     Application startup complete.", "ok");
        const missing = [...S.model].filter((c) => !S.dbCols.includes(c));
        term.out(missing.length ? `create_all: table "users" already exists → skipped. Still missing: ${missing.join(", ")}` : "create_all: all tables exist → nothing to do.", missing.length ? "bad" : "dim");
      }
      if (a === "get") {
        term.cmd("GET /user/");
        const missing = [...S.model].filter((c) => !S.dbCols.includes(c));
        if (missing.length) term.out(`500 Internal Server Error\nsqlalchemy.exc.OperationalError: (sqlite3.OperationalError) no such column: users.${missing[0]}`, "bad");
        else term.out(`200 OK  {"id": 1, "username": "akash", ...${S.dbCols.slice(4).map((c) => `, "${c}": null`).join("")}}`, "ok");
      }
      if (a === "rev") {
        if (S.revs >= REVS.length) term.out("(demo has two migrations; that's enough to see the chain)", "dim");
        else if (!S.model.has(REVS[S.revs].col)) term.out(`Add ${REVS[S.revs].col} to the model first (button ${S.revs + 1}).`, "dim");
        else { const r = REVS[S.revs]; term.cmd(`alembic revision -m "${r.msg}"`); term.out(`Generating alembic/versions/${r.id}_….py ...  done`, "ok"); term.out("(then fill in upgrade() and downgrade())", "dim"); S.revs++; }
      }
      if (a === "up") {
        term.cmd("alembic upgrade head");
        const idx = S.at ? REVS.findIndex((r) => r.id === S.at) + 1 : 0;
        if (idx >= S.revs) term.out(S.revs ? "INFO  [alembic.runtime.migration] (already at head: nothing to do)" : "No migration files yet. Run alembic revision first.", "dim");
        for (let i = idx; i < S.revs; i++) { const r = REVS[i]; term.out(`INFO  [alembic.runtime.migration] Running upgrade ${r.down || ""} -> ${r.id}, ${r.msg}`, "ok"); S.dbCols.push(r.col); S.at = r.id; }
      }
      if (a === "down") {
        term.cmd("alembic downgrade -1");
        if (!S.at) term.out("Nothing to downgrade: the database is at base.", "dim");
        else { const i = REVS.findIndex((r) => r.id === S.at); const r = REVS[i]; term.out(`INFO  [alembic.runtime.migration] Running downgrade ${r.id} -> ${r.down || ""}, ${r.msg}`, "ok"); S.dbCols = S.dbCols.filter((c) => c !== r.col); S.at = r.down; }
      }
      if (a === "cur") { term.cmd("alembic current"); term.out(S.at ? `${S.at}${REVS.findIndex((r) => r.id === S.at) === S.revs - 1 ? " (head)" : ""}` : "(nothing: database is at base)", "ok"); }
      if (a === "hist") { term.cmd("alembic history"); if (!S.revs) term.out("(no migrations)", "dim"); REVS.slice(0, S.revs).reverse().forEach((r, k) => term.out(`${r.down || "<base>"} -> ${r.id}${k === 0 ? " (head)" : ""}, ${r.msg}`, "ok")); }
      paint();
    });
    term.out("todosapp.db has users(id, username, email, role) and 2 users. Start with button 1.", "dim");
    paint();
  },

  /* ---------- pytest: dependency overrides and fixture cleanup ---------- */
  overrides(el) {
    frame(el, "what the overrides and fixtures do", "Run <code>test_read_all_authenticated</code> with and without each piece of <code>utils.py</code>. Each run starts from what the last run left behind.",
      `<div class="panes">
        <div class="pane"><h4>test_todos.py</h4><pre class="codeview" data-code></pre>
          <div class="row" style="margin-top:8px"><label class="tick"><input type="checkbox" data-o="db" checked> override get_db</label><label class="tick"><input type="checkbox" data-o="user" checked> override get_current_user</label><label class="tick"><input type="checkbox" data-o="clean" checked> fixture cleans up after yield</label></div>
          <div class="row" style="margin-top:8px"><button class="dbtn pri" data-run>pytest -v</button><button class="dbtn" data-reset>Reset databases</button></div>
        </div>
        <div class="pane"><h4>testdb.db · todos</h4><div data-test></div><h4 style="margin-top:10px">todosapp.db (your real data) · todos</h4><div data-real></div></div>
      </div>
      <div class="term" data-term style="height:170px;margin-top:10px"></div>`);
    const term = makeTerm($(el, "[data-term]"));
    let test, real;
    const reset = () => { test = []; real = [{ id: 1, title: "Pay electricity bill", owner_id: 1 }, { id: 2, title: "Book train tickets", owner_id: 1 }]; };
    reset();
    const on = (k) => $(el, `[data-o="${k}"]`).checked;
    const T = (rows) => `<div class="sqltable"><table><thead><tr><th>id</th><th>title</th><th>owner_id</th></tr></thead><tbody>${rows.map((r) => `<tr class="${r.fresh ? "mine" : ""}"><td>${r.id}</td><td>${esc(r.title)}</td><td>${r.owner_id}</td></tr>`).join("") || `<tr><td colspan="3" class="empty">empty</td></tr>`}</tbody></table></div>`;
    const paint = () => {
      $(el, "[data-code]").innerHTML = [
        [on("db"), "app.dependency_overrides[get_db] = override_get_db"],
        [on("user"), "app.dependency_overrides[get_current_user] = override_get_current_user"],
        [true, ""], [true, "def test_read_all_authenticated(test_todo):"], [true, '    response = client.get("/")'],
        [true, "    assert response.status_code == 200"], [true, "    assert response.json() == [{'id': 1, 'title': 'Learn to code!', ...}]"],
      ].map(([keep, l]) => `<span class="cl ${keep ? "" : "struck"}">${esc(l) || " "}</span>`).join("");
      $(el, "[data-test]").innerHTML = T(test); $(el, "[data-real]").innerHTML = T(real);
    };
    el.addEventListener("change", paint);
    el.addEventListener("click", (e) => {
      if (e.target.closest("[data-reset]")) { reset(); term.clear(); term.out("Both databases reset.", "dim"); paint(); return; }
      if (!e.target.closest("[data-run]")) return;
      const target = on("db") ? test : real; const dbName = on("db") ? "testdb.db" : "todosapp.db";
      [...test, ...real].forEach((r) => delete r.fresh);
      const id = target.length ? Math.max(...target.map((r) => r.id)) + 1 : 1;
      target.push({ id, title: "Learn to code!", owner_id: 1, fresh: true });
      term.cmd("pytest -v TodoApp/test/test_todos.py::test_read_all_authenticated");
      term.out(`fixture test_todo: INSERT INTO todos … in ${dbName} → id ${id}`, on("db") ? "dim" : "bad");
      let fail = null;
      if (!on("user")) fail = ["assert 401 == 200", "No override for get_current_user, so OAuth2PasswordBearer wanted a real token → 401 Not authenticated."];
      else {
        const got = target.filter((r) => r.owner_id === 1);
        if (got.length !== 1 || got[0].id !== 1) fail = [`assert [${got.map((r) => `{'id': ${r.id}, ...}`).join(", ")}] == [{'id': 1, 'title': 'Learn to code!', ...}]`, on("db") ? "Leftover rows from an earlier run are still in testdb.db, so the ids and the list don't match." : "The request read your REAL database, which has other todos."];
      }
      if (fail) { term.out("test_todos.py::test_read_all_authenticated FAILED", "bad"); term.out("E   " + fail[0], "bad"); term.out("    " + fail[1], "dim"); }
      else { term.out("test_todos.py::test_read_all_authenticated PASSED", "ok"); }
      if (on("clean")) { target.splice(0, target.length); term.out(`fixture test_todo teardown: DELETE FROM todos in ${dbName}`, on("db") ? "dim" : "bad"); }
      else term.out("fixture test_todo: no cleanup → the row stays for the next run", "dim");
      if (!on("db")) term.out(on("clean") ? "⚠ The cleanup ran on todosapp.db: it just deleted ALL your real todos!" : "⚠ A test row was written into your real database.", "bad");
      term.out(fail ? "======= 1 failed in 0.21s =======" : "======= 1 passed in 0.19s =======", fail ? "bad" : "ok");
      paint();
    });
    term.out("All three ticked = the course's setup. Run it, then untick things and run again.", "dim");
    paint();
  },

  /* ---------- Jinja2: a small template renderer ---------- */
  jinja(el) {
    const PRE = [
      ["todo.html rows", `{% for todo in todos %}
{% if todo.complete == False %}
<tr><td>{{ loop.index }}</td><td>{{ todo.title }}</td></tr>
{% else %}
<tr class="done"><td>{{ loop.index }}</td><td><s>{{ todo.title }}</s></td></tr>
{% endif %}
{% endfor %}`],
      ["navbar if user", `<nav>
  <b>Todo App</b>
  {% if user %}
  <a href="/todos/todo-page">Home</a> · Hello {{ user.username }}! <a>Logout</a>
  {% else %}
  <a href="/auth/login-page">Login</a>
  {% endif %}
</nav>`],
      ["edit form select", `<label>Title <input value="{{ todo.title }}"></label>
<select>
{% for p in priorities %}
  <option {% if todo.priority == p %}selected{% endif %}>{{ p }}</option>
{% endfor %}
</select>`],
      ["escaping", `<p>Title: {{ todo.title }}</p>`],
    ];
    const DATA = [
      { todos: [{ id: 1, title: "Go to the store", complete: false }, { id: 2, title: "Cut the lawn", complete: true }, { id: 3, title: "Feed the dog", complete: false }] },
      { user: { username: "akash", id: 1, user_role: "admin" } },
      { todo: { id: 2, title: "Cut the lawn", priority: 3 }, priorities: [1, 2, 3, 4, 5] },
      { todo: { title: "<script>alert('hacked')</script>" } },
    ];
    frame(el, "Jinja2 templates", "Pick an example, edit the template or the data, and see the HTML Jinja would send. (A small Jinja-style renderer: {{ }}, for, if/else, loop.index.)",
      `<div class="row">${PRE.map((p, i) => `<button class="dbtn chipbtn ${i ? "" : "pri"}" data-pre="${i}">${esc(p[0])}</button>`).join("")}</div>
      <div class="panes"><div class="pane"><h4>Template</h4><textarea class="bodyta" data-t spellcheck="false" style="min-height:190px"></textarea></div>
      <div class="pane"><h4>Context: the dict passed to TemplateResponse</h4><textarea class="bodyta" data-d spellcheck="false" style="min-height:190px"></textarea></div></div>
      <div class="panes" style="margin-top:10px"><div class="pane"><h4>HTML sent to the browser</h4><pre class="json" data-out></pre></div><div class="pane"><h4>What the browser shows</h4><div class="jpreview" data-prev></div></div></div>`);
    const ta = $(el, "[data-t]"), da = $(el, "[data-d]");
    const get = (ctx, path) => path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), ctx);
    const val = (ctx, x) => { x = x.trim(); if (/^-?\d+(\.\d+)?$/.test(x)) return Number(x); if (/^(True|true)$/.test(x)) return true; if (/^(False|false)$/.test(x)) return false; if (/^None$/.test(x)) return null; const m = x.match(/^['"](.*)['"]$/); if (m) return m[1]; return get(ctx, x); };
    const cond = (ctx, c) => { c = c.trim(); if (c.startsWith("not ")) return !cond(ctx, c.slice(4)); const m = c.match(/^(.+?)\s*(==|!=|>=|<=|>|<)\s*(.+)$/); if (!m) return !!val(ctx, c) && !(Array.isArray(val(ctx, c)) && !val(ctx, c).length); const a = val(ctx, m[1]), b = val(ctx, m[3]); return { "==": a === b, "!=": a !== b, ">": a > b, "<": a < b, ">=": a >= b, "<=": a <= b }[m[2]]; };
    const parse = (src) => {
      const toks = src.split(/(\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\})/).filter((t) => t !== "");
      let i = 0;
      const block = (ends) => {
        const out = [];
        while (i < toks.length) {
          const t = toks[i];
          const tag = t.match(/^\{%\s*(\w+)\s*([\s\S]*?)\s*%\}$/);
          if (tag && ends.includes(tag[1])) return { nodes: out, end: tag[1] };
          i++;
          if (t.startsWith("{{")) out.push({ v: t.slice(2, -2) });
          else if (tag && tag[1] === "for") { const m = tag[2].match(/^(\w+)\s+in\s+(.+)$/); if (!m) throw new Error("bad for: " + tag[2]); const body = block(["endfor"]); if (body.end !== "endfor") throw new Error("missing {% endfor %}"); i++; out.push({ for: m[1], in: m[2], body: body.nodes }); }
          else if (tag && tag[1] === "if") { const yes = block(["else", "endif"]); let no = []; if (yes.end === "else") { i++; const r = block(["endif"]); if (r.end !== "endif") throw new Error("missing {% endif %}"); no = r.nodes; } else if (yes.end !== "endif") throw new Error("missing {% endif %}"); i++; out.push({ if: tag[2], yes: yes.nodes, no }); }
          else if (tag) throw new Error(`unknown tag {% ${tag[1]} %}`);
          else out.push({ t });
        }
        return { nodes: out, end: null };
      };
      const r = block([]); return r.nodes;
    };
    const render = (nodes, ctx) => nodes.map((n) => {
      if (n.t !== undefined) return n.t;
      if (n.v !== undefined) { const v = val(ctx, n.v); return v == null ? "" : esc(String(v === true ? "True" : v === false ? "False" : v)); }
      if (n.for) { const list = val(ctx, n.in) || []; return list.map((item, k) => render(n.body, { ...ctx, [n.for]: item, loop: { index: k + 1, index0: k, first: k === 0, last: k === list.length - 1 } })).join(""); }
      if (n.if !== undefined) return render(cond(ctx, n.if) ? n.yes : n.no, ctx);
      return "";
    }).join("");
    const run = () => {
      let ctx;
      try { ctx = JSON.parse(da.value); } catch { $(el, "[data-out]").textContent = "Context isn't valid JSON."; return; }
      try {
        const html = render(parse(ta.value), ctx).replace(/\n\s*\n/g, "\n").trim();
        $(el, "[data-out]").textContent = html;
        $(el, "[data-prev]").innerHTML = /<tr/.test(html) ? `<table>${html}</table>` : html;
      } catch (e) { $(el, "[data-out]").textContent = "TemplateSyntaxError: " + e.message; $(el, "[data-prev]").innerHTML = ""; }
    };
    const load = (i) => { ta.value = PRE[i][1]; da.value = J(DATA[i]); run(); };
    el.addEventListener("click", (e) => { const p = e.target.closest("[data-pre]"); if (p) { el.querySelectorAll("[data-pre]").forEach((x) => x.classList.toggle("pri", x === p)); load(Number(p.dataset.pre)); } });
    ta.addEventListener("input", run); da.addEventListener("input", run);
    load(0);
  },

  /* ---------- browser ↔ server: cookies, redirects and fetch ---------- */
  cookieflow(el) {
    const TOK = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJha2FzaCIsImlkIjoxLCJyb2xlIjoiYWRtaW4iLCJleHAiOjE3OTg3NjE2MDB9.REbLQiYmfy6aqJaZxq7fPgBTS71s5LsAQtKrt44jHq0";
    const short = TOK.slice(0, 22) + "…";
    const STEPS = [
      { t: "Open the site", url: "/", req: "GET / HTTP/1.1", cookie: false, res: "HTTP/1.1 302 Found\nlocation: /todos/todo-page", note: "main.py's @app.get(\"/\") returns RedirectResponse to the todo page.", page: "…redirecting" },
      { t: "Follow the redirect", url: "/todos/todo-page", req: "GET /todos/todo-page HTTP/1.1", cookie: false, res: "HTTP/1.1 302 Found\nlocation: /auth/login-page\nset-cookie: access_token=\"\"; expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/", note: "No access_token cookie → get_current_user(None) raises → except → redirect_to_login(), which also deletes the cookie.", page: "…redirecting" },
      { t: "Login page", url: "/auth/login-page", req: "GET /auth/login-page HTTP/1.1", cookie: false, res: "HTTP/1.1 200 OK\ncontent-type: text/html\n\n<!DOCTYPE html> … <form id=\"loginForm\"> …", note: "render_login_page: templates.TemplateResponse(\"login.html\", {\"request\": request}).", page: "login" },
      { t: "Submit the form (fetch)", url: "/auth/login-page", req: "POST /auth/token HTTP/1.1\ncontent-type: application/x-www-form-urlencoded\n\nusername=akash&password=secret123", cookie: false, res: `HTTP/1.1 200 OK\ncontent-type: application/json\n\n{"access_token": "${short}", "token_type": "bearer"}`, note: "base.js sends the form fields with fetch (no page reload). authenticate_user + create_access_token.", page: "login" },
      { t: "Save the cookie", url: "/auth/login-page", req: "(no request: JavaScript in the browser)\ndocument.cookie = `access_token=${data.access_token}; path=/`", setCookie: true, res: "", note: "The JWT is now in the browser's cookie jar for this site. The browser will attach it to every request automatically.", page: "login" },
      { t: "Go to the todo page", url: "/todos/todo-page", req: "GET /todos/todo-page HTTP/1.1", cookie: true, res: "HTTP/1.1 200 OK\ncontent-type: text/html\n\n<table> <tr><td>1</td><td>Go to the store</td> … </table>", note: "render_todo_page reads request.cookies.get('access_token'), verifies the JWT, queries YOUR todos, renders todo.html with {todos, user}.", page: "list" },
      { t: "Add a todo (fetch)", url: "/todos/add-todo-page", req: `POST /todos/todo HTTP/1.1\ncontent-type: application/json\nauthorization: Bearer ${short}\n\n{"title": "Learn Jinja", "description": "Templates", "priority": 4, "complete": false}`, cookie: true, res: "HTTP/1.1 201 Created", note: "The JSON API wants a Bearer header, so base.js reads the cookie with getCookie() and puts it in Authorization.", page: "added" },
      { t: "Log out", url: "/auth/login-page", req: "(JavaScript) logout(): set every cookie's expiry to 1970, then go to /auth/login-page\n\nGET /auth/login-page HTTP/1.1", clearCookie: true, cookie: false, res: "HTTP/1.1 200 OK  (login.html)", note: "The browser forgets the token. The JWT itself would still be valid until exp, but nobody has it any more.", page: "login" },
    ];
    frame(el, "a login, request by request", "Press <b>Next</b> to follow the browser and the server through a full login. Watch the address bar, the cookie jar and every request.",
      `<div class="row"><button class="dbtn pri" data-next>Next ▶</button><button class="dbtn" data-reset>Start over</button><span class="whoami" data-step></span></div>
      <div class="panes">
        <div class="pane"><h4>Browser</h4><div class="fakebrowser"><div class="bar"><span data-url>about:blank</span></div><div class="view" data-view><span class="empty">Press Next.</span></div></div>
          <h4 style="margin-top:10px">Cookie jar (127.0.0.1)</h4><div data-jar></div></div>
        <div class="pane"><h4>Request</h4><pre class="json" data-req>…</pre><h4 style="margin-top:10px">Response</h4><pre class="json" data-res>…</pre><p class="empty" data-note></p></div>
      </div>`);
    let i = -1, jar = false;
    const pageHtml = (p) => ({
      login: `<div class="mini-nav">Todo App</div><div class="mini-card"><b>Login</b><div class="mini-in">akash</div><div class="mini-in">••••••••</div><span class="mini-btn">Login</span></div>`,
      list: `<div class="mini-nav">Todo App · Home <span style="float:right">Logout</span></div><div class="mini-card"><b>Your Todo's!</b><div>1 · Go to the store</div><div>2 · <s>Cut the lawn</s></div><span class="mini-btn">Add a new todo!</span></div>`,
      added: `<div class="mini-nav">Todo App · Home <span style="float:right">Logout</span></div><div class="mini-card"><b>Make a new todo</b><div class="mini-in">Learn Jinja</div><div class="mini-in">Templates</div><span class="mini-btn">Add new todo</span> <small>✓ saved, form cleared</small></div>`,
    }[p] || `<span class="empty">${esc(p)}</span>`);
    const paint = () => {
      const s = STEPS[i];
      $(el, "[data-step]").textContent = s ? `Step ${i + 1} of ${STEPS.length}: ${s.t}` : "";
      if (!s) return;
      if (s.setCookie) jar = true; if (s.clearCookie) jar = false;
      $(el, "[data-url]").textContent = "http://127.0.0.1:8000" + s.url;
      $(el, "[data-view]").innerHTML = pageHtml(s.page);
      $(el, "[data-jar]").innerHTML = jar ? `<code class="pendsql">access_token = ${esc(short)}   path=/</code>` : `<span class="empty">empty</span>`;
      let reqTxt = s.req;
      const lines = s.req.split("\n");
      const k = lines.findIndex((l) => /^(GET|POST|PUT|DELETE) \S+ HTTP\/1\.1$/.test(l));
      if (k > -1) { const extra = ["host: 127.0.0.1:8000"]; if (s.cookie && jar) extra.push(`cookie: access_token=${short}`); lines.splice(k + 1, 0, ...extra); reqTxt = lines.join("\n"); }
      $(el, "[data-req]").textContent = reqTxt;
      $(el, "[data-res]").textContent = s.res || "(none)";
      $(el, "[data-note]").textContent = s.note;
    };
    el.addEventListener("click", (e) => {
      if (e.target.closest("[data-reset]")) { i = -1; jar = false; $(el, "[data-view]").innerHTML = `<span class="empty">Press Next.</span>`; $(el, "[data-url]").textContent = "about:blank"; $(el, "[data-jar]").innerHTML = `<span class="empty">empty</span>`; $(el, "[data-req]").textContent = "…"; $(el, "[data-res]").textContent = "…"; $(el, "[data-note]").textContent = ""; $(el, "[data-step]").textContent = ""; }
      if (e.target.closest("[data-next]")) { if (i >= STEPS.length - 1) { i = -1; jar = false; } i++; paint(); }
    });
    $(el, "[data-jar]").innerHTML = `<span class="empty">empty</span>`;
  },
});

}
