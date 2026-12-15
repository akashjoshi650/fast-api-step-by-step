::: learn
- The problem: `create_all` can't change a table that already exists
- What a **database migration** is, and what **Alembic** does
- Every command: `alembic init`, `revision`, `upgrade`, `downgrade`, `current`, `history`
- What to change in `alembic.ini` and `alembic/env.py`, line by line
- The course's migration: adding `phone_number` to `users`, and the code that uses it
- Autogenerate, and the mistakes people make
:::

This is **Project 3.5** of the course: the same Todo app, plus one new column. It's small, but the tool it teaches, Alembic, is in almost every real FastAPI or Flask project.

## 1. The problem

The app is running, people have signed up, there are todos in `todosapp.db`. Now we want users to have a **phone number**. So we add a line to the model:

```python
class Users(Base):
    __tablename__ = 'users'
    ...
    role = Column(String)
    phone_number = Column(String)     # new
```

Restart the server and… the database still has no `phone_number` column. Remember: `Base.metadata.create_all()` only creates tables that **don't exist**. `users` exists, so it's skipped. Any code that reads `user.phone_number` now crashes with *no such column: users.phone_number*.

The quick fix (delete the database file, restart) throws away every user and todo. Fine on your laptop, a disaster in production.

## 2. Migrations and Alembic

A **migration** is a small script that changes the database's **structure** (add a column, rename a table, add an index) **without losing the data**. Each migration has:

- an **`upgrade()`**: apply the change;
- a **`downgrade()`**: undo it;
- an **id**, and the id of the migration before it, so they form a chain.

**Alembic** is the migration tool made by the SQLAlchemy authors. It keeps a little table called **`alembic_version`** inside your database that records which migration the database is at, so it knows what's left to run.

::: analogy Think of it like Git for your database structure
Each migration is a commit: "added phone_number to users". `upgrade` moves forward one commit, `downgrade` goes back one. `alembic_version` is like `HEAD`: it says where this database currently is. Your teammate runs `alembic upgrade head` and their database catches up to yours, with their own data untouched.
:::

## 3. Setting it up

```bash
pip install alembic
cd TodoApp
alembic init alembic
```

`alembic init alembic` creates:

```text
TodoApp/
├── alembic.ini              ← settings: where the DB is, logging
└── alembic/
    ├── env.py               ← how Alembic connects and finds your models
    ├── script.py.mako       ← template for new migration files
    ├── README
    └── versions/            ← your migrations go here
```

### alembic.ini: point it at the database

Find the `sqlalchemy.url` line and set it to the same URL as `database.py`:

```ini
[alembic]
script_location = alembic
prepend_sys_path = .
sqlalchemy.url = sqlite:///./todosapp.db
```

- **`script_location`**: where the `alembic/` folder is.
- **`prepend_sys_path = .`**: adds the current folder to Python's path, so `env.py` can `import models`.
- **`sqlalchemy.url`**: which database to migrate. For Postgres it would be `postgresql://postgres:...@localhost/TodoApplicationDatabase`.

### alembic/env.py: tell it about your models

Two small edits near the top:

```python
from logging.config import fileConfig
from sqlalchemy import engine_from_config
from sqlalchemy import pool
from alembic import context
import models                                   # 1. import your models

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = models.Base.metadata          # 2. was: target_metadata = None
```

- **`import models`**: so Alembic can see the `Users` and `Todos` classes.
- **`target_metadata = models.Base.metadata`**: the description of all your tables. Alembic compares it with the real database when you **autogenerate** (section 7).

The rest of `env.py` (`run_migrations_offline`, `run_migrations_online`) is generated for you: "online" connects to the database and runs the migrations; "offline" just prints the SQL instead. You don't need to touch them.

## 4. Writing the first migration

```bash
alembic revision -m "create phone number for user col"
```

This creates `alembic/versions/aeff25f89db0_create_phone_number_for_user_col.py` (the id is random). Fill in the two functions:

```python
"""create phone number for user col

Revision ID: aeff25f89db0
Revises:
Create Date: 2023-08-28 19:59:25.616334

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'aeff25f89db0'
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('users', sa.Column('phone_number', sa.String(), nullable=True))


def downgrade() -> None:
    op.drop_column('users', 'phone_number')
```

- **`revision`**: this migration's id.
- **`down_revision = None`**: the migration before it. `None` means "this is the first one". The next migration will have `down_revision = 'aeff25f89db0'`, and that's how the chain is built.
- **`op.add_column('users', sa.Column(...))`**: `ALTER TABLE users ADD COLUMN phone_number VARCHAR`.
- **`nullable=True`**: existing users have no phone number yet, so the column must allow empty (`NULL`) values. Adding a `NOT NULL` column to a table that already has rows fails unless you give a default.
- **`op.drop_column(...)`**: the exact opposite, so `downgrade` can undo it.

## 5. Running it

```bash
alembic upgrade aeff25f89db0     # apply up to this revision
# or
alembic upgrade head             # apply everything that's new
```

Alembic prints `Running upgrade  -> aeff25f89db0, create phone number for user col`. Check with sqlite3: `.schema users` now shows `phone_number VARCHAR`, and every old user is still there with `phone_number` = `NULL`.

