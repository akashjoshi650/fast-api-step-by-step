::: learn
- **Pagination, filtering and sorting** the way real list endpoints do it
- **Rate limiting** login and other endpoints with `slowapi`
- **Caching** with Redis, and when it's worth it
- **WebSockets**: live updates and chat
- Running FastAPI in **Docker**, with workers
- **Health checks** and a production security checklist
:::

The last extra station: the things that separate "I finished a course" from "I've thought about running this for real users". You don't need to master each one, but you should be able to explain them and show one or two in your portfolio project.

## 1. Pagination, filtering and sorting

`GET /todos` returning every row works with 10 todos. With 100,000 it's slow and huge. Every real list endpoint is **paginated**.

### Offset pagination (simplest)

```python
from sqlalchemy import asc, desc


@router.get("/todos", response_model=TodoPage)
def list_todos(
    db: db_dependency, user: user_dependency,
    page: int = Query(1, ge=1),
    size: int = Query(20, ge=1, le=100),
    complete: bool | None = None,
    search: str | None = Query(None, max_length=50),
    sort: str = Query("-id", pattern="^-?(id|priority|title)$"),
):
    q = db.query(Todos).filter(Todos.owner_id == user["id"])
    if complete is not None:
        q = q.filter(Todos.complete == complete)
    if search:
        q = q.filter(Todos.title.ilike(f"%{search}%"))

    field = getattr(Todos, sort.lstrip("-"))
    q = q.order_by(desc(field) if sort.startswith("-") else asc(field))

    total = q.count()
    items = q.offset((page - 1) * size).limit(size).all()
    return {"items": items, "total": total, "page": page, "size": size}


class TodoPage(BaseModel):
    items: list[TodoOut]
    total: int
    page: int
    size: int
```

Call it like `GET /todos?page=2&size=20&complete=false&search=milk&sort=-priority`.

- **`le=100`** on `size` stops anyone asking for a million rows at once.
- The **`pattern`** on `sort` only allows known column names, so users can't sort by `hashed_password` or inject anything.
- `ilike` is a case-insensitive search (`LIKE` in SQL).

### Cursor pagination (for big or live data)

Offset gets slow on deep pages (the database still walks past the skipped rows), and items shift if new ones are added. **Cursor** (keyset) pagination says "give me 20 items **after id 1450**":

```python
@router.get("/feed")
def feed(db: db_dependency, after_id: int | None = None, size: int = Query(20, le=100)):
    q = db.query(Todos).order_by(Todos.id)
    if after_id:
        q = q.filter(Todos.id > after_id)
    items = q.limit(size).all()
    return {"items": items, "next_cursor": items[-1].id if items else None}
```

That's how infinite-scroll feeds (Instagram, Twitter) work. The `fastapi-pagination` library can do either style for you.

## 2. Rate limiting

Without a limit, someone can try 10,000 passwords a minute on `/auth/token`. A **rate limit** caps requests per client per time window.

```bash
pip install slowapi
```

```python
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address

limiter = Limiter(key_func=get_remote_address)       # limit per IP
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)


@router.post("/token")
@limiter.limit("5/minute")
async def login_for_access_token(request: Request, form_data: ..., db: db_dependency):
    ...
```

- The 6th login attempt in a minute from the same IP gets **429 Too Many Requests**.
- The endpoint **must take `request: Request`**, so slowapi can read the IP.
- With several workers or servers, store the counters in **Redis** (`Limiter(..., storage_uri="redis://localhost:6379")`), or each worker counts separately.
- Many teams also rate limit at the edge: Nginx, Cloudflare, or an API gateway.

## 3. Caching with Redis

**Redis** is an in-memory key-value store: extremely fast, used for caches, rate-limit counters, sessions and task queues.

Cache data that's **read often, changes rarely, and is slow to compute**:

```python
import json
import redis.asyncio as redis

r = redis.from_url("redis://localhost:6379", decode_responses=True)


@app.get("/stats/leaderboard")
async def leaderboard(db: db_dependency):
    cached = await r.get("leaderboard")
    if cached:
        return json.loads(cached)                       # fast path

    data = compute_leaderboard(db)                      # slow query
    await r.set("leaderboard", json.dumps(data), ex=60) # keep for 60 seconds
    return data
```

This is the **cache-aside** pattern: check the cache → if missing, compute → store with an expiry.

::: warn The hard part: stale data
"There are only two hard things in computer science: cache invalidation and naming things." When data changes, the cache still holds the old version until it expires. Either keep the expiry short, or **delete the key** when the data changes (`await r.delete("leaderboard")` in the update endpoint). Never cache per-user private data under a shared key.
:::

For HTTP-level caching, set `Cache-Control` headers (see the headers station) so browsers and CDNs cache public responses for you.

## 4. WebSockets: live, two-way connections

HTTP is request → response, then done. A **WebSocket** stays open, and **both sides can send messages any time**. Use it for chat, live notifications, multiplayer games, live dashboards.

