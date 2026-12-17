::: learn
- A one-page **cheat sheet** of everything in the course
- **65 interview questions** with short, clear answers, from basics to auth, databases, testing and deployment
- What to improve in the course's Todo app to turn it into a **portfolio project**
:::

The last station: everything in one place, for revision and interviews.

## 1. Cheat sheet

### Running

```bash
python -m venv fastapienv && fastapienv\Scripts\activate
pip install fastapi uvicorn
uvicorn main:app --reload                 # Projects 1–3.5 (run inside the folder)
uvicorn TodoApp.main:app --reload         # Projects 4–5 (run from the folder above)
pytest -v
alembic upgrade head
```

### Endpoints and parameters

```python
from typing import Annotated, Optional
from fastapi import FastAPI, APIRouter, Body, Path, Query, Depends, HTTPException, Request
from starlette import status

app = FastAPI()
router = APIRouter(prefix='/todos', tags=['todos'])

@router.get("/{todo_id}", status_code=status.HTTP_200_OK)        # path parameter
async def read(todo_id: int = Path(gt=0)): ...

@router.get("/")                                                  # query parameter
async def by_rating(rating: int = Query(gt=0, lt=6)): ...

@router.post("/", status_code=status.HTTP_201_CREATED)            # body (Pydantic)
async def create(todo: TodoRequest): ...

@router.put("/{todo_id}", status_code=status.HTTP_204_NO_CONTENT)
@router.delete("/{todo_id}", status_code=status.HTTP_204_NO_CONTENT)

raise HTTPException(status_code=404, detail='Todo not found.')
app.include_router(router)
```

### Pydantic

```python
class TodoRequest(BaseModel):
    title: str = Field(min_length=3)
    description: str = Field(min_length=3, max_length=100)
    priority: int = Field(gt=0, lt=6)
    complete: bool
    model_config = {"json_schema_extra": {"example": {...}}}

obj = Todos(**todo_request.model_dump())
```

### SQLAlchemy

```python
engine = create_engine(URL, connect_args={'check_same_thread': False})   # SQLite only
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()

class Todos(Base):
    __tablename__ = 'todos'
    id = Column(Integer, primary_key=True, index=True)
    owner_id = Column(Integer, ForeignKey("users.id"))

def get_db():
    db = SessionLocal()
    try: yield db
    finally: db.close()

db_dependency = Annotated[Session, Depends(get_db)]

db.query(Todos).filter(Todos.id == 1).filter(Todos.owner_id == uid).first()   # .all()
db.add(obj); db.commit()
db.query(Todos).filter(Todos.id == 1).delete(); db.commit()
```

### Auth

```python
bcrypt_context = CryptContext(schemes=['bcrypt'], deprecated='auto')
bcrypt_context.hash(pw);  bcrypt_context.verify(pw, hashed)

oauth2_bearer = OAuth2PasswordBearer(tokenUrl='auth/token')
jwt.encode({'sub': username, 'id': uid, 'role': role, 'exp': expires}, SECRET_KEY, algorithm='HS256')
jwt.decode(token, SECRET_KEY, algorithms=['HS256'])        # raises JWTError
form_data: Annotated[OAuth2PasswordRequestForm, Depends()]
user_dependency = Annotated[dict, Depends(get_current_user)]
```

### Testing

```python
client = TestClient(app)
app.dependency_overrides[get_db] = override_get_db
app.dependency_overrides[get_current_user] = override_get_current_user

@pytest.fixture
def test_todo():
    ...; yield todo; ...cleanup...

def test_read(test_todo):
    r = client.get("/todos/todo/1")
    assert r.status_code == 200 and r.json()['title'] == 'Learn to code!'
```

### Status codes

| Code | When |
|---|---|
| 200 OK | read worked |
| 201 Created | something new was made |
| 204 No Content | update or delete worked, no body |
| 302 Found | redirect (pages) |
| 401 Unauthorized | not logged in / bad token / wrong password |
| 403 Forbidden | logged in, not allowed |
| 404 Not Found | no such item (or not yours) |
| 405 Method Not Allowed | path exists, wrong method |
| 422 Unprocessable Entity | validation failed |
| 500 Internal Server Error | your code crashed |

