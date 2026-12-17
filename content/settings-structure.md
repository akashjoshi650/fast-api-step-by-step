::: learn
- Moving `SECRET_KEY` and the database URL out of code with **pydantic-settings** and a `.env` file
- Proper **logging** instead of `print`
- A **project layout** that scales past the course's Todo app
- **API versioning** with `/api/v1`
- Making `/docs` look professional: tags, descriptions, examples, and hiding it in production
:::

The course hard-codes `SECRET_KEY` in `auth.py` and the database URL in `database.py`. That's fine for learning, but it's the first thing a reviewer notices in a portfolio repo. This station shows how real projects are organised.

## 1. Settings with pydantic-settings

```bash
pip install pydantic-settings
```

`app/core/config.py`:

```python
from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_name: str = "Todo API"
    environment: str = "development"        # development / production
    database_url: str = "sqlite:///./todosapp.db"
    secret_key: str                          # required: no default
    algorithm: str = "HS256"
    access_token_expire_minutes: int = 20
    cors_origins: list[str] = ["http://localhost:5173"]


@lru_cache
def get_settings() -> Settings:
    return Settings()
```

`.env` (in the project root, **never committed**):

```bash
SECRET_KEY=8f3c1d2a9b7e4f60a1c2d3e4f5a6b7c8
DATABASE_URL=postgresql://postgres:pass@localhost/TodoApplicationDatabase
ENVIRONMENT=development
CORS_ORIGINS=["http://localhost:5173"]
```

- **`BaseSettings`** is a Pydantic model that fills its fields from **environment variables** (and the `.env` file). Names match case-insensitively: `SECRET_KEY` fills `secret_key`.
- It **validates types**: `ACCESS_TOKEN_EXPIRE_MINUTES=abc` fails at startup, not in the middle of a request.
- **`secret_key: str`** with no default means the app **refuses to start** if it's missing. That's good: better than silently running with a weak key.
- **`@lru_cache`** builds the settings once and reuses them.

Using it:

```python
from app.core.config import get_settings
settings = get_settings()

engine = create_engine(settings.database_url)
jwt.encode(payload, settings.secret_key, algorithm=settings.algorithm)
```

Add to `.gitignore`:

```text
.env
*.db
__pycache__/
fastapienv/
```

And commit a **`.env.example`** with fake values, so others know which variables to set.

::: warn Already pushed a secret?
Removing it in a new commit isn't enough: it's still in the Git history, and bots scan GitHub for keys within minutes. **Rotate it** (make a new `SECRET_KEY` / new database password), then remove it from the code.
:::

Generate a strong key with: `python -c "import secrets; print(secrets.token_hex(32))"`.

In tests, override settings just like `get_db`: `app.dependency_overrides[get_settings] = lambda: Settings(secret_key="test", database_url="sqlite:///./test.db")`, if you take settings through `Depends(get_settings)`.

## 2. Logging instead of print

`print` has no time, no level, and you can't turn it off in production. Python's `logging` module fixes all of that:

```python
# app/core/logging.py
import logging


def setup_logging(level: str = "INFO"):
    logging.basicConfig(
        level=level,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
```

```python
# in any module
import logging
logger = logging.getLogger(__name__)

logger.debug("Token payload: %s", payload)          # only when debugging
logger.info("User %s logged in", user.username)
logger.warning("Failed login for %s", username)
logger.error("Payment API returned %s", r.status_code)
logger.exception("Unexpected error")                 # inside except: adds the traceback
```

| Level | Use for |
|---|---|
| `DEBUG` | details while developing |
| `INFO` | normal events: startup, login, order placed |
| `WARNING` | something odd but handled: failed login, retry |
| `ERROR` | something failed |

::: tip Logging rules people get wrong
- **Never log passwords, tokens or full card numbers.**
- Use `logger.info("User %s", name)`, not an f-string: the message is only built if that level is on.
- In production, many teams log **JSON** (one object per line) so tools like Grafana Loki, Datadog or CloudWatch can search by field. Libraries: `structlog`, `python-json-logger`.
:::

## 3. A layout that scales

The course's Todo app is flat (`main.py`, `models.py`, `routers/`). That's perfect for its size. Bigger apps usually look like this:

