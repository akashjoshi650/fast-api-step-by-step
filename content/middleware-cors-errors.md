::: learn
- What **middleware** is, and how a request passes through it on the way in and out
- Writing your own middleware: timing every request and adding a request id
- **CORS**: why your React app gets "blocked by CORS policy", and the exact fix
- **Custom exception handlers**: one clean error format for the whole API
- Changing the shape of the 422 validation error
- Other built-in middleware: GZip, TrustedHost, HTTPS redirect
:::

The course's apps run on one origin, so CORS never comes up. The day you connect a React frontend on `localhost:5173` to FastAPI on `localhost:8000`, it will. Middleware and error handling are also standard interview topics.

## 1. What middleware is

**Middleware** is code that runs for **every request**, before it reaches your endpoint, and for every response, before it goes back to the client.

```text
client ──► [ middleware A ] ──► [ middleware B ] ──► your endpoint
client ◄── [ middleware A ] ◄── [ middleware B ] ◄── response
```

::: analogy Think of it like airport security
Every passenger (request) goes through the same checks on the way in, whatever flight (endpoint) they're taking. Coming back, every passenger goes through customs (the response side). The gates don't each run their own security.
:::

Use middleware for things that apply to **all** requests: logging, timing, CORS, compression, request ids. For things that apply to **some** endpoints (login checks, a DB session), use **`Depends`** instead.

| | Middleware | Dependency (`Depends`) |
|---|---|---|
| Runs for | every request, even 404s | only endpoints that ask for it |
| Can change the response | yes | not directly |
| Shows up in `/docs` | no | yes (e.g. the lock icon) |
| Good for | logging, CORS, timing, gzip | auth, DB session, pagination params |

## 2. Writing your own middleware

```python
import time, uuid, logging
from fastapi import FastAPI, Request

app = FastAPI()
logger = logging.getLogger("api")


@app.middleware("http")
async def log_requests(request: Request, call_next):
    request_id = request.headers.get("X-Request-ID", uuid.uuid4().hex[:12])
    start = time.perf_counter()

    response = await call_next(request)          # run the rest of the app

    ms = (time.perf_counter() - start) * 1000
    response.headers["X-Request-ID"] = request_id
    response.headers["X-Process-Time-ms"] = f"{ms:.1f}"
    logger.info("%s %s %s %.1fms id=%s", request.method, request.url.path,
                response.status_code, ms, request_id)
    return response
```

- **`@app.middleware("http")`** registers the function for every HTTP request.
- Code **before** `await call_next(request)` runs on the way **in**.
- **`call_next`** passes the request on (to the next middleware or the endpoint) and gives back the response.
- Code **after** it runs on the way **out**: here we add headers and write one log line.

The request id is a real-world habit: when a user reports "it failed", they (or your frontend) can give you the id, and you search the logs for it.

::: key Order matters
Middleware added **later wraps** the one added earlier, so the **last one added runs first** on the way in. Add CORS last (or near the end) so even errors from other middleware get CORS headers.
:::

## 3. CORS: the error every full-stack dev meets

**Origin** = scheme + domain + port. `http://localhost:5173` and `http://localhost:8000` are **different origins** (the port differs).

For safety, browsers block JavaScript on one origin from reading responses from another origin, **unless the server says it's allowed**. That's **CORS** (Cross-Origin Resource Sharing). You'll see this in the browser console:

```text
Access to fetch at 'http://localhost:8000/todos' from origin 'http://localhost:5173'
has been blocked by CORS policy: No 'Access-Control-Allow-Origin' header is present.
```

The fix is on the **server**:

```python
from fastapi.middleware.cors import CORSMiddleware

origins = [
    "http://localhost:5173",          # Vite dev server
    "https://my-todo-app.vercel.app", # production frontend
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,           # allow cookies / Authorization
    allow_methods=["*"],              # GET, POST, PUT, DELETE, ...
    allow_headers=["*"],              # Authorization, Content-Type, ...
    expose_headers=["X-Total-Count"], # custom response headers JS may read
)
```

::: analogy Think of it like a guest list
The browser is the bouncer. Before letting a page from `localhost:5173` read your API's answer, it checks your API's guest list (`Access-Control-Allow-Origin`). If the page's origin isn't on it, the bouncer hides the answer, even though your server did send it.
:::

**Preflight requests.** For anything beyond a simple GET (a `PUT`, a JSON body, an `Authorization` header), the browser first sends an **`OPTIONS`** request asking "may I?". `CORSMiddleware` answers it for you. If you see an `OPTIONS` request failing with 405 in the Network tab, CORS isn't set up.

::: warn Common CORS mistakes
- **`allow_origins=["*"]` with `allow_credentials=True`** doesn't work: browsers refuse a wildcard when cookies are involved. List the real origins.
- **A trailing slash**: `"http://localhost:5173/"` won't match. No slash at the end.
- **Thinking CORS is security for your API.** It only stops *browsers*. `curl`, Postman or another server can call your API anyway. You still need authentication.
- **CORS error that's really a 500.** If your endpoint crashes, the error response may lack CORS headers, so the browser reports CORS. Check the server logs first.
:::

