::: learn
- What `async def` really means, and when plain `def` is the better choice
- The mistake that freezes your whole server: blocking code inside `async def`
- Calling other APIs without blocking, with `httpx.AsyncClient`
- `BackgroundTasks`: sending an email *after* the response goes out
- When you need a real task queue (Celery, RQ, ARQ) instead
- `lifespan`: code that runs once at startup and shutdown
- Dependencies with `yield`, classes as dependencies, and sub-dependencies
:::

The course writes `async def` everywhere but never says why. "When do you use `async def` vs `def` in FastAPI?" is one of the most common FastAPI interview questions. This station answers it properly.

## 1. What async means

A web server spends most of its time **waiting**: for the database, for another API, for a file. **Async** lets one worker handle other requests while it waits, instead of standing idle.

::: analogy Think of it like a dosa counter
A **sync** cook takes one order, pours the batter, and stares at the tawa for two minutes until it's done. Then the next order. An **async** cook pours the batter, and while it cooks takes the next order and pours that one too. Same one cook, many more dosas per hour. But if the cook stops to *chop onions by hand for five minutes* (heavy work that can't be paused), everyone waits.
:::

In Python:

- **`async def`** makes a *coroutine*. Inside it, **`await something()`** means "pause me here and let others run until this is ready".
- You can only `await` things that are async-aware (an async database driver, `httpx.AsyncClient`, `asyncio.sleep`).
- All the requests share **one event loop**. If one coroutine does slow work *without* `await`, it blocks everybody.

## 2. async def vs def in FastAPI

FastAPI handles the two differently:

| You write | FastAPI runs it | Use it when |
|---|---|---|
| `async def` | directly on the event loop | everything slow inside is `await`ed (async libraries) |
| `def` | in a **thread pool**, so it can't block the loop | you call **blocking** libraries: normal SQLAlchemy `Session`, `requests`, `time.sleep`, file I/O |

Here's the trap:

```python
import time, requests


@app.get("/bad")
async def bad():
    time.sleep(2)                                 # blocks the event loop
    r = requests.get("https://api.github.com")    # blocking HTTP call
    return r.json()
```

While one request sleeps for 2 seconds, **every** other request to that worker waits too. Fix it one of two ways:

```python
# Fix 1: plain def, so FastAPI runs it in a thread
@app.get("/ok-sync")
def ok_sync():
    time.sleep(2)
    return requests.get("https://api.github.com").json()


# Fix 2: async all the way down
import asyncio, httpx

@app.get("/ok-async")
async def ok_async():
    await asyncio.sleep(2)
    async with httpx.AsyncClient(timeout=10) as client:
        r = await client.get("https://api.github.com")
    return r.json()
```

::: key The rule of thumb
- Using **async libraries** and `await`? → `async def`.
- Using **normal (blocking) libraries**, like the course's sync SQLAlchemy `Session`? → plain **`def`** is actually safer.
- Not sure? `def` is never *wrong*; blocking code in `async def` is.
:::

::: warn About the course's code
The Todo app uses `async def` endpoints with a **sync** SQLAlchemy session. SQLite queries are so fast that you won't notice, but on a busy server with a slow Postgres query, it blocks the loop. For a production version, either switch those endpoints to `def`, or use SQLAlchemy's async engine (`create_async_engine` with `asyncpg`) and `await` every query.
:::

**CPU-heavy work** (resizing big images, ML inference, PDFs) is different: it's not waiting, it's working. Run it in a worker process (`await asyncio.to_thread(...)` helps a little; a task queue is better, see below).

## 3. BackgroundTasks: do it after responding

Signing up shouldn't make the user wait 3 seconds while an email sends. Respond first, send after:

```python
from fastapi import BackgroundTasks


def send_welcome_email(email: str, name: str):
    # slow: talks to an SMTP server or an email API
    print(f"Sending welcome email to {email}")


@router.post("/", status_code=201)
async def create_user(db: db_dependency, request: CreateUserRequest,
                      background_tasks: BackgroundTasks):
    user = Users(email=request.email, username=request.username, ...)
    db.add(user)
    db.commit()
    background_tasks.add_task(send_welcome_email, request.email, request.first_name)
    return {"id": user.id}
```

- Ask for **`background_tasks: BackgroundTasks`**, FastAPI provides it.
- **`add_task(function, *args)`** queues the function. It runs **after the response is sent**, in the same server process.
- The function can be `def` or `async def`.

Good for: emails, writing an audit log, clearing a cache, a webhook call.

## 4. When BackgroundTasks isn't enough

`BackgroundTasks` runs inside your web server process. If the server restarts or crashes, the task is **lost**, there are no retries, and heavy tasks slow down your API.

For real jobs, use a **task queue**: the API puts a job on a queue (in **Redis** or RabbitMQ), and separate **worker** processes take jobs off and run them.

