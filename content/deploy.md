::: learn
- What "deploying" means, and what changes between your laptop and a server
- Putting the project on **GitHub** with Git: the commands you actually need
- Preparing the app: `requirements.txt`, environment variables, the database URL
- Deploying to **Render**: a web service, a PostgreSQL database, build and start commands
- Production settings: `--host 0.0.0.0`, `$PORT`, workers, HTTPS, CORS, and other options (Docker, Railway)
:::

The course ends by putting the Todo app on the internet. The course folder has no extra code for this part, so this station collects the steps and the reasons behind them, using the Todo app from Project 5.

## 1. Laptop vs server

| On your laptop | On a server |
|---|---|
| `uvicorn TodoApp.main:app --reload` | no `--reload`; started by the platform |
| listens on `127.0.0.1` (only your PC) | must listen on `0.0.0.0` (everyone) |
| port 8000 | the port the platform gives you (`$PORT`) |
| SQLite file `todosapp.db` | a managed **PostgreSQL** database (files on free servers can be wiped on restart) |
| `SECRET_KEY` in the code | `SECRET_KEY` in an **environment variable** |
| `http://` | `https://` (the platform adds it) |

::: analogy Think of it like moving from a home kitchen to a cloud kitchen
At home you cook for yourself, with ingredients wherever you left them. In a cloud kitchen the recipe must be written down exactly (`requirements.txt`), the pantry is a proper store room (PostgreSQL), the door faces the street (`0.0.0.0`), and the safe's code isn't written on the wall (environment variables).
:::

## 2. Git and GitHub in five minutes

Hosting platforms pull your code from GitHub, so the project needs to be in a repository.

```bash
cd "Project 5"
git init                              # start tracking this folder
git add .                             # stage every file
git commit -m "Todo app with FastAPI" # save a snapshot
git branch -M main
git remote add origin https://github.com/<you>/fastapi-todo.git
git push -u origin main               # upload to GitHub
```

| Command | Does |
|---|---|
| `git status` | what changed since the last commit |
| `git add <file>` / `git add .` | choose what goes into the next commit |
| `git commit -m "..."` | save a snapshot with a message |
| `git push` | send commits to GitHub |
| `git pull` | get commits from GitHub |
| `git log --oneline` | list commits |

Add a **`.gitignore`** so junk and secrets never get uploaded:

```text
__pycache__/
*.pyc
fastapienv/
.env
*.db
```