## 2. Interview questions: basics

**1. What is FastAPI?**
A modern Python web framework for building APIs. It uses type hints to validate data (with Pydantic), generates OpenAPI docs automatically, and supports `async`. It's built on Starlette (the web part) and Pydantic (the data part).

**2. Why is FastAPI fast?**
It runs on ASGI with an async event loop (Starlette + Uvicorn), so one process can handle many requests that are waiting on I/O at the same time. It's also "fast to write": type hints replace a lot of manual parsing and validation.

**3. What is Uvicorn? What is ASGI?**
Uvicorn is an **ASGI server**: the program that listens on a port and passes requests to your app. ASGI is the standard interface between async Python servers and frameworks (the async successor of WSGI, which Flask and Django traditionally use).

**4. `async def` vs `def` for endpoints?**
`async def` runs on the event loop; use it when you `await` things (async DB drivers, HTTP calls). Plain `def` endpoints are run in a thread pool, so blocking code there doesn't freeze the server. Never call slow blocking code (like `time.sleep` or a sync DB call that takes long) inside `async def`.

**5. Path vs query parameters?**
Path parameters are part of the URL path (`/books/3`), always required, used to identify one resource, and take part in route matching. Query parameters come after `?` (`?rating=5`), are optional if they have a default, and are used to filter or sort. Validate them with `Path()` and `Query()`.

**6. Why does route order matter?**
FastAPI checks routes top to bottom and uses the first match. A dynamic route like `/books/{title}` declared before `/books/mybook` will capture `mybook` as a title. Declare fixed paths first.

**7. What happens when the request body is invalid?**
Pydantic validation fails before your function runs, and FastAPI returns **422** with a `detail` list giving `loc`, `msg` and `type` for each problem.

**8. PUT vs PATCH?**
PUT replaces the whole resource (send every field). PATCH updates only the fields you send.

**9. What are `/docs` and `/redoc`?**
Auto-generated documentation from the app's OpenAPI schema: Swagger UI (interactive, with "Try it out") and ReDoc (read-only). The raw schema is at `/openapi.json`.

**10. What is `Annotated` for?**
It attaches extra metadata to a type: `Annotated[int, Path(gt=0)]` or `Annotated[Session, Depends(get_db)]`. It keeps the real type visible to editors and lets you reuse the combination as an alias.

## 3. Interview questions: Pydantic and validation

**11. What is Pydantic?**
A library that validates and converts data using Python type hints. In FastAPI, models that inherit from `BaseModel` describe request and response bodies.

**12. `Field` vs `Path` vs `Query`?**
Same kinds of rules (`gt`, `lt`, `min_length`, `max_length`, defaults, descriptions), different places: `Field` for model fields (the body), `Path` for path parameters, `Query` for query parameters.

**13. `model_dump()` vs `dict()`?**
Same job (model → dict). `model_dump()` is Pydantic v2; `.dict()` is the v1 name.

**14. What does `response_model` do?**
Declares what the endpoint returns. FastAPI validates and **filters** the output to that model and documents it, which is how you avoid leaking fields like `hashed_password`.

**15. Why separate a request model from the database model?**
They have different jobs: the request model says what a client may send (no `id`, no `owner_id`), the DB model says how data is stored. It prevents clients from setting fields they shouldn't.

## 4. Interview questions: databases

**16. What is an ORM? Pros and cons?**
Object Relational Mapper: tables as classes, rows as objects, SQL generated for you. Pros: less SQL, safer from injection, switch databases easily. Cons: can hide slow queries (like N+1), and complex queries are sometimes easier in raw SQL.

**17. Engine vs Session in SQLAlchemy?**
The engine manages connections to the database (one per app). A session is a unit of work: you query, add and change objects, then `commit` (one per request).

**18. Why a new session per request, and why `yield` in `get_db`?**
Sessions aren't safe to share between concurrent requests. `yield` gives the session to the endpoint and the `finally` closes it after the response, even on errors, so connections are never leaked.