| | `BackgroundTasks` | Task queue (Celery, RQ, ARQ, Dramatiq) |
|---|---|---|
| Setup | nothing | Redis + a worker process |
| Survives a restart | no | yes |
| Retries, scheduling | no | yes |
| Heavy CPU work | no (slows the API) | yes (runs elsewhere) |
| Example | welcome email | video processing, nightly reports, bulk emails |

::: tip What to say in an interview
"For small fire-and-forget work I use `BackgroundTasks`. For anything long, heavy, or that must not be lost, I use a queue like Celery with Redis, and return a job id so the client can poll the status."
:::

## 5. lifespan: startup and shutdown

Some things should happen **once**: open a connection pool, load an ML model, create a shared HTTP client. Use **`lifespan`**:

```python
from contextlib import asynccontextmanager
import httpx
from fastapi import FastAPI


@asynccontextmanager
async def lifespan(app: FastAPI):
    # --- startup ---
    app.state.http = httpx.AsyncClient(timeout=10)
    print("App starting")
    yield
    # --- shutdown ---
    await app.state.http.aclose()
    print("App stopped")


app = FastAPI(lifespan=lifespan)


@app.get("/weather")
async def weather(request: Request):
    r = await request.app.state.http.get("https://api.example.com/weather")
    return r.json()
```

- Code **before `yield`** runs when the server starts, before any request.
- Code **after `yield`** runs when the server stops (Ctrl+C, a redeploy).
- **`app.state`** is a place to keep shared objects.
- Older code uses `@app.on_event("startup")`. It's **deprecated**; use `lifespan` in new code.

## 6. More dependency patterns

The course uses `Depends(get_db)` and `Depends(get_current_user)`. Three more patterns you'll see in real code:

**Dependencies that depend on others** (sub-dependencies):

```python
async def get_current_admin(user: user_dependency):
    if user.get("user_role") != "admin":
        raise HTTPException(status_code=403, detail="Admins only")
    return user

admin_dependency = Annotated[dict, Depends(get_current_admin)]
```

Now admin endpoints just ask for `admin_dependency`, and the check isn't copy-pasted into every function. FastAPI also **caches** a dependency within one request: if two dependencies both need `get_db`, they get the same session.

**A class as a dependency**, great for reusable query parameters:

```python
class Pagination:
    def __init__(self, skip: int = Query(0, ge=0), limit: int = Query(20, ge=1, le=100)):
        self.skip = skip
        self.limit = limit


@router.get("/todos")
async def list_todos(db: db_dependency, user: user_dependency,
                     page: Annotated[Pagination, Depends()]):
    return (db.query(Todos).filter(Todos.owner_id == user["id"])
              .offset(page.skip).limit(page.limit).all())
```

**Dependencies for a whole router:**

```python
router = APIRouter(prefix="/admin", tags=["admin"],
                   dependencies=[Depends(get_current_admin)])
```

Every route in that router is now admin-only.

::: quiz
? Your endpoint uses the `requests` library to call another API. Which is correct?
- `async def` with `requests.get(...)`
+ Plain `def` with `requests.get(...)`, or `async def` with `await httpx.AsyncClient().get(...)`
- `async def` with `await requests.get(...)`
> `requests` blocks, so it belongs in a plain def (FastAPI runs it in a thread). `requests` can't be awaited at all.
? What happens if you put `time.sleep(5)` inside an `async def` endpoint?
- Only that request waits
+ The whole event loop is blocked, so other requests on that worker wait too
- FastAPI automatically moves it to a thread
> FastAPI only uses a thread pool for plain def endpoints.
? When does a function added with `background_tasks.add_task(...)` run?
- Before the endpoint returns
+ After the response has been sent, in the same process
- On a separate worker machine
> It's fire-and-forget in the same server process, so it's lost if the server restarts.
? You need to load a 500 MB ML model once, not on every request. Where?
- At the top of every endpoint
+ In the `lifespan` function, before `yield`
- In a BackgroundTask
> lifespan's startup code runs once before the first request.
? How do you make every route in a router admin-only without editing each function?
- Add middleware that checks the URL
+ `APIRouter(..., dependencies=[Depends(get_current_admin)])`
- Rename the routes to start with /admin
> Router-level dependencies run for every route in that router.
:::

::: remember
- `async def` + `await` for async libraries; plain `def` for blocking ones (sync SQLAlchemy, `requests`). Never block inside `async def`.
- `httpx.AsyncClient` for calling other APIs from async code.
- `BackgroundTasks` = small jobs after the response. Celery/RQ + Redis = real, reliable jobs.
- `lifespan` for startup/shutdown (not the old `on_event`).
- Sub-dependencies, class dependencies and router `dependencies=[...]` remove copy-paste.
:::
