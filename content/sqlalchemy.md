::: learn
- Why Project 3 moves from a Python list to a real **database**
- What a database, a table, a row, a column, a primary key and a foreign key are
- The handful of **SQL** commands you need: `SELECT`, `INSERT`, `UPDATE`, `DELETE`
- What an **ORM** is, and what **SQLAlchemy** does for you
- Every line of `database.py` and `models.py`, and how `create_all` makes the tables
- How to look inside `todosapp.db` with the `sqlite3` tool
:::

Project 3 is a **Todo app**: users sign up, log in, and keep their own list of todos. It's the first "real" app in the course, and it's built over the next seven stations. This one sets up the database.

## 1. Why a database?

In Projects 1 and 2, `BOOKS` was a Python list. Every save with `--reload`, every restart, every crash: the data was gone. And two copies of the server would each have their own list.

A **database** is a separate program whose whole job is to keep data **safely on disk**, find it fast, and let many requests read and write it at once without mixing things up.

::: analogy Think of it like a school register
A list in memory is notes on your hand: gone when you wash it. A database is the school register: one row per student, the same columns on every page (roll number, name, class), kept in the office, and anyone with permission can look someone up by roll number in seconds.
:::

## 2. Tables, rows and columns

A **relational database** keeps data in **tables**. Project 3 has two:

**`users`**

| id | email | username | first_name | last_name | hashed_password | is_active | role |
|---|---|---|---|---|---|---|---|
| 1 | akash@mail.com | akash | Akash | Joshi | $2b$12$Kx… | 1 | admin |

**`todos`**

| id | title | description | priority | complete | owner_id |
|---|---|---|---|---|---|
| 1 | Go to the store | Pick up eggs | 5 | 0 | 1 |
| 2 | Cut the lawn | Grass is getting long | 3 | 0 | 1 |

- A **row** is one record (one todo). A **column** is one piece of information that every row has (its title).
- **Primary key** (`id`): a unique number for each row. No two todos share an id. The database fills it in for you.
- **Foreign key** (`owner_id`): a column that holds **another table's primary key**. `owner_id = 1` means "this todo belongs to user 1". That's how todos are linked to users.

## 3. Just enough SQL

**SQL** (Structured Query Language) is how you talk to a relational database. Four commands do almost everything:

```sql
-- read
SELECT * FROM todos;
SELECT * FROM todos WHERE owner_id = 1;
SELECT title, priority FROM todos WHERE complete = 0 ORDER BY priority DESC;

-- create
INSERT INTO todos (title, description, priority, complete, owner_id)
VALUES ('Learn SQL', 'Four commands', 5, 0, 1);

-- change
UPDATE todos SET complete = 1 WHERE id = 3;

-- remove
DELETE FROM todos WHERE id = 3;
```

`*` means "all columns". `WHERE` picks which rows. Notice the pattern: **always give `UPDATE` and `DELETE` a `WHERE`**, or they change *every* row.

This is a **real SQLite database running in your browser**. Run the queries, change them, break things:

[[demo:sqlplay]]

## 4. What SQLAlchemy is: an ORM

Writing SQL strings inside Python works, but it's easy to make typos and hard to change databases later. **SQLAlchemy** is an **ORM** (Object Relational Mapper): you describe tables as **Python classes**, work with rows as **Python objects**, and SQLAlchemy writes the SQL for you.

| You write (Python) | SQLAlchemy sends (SQL) |
|---|---|
| `db.query(Todos).all()` | `SELECT * FROM todos` |
| `db.query(Todos).filter(Todos.id == 3).first()` | `SELECT * FROM todos WHERE id = 3 LIMIT 1` |
| `db.add(Todos(title='Learn', ...))` + `db.commit()` | `INSERT INTO todos (...) VALUES (...)` |
| `db.query(Todos).filter(Todos.id == 3).delete()` | `DELETE FROM todos WHERE id = 3` |

And **SQLite** is the database itself: a whole database in **one file** (`todosapp.db`), no server to install. It comes with Python. Perfect for learning; later stations move the same code to PostgreSQL or MySQL.

Install SQLAlchemy in your environment:

```bash
pip install sqlalchemy
```

## 5. The project folder

```text
TodoApp/
├── __init__.py
├── database.py      ← how to connect
├── models.py        ← what the tables look like
├── main.py          ← creates the app and the tables
└── todosapp.db      ← appears after the first run
```

`__init__.py` is an empty file that tells Python "this folder is a package". Run everything from **inside** `TodoApp`: `uvicorn main:app --reload`.

## 6. database.py: the connection

```python
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.ext.declarative import declarative_base

SQLALCHEMY_DATABASE_URL = 'sqlite:///./todosapp.db'

engine = create_engine(SQLALCHEMY_DATABASE_URL, connect_args={'check_same_thread': False})

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()
```

Line by line:

