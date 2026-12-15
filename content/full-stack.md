::: learn
- How a FastAPI app can serve **web pages**, not just JSON
- **Jinja2 templates**: `{{ }}`, `{% %}`, loops, if/else, `include` and blocks
- Serving CSS and JavaScript with `StaticFiles` and `url_for`
- The page routes: `/auth/login-page`, `/todos/todo-page`, add and edit pages
- How the browser logs in, stores the JWT in a **cookie**, and sends it with `fetch`
- Every function in `base.js`, redirects with `RedirectResponse`, and logout
:::

This is **Project 5** of the course: the Todo API gets a **website** on top, with a login page, a list of todos, and add/edit pages, all served by the same FastAPI app. Same database, same routers, same JWT: now a person with a browser can use it, not just /docs.

## 1. Two kinds of endpoints in one app

| | API endpoints (Projects 3–4) | Page endpoints (Project 5) |
|---|---|---|
| Returns | JSON | an HTML page |
| Called by | `fetch` in JavaScript, Swagger, mobile apps | the browser, when you open a URL |
| Example | `POST /todos/todo` | `GET /todos/todo-page` |
| Login check | `Authorization: Bearer` header | the token in a **cookie** |

The pages are built on the **server** with templates (**server-side rendering**). Small JavaScript on each page then calls the API endpoints to save changes.

::: analogy Think of it like a restaurant with a counter and a dining room
The **API** is the takeaway counter: you order in a fixed format and get food in a box (JSON). The **pages** are the dining room: the same kitchen, but the food arrives plated on a table (HTML). One kitchen, two ways to serve.
:::

## 2. New folders and installs

```bash
pip install jinja2 aiofiles
```

- **`jinja2`**: the template engine.
- **`aiofiles`**: lets `StaticFiles` read files without blocking.

```text
Project 5/
└── TodoApp/
    ├── main.py, models.py, database.py, routers/, test/, alembic/
    ├── templates/
    │   ├── layout.html      ← shared head, CSS, scripts
    │   ├── navbar.html      ← top bar
    │   ├── login.html
    │   ├── register.html
    │   ├── todo.html        ← the list
    │   ├── add-todo.html
    │   └── edit-todo.html
    └── static/
        ├── css/  base.css, bootstrap.css
        └── js/   base.js, bootstrap.js, jquery-slim.js, popper.js
```

As in Project 4, run from the folder **above** `TodoApp`: `uvicorn TodoApp.main:app --reload`. That's also why paths say `directory="TodoApp/templates"`.

## 3. main.py: static files and a home redirect

```python
from fastapi import FastAPI, Request, status
from .models import Base
from .database import engine
from .routers import auth, todos, admin, users
from fastapi.staticfiles import StaticFiles
from fastapi.responses import RedirectResponse

app = FastAPI()

Base.metadata.create_all(bind=engine)

app.mount("/static", StaticFiles(directory="TodoApp/static"), name="static")


@app.get("/")
def test(request: Request):
    return RedirectResponse(url="/todos/todo-page", status_code=status.HTTP_302_FOUND)


@app.get("/healthy")
def health_check():
    return {'status': 'Healthy'}


app.include_router(auth.router)
app.include_router(todos.router)
app.include_router(admin.router)
app.include_router(users.router)
```

- **`app.mount("/static", StaticFiles(directory=...), name="static")`**: any URL starting with `/static/` is answered with a file from that folder: `/static/css/base.css` → `TodoApp/static/css/base.css`. `name="static"` lets templates build these URLs with `url_for`.
- **`RedirectResponse(url=..., status_code=302)`**: tells the browser "go to this other URL instead". **302 Found** is a temporary redirect. Opening `http://127.0.0.1:8000/` jumps to the todo page.

## 4. Jinja2 templates

A template is HTML with holes that Python fills in:

| Syntax | Means | Example |
|---|---|---|
| `{{ ... }}` | print a value | `{{ todo.title }}` |
| `{% ... %}` | logic: loops, ifs, includes | `{% for todo in todos %}` … `{% endfor %}` |
| `{% if %}` `{% else %}` `{% endif %}` | show something only sometimes | `{% if user %}Logout{% endif %}` |
| `{{ loop.index }}` | 1, 2, 3… inside a for loop | the row number |
| `{% include 'navbar.html' %}` | paste another template here | |
| `{% block content %}{% endblock %}` | a slot a child template can fill | |
| `{{ url_for('static', path='/css/base.css') }}` | build the URL for a static file | `/static/css/base.css` |

