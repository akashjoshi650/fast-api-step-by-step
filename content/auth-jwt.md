::: learn
- How token-based login works, step by step
- What **OAuth2** password flow is, and why the login endpoint takes a **form**, not JSON
- What a **JWT** is: header, payload, signature, and why it can't be faked
- Every line of `create_access_token` and `get_current_user`
- How `OAuth2PasswordBearer` adds the **Authorize** button to /docs
:::

Users can sign up. Now they need to **log in once** and then prove who they are on every later request, without sending their password each time. That's what a **token** is for.

## 1. The login flow

1. The client sends **username + password** to `POST /auth/token`.
2. The server checks them (`authenticate_user`) and, if correct, creates a **token**: a signed string that says "this is user 1, akash, admin, valid for 20 minutes".
3. The client stores the token and sends it with every request in a header: `Authorization: Bearer <token>`.
4. Each protected endpoint reads the token, **checks the signature**, and knows who's asking. No database lookup or password needed.

::: analogy Think of it like a movie ticket
At the counter you pay once and show ID (username + password). You get a ticket (the token) with the show, seat and time printed and a stamp on it. At the hall door the usher doesn't ask for your ID again: they check the stamp is genuine and the time hasn't passed. You can't change "Seat F12" to "Recliner A1" with a pen, because the stamp wouldn't match.
:::

## 2. Installing the pieces

```bash
pip install python-jose[cryptography] python-multipart
```

- **`python-jose`**: creates and checks JWTs (`from jose import jwt, JWTError`).
- **`python-multipart`**: lets FastAPI read **form data**. The OAuth2 login form needs it; without it FastAPI refuses to start with *Form data requires "python-multipart" to be installed*.

## 3. OAuth2 and the login form

**OAuth2** is a widely used standard for how login and tokens should work. Its simplest version, the **password flow**, says: the client posts `username` and `password` **as a form** (not JSON) to a token URL, and gets back `{"access_token": ..., "token_type": "bearer"}`.

FastAPI has that form ready-made:

```python
from fastapi.security import OAuth2PasswordRequestForm


class Token(BaseModel):
    access_token: str
    token_type: str


@router.post("/token", response_model=Token)
async def login_for_access_token(form_data: Annotated[OAuth2PasswordRequestForm, Depends()],
                                 db: db_dependency):
    user = authenticate_user(form_data.username, form_data.password, db)
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED,
                            detail='Could not validate user.')
    token = create_access_token(user.username, user.id, user.role, timedelta(minutes=20))

    return {'access_token': token, 'token_type': 'bearer'}
```

- **`Annotated[OAuth2PasswordRequestForm, Depends()]`**: FastAPI reads the form fields (`username`, `password`) into `form_data`. `Depends()` with no argument means "build this class from the request".
- **`response_model=Token`**: the response must look like the `Token` model. FastAPI checks it and documents it.
- Wrong username or password → **401 Unauthorized**.
- **`token_type: 'bearer'`**: "whoever bears (carries) this token gets access". That's why the header says `Bearer`.

## 4. What a JWT is

A **JWT** (JSON Web Token, said "jot") is three Base64-encoded parts joined by dots:

```text
eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJha2FzaCIsImlkIjoxLCJyb2xlIjoiYWRtaW4iLCJleHAiOjE3OTk5OTk5OTl9.3m4G…
└───────── header ─────────────────┘ └──────────────────── payload ─────────────────────────────────────┘ └ signature ┘
```

| Part | Contains |
|---|---|
| **Header** | the algorithm: `{"alg": "HS256", "typ": "JWT"}` |
| **Payload** | the **claims**: `{"sub": "akash", "id": 1, "role": "admin", "exp": 1799999999}` |
| **Signature** | `HMAC-SHA256(header + "." + payload, SECRET_KEY)` |

- **Base64 is not encryption.** Anyone can decode the payload and read it. **Never put a password or secrets in it.**
- The **signature** is what makes it safe: it's computed with the **`SECRET_KEY`** that only the server knows. Change one letter of the payload and the signature no longer matches, so the server rejects it.
- **`sub`** (subject) is the standard claim for "who this token is about". **`exp`** (expiry) is a Unix timestamp after which the token is refused.

Make a real token, decode it, then try to cheat:

[[demo:jwt]]

## 5. Creating the token

