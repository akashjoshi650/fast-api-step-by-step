::: learn
- How each request gets its **own database session** with `get_db()` and `yield`
- What **dependency injection** and `Depends` mean, in plain words
- Why we write `db_dependency = Annotated[Session, Depends(get_db)]`
- Reading todos with `query`, `filter`, `first` and `all`
- Creating, updating and deleting todos with `add`, `commit` and `delete`
:::

The tables exist. Now the endpoints need to **talk to the database**: read todos, add them, change them, remove them. In the course these first live in `main.py` with `@app.get(...)`; a later station moves them into `routers/todos.py`.

## 1. One session per request: get_db

```python
from database import SessionLocal


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
```

- **`db = SessionLocal()`** opens a new session.
- **`yield db`** hands the session to the endpoint and **pauses** here. (A function with `yield` is a **generator**: it can stop in the middle and continue later.)
- The endpoint runs and uses `db`.
- After the response is ready, FastAPI **resumes** `get_db`, and the **`finally:`** block runs `db.close()`. `finally` runs even if the endpoint crashed, so a session is never left open.

Step through it:

[[demo:getdb]]

::: analogy Think of it like a library reading room
At the door (`get_db`) you're handed a reading-room pass (`SessionLocal()`). You go in and do your work with it (`yield db` → your endpoint). When you leave, however you leave, even if you storm out, the guard takes the pass back (`finally: db.close()`). Nobody walks off with a pass, so the room never runs out of them.
:::

## 2. Depends: "FastAPI, please give me this"

```python
from typing import Annotated
from fastapi import Depends
from sqlalchemy.orm import Session

db_dependency = Annotated[Session, Depends(get_db)]


@app.get("/")
async def read_all(db: db_dependency):
    return db.query(Todos).all()
```

**Dependency injection** sounds fancy, but it means: *a function says what it needs, and someone else provides it*. Here the endpoint says "I need a `db`", and **`Depends(get_db)`** tells FastAPI how to make one: call `get_db()`, take what it yields, and clean up afterwards.

- **`Annotated[Session, Depends(get_db)]`**: the type is `Session` (so your editor knows `db.query` exists), and the extra info is "get it from `get_db`".
- Saving it as **`db_dependency`** means every endpoint just writes `db: db_dependency` instead of repeating the whole thing.
- The client never sees `db`: it's not a path, query or body parameter. FastAPI fills it in.

## 3. Reading: query, filter, first, all

```python
from fastapi import HTTPException, Path
from starlette import status
from models import Todos


@app.get("/", status_code=status.HTTP_200_OK)
async def read_all(db: db_dependency):
    return db.query(Todos).all()


@app.get("/todo/{todo_id}", status_code=status.HTTP_200_OK)
async def read_todo(db: db_dependency, todo_id: int = Path(gt=0)):
    todo_model = db.query(Todos).filter(Todos.id == todo_id).first()
    if todo_model is not None:
        return todo_model
    raise HTTPException(status_code=404, detail='Todo not found.')
```

| Piece | Means |
|---|---|
| `db.query(Todos)` | start a query on the `todos` table |
| `.filter(Todos.id == todo_id)` | `WHERE id = ...` (note: `==`, a Python comparison) |
| `.first()` | give me the first matching row, or `None` |
| `.all()` | give me every matching row, as a list |

FastAPI turns the returned `Todos` objects into JSON for you. Click through the ORM calls and see the SQL each one becomes:

[[demo:ormsql]]

## 4. The request model: TodoRequest

```python
from pydantic import BaseModel, Field


class TodoRequest(BaseModel):
    title: str = Field(min_length=3)
    description: str = Field(min_length=3, max_length=100)
    priority: int = Field(gt=0, lt=6)
    complete: bool
```

Exactly the Project 2 idea: Pydantic checks the body. No `id` here: the **database** assigns ids.

## 5. Creating: add and commit