Jinja **escapes** values automatically: if a todo's title is `<script>alert(1)</script>`, it's shown as text, not run. That protects against XSS.

Type a template and some data, and see the HTML it produces:

[[demo:jinja]]

### layout.html and navbar.html

```html
<!DOCTYPE html>
<html lang="en">
<head>
    <link rel="stylesheet" type="text/css" href="{{ url_for('static', path='/css/base.css') }}">
    <link rel="stylesheet" type="text/css" href="{{ url_for('static', path='/css/bootstrap.css') }}">
    <meta charset="UTF-8">
    <title>TodoApp</title>
</head>
<body>

  {% include 'navbar.html' %}

  {% block content %}

  {% endblock %}

    <script src="{{ url_for('static', path='/js/jquery-slim.js') }}"></script>
    <script src="{{ url_for('static', path='/js/popper.js') }}"></script>
    <script src="{{ url_for('static', path='/js/bootstrap.js') }}"></script>
    <script src="{{ url_for('static', path='/js/base.js') }}" defer></script>
</body>
</html>
```

Every page starts with `{% include 'layout.html' %}`, so the CSS, the navbar and the scripts are written once. **Bootstrap** is a CSS library that gives the cards, buttons and tables their look; `jquery-slim` and `popper` are what Bootstrap's JavaScript needs (for the mobile menu). `defer` on `base.js` means "run it after the page has loaded".

The navbar only shows **Home** and **Logout** when a user was passed to the template:

```html
{% if user %}
<li class="nav-item active">
  <a class="nav-link" href="/todos/todo-page">Home</a>
</li>
{% endif %}
...
{% if user %}
<li class="nav-item m-1">
  <a type="button" class="btn btn-outline-light text-white" onclick="logout()">Logout</a>
</li>
{% endif %}
```

### todo.html: the list

```html
{% for todo in todos %}
{% if todo.complete == False %}
<tr class="pointer">
    <td>{{loop.index}}</td>
    <td>{{todo.title}}</td>
    <td>
        <button onclick="window.location.href='edit-todo-page/{{todo.id}}'"
                type="button" class="btn btn-info">Edit</button>
    </td>
</tr>
{% else %}
<tr class="pointer alert alert-success">
    <td>{{loop.index}}</td>
    <td class="strike-through-td">{{todo.title}}</td>
    <td>
        <button onclick="window.location.href='edit-todo-page/{{todo.id}}'"
                type="button" class="btn btn-info">Edit</button>
    </td>
</tr>
{% endif %}
{% endfor %}
...
<a href="add-todo-page" class="btn btn-primary">Add a new todo!</a>
```

One table row per todo. Finished todos get a green row and a crossed-out title (`.strike-through-td { text-decoration: line-through; }` in `base.css`). The Edit button opens `edit-todo-page/<id>`.

### edit-todo.html: filling a form from the database

```html
<input type="text" class="form-control" name="title" value="{{todo.title}}" required>
<textarea name="description" class="form-control" rows="3" required>{{todo.description}}</textarea>
<select name="priority" class="form-control">
  <option {% if todo.priority == 1 %} selected="selected" {% endif %}>1</option>
  ...
  <option {% if todo.priority == 5 %} selected="selected" {% endif %}>5</option>
</select>
<input type="checkbox" class="form-check-input" name="complete" {% if todo.complete %} checked {% endif %}>
```

The current values are put straight into the form, so the user edits what's there.

## 5. Page routes in the routers

### auth.py: login and register pages

```python
from fastapi import Request
from fastapi.templating import Jinja2Templates

templates = Jinja2Templates(directory="TodoApp/templates")


@router.get("/login-page")
def render_login_page(request: Request):
    return templates.TemplateResponse("login.html", {"request": request})


@router.get("/register-page")
def render_register_page(request: Request):
    return templates.TemplateResponse("register.html", {"request": request})
```

- **`Jinja2Templates(directory=...)`**: where the templates are.
- **`templates.TemplateResponse("login.html", {...})`**: render that template with this data (the **context**) and send it as HTML.
- **`"request": request`** must always be in the context: Jinja needs it for `url_for`. (Newer FastAPI versions also accept `TemplateResponse(request, "login.html", {...})`.)

### todos.py: now with a prefix, plus the pages

