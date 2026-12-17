# FastAPI, Station by Station

**Open the notes:** https://akashjoshi650.github.io/fast-api-step-by-step/

Beginner-friendly FastAPI notes that grow as I learn, following the Udemy course *FastAPI – The Complete Course*. Each chapter is a "station" on a metro map; stations I haven't written yet show as dashed "coming soon" stops. Live demos (including a pretend Books API you can send requests to in the browser), quizzes, and a "Things that broke" box for every real error I hit.

It's a Progressive Web App: it can be installed on a phone or computer and works offline.

## What's written so far

- Start Here
- FastAPI and Uvicorn: your first running app
- GET requests: path and query parameters
- POST, PUT, PATCH and DELETE
- Book class and Pydantic models
- Validating path and query parameters
- Status codes and HTTPException
- Project 3 (Todo app): Databases, SQLAlchemy and SQLite · Depends and CRUD · Routers · Users and password hashing · OAuth2 and JWT · Protecting routes · PostgreSQL / MySQL
- Alembic migrations (Project 3.5) · Testing with pytest (Project 4) · Full stack with Jinja templates (Project 5) · Git, GitHub and deploying · Cheat sheet and 65 interview questions
- Beyond the course (job-ready extras): Headers, cookies and the Request object · Forms, file uploads and response models · Middleware, CORS and error handling · Async vs sync, BackgroundTasks and lifespan · Settings, logging and project structure · Pagination, rate limits, caching, WebSockets and Docker

All 25 stations are written.

## Add a new station

1. Pick the station's `id` in `route.json` (or add a new entry there, in the order you want it on the map).
2. Write `content/<id>.md` in Markdown. Extra syntax (boxes, quizzes, demos) is listed at the top of `build.py`.
3. Run the build:

```bash
python3 build.py
```

That regenerates `chapters/*.html`, `manifest.json`, `search.json`, `data.js` and `sw.js`. The service worker cache name changes automatically, so installed apps pick up the update.

Needs Python 3 with `markdown` and `pygments` (`pip install markdown pygments`).

## Try it on your own computer

```bash
cd fastapi-station
python3 -m http.server 5191
```

Open http://localhost:5191. You can also double-click `index.html` to read it, but installing and offline mode only work from `https://` or `localhost`.

## How it's published

Every push to `main` runs `.github/workflows/deploy.yml`: it runs `build.py` and deploys the site to GitHub Pages. GitHub Pages must be set to **Settings → Pages → Source: GitHub Actions** (one time).

## Credits

The SQL playground uses [sql.js](https://github.com/sql-js/sql.js) (MIT) and the hashing demo uses [bcrypt.js](https://github.com/dcodeIO/bcrypt.js) (Apache-2.0). Licences are in `vendor/`.