```python
@app.post("/todo", status_code=status.HTTP_201_CREATED)
async def create_todo(db: db_dependency, todo_request: TodoRequest):
    todo_model = Todos(**todo_request.model_dump())

    db.add(todo_model)
    db.commit()
```

- **`Todos(**todo_request.model_dump())`** builds a `Todos` row object from the request (same `**` trick as `Book(**...)`).
- **`db.add(todo_model)`** puts it in the session: "I want to save this".
- **`db.commit()`** actually writes it (`INSERT`). Without `commit`, nothing is saved, because we set `autocommit=False`.

## 6. Updating: change the object, then commit

```python
@app.put("/todo/{todo_id}", status_code=status.HTTP_204_NO_CONTENT)
async def update_todo(db: db_dependency, todo_request: TodoRequest,
                      todo_id: int = Path(gt=0)):
    todo_model = db.query(Todos).filter(Todos.id == todo_id).first()
    if todo_model is None:
        raise HTTPException(status_code=404, detail='Todo not found.')

    todo_model.title = todo_request.title
    todo_model.description = todo_request.description
    todo_model.priority = todo_request.priority
    todo_model.complete = todo_request.complete

    db.add(todo_model)
    db.commit()
```

1. Load the existing row (or 404).
2. Change its attributes in Python.
3. `db.add` + `db.commit()`: SQLAlchemy notices which attributes changed and sends an `UPDATE`.

(`db.add` isn't strictly needed for an object the session already loaded, but it does no harm and makes the intent clear.)

## 7. Deleting

```python
@app.delete("/todo/{todo_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_todo(db: db_dependency, todo_id: int = Path(gt=0)):
    todo_model = db.query(Todos).filter(Todos.id == todo_id).first()
    if todo_model is None:
        raise HTTPException(status_code=404, detail='Todo not found.')
    db.query(Todos).filter(Todos.id == todo_id).delete()
    db.commit()
```

Check it exists first (so we can send a clean 404), then delete with a filtered query and commit.

::: key The pattern for every endpoint
**get the session** (`db: db_dependency`) → **find** (`query().filter().first()`) → **404 if missing** → **change** (`add` / set attributes / `delete`) → **`commit()`**. Every endpoint in Project 3 follows this shape.
:::

::: warn Forgot commit?
If the response says 201 or 204 but nothing shows up in the database, check for a missing `db.commit()`. The session quietly throws uncommitted changes away when `get_db` closes it.
:::

::: quiz
? In `get_db`, when does `db.close()` run?
- Before the endpoint starts
+ After the endpoint has finished, even if it raised an error
- Only if there was an error
> `yield` pauses `get_db` during the request; `finally` runs afterwards, always.
? What does `Depends(get_db)` tell FastAPI?
+ Call `get_db` to produce this argument, and clean up after the request
- Read `db` from the query string
- Only run this endpoint if the database is online
> That's dependency injection: the endpoint declares what it needs, FastAPI provides it.
? `db.query(Todos).filter(Todos.id == 99).first()` finds nothing. What does it return?
- An empty list
+ `None`
- It raises a 404 by itself
> `first()` returns `None`; your code decides to raise the 404.
? You call `db.add(todo_model)` but forget `db.commit()`. What happens?
- The todo is saved anyway
+ Nothing is saved
- The server crashes
> With `autocommit=False`, only `commit()` writes to the database.
:::

::: remember
- `get_db()` opens a session, **yields** it to the endpoint, and **closes it in `finally`**.
- `Depends(get_db)` = dependency injection; `db_dependency = Annotated[Session, Depends(get_db)]` saves typing.
- Read: `db.query(Model).filter(...).first()` / `.all()`.
- Create: `db.add(obj)` + `db.commit()`. Update: change attributes + `commit()`. Delete: `query().filter().delete()` + `commit()`.
- Pattern: find → 404 if missing → change → commit.
:::
