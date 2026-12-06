::: learn
- How `user_dependency` protects an endpoint, and what `user` contains
- How `owner_id` makes sure each user only sees and changes **their own** todos
- The **admin** router: role checks with `user_role`
- The **users** router: reading your profile and changing your password
- 401 vs 403 vs 404, and a few things a real app would tighten
:::

Everything is in place: a database, routers, users with hashed passwords and JWT login. This station connects them, so the todo endpoints know **who** is asking.

## 1. user_dependency

At the top of `todos.py`, `admin.py` and `users.py`:

```python
from .auth import get_current_user

db_dependency = Annotated[Session, Depends(get_db)]
user_dependency = Annotated[dict, Depends(get_current_user)]
```

Any endpoint that has a `user: user_dependency` argument is now **protected**:

- No token → `OAuth2PasswordBearer` answers **401 Not authenticated**.
- Bad, edited or expired token → `get_current_user` answers **401 Could not validate user.**
- Good token → `user` is the dict from the token: `{'username': 'akash', 'id': 1, 'user_role': 'admin'}`.

So the endpoint's own code only ever runs for a logged-in user.

::: key Dependencies can depend on dependencies
`get_current_user` itself depends on `oauth2_bearer`. FastAPI resolves the whole chain: read the header → decode the token → give you `user`. You just write `user: user_dependency`.
:::

## 2. Todos that belong to someone

Every todo has `owner_id`. The trick is to **add `owner_id == user['id']` to every query**:

```python
@router.get("/", status_code=status.HTTP_200_OK)
async def read_all(user: user_dependency, db: db_dependency):
    if user is None:
        raise HTTPException(status_code=401, detail='Authentication Failed')
    return db.query(Todos).filter(Todos.owner_id == user.get('id')).all()


@router.get("/todo/{todo_id}", status_code=status.HTTP_200_OK)
async def read_todo(user: user_dependency, db: db_dependency, todo_id: int = Path(gt=0)):
    if user is None:
        raise HTTPException(status_code=401, detail='Authentication Failed')

    todo_model = db.query(Todos).filter(Todos.id == todo_id)\
        .filter(Todos.owner_id == user.get('id')).first()
    if todo_model is not None:
        return todo_model
    raise HTTPException(status_code=404, detail='Todo not found.')
```

- **Two `.filter(...)` calls** mean `WHERE id = ? AND owner_id = ?`. If todo 5 belongs to someone else, the query finds nothing → **404**, exactly as if it didn't exist. That's deliberate: you don't even learn that todo 5 exists.
- The `\` at the end of a line just continues the Python statement on the next line.

Creating a todo sets the owner **from the token**, never from the request body:

```python
@router.post("/todo", status_code=status.HTTP_201_CREATED)
async def create_todo(user: user_dependency, db: db_dependency,
                      todo_request: TodoRequest):
    if user is None:
        raise HTTPException(status_code=401, detail='Authentication Failed')
    todo_model = Todos(**todo_request.model_dump(), owner_id=user.get('id'))

    db.add(todo_model)
    db.commit()
```

`Todos(**todo_request.model_dump(), owner_id=...)`: the request fields **plus** one extra keyword argument. A client can't create todos for another user, because `owner_id` isn't even in `TodoRequest`.

`update_todo` and `delete_todo` follow the same rule: find with **both** `Todos.id == todo_id` and `Todos.owner_id == user.get('id')`, 404 if nothing, then change and commit.

::: tip About `if user is None`
`get_current_user` never returns `None`: it either returns the dict or raises a 401. So these checks never trigger; they're a safety net in case `get_current_user` is changed later. Keeping them is harmless.
:::

## 3. The admin router

```python
router = APIRouter(prefix='/admin', tags=['admin'])


@router.get("/todo", status_code=status.HTTP_200_OK)
async def read_all(user: user_dependency, db: db_dependency):
    if user is None or user.get('user_role') != 'admin':
        raise HTTPException(status_code=401, detail='Authentication Failed')
    return db.query(Todos).all()