```python
from fastapi import WebSocket, WebSocketDisconnect


class ConnectionManager:
    def __init__(self):
        self.active: list[WebSocket] = []

    async def connect(self, ws: WebSocket):
        await ws.accept()
        self.active.append(ws)

    def disconnect(self, ws: WebSocket):
        self.active.remove(ws)

    async def broadcast(self, message: str):
        for ws in self.active:
            await ws.send_text(message)


manager = ConnectionManager()


@app.websocket("/ws/chat")
async def chat(ws: WebSocket):
    await manager.connect(ws)
    try:
        while True:
            text = await ws.receive_text()
            await manager.broadcast(text)
    except WebSocketDisconnect:
        manager.disconnect(ws)
```

Browser side:

```javascript
const ws = new WebSocket("ws://localhost:8000/ws/chat");
ws.onmessage = (e) => console.log("got", e.data);
ws.onopen = () => ws.send("hello everyone");
```

- **`@app.websocket`**, not `@app.get`.
- **Auth**: browsers can't set an `Authorization` header on WebSockets, so send the token as a query parameter (`?token=...`) or rely on the cookie, and check it before `accept()`.
- This manager keeps connections **in memory**, so it only works with one worker. With several, broadcast through **Redis pub/sub**.
- Only need server → client updates? **Server-Sent Events** (a `StreamingResponse`) are simpler.

## 5. Docker and workers

A `Dockerfile` makes your app run the same everywhere:

```dockerfile
FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "2", "--proxy-headers"]
```

And a `docker-compose.yml` to run the API with Postgres and Redis in one command:

```yaml
services:
  api:
    build: .
    ports: ["8000:8000"]
    env_file: .env
    depends_on: [db, redis]
  db:
    image: postgres:16
    environment:
      POSTGRES_PASSWORD: postgres
      POSTGRES_DB: todos
    volumes: [pgdata:/var/lib/postgresql/data]
  redis:
    image: redis:7
volumes:
  pgdata:
```

`docker compose up --build`, and the whole stack runs. Inside Compose, the database URL uses the **service name** as host: `postgresql://postgres:postgres@db/todos`.

**Workers.** One Uvicorn process uses one CPU core. `--workers 4` starts 4 processes so you use 4 cores. A common rule is about **2 × CPU cores**. Remember that workers **don't share memory**: in-memory caches, rate limits and WebSocket lists must move to Redis.

## 6. Health checks

Hosting platforms and load balancers ping a URL to see if your app is alive:

```python
from sqlalchemy import text


@app.get("/health", include_in_schema=False)
def health(db: db_dependency):
    db.execute(text("SELECT 1"))     # also checks the database is reachable
    return {"status": "ok"}
```

Point Render's (or Kubernetes') health check at `/health`. If it fails, the platform restarts the app or stops sending it traffic.

## 7. Production security checklist

Go through this before calling a project "production-ready":

| Check | How |
|---|---|
| Secrets out of code | `pydantic-settings` + environment variables |
| HTTPS only | your host / proxy; `secure=True` cookies |
| CORS lists real origins | no `"*"` with credentials |
| Passwords hashed with bcrypt/argon2 | done in the course |
| Short-lived access tokens | 15–30 min, plus refresh tokens |
| Output models hide sensitive fields | `response_model=UserOut` |
| Rate limit login and sign-up | `slowapi` or the edge |
| Input limits | `max_length`, `le=100` on page size, upload size limits |
| No tracebacks to clients | a 500 exception handler |
| SQL injection safe | use the ORM or bound parameters; never f-string user input into SQL |
| Dependencies up to date | `pip list --outdated`, Dependabot on GitHub |
| Migrations, not `create_all`, in production | Alembic |
| Logs and errors monitored | logging + a tool like Sentry |

::: tip Sentry in two lines
`pip install "sentry-sdk[fastapi]"`, then `sentry_sdk.init(dsn=settings.sentry_dsn)` at startup. Every unhandled error is emailed to you with the full traceback and request details. It has a free tier.
:::

::: quiz
? Why limit `size` with `le=100` on a list endpoint?
- FastAPI can't return more than 100 items
+ So nobody can request a huge page that slows the server and database
- To make the response JSON valid
> Unbounded page sizes are an easy way to overload your API.
? Your login endpoint has `@limiter.limit("5/minute")` and runs with 4 Uvicorn workers using in-memory storage. What's the problem?
- slowapi doesn't support login endpoints
+ Each worker counts separately, so the real limit is about 20 per minute; use Redis storage
- The limit applies to all users together
> Workers don't share memory. Shared counters need Redis.
? When is a Redis cache a good idea?
- For data that changes on every request
+ For data that's read often, changes rarely, and is slow to compute
- For storing passwords
> Caching fast-changing or private data causes stale or leaked results.
? A chat feature needs the server to push messages to many browsers instantly. What fits best?
- Polling GET every 30 seconds
+ WebSockets
- BackgroundTasks
> WebSockets keep a two-way connection open, so the server can send any time.
? You run `--workers 4`. Which of these breaks?
- Database queries
+ A Python list holding all open WebSocket connections
- Password hashing
> Each worker is a separate process with its own memory. Shared state must live in Redis or the database.
:::

::: remember
- Paginate every list (`page`/`size` with a max, or a cursor), and whitelist sort fields.
- Rate limit login with `slowapi` (Redis storage when you have several workers).
- Cache with Redis using cache-aside plus an expiry; delete keys when data changes.
- WebSockets for live two-way updates; auth via query token or cookie.
- Docker + Compose for the stack, `--workers` for cores, `/health` for the platform, and the security checklist before launch.
:::
