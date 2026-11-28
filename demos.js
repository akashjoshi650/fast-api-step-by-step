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
    const mk = (id, title, author, description, rating) => ({ id, title, author, description, rating });
    let db;
    const reset = () => { db = [mk(1, "Computer Science Pro", "codingwithroby", "A very nice book!", 5), mk(2, "Be Fast with FastAPI", "codingwithroby", "A great book!", 5), mk(3, "Master Endpoints", "codingwithroby", "A awesome book!", 5)]; };
    reset();
    const PRE = [
      ["Good book", { title: "Learn Pydantic", author: "Akash", description: "Validation made easy", rating: 5 }],
      ["Title too short", { title: "Hi", author: "Akash", description: "Short title", rating: 4 }],
      ["Rating 9", { title: "Too Good", author: "Akash", description: "Out of range", rating: 9 }],
      ['Rating "five"', { title: "Wordy", author: "Akash", description: "Rating as a word", rating: "five" }],
      ['Rating "4" (text)', { title: "Text Number", author: "Akash", description: "Pydantic converts it", rating: "4" }],
      ["Typo: tittle", { tittle: "Oops", author: "Akash", description: "Typo in a key", rating: 3 }],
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
  rating: int = Field(gt=0, lt=6)</pre></div>
        <div class="pane"><h4>Books stored (with ids)</h4><div class="booklist" data-db></div></div>
      </div>
      <div class="row" style="margin-top:12px">${PRE.map((p, i) => `<button class="dbtn chipbtn" data-pre="${i}">${esc(p[0])}</button>`).join("")}</div>
      <div class="reqbar"><b class="mth m-POST">POST</b><code style="flex:1">/create-book</code><button class="dbtn pri" data-send>Send</button><button class="dbtn" data-reset>Reset</button></div>
      <textarea class="bodyta" data-b spellcheck="false" aria-label="Request body"></textarea>
      <div class="pane" style="margin-top:12px"><h4>Response</h4><div data-res><span class="empty">Nothing sent yet.</span></div></div>`);
    const ta = $(el, "[data-b]");
    ta.value = J(PRE[0][1]);
    let whole = null; // Pydantic shows the whole body as "input" for a missing field
    const strF = (v, name, min, max, errs) => {
      if (v === undefined) return errs.push({ type: "missing", loc: ["body", name], msg: "Field required", input: whole });
      if (typeof v !== "string") return errs.push({ type: "string_type", loc: ["body", name], msg: "Input should be a valid string", input: v });
      if (v.length < min) errs.push({ type: "string_too_short", loc: ["body", name], msg: `String should have at least ${min} character${min > 1 ? "s" : ""}`, input: v, ctx: { min_length: min } });
      if (max && v.length > max) errs.push({ type: "string_too_long", loc: ["body", name], msg: `String should have at most ${max} characters`, input: v, ctx: { max_length: max } });
    };
    const intF = (v, name, errs, optional) => {
      if (v === undefined) { if (optional) return null; errs.push({ type: "missing", loc: ["body", name], msg: "Field required", input: whole }); return; }
      if (v === null && optional) return null;
      if (typeof v === "string" && /^\s*[+-]?\d+\s*$/.test(v)) return Number(v);
      if (typeof v === "string") { errs.push({ type: "int_parsing", loc: ["body", name], msg: "Input should be a valid integer, unable to parse string as an integer", input: v }); return; }
      if (typeof v === "number" && !Number.isInteger(v)) { errs.push({ type: "int_from_float", loc: ["body", name], msg: "Input should be a valid integer, got a number with a fractional part", input: v }); return; }
      if (typeof v !== "number") { errs.push({ type: "int_type", loc: ["body", name], msg: "Input should be a valid integer", input: v }); return; }
      return v;
    };
    const paintDb = (newOne) => {
      $(el, "[data-db]").innerHTML = db.map((b) => `<div class="bk ${b === newOne ? "flash" : ""}"><b>#${b.id} ${esc(b.title)}</b><small>${esc(b.author)} · rating ${b.rating}</small></div>`).join("");
      const list = $(el, "[data-db]"), f = list.querySelector(".flash");
      if (f) list.scrollTop = f.offsetTop - list.offsetTop - 6;
    };
    el.addEventListener("click", (e) => {
      const p = e.target.closest("[data-pre]");
      if (p) { ta.value = J(PRE[Number(p.dataset.pre)][1]); el.querySelectorAll("[data-pre]").forEach((x) => x.classList.toggle("pri", x === p)); }
      if (e.target.closest("[data-reset]")) { reset(); paintDb(); $(el, "[data-res]").innerHTML = `<span class="empty">Back to 3 books.</span>`; }
      if (!e.target.closest("[data-send]")) return;
      let v, errs = [];
      try { v = JSON.parse(ta.value); } catch { errs.push({ type: "json_invalid", loc: ["body", 0], msg: "JSON decode error", input: {} }); }
      if (!errs.length && (v === null || typeof v !== "object" || Array.isArray(v))) errs.push({ type: "model_attributes_type", loc: ["body"], msg: "Input should be a valid dictionary or object to extract fields from", input: v });
      let clean = null;
      if (!errs.length) {
        whole = v;
        const id = intF(v.id, "id", errs, true);
        strF(v.title, "title", 3, 0, errs);
        strF(v.author, "author", 1, 0, errs);
        strF(v.description, "description", 1, 100, errs);
        const rating = intF(v.rating, "rating", errs);
        if (rating !== undefined && rating !== null) {
          if (rating <= 0) errs.push({ type: "greater_than", loc: ["body", "rating"], msg: "Input should be greater than 0", input: v.rating, ctx: { gt: 0 } });
          else if (rating >= 6) errs.push({ type: "less_than", loc: ["body", "rating"], msg: "Input should be less than 6", input: v.rating, ctx: { lt: 6 } });
        }
        if (!errs.length) clean = { id, title: v.title, author: v.author, description: v.description, rating };
      }
      if (errs.length) {
        $(el, "[data-res]").innerHTML = `<p style="margin:0 0 6px">${statusBadge(422)} <code>create_book()</code> never ran</p><pre class="json">${esc(J({ detail: errs }))}</pre>`;
        return;
      }
      const ignored = Object.keys(v).filter((k) => !["id", "title", "author", "description", "rating"].includes(k));
      const book = { ...clean };
      book.id = db.length ? db[db.length - 1].id + 1 : 1;
      db.push(book);
      $(el, "[data-res]").innerHTML = `<p style="margin:0 0 6px">${statusBadge(200)} ran <code>create_book()</code></p>
        <pre class="json">null</pre>
        <p class="empty" style="margin:8px 0 0">book_request.model_dump() gave <code>${esc(JSON.stringify(clean))}</code>${typeof v.rating === "string" ? ` (the text "${esc(v.rating)}" was converted to the number ${clean.rating})` : ""}. find_book_id() set <b>id = ${book.id}</b>${clean.id != null ? `, replacing the ${clean.id} you sent` : ""}. The function returns nothing, so the body is <code>null</code>.${ignored.length ? ` Extra keys (${esc(ignored.join(", "))}) were ignored.` : ""}</p>`;
      paintDb(book);
    });
    paintDb();
  },
};
}