- **`SQLALCHEMY_DATABASE_URL`**: *where* the database is. `sqlite:///` means "SQLite, a file", and `./todosapp.db` means "a file called todosapp.db in the current folder". If the file doesn't exist, SQLite creates it.
- **`engine = create_engine(...)`**: the **engine** is SQLAlchemy's connection to the database. It knows how to open connections and send SQL.
- **`connect_args={'check_same_thread': False}`**: SQLite-only. By default SQLite only lets the thread that opened a connection use it. FastAPI may handle one request across different threads, so we switch that check off. (PostgreSQL and MySQL don't need this.)
- **`SessionLocal = sessionmaker(...)`**: a **factory** that makes database **sessions**. A session is one "conversation" with the database: you query, add, change and then **commit**. Each request will get its own session (next station).
  - `autocommit=False`: nothing is saved until **you** call `db.commit()`.
  - `autoflush=False`: don't push pending changes to the database by surprise before a query.
  - `bind=engine`: sessions use our engine.
- **`Base = declarative_base()`**: the parent class for all our table classes. SQLAlchemy uses it to keep a list of every table we define.

::: tip Newer import
In SQLAlchemy 2.x, `declarative_base` also lives at `from sqlalchemy.orm import declarative_base`. The `sqlalchemy.ext.declarative` path from the course still works but shows a deprecation warning. Same thing.
:::

## 7. models.py: the tables as classes

```python
from database import Base
from sqlalchemy import Column, Integer, String, Boolean, ForeignKey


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


class Todos(Base):
    __tablename__ = 'todos'

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String)
    description = Column(String)
    priority = Column(Integer)
    complete = Column(Boolean, default=False)
    owner_id = Column(Integer, ForeignKey("users.id"))
```

- **`class Todos(Base)`**: inheriting from `Base` registers this class as a table.
- **`__tablename__ = 'todos'`**: the real table name in the database.
- **`Column(Integer, primary_key=True, index=True)`**: an integer primary key. `index=True` builds an **index**, like the index at the back of a book, so lookups by id are fast.
- **`Column(String, unique=True)`**: no two users can have the same email or username. The database refuses a duplicate.
- **`Column(Boolean, default=False)`**: if you don't give a value, it's `False`. SQLite has no real boolean type, so it stores `0` and `1`.
- **`ForeignKey("users.id")`**: `owner_id` must hold an `id` from the `users` table. Note it's the **table name** (`users`), not the class name (`Users`).

::: key Models vs Pydantic schemas
`Todos` (SQLAlchemy model) describes how a todo is **stored in the database**. `TodoRequest` (Pydantic model, next station) describes what a client may **send**. Same idea as `Book` vs `BookRequest` in Project 2, just with a database behind it.
:::

## 8. main.py: creating the tables

```python
from fastapi import FastAPI
import models
from database import engine

app = FastAPI()

models.Base.metadata.create_all(bind=engine)
```

**`Base.metadata.create_all(bind=engine)`** looks at every class that inherits from `Base` and runs `CREATE TABLE` for each table that **doesn't exist yet**. Start the server once and `todosapp.db` appears with both tables.

::: warn create_all never changes an existing table
If `todos` already exists and you add a new column to the `Todos` class, `create_all` does **nothing**: the table is already there. While learning, the quick fix is to delete `todosapp.db` and restart (you lose the data). The proper fix is **Alembic** (Project 3.5), which updates tables without losing data.
:::

## 9. Looking inside with sqlite3

The `sqlite3` command-line tool lets you run SQL on the file directly. (On Windows, download the "command-line tools" zip from sqlite.org and put `sqlite3.exe` somewhere on your PATH.)

```bash
cd TodoApp
sqlite3 todosapp.db
```

```sql
.schema                 -- show every CREATE TABLE
.mode column            -- nicer output
.headers on
SELECT * FROM todos;
INSERT INTO todos (title, description, priority, complete) VALUES ('Go to the store', 'Pick up eggs', 5, False);
DELETE FROM todos WHERE id = 4;
.quit
```

Commands starting with a dot (`.schema`, `.mode`, `.quit`) belong to the sqlite3 tool, not to SQL. You can also use a GUI like **DB Browser for SQLite** or the **SQLite Viewer** extension in VS Code.

::: quiz
? What's a foreign key?
- A key that encrypts the table
+ A column that holds the primary key of a row in another table
- The first column of every table
> `owner_id` holds a `users.id`, linking each todo to the user who owns it.
? What does `models.Base.metadata.create_all(bind=engine)` do?
+ Creates every table defined with `Base` that doesn't exist yet
- Deletes and recreates all tables on every start
- Adds new columns to existing tables
> It only creates missing tables. Changing existing ones needs Alembic or a fresh database file.
? Why `connect_args={'check_same_thread': False}`?
- It makes SQLite faster
+ SQLite normally refuses use from a different thread, and FastAPI can use several threads
- It's needed for every database
> It's SQLite-only; PostgreSQL and MySQL don't need it.
? With `autocommit=False`, when is a new todo actually saved?
- As soon as you call `db.add(...)`
+ When you call `db.commit()`
- When the server shuts down
> `add` stages the change in the session; `commit` writes it to the database.
? What's wrong with `DELETE FROM todos;`?
+ There's no WHERE, so it deletes every row
- DELETE needs a column list
- Nothing
> Always add `WHERE` to UPDATE and DELETE.
:::

::: remember
- A **database** keeps data on disk; data lives in **tables** of **rows** and **columns**.
- **Primary key** = unique id per row. **Foreign key** = a column pointing at another table's primary key.
- SQL basics: `SELECT`, `INSERT`, `UPDATE ... WHERE`, `DELETE ... WHERE`.
- **SQLAlchemy** is an ORM: tables are classes, rows are objects, it writes the SQL.
- `database.py`: URL → `engine` → `SessionLocal` → `Base`. `models.py`: classes with `__tablename__` and `Column`s.
- `create_all` makes missing tables only; it never changes existing ones.
:::
