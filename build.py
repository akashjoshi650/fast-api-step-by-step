"""Build FastAPI, Station by Station.

Chapters are written in Markdown in content/<id>.md. The order and names of all
stations (written or not) live in route.json. A station with no .md file shows
on the map as "coming soon".

Run:  python3 build.py
It writes chapters/*.html, manifest.json, search.json, data.js and sw.js.

Extra Markdown syntax
---------------------
::: learn                 -> "In this chapter you'll learn" box (put a bullet list inside)
::: analogy Title         -> "Think of it like..." box
::: tip Title / ::: warn Title / ::: key Title / ::: try Title
::: broke Title           -> "Things that broke" box: an error I hit and how I fixed it
::: remember              -> dark "Remember" box at the end
:::                       -> closes any box

::: quiz                  -> quiz block. Inside:
? Question text
- wrong answer
+ right answer
> explanation shown after answering
:::

[[demo:name]]             -> a live demo from demos.js (window.Demos.name)
"""
import hashlib, html, json, os, re
import markdown

ROOT = os.path.dirname(os.path.abspath(__file__))
P = lambda *a: os.path.join(ROOT, *a)
MD_EXT = ["fenced_code", "codehilite", "tables", "sane_lists"]
MD_CFG = {"codehilite": {"css_class": "hl", "guess_lang": False}}
TITLES = {"learn": "In this chapter you'll learn", "remember": "Remember", "tip": "Tip",
          "warn": "Careful", "key": "Key idea", "try": "Try it yourself", "analogy": "Think of it like…",
          "broke": "An error I hit"}


def md(text):
    return markdown.markdown(text, extensions=MD_EXT, extension_configs=MD_CFG)


def inline(text):
    out = md(text).strip()
    return re.sub(r"^<p>(.*)</p>$", r"\1", out, flags=re.S)


def quiz(lines):
    qs, cur = [], None
    for ln in lines:
        if ln.startswith("? "):
            cur = {"q": ln[2:], "opts": [], "right": None, "exp": ""}
            qs.append(cur)
        elif cur and ln[:2] in ("- ", "+ "):
            if ln[0] == "+":
                cur["right"] = len(cur["opts"])
            cur["opts"].append(ln[2:])
        elif cur and ln.startswith("> "):
            cur["exp"] += ln[2:] + " "
    out = ['<div class="quiz"><p class="quiz-h">Quick quiz</p>']
    for q in qs:
        assert q["right"] is not None, f"quiz question has no + answer: {q['q']}"
        opts = "\n".join(f'<button class="opt" type="button" data-i="{i}">{inline(o)}</button>' for i, o in enumerate(q["opts"]))
        out.append(f'<div class="q" data-correct="{q["right"]}"><p class="qt">{inline(q["q"])}</p><div class="opts">\n{opts}\n</div>'
                   f'<p class="exp" hidden>{inline(q["exp"].strip())}</p></div>')
    out.append("</div>")
    return "\n".join(out), len(qs)


def render(cid, src):
    blocks, lines, i, nq = [], src.split("\n"), 0, 0
    text = []
    def hold(h):
        blocks.append(h)
        text.append(f"\n\nXXBLOCK{len(blocks) - 1}XX\n\n")
    while i < len(lines):
        ln = lines[i]
        m = re.match(r"^:::\s*(\w+)\s*(.*)$", ln)
        d = re.match(r"^\[\[demo:([\w-]+)\]\]\s*$", ln)
        if m:
            kind, title = m.group(1), m.group(2).strip()
            j = i + 1
            while j < len(lines) and lines[j].strip() != ":::":
                j += 1
            inner = lines[i + 1:j]
            if kind == "quiz":
                h, n = quiz(inner)
                nq += n
                hold(h)
            else:
                t = html.escape(title or TITLES.get(kind, kind.title()))
                hold(f'<div class="box {kind}">\n<p class="box-t">{t}</p>\n{md(chr(10).join(inner))}\n</div>')
            i = j + 1
            continue
        if d:
            hold(f'<div class="demo" data-demo="{d.group(1)}"></div>')
        else:
            text.append(ln + "\n")
        i += 1
    out = md("".join(text))
    for k, h in enumerate(blocks):
        out = out.replace(f"<p>XXBLOCK{k}XX</p>", h)
    sections = []
    def h2(mt):
        t = re.sub("<[^>]+>", "", mt.group(1))
        sid = cid + "--" + re.sub(r"[^a-z0-9]+", "-", html.unescape(t).lower()).strip("-")
        sections.append({"id": sid, "t": html.unescape(t)})
        return f'<h2 id="{sid}">{mt.group(1)}</h2>'
    out = re.sub(r"<h2>(.*?)</h2>", h2, out)
    return out, sections, nq


