::: learn
- What **headers** are, and the ones you'll see in every real API
- Reading headers with `Header()`, and why `user_agent` becomes `User-Agent`
- Setting response headers with the `Response` object
- What **cookies** are, and reading them with `Cookie()`
- `set_cookie` and `delete_cookie`, and what `httponly`, `secure`, `samesite` and `max_age` really do
- Logging in with an **HttpOnly cookie** instead of `localStorage`, and the CSRF question it raises
- The `Request` object: when you need the raw request
:::

The course touches headers (the `Authorization: Bearer` header) and cookies (Project 5 keeps the JWT in one), but never explains them properly. Interviewers ask about both all the time, so this station fills the gap.

## 1. What headers are

Every HTTP request and response has three parts: the **first line** (method + path, or the status code), the **headers**, and the **body**. Headers are `Name: value` lines that carry information *about* the request, not the data itself.

```http
POST /todos/todo HTTP/1.1
Host: api.example.com
Content-Type: application/json
Authorization: Bearer eyJhbGciOi...
User-Agent: Mozilla/5.0 ...
Accept: application/json

{"title": "Buy milk", "priority": 3}
```

::: analogy Think of it like a courier parcel
The **body** is what's inside the box. The **headers** are the label on the outside: who it's for, what's inside ("fragile", "documents"), who sent it, and tracking details. The delivery person reads the label without opening the box.
:::

| Header | Direction | What it says |
|---|---|---|
| `Content-Type` | both | The format of the body: `application/json`, `application/x-www-form-urlencoded`, `multipart/form-data` |
| `Authorization` | request | Who you are: `Bearer <token>` |
| `Accept` | request | What format the client wants back |
| `User-Agent` | request | Which browser or program sent it |
| `Cookie` | request | Cookies the browser is sending back |
| `Set-Cookie` | response | "Please store this cookie" |
| `Cache-Control` | response | Whether and how long it can be cached |
| `Location` | response | Where to go next (with a 3xx redirect or a 201) |
| `X-Request-ID` | both | A custom id to trace one request through the logs |

Header names are **case-insensitive**: `content-type` and `Content-Type` are the same header.

## 2. Reading a header with Header()

```python
from typing import Annotated
from fastapi import FastAPI, Header

app = FastAPI()


@app.get("/whoami")
async def whoami(
    user_agent: Annotated[str | None, Header()] = None,
    x_request_id: Annotated[str | None, Header()] = None,
):
    return {"user_agent": user_agent, "request_id": x_request_id}
```

- **`Header()`** tells FastAPI: "get this from the headers, not from the query string". Without it, `user_agent` would be treated as a query parameter.
- Python names can't contain `-`, so FastAPI **converts underscores to hyphens**: `user_agent` reads `User-Agent`, `x_request_id` reads `X-Request-ID`.
- `= None` makes it optional. Leave the default out and a missing header gives a **422**.

Header values are always text, but FastAPI still converts and validates them like query parameters: `x_page_size: Annotated[int, Header()]` turns `"20"` into `20`, and `"abc"` into a 422.

::: tip A header that appears more than once
Some headers can be sent several times (`X-Token: a` and `X-Token: b`). Declare it as a list to get all of them: `x_token: Annotated[list[str] | None, Header()] = None`.
:::

::: warn You'll rarely read Authorization by hand
In the course, `OAuth2PasswordBearer` reads `Authorization: Bearer ...` for you and hands `get_current_user` just the token. Use `Header()` for your own custom headers, like an API key (`X-API-Key`) or a request id.
:::

### Example: a simple API-key check

A common real-world pattern for server-to-server APIs:

```python
import os
from fastapi import Depends, HTTPException, status

API_KEY = os.getenv("API_KEY")


async def verify_api_key(x_api_key: Annotated[str | None, Header()] = None):
    if x_api_key != API_KEY:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid API key")


@app.get("/internal/stats", dependencies=[Depends(verify_api_key)])
async def stats():
    return {"todos": 1234}
```

**`dependencies=[Depends(...)]`** runs the check but doesn't pass anything into the function. Use it when you only need the check, not its return value.

## 3. Setting response headers

Ask for the **`Response`** object as a parameter, and change it:

```python
from fastapi import Response


@app.get("/books")
async def read_books(response: Response):
    response.headers["X-Total-Count"] = str(len(BOOKS))
    response.headers["Cache-Control"] = "public, max-age=60"
    return BOOKS
```

