::: learn
- What **authentication** and **authorization** mean, and how they differ
- The `Users` table and the `CreateUserRequest` model
- Why passwords are **never stored**, only **hashes**, and what a **salt** is
- How `passlib` + `bcrypt` hash and check passwords
- The sign-up endpoint `POST /auth/` and the `authenticate_user` helper
:::

The Todo app needs **users**, so that each person sees only their own todos. This station covers sign-up and safe password storage; the next one covers logging in.

## 1. Authentication vs authorization

| Word | Question it answers | In the Todo app |
|---|---|---|
| **Authentication** (authN) | **Who are you?** | username + password → a token |
| **Authorization** (authZ) | **What are you allowed to do?** | you can only touch *your* todos; only `admin` can see everyone's |

::: analogy Think of it like an office building
Showing your ID card at the gate is **authentication**: the guard now knows who you are. Whether your card opens the server room is **authorization**: knowing who you are doesn't mean you're allowed everywhere.
:::

## 2. The Users table

From `models.py` (previous stations):

```python
class Users(Base):
    __tablename__ = 'users'

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String, unique=True)
    username = Column(String, unique=True)
    first_name = Column(String)
    last_name = Column(String)
    hashed_password = Column(String)
    is_active = Column(Boolean, default=True)
    role = Column(String)
```

Note the column is **`hashed_password`**, not `password`. `role` holds a word like `"user"` or `"admin"`; later stations use it for authorization.

## 3. Never store a password: store a hash

If the database ever leaks (it happens to big companies), plain passwords would let attackers log in as everyone, and into their other accounts, since people reuse passwords.

A **hash function** turns a password into a fixed-looking scrambled string. It's **one-way**: easy to go from password → hash, practically impossible to go back.

- At **sign-up**, store `hash(password)`.
- At **login**, hash what they typed and compare with the stored hash.

**bcrypt** is a hash made for passwords:

- It adds a random **salt** (extra random characters) before hashing, so two people with the same password get **different** hashes, and precomputed "rainbow tables" are useless.
- It's deliberately **slow** (the **cost** factor, 12 by default in passlib), so guessing billions of passwords takes far too long.
- The salt and cost are stored **inside** the hash string, so checking needs nothing else:

```text
$2b$12$Kx8ZJ3fQf1x0p3Q2tHk6XO8gq6c0Zb4m9eYz2wG0r1L3n5p7s9u1W
 │   │  └──────── salt (22 chars) ───────┘└──── hash (31 chars) ────┘
 │   └ cost: 2^12 rounds
 └ bcrypt version
```

This runs **real bcrypt** in your browser. Hash the same password twice, then check a login:

[[demo:bcrypt]]

## 4. passlib + bcrypt in code

```bash
pip install passlib bcrypt==4.0.1
```

```python
from passlib.context import CryptContext

bcrypt_context = CryptContext(schemes=['bcrypt'], deprecated='auto')

hashed = bcrypt_context.hash('secret123')          # at sign-up
ok = bcrypt_context.verify('secret123', hashed)    # at login → True / False
```

- **`CryptContext(schemes=['bcrypt'])`**: "use bcrypt for hashing".
- **`deprecated='auto'`**: if you later add a newer scheme, old hashes are flagged so they can be upgraded.
- **`.hash(...)`** makes a new salted hash every time. **`.verify(plain, hashed)`** reads the salt and cost out of the stored hash, hashes the plain password the same way, and compares.

::: warn Common error: module 'bcrypt' has no attribute '__about__'
`passlib` hasn't been updated for newer `bcrypt` versions, and it prints this error (or a warning) with bcrypt 4.1+. That's why the course's `requirements.txt` pins **`bcrypt==4.0.1`**. If you see it, run `pip install bcrypt==4.0.1`.
:::

## 5. The sign-up endpoint

In `routers/auth.py`:

```python
class CreateUserRequest(BaseModel):
    username: str
    email: str
    first_name: str
    last_name: str
    password: str
    role: str


@router.post("/", status_code=status.HTTP_201_CREATED)
async def create_user(db: db_dependency,
                      create_user_request: CreateUserRequest):
    create_user_model = Users(
        email=create_user_request.email,
        username=create_user_request.username,
        first_name=create_user_request.first_name,
        last_name=create_user_request.last_name,
        role=create_user_request.role,
        hashed_password=bcrypt_context.hash(create_user_request.password),
        is_active=True
    )

    db.add(create_user_model)
    db.commit()
```

- The request has **`password`**, but the model gets **`hashed_password`**: that's why we can't do `Users(**create_user_request.model_dump())` here. Each field is copied by hand, and the password is hashed on the way.
- `POST /auth/` with the body below creates a user:

```json
{
  "username": "akash",
  "email": "akash@mail.com",
  "first_name": "Akash",
  "last_name": "Joshi",
  "password": "secret123",
  "role": "admin"
}
```

::: tip Two things a real app would change
1. **Don't let the client choose `role`.** Here anyone can sign up as `"admin"`, which is fine for learning, but in production everyone signs up as `"user"` and an existing admin promotes people.
2. **Validate the email** with Pydantic's `EmailStr` (`pip install "pydantic[email]"`) and add `Field(min_length=...)` to the password.
:::

## 6. Checking a username and password: authenticate_user

```python
def authenticate_user(username: str, password: str, db):
    user = db.query(Users).filter(Users.username == username).first()
    if not user:
        return False
    if not bcrypt_context.verify(password, user.hashed_password):
        return False
    return user
```

1. Find the user by username. None → `False`.
2. Verify the typed password against the stored hash. Wrong → `False`.
3. Both fine → return the `Users` row.

The login endpoint (next station) calls this. Note it returns the same `False` for "no such user" and "wrong password", so an attacker can't tell which usernames exist.

::: quiz
? Authorization answers which question?
- Who are you?
+ What are you allowed to do?
- Is the server online?
> Authentication = identity. Authorization = permissions.
? Two users both pick the password `secret123`. Are their bcrypt hashes the same?
- Yes, same password, same hash
+ No, each hash has its own random salt
- Only if they sign up on the same day
> The salt makes every hash different, even for identical passwords.
? How does `bcrypt_context.verify(password, hashed)` know which salt to use?
+ The salt is stored inside the hash string itself
- It looks it up in a separate salt column
- It tries every possible salt
> `$2b$12$<salt><hash>`: cost and salt travel with the hash.
? Why can't `create_user` use `Users(**create_user_request.model_dump())`?
- `model_dump` doesn't work on users
+ The request has `password` but the table has `hashed_password`, and it must be hashed first
- Users have too many fields
> The fields don't match one-to-one, and the plain password must never be stored.
:::

::: remember
- **Authentication** = who you are; **authorization** = what you may do.
- Store **`hashed_password`**, never the password.
- **bcrypt** = salted, slow, one-way. `bcrypt_context.hash(pw)` at sign-up; `bcrypt_context.verify(pw, hashed)` at login.
- Pin `bcrypt==4.0.1` with passlib.
- `authenticate_user` → the user row, or `False` for a wrong username *or* password.
:::