def plain(h):
    t = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", h, flags=re.S)
    t = re.sub(r"<[^>]+>", " ", t)
    return re.sub(r"\s+", " ", html.unescape(t)).strip()


def main():
    route = json.load(open(P("route.json"), encoding="utf-8"))
    chapters, search, bundle = [], [], {}
    for n, st in enumerate(route["stations"]):
        c = dict(st, n=n, learn=[], sections=[], mins=0, demos=0, quiz=0)
        f = P("content", st["id"] + ".md")
        if not os.path.exists(f):
            c["soon"] = True
            chapters.append(c)
            continue
        body, sections, nq = render(st["id"], open(f, encoding="utf-8").read())
        lm = re.search(r'<div class="box learn">(.*?)</div>', body, re.S)
        c["learn"] = [plain(x) for x in re.findall(r"<li>(.*?)</li>", lm.group(1), re.S)] if lm else []
        c["sections"] = sections
        c["mins"] = max(1, round(len(plain(body).split()) / 200))
        c["demos"] = body.count('class="demo"')
        c["quiz"] = nq
        chapters.append(c)
        with open(P("chapters", st["id"] + ".html"), "w", encoding="utf-8") as fh:
            fh.write(body)
        bundle[st["id"]] = body
        parts = re.split(r'(?=<h2 id=")', body)
        for k, part in enumerate(parts):
            sm = re.match(r'<h2 id="([^"]+)">(.*?)</h2>', part)
            search.append({"c": st["id"], "s": sm.group(1) if sm else "",
                           "h": plain(sm.group(2)) if sm else st["title"], "x": plain(part)})
    manifest = {"parts": route["parts"], "chapters": chapters}
    dump = lambda o: json.dumps(o, ensure_ascii=False)
    open(P("manifest.json"), "w", encoding="utf-8").write(dump(manifest))
    open(P("search.json"), "w", encoding="utf-8").write(dump(search))
    open(P("data.js"), "w", encoding="utf-8").write(
        "window.GUIDE_DATA = " + dump({"manifest": manifest, "search": search, "chapters": bundle}) + ";\n")

    skip = {"build.py", "README.md", "route.json", "sw.js", "data.js", ".gitignore", ".nojekyll", "requirements.txt", "sw.template.js"}
    files, h = [], hashlib.sha1()
    for dp, dn, fn in os.walk(ROOT):
        dn[:] = [d for d in dn if d not in ("content", ".git", ".github", "__pycache__")]
        for name in fn:
            rel = os.path.relpath(os.path.join(dp, name), ROOT).replace(os.sep, "/")
            if rel in skip:
                continue
            files.append(rel)
    files.sort()
    for rel in files:
        h.update(rel.encode()); h.update(open(P(rel), "rb").read())
    sw = open(P("sw.template.js"), encoding="utf-8").read()
    sw = sw.replace("__CACHE__", "fastapi-stations-" + h.hexdigest()[:10]).replace(
        "__FILES__", ",\n  ".join(json.dumps(x) for x in ['./'] + [f for f in files if f != "sw.template.js"]))
    open(P("sw.js"), "w", encoding="utf-8").write(sw)
    done = sum(1 for c in chapters if not c.get("soon"))
    print(f"Built {done} of {len(chapters)} stations, {len(search)} search entries, {len(files)} cached files.")


if __name__ == "__main__":
    main()