To undo:

```bash
alembic downgrade -1             # go back one migration
```

| Command | Does |
|---|---|
| `alembic init alembic` | create the setup (once per project) |
| `alembic revision -m "msg"` | new empty migration file |
| `alembic revision --autogenerate -m "msg"` | new migration, filled in by comparing models with the DB |
| `alembic upgrade head` | run every migration not yet applied |
| `alembic upgrade <id>` / `+1` | go up to a revision / one step |
| `alembic downgrade -1` / `<id>` / `base` | go back one / to a revision / all the way |
| `alembic current` | which revision the database is at |
| `alembic history` | list all migrations in order |

Step through the chain and watch the table and `alembic_version` change:

[[demo:alembic]]

## 6. Using the new column in the app

Once the column exists, the code can use it. In Project 3.5:

**`models.py`**: `phone_number = Column(String)` (from section 1).

**`routers/auth.py`**: sign-up asks for a phone number and saves it:

```python
class CreateUserRequest(BaseModel):
    username: str
    email: str
    first_name: str
    last_name: str
    password: str
    role: str
    phone_number: str


@router.post("/", status_code=status.HTTP_201_CREATED)
async def create_user(db: db_dependency, create_user_request: CreateUserRequest):
    create_user_model = Users(
        ...
        is_active=True,
        phone_number=create_user_request.phone_number
    )
```

**`routers/users.py`**: a new endpoint to change it:

```python
@router.put("/phonenumber/{phone_number}", status_code=status.HTTP_204_NO_CONTENT)
async def change_phonenumber(user: user_dependency, db: db_dependency,
                             phone_number: str):
    if user is None:
        raise HTTPException(status_code=401, detail='Authentication Failed')
    user_model = db.query(Users).filter(Users.id == user.get('id')).first()
    user_model.phone_number = phone_number
    db.add(user_model)
    db.commit()
```

The order matters: **migrate first, then deploy the code that uses the column**. Code that reads a column the database doesn't have yet crashes.

::: tip Phone number in the path?
Putting the phone number in the URL (`/user/phonenumber/9876543210`) is how the course does it, and it works. In a real API you'd usually send it in a JSON body (`{"phone_number": "..."}`), because URLs end up in server logs and browser history.
:::

## 7. Autogenerate: let Alembic write it

Because `env.py` has `target_metadata = models.Base.metadata`, Alembic can **compare your models with the real database** and write the migration for you:

```bash
alembic revision --autogenerate -m "add phone number"
```

It notices `phone_number` is in `Users` but not in the `users` table and writes the `op.add_column(...)` / `op.drop_column(...)` lines itself. **Always open the file and read it** before running `upgrade`: autogenerate can't detect everything (renames look like "drop + add", which loses data), and SQLite can't do some changes (like altering a column's type) without extra work.

::: warn Common mistakes
- **`FAILED: Can't locate revision identified by '...'`**: the database's `alembic_version` points to a migration file that's missing. Usually a file was deleted or not pulled from Git.
- **`No module named 'models'`** when running alembic: run it from inside `TodoApp`, and keep `prepend_sys_path = .` in `alembic.ini`.
- **Autogenerate made an empty migration**: `target_metadata` is still `None`, or `models` wasn't imported in `env.py`.
- **Editing an old migration that's already been run**: don't. Write a new migration instead; others' databases already ran the old one.
- **`create_all` and Alembic fighting**: once you use Alembic, let migrations own the schema. Many projects remove `create_all` from `main.py`.
:::

::: quiz
? Why didn't restarting the server add the new `phone_number` column?
- The server needs to be reinstalled
+ `create_all` only creates missing tables; it never alters existing ones
- SQLite doesn't support new columns
> That gap is exactly what migrations fill.
? What does `alembic upgrade head` do?
+ Runs every migration the database hasn't run yet
- Creates a new migration file
- Deletes all tables and recreates them
> `head` = the newest migration in the chain.
? Why `nullable=True` on the new column?
- Phone numbers can't be validated
+ Existing users have no phone number, so their rows need to allow NULL
- Alembic requires it for every column
> Adding a NOT NULL column to a table with rows fails unless you give a default.
? How does Alembic know which migrations a database has already run?
- It reads the migration file names
+ It stores the current revision id in an `alembic_version` table in that database
- It asks the developer
> Each database tracks its own position in the chain.
? What does `down_revision` link to?
- The next migration
+ The previous migration in the chain
- The database URL
> `None` means it's the first migration.
:::

::: remember
- Changing a model doesn't change the table. **Migrations** do, without losing data.
- Setup: `alembic init alembic`, set `sqlalchemy.url` in `alembic.ini`, set `target_metadata = models.Base.metadata` in `env.py`.
- `alembic revision -m "..."` → fill in `upgrade()` / `downgrade()` with `op.add_column` / `op.drop_column`.
- `alembic upgrade head` forward, `alembic downgrade -1` back; `alembic_version` remembers where the DB is.
- New columns on existing tables: `nullable=True` (or a default). Migrate first, then ship code that uses it.
- `--autogenerate` writes migrations for you; always read them first.
:::