```python
templates = Jinja2Templates(directory="TodoApp/templates")

router = APIRouter(
    prefix='/todos',
    tags=['todos']
)


def redirect_to_login():
    redirect_response = RedirectResponse(url="/auth/login-page", status_code=status.HTTP_302_FOUND)
    redirect_response.delete_cookie(key="access_token")
    return redirect_response


@router.get("/todo-page")
async def render_todo_page(request: Request, db: db_dependency):
    try:
        user = await get_current_user(request.cookies.get('access_token'))

        if user is None:
            return redirect_to_login()

        todos = db.query(Todos).filter(Todos.owner_id == user.get("id")).all()

        return templates.TemplateResponse("todo.html", {"request": request, "todos": todos, "user": user})

    except:
        return redirect_to_login()
```

- The todos router now has **`prefix='/todos'`**, so the API moves too: `GET /` → `GET /todos/`, `POST /todo` → `POST /todos/todo`. (The tests in Project 5 are updated to the new paths.)
- **`request.cookies.get('access_token')`**: a page request comes from the browser's address bar, which **can't** add an `Authorization` header. So the token travels in a **cookie** instead, and the page reads it from there.
- **`await get_current_user(token)`**: the same function as before, called directly with the token from the cookie. If the token is missing, fake or expired, it raises → the `except` sends the user to the login page.
- **`redirect_to_login()`**: redirect **and** delete the bad cookie, so the browser doesn't keep sending it.
- **`{"todos": todos, "user": user}`**: the data the template loops over, and the user for the navbar.

`/todos/add-todo-page` and `/todos/edit-todo-page/{todo_id}` work the same way: check the cookie, then render `add-todo.html` or `edit-todo.html` (the edit page also loads the todo by id).

::: warn Two things to tighten
1. **Bare `except:`** catches *every* error, even typos in your code, and quietly redirects to login. That makes bugs very hard to find. Better: `except HTTPException:` (or at least log the error).
2. **The edit page loads any todo by id**: `db.query(Todos).filter(Todos.id == todo_id).first()` has no `owner_id` filter, so you could open someone else's todo in the edit form (saving still fails, because the API checks the owner). Add `.filter(Todos.owner_id == user.get("id"))` and a "not found" case.
:::

## 6. The browser side: base.js

All the JavaScript lives in one file. Each part only runs if its form is on the page (`if (loginForm) {...}`).

### Logging in

```javascript
const loginForm = document.getElementById('loginForm');
if (loginForm) {
    loginForm.addEventListener('submit', async function (event) {
        event.preventDefault();

        const form = event.target;
        const formData = new FormData(form);

        const payload = new URLSearchParams();
        for (const [key, value] of formData.entries()) {
            payload.append(key, value);
        }

        const response = await fetch('/auth/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: payload.toString()
        });

        if (response.ok) {
            const data = await response.json();
            logout();                                                   // clear old cookies
            document.cookie = `access_token=${data.access_token}; path=/`;
            window.location.href = '/todos/todo-page';
        } else {
            const errorData = await response.json();
            alert(`Error: ${errorData.detail}`);
        }
    });
}
```

- **`event.preventDefault()`**: stop the browser's normal form submit (which would reload the page); we'll send it ourselves.
- **`URLSearchParams`** + `'Content-Type': 'application/x-www-form-urlencoded'`: send `username=...&password=...` as a **form**, because `/auth/token` uses `OAuth2PasswordRequestForm` (form fields, not JSON).
- **`document.cookie = 'access_token=...; path=/'`**: save the JWT in a cookie for the whole site. From now on, the browser sends it automatically with **every** request to this server, including page loads.
- Then go to the todo page, which reads that cookie.

Follow a login from form to page:

[[demo:cookieflow]]

### Adding, editing and deleting

```javascript
const response = await fetch('/todos/todo', {
    method: 'POST',
    headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${getCookie('access_token')}`
    },
    body: JSON.stringify({
        title: data.title,
        description: data.description,
        priority: parseInt(data.priority),
        complete: false
    })
});
```

- The **API** endpoints still expect `Authorization: Bearer`, so JavaScript reads the token out of the cookie with `getCookie` and puts it in the header.
- **`parseInt(data.priority)`**: form values are always text; the API wants a number.
- The edit form does the same with **`PUT /todos/todo/{id}`** (the id is taken from the end of the page URL) and `complete: data.complete === "on"` (a ticked checkbox sends `"on"`). The Delete button sends **`DELETE /todos/todo/{id}`**, then goes back to the list.

### Registering

```javascript
if (data.password !== data.password2) {
    alert("Passwords do not match");
    return;
}