@router.delete("/todo/{todo_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_todo(user: user_dependency, db: db_dependency, todo_id: int = Path(gt=0)):
    if user is None or user.get('user_role') != 'admin':
        raise HTTPException(status_code=401, detail='Authentication Failed')
    todo_model = db.query(Todos).filter(Todos.id == todo_id).first()
    if todo_model is None:
        raise HTTPException(status_code=404, detail='Todo not found.')
    db.query(Todos).filter(Todos.id == todo_id).delete()
    db.commit()
```

This is **authorization**: the user is logged in, but only `role == 'admin'` may continue. Admin queries have **no `owner_id` filter**, so an admin sees and can delete **everyone's** todos. The role comes from the token, which was signed by the server, so a user can't just claim to be admin.

## 4. The users router

```python
router = APIRouter(prefix='/user', tags=['user'])
bcrypt_context = CryptContext(schemes=['bcrypt'], deprecated='auto')


class UserVerification(BaseModel):
    password: str
    new_password: str = Field(min_length=6)


@router.get('/', status_code=status.HTTP_200_OK)
async def get_user(user: user_dependency, db: db_dependency):
    if user is None:
        raise HTTPException(status_code=401, detail='Authentication Failed')
    return db.query(Users).filter(Users.id == user.get('id')).first()


@router.put("/password", status_code=status.HTTP_204_NO_CONTENT)
async def change_password(user: user_dependency, db: db_dependency,
                          user_verification: UserVerification):
    if user is None:
        raise HTTPException(status_code=401, detail='Authentication Failed')
    user_model = db.query(Users).filter(Users.id == user.get('id')).first()

    if not bcrypt_context.verify(user_verification.password, user_model.hashed_password):
        raise HTTPException(status_code=401, detail='Error on password change')
    user_model.hashed_password = bcrypt_context.hash(user_verification.new_password)
    db.add(user_model)
    db.commit()
```

- **`GET /user/`**: your own row, found by the id in your token.
- **`PUT /user/password`**: you must send your **current** password too. Even with a stolen token, someone can't change your password without knowing it. The new password is hashed before saving.

## 5. Try the whole Todo app

This is a pretend copy of the finished app, with two users already signed up: **akash** (role `admin`) and **riya** (role `user`), both with password `secret123`. Log in as one, make todos, switch user, try to read the other person's todo, try the admin endpoints.

[[demo:todoapp]]

## 6. Which error when

| Status | Meaning | In this app |
|---|---|---|
| **401 Unauthorized** | "I don't know who you are" | no token, bad token, expired token, wrong password |
| **403 Forbidden** | "I know who you are, and you're not allowed" | the standard answer for a non-admin calling `/admin/...` |
| **404 Not Found** | "There's nothing here (for you)" | a todo id that doesn't exist **or belongs to someone else** |

The course returns **401** for a non-admin on admin routes. It works, but **403** is the more correct code: the user *is* authenticated, just not authorized. Worth knowing for interviews.

::: warn GET /user/ returns hashed_password
`get_user` returns the whole `Users` row, including `hashed_password`. A hash isn't the password, but you still shouldn't send it out. The fix is a response model without it, for example `class UserResponse(BaseModel)` with `id`, `username`, `email`, `first_name`, `last_name`, `role`, and `@router.get('/', response_model=UserResponse)`.
:::

::: quiz
? Riya asks for `GET /todo/1`, which belongs to Akash. What does she get?
- Akash's todo
- 401 Unauthorized
+ 404 Not Found
> The query filters by `owner_id == riya's id`, finds nothing, and raises 404.
? Where does `create_todo` get `owner_id` from?
- From the request body
+ From the token, via `user.get('id')`
- From the database's last row
> The client can't choose it; it isn't in `TodoRequest` at all.
? Which status code is most correct for a logged-in non-admin calling an admin-only endpoint?
- 401
+ 403
- 404
> 403 Forbidden = known user, not allowed. (The course uses 401.)
? Why does `change_password` ask for the current password?
+ So a stolen token alone isn't enough to take over the account
- Because bcrypt needs two passwords
- To check the new one is different
> The token proves a session; the old password proves it's really the owner.
:::

::: remember
- `user: user_dependency` protects an endpoint; `user` = `{'username', 'id', 'user_role'}` from the token.
- Filter **every** todo query by `Todos.owner_id == user.get('id')`; set `owner_id` from the token on create.
- Someone else's todo → **404**, so ids don't leak.
- Admin endpoints check `user.get('user_role') == 'admin'` and skip the owner filter.
- 401 = who are you? · 403 = not allowed · 404 = not found (for you).
- Don't return `hashed_password`; use a response model.
:::