- FastAPI gives you a temporary `Response`, you add headers to it, and it **merges** them into the real response. You still `return` your data as usual.
- Header values must be **strings**: `str(len(BOOKS))`, not `len(BOOKS)`.

Or build the whole response yourself:

```python
from fastapi.responses import JSONResponse


@app.get("/legacy")
async def legacy():
    return JSONResponse(content={"msg": "moved"}, headers={"Deprecation": "true"})
```

::: warn Custom headers and the browser
If a React app on another domain calls your API, the browser **hides** custom response headers like `X-Total-Count` from JavaScript unless the server lists them in CORS `expose_headers`. The middleware station shows how.
:::

## 4. What cookies are

A **cookie** is a small piece of text the **server asks the browser to store**. After that, the browser **sends it back automatically** with every request to the same site.

1. The server responds with a header: `Set-Cookie: session=abc123; HttpOnly; Secure; Path=/`
2. The browser saves it.
3. Every later request to that site carries: `Cookie: session=abc123`

::: analogy Think of it like a cloakroom token
You hand over your bag and get a token (`Set-Cookie`). Each time you come back, you show the token (`Cookie`), and they know which bag is yours. You don't have to explain who you are again.
:::

That *automatic sending* is the whole point, and also the main security risk (see CSRF below).

## 5. Reading a cookie with Cookie()

```python
from fastapi import Cookie


@app.get("/me")
async def me(access_token: Annotated[str | None, Cookie()] = None):
    if access_token is None:
        raise HTTPException(status_code=401, detail="Not logged in")
    return {"token_starts_with": access_token[:10]}
```

It works just like `Header()` and `Query()`. Unlike headers, **underscores are not converted**: `access_token` reads the cookie named exactly `access_token`.

In Project 5 the course uses **`request.cookies.get('access_token')`** instead. Both work. `Cookie()` is clearer and shows up in `/docs`; `request.cookies` is handy when you already have the `Request` object.

## 6. Setting and deleting cookies

```python
@app.post("/login")
async def login(response: Response):
    token = "eyJhbGciOi..."   # really: create_access_token(...)
    response.set_cookie(
        key="access_token",
        value=token,
        httponly=True,       # JavaScript can't read it
        secure=True,         # only sent over HTTPS
        samesite="lax",      # not sent on most cross-site requests
        max_age=60 * 20,     # seconds until it expires (20 minutes)
        path="/",
    )
    return {"message": "logged in"}


@app.post("/logout")
async def logout(response: Response):
    response.delete_cookie(key="access_token", path="/")
    return {"message": "logged out"}
```

Every option matters, and interviewers love asking about them:

| Option | What it does | Why you want it |
|---|---|---|
| **`httponly=True`** | `document.cookie` in JavaScript can't see it | If an attacker injects a script (XSS), they still can't steal the token |
| **`secure=True`** | Only sent over `https://` | Nobody on the café Wi-Fi can sniff it. (Browsers allow it on `http://localhost` for development.) |
| **`samesite="lax"`** | Not sent when *another* site sends a POST/fetch to you; still sent when the user clicks a link to you | Blocks most **CSRF** attacks |
| `samesite="strict"` | Never sent from another site, even on a link | Safest, but users arrive "logged out" from links |
| `samesite="none"` | Always sent (needs `secure=True`) | Only when your frontend and API are on different sites |
| **`max_age`** / `expires` | When the browser throws it away | Without it, it's a *session cookie* that dies when the browser closes |
| `path` / `domain` | Which URLs get the cookie | `domain=".example.com"` shares it with subdomains |

::: broke Logout didn't work: the cookie came back
`delete_cookie` works by sending the same cookie with an expiry date in the past. If you set the cookie with `path="/"` or a `domain`, you must delete it with the **same** `path` and `domain`, or the browser treats it as a different cookie and keeps the old one.
:::

## 7. JWT in an HttpOnly cookie: the job-ready login

The course's Project 5 has JavaScript store the token in a normal cookie. A stronger setup lets the **server** set it as **HttpOnly**:

```python
@router.post("/token")
async def login_for_access_token(
    form_data: Annotated[OAuth2PasswordRequestForm, Depends()],
    db: db_dependency,
    response: Response,
):
    user = authenticate_user(form_data.username, form_data.password, db)
    if not user:
        raise HTTPException(status_code=401, detail="Could not validate user.")
    token = create_access_token(user.username, user.id, user.role, timedelta(minutes=20))
    response.set_cookie("access_token", token, httponly=True, secure=True,
                        samesite="lax", max_age=20 * 60)
    return {"message": "ok"}


async def get_current_user_from_cookie(
    access_token: Annotated[str | None, Cookie()] = None,
):
    if not access_token:
        raise HTTPException(status_code=401, detail="Not authenticated")
    return await get_current_user(access_token)   # same JWT check as before
```

On the frontend, the browser sends the cookie for you. With `fetch` to another origin you must add **`credentials: "include"`**, and the server's CORS must allow credentials.

| | Token in `localStorage` + `Authorization` header | Token in **HttpOnly cookie** |
|---|---|---|
| Stolen by an XSS script? | **Yes**, any script can read it | **No**, JavaScript can't see it |
| CSRF risk? | No: a header is never sent automatically | **Yes**: cookies are sent automatically, so you need `SameSite` (and sometimes a CSRF token) |
| Mobile apps / other servers | Easy | Awkward |
| Typical use | Public APIs, mobile apps | Websites with their own backend |

::: key CSRF in one paragraph
**Cross-Site Request Forgery**: you're logged in to `bank.com`, then visit `evil.com`, which secretly submits a form to `bank.com/transfer`. The browser attaches your `bank.com` cookie, so the bank thinks it's you. **`SameSite=Lax`** stops the browser sending the cookie on that cross-site POST. For extra safety, apps add a **CSRF token**: a random value the page sends in a header (`X-CSRF-Token`) that `evil.com` can't know.
:::

## 8. The Request object: the raw request

When you need something FastAPI doesn't have a helper for, ask for the whole request:

```python
from fastapi import Request


@app.get("/debug")
async def debug(request: Request):
    return {
        "method": request.method,
        "url": str(request.url),
        "client_ip": request.client.host,
        "headers": dict(request.headers),
        "cookies": request.cookies,
        "query": dict(request.query_params),
    }
```

- `request.headers` is case-insensitive: `request.headers.get("user-agent")` works.
- `await request.json()` or `await request.body()` reads the raw body (rarely needed: Pydantic models are better).
- Behind a proxy (Render, Nginx), `request.client.host` is the proxy's IP. The real one is in the `X-Forwarded-For` header; run Uvicorn with `--proxy-headers` to use it.

::: quiz
? How do you read a request header called `X-Client-Version` in FastAPI?
- `x_client_version: str = Query()`
+ `x_client_version: Annotated[str | None, Header()] = None`
- `request.cookies["X-Client-Version"]`
> `Header()` reads from the headers, and FastAPI turns the underscores into hyphens for you.
? What does `httponly=True` on a cookie protect against?
- Someone sniffing the network
+ A malicious script reading the cookie with `document.cookie` (XSS)
- The cookie expiring too early
> HttpOnly hides the cookie from JavaScript. `secure=True` is what protects it on the network.
? Your logout calls `delete_cookie("access_token")` but the user stays logged in. The cookie was set with `path="/auth"`. Why?
- delete_cookie only works in GET requests
+ It must be deleted with the same path (and domain) it was set with
- HttpOnly cookies can't be deleted
> The browser identifies a cookie by name + path + domain. A different path means a different cookie.
? Why does storing the JWT in a cookie bring CSRF risk, when a header doesn't?
- Cookies aren't encrypted
+ Browsers send cookies automatically, even on requests another site triggers
- Cookies can only hold 4 KB
> A header has to be added by your JavaScript on purpose; a cookie goes along with every request to that site by itself. SameSite and CSRF tokens fix this.
? How do you add `X-Total-Count: 42` to a normal JSON response?
- `return {"X-Total-Count": 42}`
+ Take `response: Response` as a parameter and set `response.headers["X-Total-Count"] = "42"`
- Raise an HTTPException with headers
> FastAPI merges the headers you set on that Response object into the real response. Values must be strings.
:::

::: remember
- Headers are the label, the body is the box. Read them with `Header()` (underscores become hyphens).
- Set headers with `response: Response` → `response.headers[...] = "text"`.
- Cookies: server sends `Set-Cookie`, browser sends `Cookie` back **automatically**. Read with `Cookie()`.
- `set_cookie(..., httponly=True, secure=True, samesite="lax", max_age=...)`; delete with the same `path`/`domain`.
- HttpOnly cookie = safe from XSS but needs CSRF thinking. `localStorage` = no CSRF but readable by XSS.
:::