**19. What is dependency injection in FastAPI?**
Endpoints declare what they need with `Depends(...)` (a DB session, the current user), and FastAPI builds those values, caches them per request, and runs cleanup. It makes code reusable and easy to test (dependencies can be overridden).

**20. What happens if you forget `db.commit()`?**
With `autocommit=False`, nothing is saved; the changes are discarded when the session closes.

**21. Primary key vs foreign key?**
A primary key uniquely identifies a row. A foreign key is a column that references another table's primary key (`todos.owner_id` → `users.id`), linking rows across tables.

**22. Why doesn't `create_all` update tables? What do you use instead?**
It only creates missing tables. Schema changes are done with **migrations**, using **Alembic**: `alembic revision --autogenerate`, then `alembic upgrade head`.

**23. What's in an Alembic migration?**
An `upgrade()` (apply the change, e.g. `op.add_column`), a `downgrade()` (undo it), its `revision` id and its `down_revision` (the previous one). Alembic records the current revision in the `alembic_version` table.

**24. SQLite vs PostgreSQL?**
SQLite is a file, zero setup, one writer at a time: great for learning, tests and small apps. PostgreSQL is a server built for many concurrent users: the usual production choice. With SQLAlchemy, switching is mostly changing the URL.

**25. How do you avoid SQL injection?**
Never build SQL by joining strings with user input. Use the ORM or parameterized queries (`text("... WHERE id = :id")` with parameters), which send values separately from the SQL.

## 5. Interview questions: authentication and security

**26. Authentication vs authorization?**
Authentication: who are you (login, token check). Authorization: what you're allowed to do (owner checks, roles like admin).

**27. How should passwords be stored?**
Never in plain text. Store a slow, salted hash (bcrypt, argon2). At login, hash the attempt and compare with `verify`.

**28. What is a salt?**
Random data added to each password before hashing, stored inside the hash. Identical passwords get different hashes, and precomputed rainbow tables don't work.

**29. What's inside a JWT?**
Three Base64URL parts: header (algorithm), payload (claims like `sub`, `exp`, `role`), and signature (HMAC of the first two with the secret key). The payload is readable by anyone; the signature makes it tamper-proof.

**30. How does the server verify a JWT?**
It recomputes the signature over `header.payload` with its secret and compares; then checks `exp`. Any mismatch or expiry raises an error → 401.

**31. Can you log out a JWT?**
Not by itself: it's stateless and stays valid until `exp`. Use short-lived access tokens, refresh tokens, and a server-side blocklist (by `jti`) if you need instant revocation.

**32. Access token vs refresh token?**
The access token is short-lived and sent on every request. The refresh token is long-lived, stored more safely, and used only to get new access tokens.

**33. HS256 vs RS256?**
HS256 signs and verifies with one shared secret. RS256 signs with a private key and verifies with a public key, so many services can verify tokens without being able to create them.

**34. Where should a browser keep a JWT?**
An `HttpOnly`, `Secure`, `SameSite` cookie (JavaScript can't read it, so XSS can't steal it), or in memory. `localStorage` is readable by any script on the page.

**35. What does `OAuth2PasswordBearer` do?**
It's a dependency that extracts the token from the `Authorization: Bearer` header (401 if missing) and tells the OpenAPI docs where the login URL is, which enables the Authorize button.

**36. Why is the login endpoint a form?**
The OAuth2 password flow specifies `username` and `password` as form fields. FastAPI's `OAuth2PasswordRequestForm` reads them (needs `python-multipart`).

**37. 401 vs 403?**
401: not authenticated (no or invalid credentials). 403: authenticated but not permitted.

**38. Why return 404 instead of 403 for someone else's todo?**
So users can't discover which ids exist. Filtering by `owner_id` makes other people's items look like they don't exist.

**39. What is CORS?**
A browser rule that blocks JavaScript on one origin from calling an API on another unless the API allows it. In FastAPI: `CORSMiddleware` with `allow_origins=[...]`.

