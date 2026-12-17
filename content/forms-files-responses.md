::: learn
- The three ways data arrives in a request body: **JSON**, **form data** and **multipart** (files)
- Receiving HTML form fields with `Form()`
- Uploading files with `UploadFile`: reading, saving, and checking size and type
- `response_model`: controlling exactly what goes back to the client (and never leaking a password hash)
- The other response classes: `JSONResponse`, `HTMLResponse`, `RedirectResponse`, `FileResponse`, `StreamingResponse`
:::

The course sends JSON everywhere (plus one login form). Real apps also take profile pictures, CSV imports and PDF downloads, and they carefully control what's in every response. This station covers all of that.

## 1. Three kinds of request body

| `Content-Type` | Looks like | FastAPI tool |
|---|---|---|
| `application/json` | `{"title": "Milk", "priority": 3}` | a Pydantic model |
| `application/x-www-form-urlencoded` | `username=akash&password=secret` | `Form()` |
| `multipart/form-data` | text fields **and** files, in separate parts | `Form()` + `File()` / `UploadFile` |

You **can't mix JSON and form/file in one request**: the body is one format or the other. If you need a file plus structured data, send the data as form fields.

Forms and files need one extra package:

```bash
pip install python-multipart
```

::: broke "Form data requires python-multipart to be installed"
FastAPI raises this at startup the moment any endpoint uses `Form()` or `File()`. The course hits it at the login endpoint (`OAuth2PasswordRequestForm` is a form). Install `python-multipart` and add it to `requirements.txt`.
:::

## 2. Form fields with Form()

```python
from typing import Annotated
from fastapi import FastAPI, Form

app = FastAPI()


@app.post("/contact")
async def contact(
    name: Annotated[str, Form(min_length=2)],
    email: Annotated[str, Form()],
    message: Annotated[str, Form(max_length=1000)],
):
    return {"received_from": name}
```

`Form()` works like `Query()`: same validation options (`min_length`, `gt`, ...). `OAuth2PasswordRequestForm` from the course is just a ready-made class with `username: str = Form()` and `password: str = Form()` inside.

Newer FastAPI versions also accept a **Pydantic model as a form**:

```python
from pydantic import BaseModel


class ContactForm(BaseModel):
    name: str
    email: str
    message: str


@app.post("/contact")
async def contact(data: Annotated[ContactForm, Form()]):
    return data
```

## 3. Uploading a file with UploadFile

```python
from fastapi import File, UploadFile


@app.post("/upload")
async def upload(file: UploadFile):
    contents = await file.read()          # bytes
    return {
        "filename": file.filename,        # name on the user's computer
        "content_type": file.content_type,  # e.g. "image/png"
        "size": len(contents),
    }
```

- **`UploadFile`** gives you a file object. Big uploads are kept on disk, not in memory, so it's safe for large files.
- `await file.read()` gives the bytes; `await file.seek(0)` rewinds if you need to read again.
- Several files at once: `files: list[UploadFile]`.
- File plus fields: `async def upload(title: Annotated[str, Form()], file: UploadFile)`.

There's also `file: Annotated[bytes, File()]`, which loads the whole file into memory as `bytes`. Fine for tiny files; prefer `UploadFile`.

### Saving it safely

```python
import shutil, uuid
from pathlib import Path
from fastapi import HTTPException

UPLOAD_DIR = Path("uploads")
UPLOAD_DIR.mkdir(exist_ok=True)
ALLOWED = {"image/png", "image/jpeg", "image/webp"}
MAX_BYTES = 2 * 1024 * 1024   # 2 MB


@app.post("/users/avatar")
async def upload_avatar(file: UploadFile, user: user_dependency):
    if file.content_type not in ALLOWED:
        raise HTTPException(status_code=415, detail="Only PNG, JPEG or WebP")
    if file.size is not None and file.size > MAX_BYTES:
        raise HTTPException(status_code=413, detail="Max 2 MB")

    ext = Path(file.filename).suffix.lower()
    safe_name = f"{uuid.uuid4().hex}{ext}"      # never trust the user's filename
    with open(UPLOAD_DIR / safe_name, "wb") as out:
        shutil.copyfileobj(file.file, out)
    return {"url": f"/static/uploads/{safe_name}"}
```

::: warn Three upload mistakes that become security bugs
1. **Using `file.filename` as the save path.** A name like `../../main.py` could overwrite your code. Always make your own name (a UUID).
2. **Trusting `content_type`.** The client sets it, so it can lie. For real safety, check the file's first bytes (for images, open it with Pillow).
3. **No size limit.** Someone uploads 5 GB and fills your disk. Check the size, and also limit it at the proxy (Nginx `client_max_body_size`).
:::

::: tip Where files go in production
Servers like Render have a **temporary disk**: files vanish on every deploy. Real apps upload to **object storage** (AWS S3, Cloudflare R2, Supabase Storage) and keep only the URL in the database. With S3 you can even give the browser a *presigned URL* so the file never passes through your API.
:::

## 4. response_model: control what goes out

This is the most important part of this station. Look at the problem:

```python
@router.get("/user")
async def get_user(user: user_dependency, db: db_dependency):
    return db.query(Users).filter(Users.id == user.get('id')).first()
```

