::: learn
- How token-based login works, step by step
- What **OAuth2** password flow is, and why the login endpoint takes a **form**, not JSON
- What a **JWT** is: header, payload, signature, built **by hand, step by step** with real values
- How the server verifies a token, why it can't be faked, and what the standard **claims** mean
- Sending tokens with `curl` and `fetch`, HS256 vs RS256, refresh tokens and where to store tokens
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

A **JWT** (JSON Web Token, said "jot") is a small piece of text that carries some facts about a user (**claims**) plus a **signature** that proves the server wrote them. It has three parts, joined by dots:

```text
HEADER.PAYLOAD.SIGNATURE
```

| Part | What's in it | Who can read it |
|---|---|---|
| **Header** | which algorithm signed it: `{"alg":"HS256","typ":"JWT"}` | anyone |
| **Payload** | the claims: `{"sub":"akash","id":1,"role":"admin","exp":1798761600}` | anyone |
| **Signature** | `HMAC-SHA256(header + "." + payload, SECRET_KEY)` | only checkable with `SECRET_KEY` |

## 5. A JWT built by hand, step by step

Here's exactly what `jwt.encode` does, with real values. (Same `SECRET_KEY` as the course; `exp` is 1 January 2027, 00:00 UTC.)

**Step 1: the header, as compact JSON**

```json
{"alg":"HS256","typ":"JWT"}
```

**Step 2: Base64URL-encode it**

```text
eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9
```

**Base64URL** turns any bytes into letters, digits, `-` and `_`, safe to put in a URL or header. It's like writing a message in a different alphabet: anyone can turn it back. `eyJ` at the start is always `{"` encoded, which is why every JWT starts with `eyJ`.

**Step 3: the payload, as compact JSON, then Base64URL**

```json
{"sub":"akash","id":1,"role":"admin","exp":1798761600}
```

```text
eyJzdWIiOiJha2FzaCIsImlkIjoxLCJyb2xlIjoiYWRtaW4iLCJleHAiOjE3OTg3NjE2MDB9
```

**Step 4: sign `header.payload` with the secret**

```python
import hmac, hashlib, base64

signing_input = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJha2FzaCIsImlkIjoxLCJyb2xlIjoiYWRtaW4iLCJleHAiOjE3OTg3NjE2MDB9"
digest = hmac.new(SECRET_KEY.encode(), signing_input.encode(), hashlib.sha256).digest()
signature = base64.urlsafe_b64encode(digest).rstrip(b"=").decode()
# REbLQiYmfy6aqJaZxq7fPgBTS71s5LsAQtKrt44jHq0
```

**HMAC-SHA256** mixes the text with the secret key and produces 32 bytes that look random. Same text + same key → always the same 32 bytes. Change one character of the text, or use a different key, and the result is completely different.

**Step 5: join the three with dots: that's the token**

```text
eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJha2FzaCIsImlkIjoxLCJyb2xlIjoiYWRtaW4iLCJleHAiOjE3OTg3NjE2MDB9.REbLQiYmfy6aqJaZxq7fPgBTS71s5LsAQtKrt44jHq0
```

Paste it into **jwt.io** and you'll see the header and payload decoded straight away, with no key. Paste the `SECRET_KEY` into the "verify signature" box and it says **Signature Verified**.

## 6. How the server checks a token

When a request comes in with that token, `jwt.decode` does the reverse:

1. Split on the dots → header, payload, signature.
2. Read `alg` from the header and make sure it's one we allow (`algorithms=[ALGORITHM]`).
3. Recompute `HMAC-SHA256(header.payload, SECRET_KEY)` and compare with the signature in the token.
4. If they differ → **`JWTError: Signature verification failed`**.
5. If they match, check `exp`: if now is past it → **`JWTError: Signature has expired`**.
6. All fine → return the payload as a Python dict.

### Why the token can't be faked

Say someone with the `role: "user"` token wants admin. They decode the payload, change `"user"` to `"admin"`, encode it again and send it. The **payload part changes**, but they **can't make the matching signature**, because that needs `SECRET_KEY`. At step 3 the server's recomputed signature doesn't match the old one → 401. And guessing the key is hopeless when it's 64 random hex characters (2²⁵⁶ possibilities).

::: key Signed, not secret
A JWT is like a **sealed glass box**: everyone can see what's inside, but nobody can change it without breaking the seal. So: **never put passwords, card numbers or anything private in the payload**. Ids, usernames and roles are fine.
:::