**40. Where do secrets like `SECRET_KEY` go?**
In environment variables (or a secrets manager), never in code or Git.

## 6. Interview questions: testing and deployment

**41. How do you test a FastAPI app?**
With pytest and `TestClient(app)`, which calls the app in memory. Use a separate test database and `app.dependency_overrides` to replace `get_db` and `get_current_user`.

**42. What is a pytest fixture?**
A function that prepares data or resources for tests, requested by name as an argument. With `yield`, cleanup runs after the test.

**43. Unit vs integration test?**
Unit: one function in isolation (`authenticate_user`). Integration: several parts together through the API (POST, then check the database).

**44. How do you test an async function?**
Mark the test `@pytest.mark.asyncio`, make it `async def`, and `await` the function (needs `pytest-asyncio`).

**45. How do you test that a function raises an error?**
`with pytest.raises(HTTPException) as excinfo:` around the call, then check `excinfo.value.status_code`.

**46. How do you run FastAPI in production?**
Uvicorn without `--reload`, on `--host 0.0.0.0 --port $PORT`, often with several workers (`--workers` or Gunicorn with `UvicornWorker`), behind HTTPS, with a managed database and secrets in environment variables.

**47. Why `0.0.0.0` instead of `127.0.0.1`?**
`127.0.0.1` only accepts connections from the same machine; `0.0.0.0` listens on all interfaces so outside traffic can reach the app.

**48. What does a health-check endpoint do?**
A simple endpoint like `GET /healthy` → `{"status": "Healthy"}` that load balancers and hosting platforms ping to know the app is up.

**49. How would you containerise the app?**
A `Dockerfile` based on `python:3.x-slim`: copy `requirements.txt`, `pip install`, copy the code, `CMD uvicorn TodoApp.main:app --host 0.0.0.0 --port 8000`. Run the database as another container or a managed service.

**50. How do you serve HTML from FastAPI?**
`Jinja2Templates` + `TemplateResponse("page.html", {"request": request, ...})`, static files with `app.mount("/static", StaticFiles(directory=...))`, and `RedirectResponse` for redirects.

Test yourself:

::: quiz
? A dynamic route `/items/{name}` is declared before `/items/latest`. What does `GET /items/latest` hit?
+ The dynamic route, with name = "latest"
- The /items/latest route
- 404
> First match wins; put fixed paths first.
? Which status code means "you're logged in but not allowed"?
- 401
+ 403
- 422
> 401 = not authenticated, 403 = not authorized.
? What makes a JWT tamper-proof?
- Base64 encoding
+ The signature computed with the server's secret key
- The `exp` claim
> Anyone can read and re-encode the payload, but not re-sign it.
? How do tests avoid touching the real database?
+ A separate test database and `app.dependency_overrides[get_db]`
- They delete the real database first
- FastAPI does it automatically
> Override the dependency that provides sessions.
? You add a column to a model in production. What do you run?
- Restart the server so `create_all` adds it
+ An Alembic migration (`alembic upgrade head`)
- Delete the database
> `create_all` never alters existing tables.
? Where should `SECRET_KEY` live in production?
- Hard-coded in auth.py
+ In an environment variable or secrets manager
- In the JWT payload
> Never in code, Git or tokens.
:::

## 6b. Interview questions: beyond the course

These cover the "Beyond the course" stations.

**51. How do you read a request header in FastAPI?**
`x_api_key: Annotated[str | None, Header()] = None`. Underscores become hyphens, so it reads `X-API-Key`.

**52. How do you set a cookie, and which flags matter?**
`response.set_cookie(key, value, httponly=True, secure=True, samesite="lax", max_age=...)`. HttpOnly blocks JavaScript (XSS), Secure means HTTPS only, SameSite limits cross-site sending (CSRF).

**53. JWT in localStorage or an HttpOnly cookie?**
localStorage is readable by any injected script (XSS) but has no CSRF risk. An HttpOnly cookie can't be read by scripts but is sent automatically, so it needs SameSite and possibly a CSRF token.