const payload = {
    email: data.email,
    username: data.username,
    first_name: data.firstname,
    last_name: data.lastname,
    role: data.role,
    phone_number: data.phone_number,
    password: data.password
};

const response = await fetch('/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
if (response.ok) window.location.href = '/auth/login-page';
```

The form field names (`firstname`) are mapped to the API's names (`first_name`). The "confirm password" check happens in the browser before anything is sent.

### getCookie and logout

```javascript
function getCookie(name) {
    let cookieValue = null;
    if (document.cookie && document.cookie !== '') {
        const cookies = document.cookie.split(';');
        for (let i = 0; i < cookies.length; i++) {
            const cookie = cookies[i].trim();
            if (cookie.substring(0, name.length + 1) === (name + '=')) {
                cookieValue = decodeURIComponent(cookie.substring(name.length + 1));
                break;
            }
        }
    }
    return cookieValue;
}

function logout() {
    const cookies = document.cookie.split(";");
    for (let i = 0; i < cookies.length; i++) {
        const cookie = cookies[i];
        const eqPos = cookie.indexOf("=");
        const name = eqPos > -1 ? cookie.substr(0, eqPos) : cookie;
        document.cookie = name + "=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/";
    }
    window.location.href = '/auth/login-page';
}
```

- `document.cookie` is one string like `"access_token=eyJ...; theme=dark"`. `getCookie` splits it on `;` and finds the one that starts with `access_token=`.
- **Logout** deletes cookies by setting their expiry to a date in the past, then goes to the login page. The JWT itself still exists until it expires (see the JWT station), but the browser no longer has it.

::: tip A safer cookie
Because JavaScript writes the cookie, any script on the page can also read it. The stronger pattern is for the **server** to set it in the login response: `response.set_cookie("access_token", token, httponly=True, secure=True, samesite="lax")`. `httponly` hides it from JavaScript, `secure` sends it only over HTTPS, `samesite` stops other sites from sending it. (Then the API endpoints would read the cookie too, instead of the header.)
:::

## 7. Full request flow

1. Open `/` → **302** to `/todos/todo-page`.
2. No cookie → `get_current_user` fails → **302** to `/auth/login-page` (cookie deleted).
3. Log in → `fetch POST /auth/token` (form) → JWT → saved in a cookie → go to `/todos/todo-page`.
4. The page route reads the cookie, checks the JWT, loads **your** todos, renders `todo.html`.
5. Add / Edit / Delete → JavaScript calls the JSON API with `Authorization: Bearer <cookie value>`.
6. After 20 minutes the JWT expires → the next page load redirects to login.

::: quiz
? Why do the page routes read the token from a cookie instead of the Authorization header?
+ Opening a URL in the address bar can't add custom headers, but the browser sends cookies automatically
- Cookies are encrypted and headers aren't
- FastAPI can't read headers in page routes
> That's why login saves the JWT in `document.cookie`.
? What does `{{ todo.title }}` do in a Jinja template?
- Runs Python code
+ Prints the todo's title into the HTML (escaped)
- Creates a new todo
> `{{ }}` prints, `{% %}` is logic.
? What does `app.mount("/static", StaticFiles(directory="TodoApp/static"), name="static")` do?
+ Serves files from that folder at URLs starting with /static
- Copies the files into the database
- Makes every endpoint static
> And `name="static"` is what `url_for('static', path=...)` uses.
? Why does the login JavaScript send `URLSearchParams` instead of JSON?
- JSON can't hold passwords
+ `/auth/token` uses `OAuth2PasswordRequestForm`, which reads form fields
- It's faster
> Same reason Swagger's Authorize sends a form.
? What's the risk of the bare `except:` in the page routes?
+ Real bugs get hidden behind a redirect to the login page
- It makes pages slower
- It logs users out every request
> Catch only the errors you expect, like HTTPException.
:::

::: remember
- One app, two outputs: **JSON API** endpoints and **HTML page** endpoints.
- `Jinja2Templates(directory=...)` + `TemplateResponse("page.html", {"request": request, ...})`.
- Jinja: `{{ value }}`, `{% for %}`, `{% if %}`, `{% include %}`, `{% block %}`, `url_for('static', path=...)`.
- `app.mount("/static", StaticFiles(...))` serves CSS/JS. `RedirectResponse(url, 302)` sends the browser elsewhere.
- Login: JS posts the **form** to `/auth/token`, stores the JWT in a **cookie**; pages read the cookie, `fetch` calls send it as `Bearer`.
- Tighten: specific `except`, owner check on the edit page, `HttpOnly` cookies.
:::