Make a real token, decode it, then try to cheat:

[[demo:jwt]]

## 7. Claims: what goes in the payload

**Registered claims** are standard names that libraries understand. **Private claims** are anything you add.

| Claim | Meaning | In the course? |
|---|---|---|
| `sub` | **subject**: who the token is about (usually a username or user id) | yes: the username |
| `exp` | **expiry** time, as a Unix timestamp; checked automatically | yes: now + 20 min |
| `iat` | **issued at**: when the token was made | no (easy to add) |
| `nbf` | **not before**: token isn't valid until this time | no |
| `iss` | **issuer**: who made it, e.g. `"todo-api"` | no |
| `aud` | **audience**: who it's meant for | no |
| `jti` | **JWT id**: a unique id, useful for blocklists | no |
| `id`, `role` | private claims we chose | yes |

A **Unix timestamp** is the number of seconds since 1 January 1970 UTC. `1798761600` is 2027-01-01 00:00 UTC. In Python: `datetime.fromtimestamp(1798761600, timezone.utc)`.

### What expiry looks like

```python
token = create_access_token('akash', 1, 'admin', timedelta(minutes=20))
jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
# {'sub': 'akash', 'id': 1, 'role': 'admin', 'exp': 1797313200}

# ... 21 minutes later ...
jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
# jose.exceptions.ExpiredSignatureError: Signature has expired.
```

`ExpiredSignatureError` is a kind of `JWTError`, so the `except JWTError:` in `get_current_user` turns it into a 401 too.

## 8. Sending the token: the Authorization header

After login, the client puts the token in **every** request's headers:

```http
GET /todo/1 HTTP/1.1
Host: 127.0.0.1:8000
Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJha2Fz...
```

The same thing from a terminal with **curl**:

```bash
# 1. log in (form fields, not JSON)
curl -X POST http://127.0.0.1:8000/auth/token \
     -d "username=akash&password=secret123"
# {"access_token":"eyJhbGciOi...","token_type":"bearer"}

# 2. use the token
curl http://127.0.0.1:8000/ -H "Authorization: Bearer eyJhbGciOi..."
```

And from JavaScript (Project 5 does exactly this):

```javascript
fetch('/todos/todo', {
  headers: { 'Authorization': `Bearer ${token}` }
});
```

## 9. HS256 vs RS256

| | HS256 (the course) | RS256 |
|---|---|---|
| Keys | one shared **secret** signs and verifies | a **private key** signs, a **public key** verifies |
| Who can verify | only whoever has the secret | anyone with the public key |
| Use when | one app makes and checks its own tokens | many services check tokens from one login server (Google, Auth0, Keycloak) |

For one FastAPI app, HS256 is simple and fine.

## 10. Things JWTs don't do on their own

- **Logout can't "cancel" a token.** The server doesn't store tokens, so a stolen token keeps working until `exp`. That's why expiry is short (20 minutes). Real apps add a **refresh token** (long-lived, stored safely, used only to get new short access tokens) and sometimes a **blocklist** of revoked `jti`s.
- **Where to keep it in the browser.** `localStorage` is easy but readable by any script on the page (XSS risk). A cookie with `HttpOnly; Secure; SameSite` can't be read by JavaScript. Project 5 stores it in a normal cookie set by JavaScript: simple, but not `HttpOnly`.
- **Library note.** The course uses `python-jose`. FastAPI's own docs now use **PyJWT** (`pip install pyjwt`, `import jwt`, errors are `jwt.InvalidTokenError`). The ideas and the token format are identical.

## 11. Creating the token in code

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

## 12. Reading the token on every request: get_current_user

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

## 13. The Authorize button in /docs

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
? Every JWT starts with `eyJ`. Why?
+ It's `{"` in Base64URL, and every header is a JSON object
- It's a secret code for HS256
- It stands for "encrypted JSON"
> The header JSON always begins with `{"`, which always encodes to `eyJ`.
? A user logs out, but someone copied their token. What happens with the course's code?
- The token stops working immediately
+ The token keeps working until it expires
- The server deletes the token from the database
> JWTs are stateless: there's nothing to delete. Short expiry, refresh tokens or a blocklist limit the damage.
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
- Token = Base64URL(header) . Base64URL(payload) . HMAC-SHA256(those two, SECRET_KEY). Signed, not secret.
- Logout can't revoke a JWT: keep `exp` short; real apps add refresh tokens.
:::