## 4. Custom exception handlers

Right now errors come in different shapes: `HTTPException` gives `{"detail": "..."}`, validation errors give a big list, and an unexpected crash gives plain text `Internal Server Error`. Frontends prefer **one shape**.

First, your own exception for business rules:

```python
class TodoNotFound(Exception):
    def __init__(self, todo_id: int):
        self.todo_id = todo_id


@app.exception_handler(TodoNotFound)
async def todo_not_found_handler(request: Request, exc: TodoNotFound):
    return JSONResponse(
        status_code=404,
        content={"error": {"code": "TODO_NOT_FOUND",
                           "message": f"Todo {exc.todo_id} not found"}},
    )


@router.get("/todo/{todo_id}")
async def read_todo(todo_id: int, db: db_dependency, user: user_dependency):
    todo = db.query(Todos).filter(Todos.id == todo_id, Todos.owner_id == user["id"]).first()
    if todo is None:
        raise TodoNotFound(todo_id)
    return todo
```

- **`@app.exception_handler(SomeError)`**: "whenever `SomeError` is raised anywhere, call this function to build the response".
- Endpoints stay clean: they `raise TodoNotFound(id)` and don't care about the JSON format.
- An **error code** (`TODO_NOT_FOUND`) lets the frontend react without parsing the message text.

### A safety net for unexpected errors

```python
import logging
logger = logging.getLogger("api")


@app.exception_handler(Exception)
async def unhandled_error(request: Request, exc: Exception):
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(status_code=500,
                        content={"error": {"code": "INTERNAL", "message": "Something went wrong"}})
```

`logger.exception` writes the full traceback to your logs, while the client gets a polite message, **never the traceback** (it can reveal file paths, SQL and secrets).

## 5. Reshaping the 422 validation error

```python
from fastapi.exceptions import RequestValidationError


@app.exception_handler(RequestValidationError)
async def validation_handler(request: Request, exc: RequestValidationError):
    fields = [{"field": ".".join(str(p) for p in e["loc"][1:]), "message": e["msg"]}
              for e in exc.errors()]
    return JSONResponse(status_code=422,
                        content={"error": {"code": "VALIDATION_ERROR", "fields": fields}})
```

Now a bad todo gives:

```json
{"error": {"code": "VALIDATION_ERROR",
           "fields": [{"field": "priority", "message": "Input should be less than 6"}]}}
```

That's easy for a React form to show next to the right input.

::: tip Keep HTTPException consistent too
Add a handler for `starlette.exceptions.HTTPException` (import it as `StarletteHTTPException`) to turn every `{"detail": ...}` into the same `{"error": {...}}` shape. Register it for Starlette's class, not FastAPI's, so it also catches the 404 for unknown URLs.
:::

## 6. Other built-in middleware

```python
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.middleware.httpsredirect import HTTPSRedirectMiddleware

app.add_middleware(GZipMiddleware, minimum_size=1000)   # compress big responses
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["api.example.com", "*.example.com"])
# app.add_middleware(HTTPSRedirectMiddleware)  # usually your host (Render, Nginx) already does this
```

- **GZip** makes large JSON responses much smaller over the network.
- **TrustedHost** rejects requests with a fake `Host` header.
- **HTTPSRedirect** sends `http://` visitors to `https://`.

::: quiz
? A React app on `http://localhost:5173` calls your API on `http://localhost:8000` and gets a CORS error. Where is the fix?
- In the React code, add `mode: "no-cors"`
+ In FastAPI, add `CORSMiddleware` with `http://localhost:5173` in `allow_origins`
- Run both on port 80
> The server decides which origins may read its responses. `no-cors` just makes the response unreadable.
? Does CORS stop a hacker calling your API with curl?
- Yes, CORS blocks all other origins
+ No, CORS is enforced by browsers only; you still need authentication
- Only if allow_credentials is True
> CORS protects users' browsers, not your server.
? In `@app.middleware("http")`, where does code go to run after the endpoint has finished?
- Before `call_next`
+ After `response = await call_next(request)`
- In a separate function
> Everything after call_next sees the finished response.
? Which is the better tool for "only logged-in users can call these endpoints"?
- Middleware
+ A dependency with `Depends`
- An exception handler
> Dependencies run per endpoint and show in /docs. Middleware runs for everything, including public routes.
? Why should a 500 handler never return the traceback to the client?
- Tracebacks are too long for JSON
+ It can leak file paths, SQL, library versions or secrets
- Browsers can't display tracebacks
> Log the traceback on the server; send a short generic message to the client.
:::

::: remember
- Middleware wraps **every** request: code before `call_next` = in, after = out. Use it for logging, timing, request ids.
- CORS error → server fix: `CORSMiddleware` with your exact frontend origins. No `"*"` with credentials. Not a security wall.
- `@app.exception_handler(MyError)` gives one clean error format; keep tracebacks in logs only.
- Override `RequestValidationError` to make 422s friendly for forms.
:::