That returns **every column**, including `hashed_password`. Never send a hash to a client. The fix is a separate **output model**:

```python
from pydantic import BaseModel, ConfigDict


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)   # read from a SQLAlchemy object

    id: int
    username: str
    email: str
    first_name: str
    last_name: str
    role: str
    # no hashed_password here


@router.get("/user", response_model=UserOut)
async def get_user(user: user_dependency, db: db_dependency):
    return db.query(Users).filter(Users.id == user.get('id')).first()
```

- **`response_model=UserOut`** makes FastAPI pass your return value through `UserOut` before sending it. Fields not in the model are **dropped**.
- **`from_attributes=True`** lets Pydantic read `user.username` from a database object, not just `user["username"]` from a dict. (In old Pydantic v1 this was `orm_mode = True`.)
- `/docs` now shows exactly what the endpoint returns.

You can also write it as a return type: `async def get_user(...) -> UserOut:`. FastAPI treats it the same way.

::: key The In / Out pattern
Real projects keep separate models per direction:

- `UserCreate`: what the client sends to sign up (has `password`)
- `UserUpdate`: what can be changed (every field optional)
- `UserOut`: what the client gets back (no password, no hash)

The course's `CreateUserRequest` is the "Create" one. Adding the "Out" one is a quick, visible improvement for your portfolio version.
:::

Useful extras:

```python
@app.get("/todos", response_model=list[TodoOut])                 # a list of them
@app.get("/todos/{id}", response_model=TodoOut, response_model_exclude_none=True)  # skip null fields
```

## 5. Other kinds of response

By default FastAPI turns what you return into JSON. When you need something else, return a response object:

```python
from fastapi.responses import (
    JSONResponse, HTMLResponse, PlainTextResponse,
    RedirectResponse, FileResponse, StreamingResponse,
)


@app.get("/custom", status_code=200)
async def custom():
    return JSONResponse(status_code=202, content={"status": "queued"})


@app.get("/hello", response_class=HTMLResponse)
async def hello():
    return "<h1>Hello</h1>"


@app.get("/old-books")
async def old_books():
    return RedirectResponse(url="/books", status_code=301)


@app.get("/reports/{report_id}/pdf")
async def download(report_id: int):
    return FileResponse(f"reports/{report_id}.pdf",
                        media_type="application/pdf",
                        filename="report.pdf")   # makes the browser download it
```

**`StreamingResponse`** sends data piece by piece instead of all at once: big CSV exports, or AI answers word by word (how ChatGPT-style typing works):

```python
import csv, io


@app.get("/todos/export.csv")
async def export(db: db_dependency, user: user_dependency):
    def rows():
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(["id", "title", "complete"])
        for t in db.query(Todos).filter(Todos.owner_id == user["id"]).yield_per(500):
            w.writerow([t.id, t.title, t.complete])
            yield buf.getvalue()
            buf.seek(0); buf.truncate(0)
    return StreamingResponse(rows(), media_type="text/csv",
                             headers={"Content-Disposition": "attachment; filename=todos.csv"})
```

::: tip Streaming an LLM answer
For AI apps, stream tokens with **Server-Sent Events**: a `StreamingResponse` with `media_type="text/event-stream"`, where each piece is written as `data: <text>\n\n`. The browser reads it with `EventSource` or `fetch` + a reader.
:::

::: warn Returning a Response skips response_model
If you return a `JSONResponse` (or any Response) yourself, FastAPI sends it **as is**: no `response_model` filtering, no conversion. Only do that when you really need control over the response.
:::

::: quiz
? A client must send a profile photo plus a `bio` text field in one request. What do you use?
- A Pydantic model with `photo: bytes`
+ `bio: Annotated[str, Form()]` and `photo: UploadFile`
- Two separate JSON requests at the same time
> Files travel as multipart form data, so the other fields must be form fields too. JSON and files don't mix in one body.
? Why should you not save an upload using `file.filename`?
- Filenames are always uppercase
+ The client controls it, so it could contain `../` and overwrite other files
- UploadFile has no filename
> Never trust user input as a path. Generate your own name, like a UUID plus a checked extension.
? Your `/user` endpoint returns the SQLAlchemy `Users` object. What's the cleanest way to hide `hashed_password`?
- Delete the column from the database
+ Add `response_model=UserOut`, a model without that field
- Set `hashed_password = None` before returning, every time
> response_model filters the output to the fields you list, and documents it in /docs.
? What does `from_attributes=True` do in a Pydantic model?
- Makes all fields optional
+ Lets the model read values from object attributes, like a SQLAlchemy row
- Converts snake_case to camelCase
> Without it, Pydantic expects a dict. It was called `orm_mode` in Pydantic v1.
? Which response type fits "export 200,000 rows as CSV without loading them all into memory"?
- JSONResponse
- RedirectResponse
+ StreamingResponse
> It sends the file in chunks as a generator produces them.
:::

::: remember
- JSON → Pydantic model. Form fields → `Form()`. Files → `UploadFile`. Forms and files need `python-multipart`.
- Uploads: check type and size, generate your own filename, store in S3-like storage in production.
- `response_model=UserOut` (with `from_attributes=True`) decides exactly what leaves the server. Never return hashes.
- Use `RedirectResponse`, `FileResponse`, `StreamingResponse` when JSON isn't the right answer.
:::
