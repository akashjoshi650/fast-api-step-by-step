::: learn
- Why one big `main.py` becomes a problem
- How `APIRouter` works, and what `prefix` and `tags` do
- How `app.include_router(...)` plugs each router into the app
- The final folder layout of the Todo app, and how the imports work (including `from .auth import ...`)
:::

By now `main.py` has todo endpoints, and the next stations add sign-up, login, an admin area and user settings. One file with 20 endpoints is hard to read, and two people can't work on it without clashing. **Routers** let you split the app into files by topic.

## 1. APIRouter: a mini app

An `APIRouter` works exactly like `app`: you put `@router.get(...)`, `@router.post(...)` on functions. The only difference is that a router doesn't run by itself; it gets **plugged into** the real app.

```python
# routers/auth.py
from fastapi import APIRouter

router = APIRouter(
    prefix='/auth',
    tags=['auth']
)


@router.post("/")
async def create_user(...):
    ...


@router.post("/token")
async def login_for_access_token(...):
    ...
```

- **`prefix='/auth'`** is stuck in front of every path in this file: `@router.post("/token")` becomes **`POST /auth/token`**.
- **`tags=['auth']`** groups these endpoints under an **auth** heading in `/docs`, so Swagger isn't one long list.

::: analogy Think of it like departments in a hospital
The hospital (`app`) has one entrance. Inside, each department (router) handles its own patients: Cardiology, Orthopaedics, Admin. The prefix is the department's corridor: room 12 in Cardiology is `/cardiology/12`. The tags are the signboards.
:::

## 2. Plugging routers into main.py

```python
from fastapi import FastAPI
import models
from database import engine
from routers import auth, todos, admin, users

app = FastAPI()

models.Base.metadata.create_all(bind=engine)

app.include_router(auth.router)
app.include_router(todos.router)
app.include_router(admin.router)
app.include_router(users.router)
```

`main.py` is now tiny: create the app, create the tables, include the routers. **`app.include_router(auth.router)`** copies every endpoint from that router into the app, with its prefix and tags.

See how the prefix and the path combine:

[[demo:routermap]]

## 3. The four routers of the Todo app

| File | `prefix` | `tags` | Endpoints |
|---|---|---|---|
| `routers/auth.py` | `/auth` | auth | `POST /auth/` sign up · `POST /auth/token` log in |
| `routers/todos.py` | *(none)* | *(none)* | `GET /` · `GET /todo/{id}` · `POST /todo` · `PUT /todo/{id}` · `DELETE /todo/{id}` |
| `routers/admin.py` | `/admin` | admin | `GET /admin/todo` · `DELETE /admin/todo/{id}` |
| `routers/users.py` | `/user` | user | `GET /user/` · `PUT /user/password` |

`todos.py` uses a plain `router = APIRouter()` with no prefix, so its paths stay exactly as written (`/`, `/todo/...`). In `/docs` they show under **default**.

## 4. The final folder

```text
TodoApp/
├── __init__.py
├── main.py
├── database.py
├── models.py
├── todosapp.db
└── routers/
    ├── __init__.py
    ├── auth.py
    ├── todos.py
    ├── admin.py
    └── users.py
```

**`routers/__init__.py`** (empty) makes `routers` a package, so `from routers import auth, todos, admin, users` works.

## 5. How the imports work

Inside a router file you'll see two kinds of imports:

```python
from models import Todos            # absolute: models.py in the folder you started uvicorn from
from database import SessionLocal   # absolute, same idea
from .auth import get_current_user  # relative: auth.py in the SAME folder as this file (routers/)
```

- **`from models import Todos`** works because you run `uvicorn main:app --reload` from inside `TodoApp`, so Python looks for `models.py` there.
- **`from .auth import ...`**: the **dot** means "from this package" (the `routers` folder). `todos.py`, `admin.py` and `users.py` all borrow `get_current_user` from `auth.py` this way.

::: warn Common error: ModuleNotFoundError: No module named 'models'
You started Uvicorn from the wrong folder (for example from `Project 3` instead of `Project 3/TodoApp`). `cd` into `TodoApp` and run `uvicorn main:app --reload` again.
:::

::: tip Each router repeats get_db
In the course, every router file has its own copy of `get_db()` and `db_dependency`. It works, but in a real project you'd put `get_db` once in `database.py` (or a `deps.py`) and import it everywhere. Less copy-paste, one place to change.
:::

::: quiz
? A router has `prefix='/admin'` and an endpoint `@router.get("/todo")`. What's the full path?
- `/todo`
+ `/admin/todo`
- `/todo/admin`
> The prefix goes in front of every path in that router.
? What do `tags` change?
- The URL
+ How endpoints are grouped in /docs
- Who's allowed to call them
> Tags are only for documentation grouping.
? What does `from .auth import get_current_user` mean inside `routers/todos.py`?
+ Import from `auth.py` in the same package (the `routers` folder)
- Import from a hidden file called `.auth`
- Import from the folder above
> A leading dot is a relative import from the current package.
? You add a new router file but forget `app.include_router(...)`. What happens?
- FastAPI finds it automatically
+ Its endpoints don't exist: requests get 404 and /docs doesn't show them
- The server won't start
> Nothing is registered until you include the router.
:::

::: remember
- `APIRouter` = a mini app in its own file; plug it in with `app.include_router(router)`.
- `prefix` goes in front of every path; `tags` group endpoints in /docs.
- Todo app routers: `auth` (/auth), `todos` (no prefix), `admin` (/admin), `users` (/user).
- `routers/__init__.py` makes the folder a package; `from .auth import ...` is a relative import.
- Run Uvicorn from inside `TodoApp` so `models` and `database` can be found.
:::