**54. What is CORS and how do you fix a CORS error?**
A browser rule that blocks a page from reading responses from another origin unless the server allows it. Add `CORSMiddleware` with the exact frontend origins. It doesn't protect the API from non-browser clients.

**55. Middleware vs dependency?**
Middleware runs for every request (logging, CORS, timing). A dependency runs only for endpoints that declare it (auth, DB session) and appears in `/docs`.

**56. When do you use `async def` vs `def`?**
`async def` when everything slow inside is awaited with async libraries. Plain `def` for blocking libraries (sync SQLAlchemy, `requests`); FastAPI runs those in a thread pool. Blocking code inside `async def` freezes the event loop.

**57. BackgroundTasks vs Celery?**
`BackgroundTasks` runs small jobs after the response in the same process: no retries, lost on restart. Celery/RQ with Redis runs jobs in separate workers with retries and scheduling.

**58. What is `lifespan`?**
An async context manager passed to `FastAPI(lifespan=...)`: code before `yield` runs once at startup, code after at shutdown. It replaces the deprecated `on_event`.

**59. How do you stop an endpoint leaking `hashed_password`?**
Return through an output model: `response_model=UserOut` with `from_attributes=True`, listing only safe fields.

**60. How do you handle file uploads safely?**
`UploadFile` (needs `python-multipart`), check content type and size, generate your own filename instead of trusting `file.filename`, and store files in object storage like S3 in production.

**61. How do you give all errors one JSON shape?**
`@app.exception_handler(...)` for your own exceptions, `RequestValidationError` (422s), Starlette's `HTTPException` and a catch-all `Exception` that logs the traceback but returns a generic message.

**62. How do you manage configuration and secrets?**
`pydantic-settings` `BaseSettings` reading environment variables and a git-ignored `.env`, with required fields so the app won't start without them. Commit `.env.example`. Rotate any leaked secret.

**63. Offset vs cursor pagination?**
Offset (`?page=3&size=20`) is simple but slow on deep pages and shifts when rows are added. Cursor (`?after_id=1450`) is fast and stable, used for feeds and infinite scroll.

**64. How would you rate limit the login endpoint?**
`slowapi` with `@limiter.limit("5/minute")` per IP, returning 429. With several workers, store counters in Redis. Edge limits (Nginx, Cloudflare) help too.

**65. When would you use WebSockets?**
For live two-way communication: chat, notifications, live dashboards. Use `@app.websocket`; with several workers, broadcast through Redis pub/sub. For one-way server→client updates, Server-Sent Events are simpler.

## 7. Turn the Todo app into a portfolio project

The course app is a solid base. These upgrades show an interviewer you understand *why*, not just *how*:

1. **Response models** for users and todos, so `hashed_password` never leaves the server.
2. **Real authorization**: everyone signs up as `user`; return **403** for non-admins; owner check on the edit page.
3. **Secrets and config** from environment variables (`pydantic-settings`), with a `.env.example` in the repo.
4. **Refresh tokens** and an `HttpOnly` cookie set by the server.
5. **Validation**: `EmailStr` for email, password length rules, unique username/email checked with a clean **409 Conflict** instead of a 500.
6. **One `get_db`** in `database.py` instead of a copy in every router.
7. **Pagination and filters**: `GET /todos?complete=false&limit=20&offset=0`.
8. **Tests for the failure cases** (non-admin, someone else's todo, expired token) and a coverage report (`pytest --cov`).
9. **Docker + docker-compose** (app + Postgres), and **GitHub Actions** running the tests on every push.
10. **A README** with a screenshot, the live link, the stack, and how to run it locally.

::: remember
- Know the flow cold: request → route match → dependencies (`get_db`, `get_current_user`) → validation → your code → response model → status code.
- Be able to explain: path vs query, 401 vs 403 vs 404 vs 422, session per request, hashing with salt, how JWT signatures work, migrations, dependency overrides in tests, production settings.
- A portfolio version of the Todo app with the 10 upgrades above beats a dozen tutorial clones.
:::