```text
todo-api/
├── app/
│   ├── main.py              # create app, add middleware, include routers
│   ├── core/
│   │   ├── config.py        # Settings
│   │   ├── security.py      # hashing, create/verify JWT
│   │   └── logging.py
│   ├── db/
│   │   ├── session.py       # engine, SessionLocal, get_db
│   │   └── base.py          # Base
│   ├── models/              # SQLAlchemy tables
│   │   ├── user.py
│   │   └── todo.py
│   ├── schemas/             # Pydantic models (UserCreate, UserOut, TodoOut ...)
│   │   ├── user.py
│   │   └── todo.py
│   ├── api/
│   │   ├── deps.py          # db_dependency, user_dependency, admin_dependency
│   │   └── v1/
│   │       ├── auth.py
│   │       ├── todos.py
│   │       └── users.py
│   └── services/            # business logic, no FastAPI imports
│       └── todo_service.py
├── alembic/
├── tests/
├── .env.example
├── Dockerfile
└── requirements.txt
```

The important ideas:

- **`models/` vs `schemas/`**: database tables and API shapes are different things, kept apart.
- **Routers stay thin**: read the request, call a service, return the result.
- **`services/`** holds the real logic ("a user can't have more than 100 open todos"). It doesn't import FastAPI, so it's easy to unit test and reuse from a CLI or a worker.

::: analogy Think of it like a restaurant
The **router** is the waiter: takes the order, brings the plate. The **service** is the kitchen: does the actual cooking. The **models** are the pantry. A waiter who also cooks works in a tiny café, but not in a 200-seat restaurant.
:::

## 4. API versioning

Once a mobile app is using your API, you can't change response shapes freely: old app versions would break. Put a version in the URL:

```python
# app/main.py
from app.api.v1 import auth, todos, users

app.include_router(auth.router,  prefix="/api/v1")
app.include_router(todos.router, prefix="/api/v1")
app.include_router(users.router, prefix="/api/v1")
```

URLs become `/api/v1/todos/...`. A breaking change later goes into `/api/v2` while v1 keeps working for a while.

## 5. Professional /docs

```python
app = FastAPI(
    title="Todo API",
    version="1.0.0",
    description="Manage personal todos. Log in at `/api/v1/auth/token`.",
    docs_url=None if settings.environment == "production" else "/docs",
    redoc_url=None,
)


@router.post("/todo", status_code=201, summary="Create a todo",
             response_description="The created todo")
async def create_todo(...):
    """Create a todo for the logged-in user.

    - **priority**: 1 (low) to 5 (high)
    """
```

- `title`, `version`, `description` show at the top of `/docs`.
- The **docstring** becomes the endpoint's description (Markdown works).
- `tags=[...]` on routers group endpoints, as in the course.
- `docs_url=None` hides the docs in production if the API is private. For public APIs, keep them on: they're a feature.
- `deprecated=True` on a route shows it crossed out.

The OpenAPI schema at `/openapi.json` can also **generate a typed client** for your React app (tools like `openapi-typescript` or `orval`), so frontend and backend never disagree about field names.

::: quiz
? What happens if `secret_key: str` has no default and SECRET_KEY isn't set?
- It becomes an empty string
+ The app fails to start with a validation error
- FastAPI generates a random key
> A missing required setting is caught at startup, which is much safer than running with a weak or empty key.
? Which file should be committed to Git?
- `.env`
+ `.env.example` with fake values
- Both
> `.env` holds real secrets. `.env.example` documents which variables are needed.
? You accidentally pushed your real SECRET_KEY. What's the right fix?
- Delete the line and push again
+ Generate a new key (rotate it), then remove it from the code
- Make the repo private
> The old key stays in history and may already be copied. Rotating makes the leaked one useless.
? In a layered project, where does "a user can't have more than 100 open todos" belong?
- In the SQLAlchemy model
+ In a service function
- In main.py
> Business rules live in services so routers stay thin and the logic is testable on its own.
? Why put `/api/v1` in your URLs?
- It makes requests faster
+ So you can release breaking changes as v2 without breaking existing clients
- FastAPI requires it
> Versioning lets old mobile apps keep working while new clients move on.
:::

::: remember
- Secrets and URLs go in environment variables, read with `pydantic-settings`. `.env` is git-ignored; `.env.example` is committed.
- A leaked secret must be **rotated**, not just deleted.
- `logging` with levels, never `print`; never log passwords or tokens.
- Separate `models/`, `schemas/`, `api/`, `services/`, `core/` once the app grows. Version with `/api/v1`.
:::