`*.db` keeps `todosapp.db` and `testdb.db` (with real users' data) out of GitHub. `fastapienv/` is your virtual environment: the server builds its own.

## 3. requirements.txt

The server installs exactly what's listed here. The course's file:

```text
bcrypt==4.0.1
cryptography
fastapi
psycopg2-binary
PyMySQL
python-jose
python-multipart
SQLAlchemy
uvicorn
passlib
pytest
httpx
pytest-asyncio
aiofiles
jinja2
```

Make your own from your environment with `pip freeze > requirements.txt` (that pins exact versions, which is safer: the server gets what you tested with). Make sure `psycopg2-binary` is there for PostgreSQL.

## 4. Settings from environment variables

An **environment variable** is a setting given to the program from outside, by the platform, so it isn't in your code or on GitHub.

```python
# database.py
import os

SQLALCHEMY_DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./todosapp.db")

if SQLALCHEMY_DATABASE_URL.startswith("postgres://"):
    SQLALCHEMY_DATABASE_URL = SQLALCHEMY_DATABASE_URL.replace("postgres://", "postgresql://", 1)

connect_args = {"check_same_thread": False} if SQLALCHEMY_DATABASE_URL.startswith("sqlite") else {}
engine = create_engine(SQLALCHEMY_DATABASE_URL, connect_args=connect_args)
```

```python
# routers/auth.py
import os

SECRET_KEY = os.environ["SECRET_KEY"]
```

- **`os.getenv("DATABASE_URL", default)`**: use the platform's database if it's set, otherwise SQLite on your laptop. Same code everywhere.
- **`postgres://` → `postgresql://`**: some platforms give URLs starting with `postgres://`, which SQLAlchemy 1.4+ refuses. One `replace` fixes it.
- **`check_same_thread`** only for SQLite (see the Postgres station).
- **`os.environ["SECRET_KEY"]`**: crash loudly at start-up if it's missing, rather than running with no key.

On your laptop you can put them in a **`.env`** file (never committed) and load it with `python-dotenv`, or just set them in the terminal: `set SECRET_KEY=...` (Windows CMD) / `export SECRET_KEY=...` (Mac/Linux).

## 5. Deploying on Render

**Render** is a hosting platform with a free plan, and it's what many FastAPI tutorials use. (Free plans and limits change; check render.com for the current ones.)

**A. Create the database**

1. Render dashboard → **New → PostgreSQL**. Give it a name, pick the free plan, create.
2. Copy its **Internal Database URL** (used by services inside Render).
3. Tables: `create_all` in `main.py` creates them on first start, or run `alembic upgrade head` (with `sqlalchemy.url` pointing to this database).

**B. Create the web service**

1. **New → Web Service** → connect your GitHub repo.
2. **Runtime**: Python 3.
3. **Build command**: `pip install -r requirements.txt`
4. **Start command**:

```bash
uvicorn TodoApp.main:app --host 0.0.0.0 --port $PORT
```

5. **Environment variables**: `DATABASE_URL` = the internal URL from step A, `SECRET_KEY` = a new random key (`openssl rand -hex 32`), and if needed `PYTHON_VERSION` = the version you use locally.
6. **Create Web Service**. Render builds, starts, and gives you `https://<name>.onrender.com`. Open `/docs` there: it's your API, live.

What the start command means:

- **`TodoApp.main:app`**: the same as on your laptop (run from the repo root, the folder above `TodoApp`). That's also why `directory="TodoApp/templates"` and `"TodoApp/static"` keep working.
- **`--host 0.0.0.0`**: listen on every network interface, so requests from outside the machine reach the app. `127.0.0.1` would only accept requests from inside the server itself.
- **`--port $PORT`**: Render tells your app which port to use in the `PORT` variable.
- **No `--reload`**: that's for development. In production the platform restarts the app when you push new code (**auto-deploy** on every `git push`).

::: warn Free-tier surprises
- **Sleeping**: free web services go to sleep after a while without traffic; the first request after that takes several seconds while it wakes up.
- **No permanent disk**: if you stay on SQLite, the `.db` file can be wiped on every deploy or restart. That's why we use PostgreSQL.
- **Free databases can expire** after a set time on some plans. Back up anything you care about.
:::

## 6. Other production details

**Workers.** One Uvicorn process handles many requests thanks to `async`, but uses one CPU core. For more, run several processes:

```bash
uvicorn TodoApp.main:app --host 0.0.0.0 --port $PORT --workers 4
# or the classic setup:
gunicorn TodoApp.main:app -k uvicorn.workers.UvicornWorker -w 4 -b 0.0.0.0:$PORT
```

**CORS.** If a frontend on a **different** domain (say a React app on Vercel) calls your API, the browser blocks it unless the API allows that origin:

```python
from fastapi.middleware.cors import CORSMiddleware

app.add_middleware(
    CORSMiddleware,
    allow_origins=["https://my-todo-frontend.vercel.app"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
```

Project 5 doesn't need this: its pages and API are on the same domain.

**HTTPS.** Render (and Railway, Fly, etc.) gives you HTTPS automatically. Always use it: without it, passwords and JWTs travel as readable text.

**Hide the docs?** `/docs` is public by default. For a private API: `app = FastAPI(docs_url=None, redoc_url=None)`.

**Health checks.** The `/healthy` endpoint from Project 4 is exactly what platforms ping to know your app is alive (Render: **Health Check Path** = `/healthy`).

## 7. Other ways to deploy

| Option | How | Good for |
|---|---|---|
| **Render / Railway** | connect GitHub, set start command and env vars | easiest start |
| **Docker** | `Dockerfile` → image → run anywhere (Render, Fly.io, AWS, a VPS) | same environment everywhere; see my [Docker notes](https://akashjoshi650.github.io/docker-step-by-step/) |
| **A VPS** (AWS EC2, DigitalOcean) | install Python, run Uvicorn behind **Nginx**, use `systemd` to keep it running | full control |
| **Serverless** (AWS Lambda + Mangum) | wrap the app in a handler | spiky, low traffic |

A minimal Dockerfile for this app:

```dockerfile
FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
CMD ["sh", "-c", "uvicorn TodoApp.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
```

::: quiz
? Why `--host 0.0.0.0` on a server?
+ So the app accepts connections from outside the machine, not only from itself
- It makes the app faster
- It turns on HTTPS
> `127.0.0.1` only listens to requests from the same machine.
? Why read `SECRET_KEY` from an environment variable?
- Environment variables are faster
+ So the key isn't in the code or on GitHub, and can differ per environment
- FastAPI requires it
> Anyone with the key can create admin tokens.
? Why not keep SQLite on a free hosting plan?
+ The server's files can be wiped on restart or redeploy, taking the database with them
- SQLite doesn't work on Linux
- SQLAlchemy can't connect to SQLite on servers
> Use a managed PostgreSQL database instead.
? What does `$PORT` in the start command come from?
- You type it in the code
+ The platform sets it, and the app must listen on it
- It's always 8000
> Render and similar platforms choose the port.
? A React app on another domain gets blocked calling your API. What's missing?
- A JWT
+ CORS middleware allowing that origin
- `--reload`
> Browsers block cross-origin requests unless the API allows them.
:::

::: remember
- Production: no `--reload`, `--host 0.0.0.0`, `--port $PORT`, PostgreSQL, HTTPS.
- Code on **GitHub** (with a `.gitignore` for `*.db`, `.env`, the venv); dependencies in `requirements.txt`.
- Secrets and URLs from **environment variables** (`os.getenv`); fix `postgres://` → `postgresql://`.
- Render: PostgreSQL + Web Service, build `pip install -r requirements.txt`, start `uvicorn TodoApp.main:app --host 0.0.0.0 --port $PORT`.
- Extras: `--workers`/Gunicorn, CORS for other domains, `/healthy` for health checks, Docker for portability.
:::