```python
from datetime import timedelta, datetime, timezone
from jose import jwt, JWTError

SECRET_KEY = '197b2c37c391bed93fe80344fe73b806947a65e36206e05a1a23c2fa12702fe3'
ALGORITHM = 'HS256'


def create_access_token(username: str, user_id: int, role: str, expires_delta: timedelta):
    encode = {'sub': username, 'id': user_id, 'role': role}
    expires = datetime.now(timezone.utc) + expires_delta
    encode.update({'exp': expires})
    return jwt.encode(encode, SECRET_KEY, algorithm=ALGORITHM)
```

- **`SECRET_KEY`**: a long random string. Make your own with `openssl rand -hex 32` (or `python -c "import secrets; print(secrets.token_hex(32))"`).
- **`ALGORITHM = 'HS256'`**: HMAC with SHA-256: one shared secret both signs and checks.
- **`encode`**: the payload. `expires` is now + 20 minutes; `jwt.encode` turns the datetime into a Unix timestamp.
- **`jwt.encode(...)`** builds header + payload + signature and returns the token string.

::: warn Keep SECRET_KEY out of GitHub
Anyone with the key can make a valid token for **any** user, including admin. In real projects, read it from an environment variable (`os.environ["SECRET_KEY"]` or a `.env` file) and never commit it.
:::

## 6. Reading the token on every request: get_current_user

```python
from fastapi.security import OAuth2PasswordBearer

oauth2_bearer = OAuth2PasswordBearer(tokenUrl='auth/token')


async def get_current_user(token: Annotated[str, Depends(oauth2_bearer)]):
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        username: str = payload.get('sub')
        user_id: int = payload.get('id')
        user_role: str = payload.get('role')
        if username is None or user_id is None:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED,
                                detail='Could not validate user.')
        return {'username': username, 'id': user_id, 'user_role': user_role}
    except JWTError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED,
                            detail='Could not validate user.')
```

- **`OAuth2PasswordBearer(tokenUrl='auth/token')`** is a dependency that reads the `Authorization: Bearer <token>` header and returns the token string. If the header is missing, it answers **401 Not authenticated** itself. `tokenUrl` tells /docs where to log in.
- **`jwt.decode(...)`** checks the signature **and** the `exp` time. A fake, edited or expired token raises **`JWTError`** → 401.
- If it's valid, we return a small dict: `{'username': ..., 'id': ..., 'user_role': ...}`. That dict is what every protected endpoint receives as `user` (next station).

## 7. The Authorize button in /docs

Because `get_current_user` uses `OAuth2PasswordBearer`, /docs shows a padlock on protected endpoints and an **Authorize** button at the top.

1. Sign up with `POST /auth/`.
2. Click **Authorize**, type the username and password, press **Authorize**. Swagger calls `/auth/token` for you and remembers the token.
3. Every **Try it out** now sends `Authorization: Bearer <token>` automatically.
4. After 20 minutes the token expires: you'll get 401s; click **Logout**, then **Authorize** again.

::: quiz
? Why does `/auth/token` take a form instead of a JSON body?
- Forms are faster
+ The OAuth2 password flow standard says username and password are sent as form fields
- JSON can't contain passwords
> That's also why `python-multipart` must be installed.
? Can anyone read the payload of a JWT?
+ Yes, it's only Base64-encoded, not encrypted
- No, only the server can read it
- Only after it expires
> Never put secrets in a JWT payload. The signature stops changes, not reading.
? Someone edits their token's payload from `"role": "user"` to `"role": "admin"`. What happens?
- They become admin
+ `jwt.decode` finds the signature doesn't match and raises JWTError → 401
- The token still works but the role change is ignored
> The signature is computed over the payload with SECRET_KEY, which the attacker doesn't have.
? What does `OAuth2PasswordBearer(tokenUrl='auth/token')` do?
- Creates the token
+ Reads the Bearer token from the Authorization header, and tells /docs where to log in
- Hashes the password
> It's the dependency that pulls the token out of each request.
? What does the `exp` claim do?
+ After that time, `jwt.decode` refuses the token
- It's when the user's account expires
- Nothing, it's just information
> python-jose checks `exp` automatically when decoding.
:::

::: remember
- Log in once at `POST /auth/token` (form fields) → get `{"access_token", "token_type": "bearer"}`.
- Send it as `Authorization: Bearer <token>` on every request.
- A **JWT** = header.payload.signature. Payload is readable; the **signature** (HS256 + SECRET_KEY) makes it tamper-proof. `exp` makes it expire.
- `create_access_token` → `jwt.encode`. `get_current_user` → `jwt.decode`, 401 on `JWTError`.
- `OAuth2PasswordBearer` reads the header and powers the **Authorize** button. Keep `SECRET_KEY` secret.
:::
