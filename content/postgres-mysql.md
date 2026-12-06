::: learn
- When SQLite is enough, and when you need a database **server** like PostgreSQL or MySQL
- How little of the code changes: just the **database URL** and a driver
- Setting up **PostgreSQL** with pgAdmin, and connecting with `psycopg2`
- Setting up **MySQL** with MySQL Workbench, and connecting with `PyMySQL`
- The course's SQL scripts, and the errors people hit most
:::

The Todo app works with SQLite. The last part of Project 3 shows that the **same app** can run on a production database by changing a single line. That's the payoff of using an ORM.

## 1. SQLite vs a database server

| | SQLite | PostgreSQL / MySQL |
|---|---|---|
| What it is | a library that reads and writes **one file** | a **server program** you connect to over the network |
| Setup | nothing | install, create a user and a database |
| Many users writing at once | weak: one writer at a time | built for it |
| Typical use | learning, tests, small apps, phones | real web apps, teams, production |
| Python driver | built in | `psycopg2-binary` (Postgres), `PyMySQL` (MySQL) |

::: analogy Think of it like a diary vs a bank
SQLite is a personal diary: in your bag, nothing to set up, perfect for one person. PostgreSQL and MySQL are a bank: a separate building with staff and security, made for thousands of customers at the same time. You visit the bank with an address and credentials: the **database URL**.
:::

## 2. Only database.py changes

```python
# SQLite (before)
SQLALCHEMY_DATABASE_URL = 'sqlite:///./todosapp.db'
engine = create_engine(SQLALCHEMY_DATABASE_URL, connect_args={'check_same_thread': False})

# PostgreSQL
SQLALCHEMY_DATABASE_URL = 'postgresql://postgres:test1234!@localhost/TodoApplicationDatabase'
engine = create_engine(SQLALCHEMY_DATABASE_URL)

# MySQL
SQLALCHEMY_DATABASE_URL = 'mysql+pymysql://root:test1234!@127.0.0.1:3306/TodoApplicationDatabase'
engine = create_engine(SQLALCHEMY_DATABASE_URL)
```

`models.py`, the routers, the queries: **nothing else changes**. SQLAlchemy writes the right SQL dialect for each database. And **`connect_args={'check_same_thread': False}` goes away**: it's SQLite-only, and Postgres/MySQL drivers reject it.

A database URL always has the same shape:

```text
dialect+driver://username:password@host:port/database_name
```

Build one:

[[demo:dburl]]

## 3. PostgreSQL

1. **Install** PostgreSQL from postgresql.org (the Windows installer includes **pgAdmin**, a GUI). Remember the password you set for the `postgres` user. Default port: **5432**.
2. In **pgAdmin**: Servers → PostgreSQL → right-click **Databases** → Create → Database → name it `TodoApplicationDatabase`.
3. Open the **Query Tool** on that database and run the course's `Database Scripts/PostgreSQLScript.sql` (it creates `users` and `todos`). Optional: `create_all` would create them too.
4. Install the driver: `pip install psycopg2-binary`.
5. Change the URL in `database.py`, restart Uvicorn, sign up, log in, add todos. Check them in pgAdmin with `SELECT * FROM todos;`.

The PostgreSQL script, so you can see the differences from SQLite:

```sql
CREATE TABLE users (
  id SERIAL,
  email varchar(200) DEFAULT NULL,
  username varchar(45) DEFAULT NULL,
  first_name varchar(45) DEFAULT NULL,
  last_name varchar(45) DEFAULT NULL,
  hashed_password varchar(200) DEFAULT NULL,
  is_active boolean DEFAULT NULL,
  role varchar(45) DEFAULT NULL,
  PRIMARY KEY (id)
);

CREATE TABLE todos (
  id SERIAL,
  title varchar(200) DEFAULT NULL,
  description varchar(200) DEFAULT NULL,
  priority integer  DEFAULT NULL,
  complete boolean  DEFAULT NULL,
  owner_id integer  DEFAULT NULL,
  PRIMARY KEY (id),
  FOREIGN KEY (owner_id) REFERENCES users(id)
);
```

- **`SERIAL`**: an integer that counts up automatically (1, 2, 3…), Postgres's way to make ids.
- **`varchar(200)`**: text up to 200 characters. **`boolean`**: real true/false (SQLite fakes it with 0/1).

## 4. MySQL

1. **Install** MySQL Community Server and **MySQL Workbench** from mysql.com. Set the `root` password. Default port: **3306**.
2. In Workbench, connect, then create the database: `CREATE DATABASE TodoApplicationDatabase;` and `USE TodoApplicationDatabase;`.
3. Run `Database Scripts/MySQLScript.sql`.
4. Install the driver: `pip install pymysql`.
5. Change the URL to `mysql+pymysql://root:<password>@127.0.0.1:3306/TodoApplicationDatabase` and restart.

MySQL's script differs in small ways: **`AUTO_INCREMENT`** instead of `SERIAL`, backticks around names, `int(1)` for true/false, and `ENGINE=InnoDB` (the storage engine that supports foreign keys).

## 5. Same app, three databases

| | SQLite | PostgreSQL | MySQL |
|---|---|---|---|
| URL starts with | `sqlite:///` | `postgresql://` | `mysql+pymysql://` |
| Driver to install | none | `psycopg2-binary` | `pymysql` |
| Default port | – (a file) | 5432 | 3306 |
| Auto id | `INTEGER PRIMARY KEY` | `SERIAL` | `AUTO_INCREMENT` |
| Booleans | 0 / 1 | `true` / `false` | `tinyint(1)` 0 / 1 |
| GUI | DB Browser for SQLite | pgAdmin | MySQL Workbench |
| `check_same_thread` | needed | remove it | remove it |

::: warn Common errors
- **`ModuleNotFoundError: No module named 'psycopg2'`** (or `'pymysql'`): install the driver in the **same virtual environment** Uvicorn runs from.
- **`password authentication failed for user "postgres"`** / **`Access denied for user 'root'`**: wrong password in the URL.
- **`database "TodoApplicationDatabase" does not exist`**: create it first (step 2). Names are case-sensitive in Postgres URLs.
- **`Connection refused`**: the database server isn't running (check Services on Windows), or the port is wrong.
- **`TypeError: 'check_same_thread' is an invalid keyword argument`**: remove `connect_args` when you leave SQLite.
- **Password has `@`, `/` or `:` in it**: those characters confuse the URL. Encode them (`@` → `%40`) or pick a password without them.
:::

::: tip Keep credentials out of code
Hard-coding the password in `database.py` is fine while learning. In a real project, read the URL from an environment variable: `SQLALCHEMY_DATABASE_URL = os.environ["DATABASE_URL"]`, so the password never lands on GitHub.
:::

::: quiz
? What do you change in the Todo app to move from SQLite to PostgreSQL?
+ The database URL (and drop `check_same_thread`), plus install the driver
- Every query in every router
- The models and the routers
> The ORM hides the differences; only the connection changes.
? In `postgresql://postgres:test1234!@localhost/TodoApplicationDatabase`, what is `TodoApplicationDatabase`?
- The username
- The table name
+ The database name
> Shape: dialect://user:password@host:port/database.
? Which Python package connects SQLAlchemy to MySQL in the course?
- psycopg2
+ PyMySQL
- sqlite3
> Hence `mysql+pymysql://` in the URL.
? Why would a real app use PostgreSQL instead of SQLite?
+ It's a server built for many users reading and writing at the same time
- SQLite can't store text
- FastAPI doesn't support SQLite in production
> SQLite is great for one process and small apps; a server database handles real traffic.
:::

::: remember
- Moving databases = **change the URL** (+ install the driver, + remove `check_same_thread`). Models and routes stay the same.
- URL shape: `dialect+driver://user:password@host:port/database`.
- Postgres: `postgresql://…`, driver `psycopg2-binary`, port 5432, GUI pgAdmin.
- MySQL: `mysql+pymysql://…`, driver `pymysql`, port 3306, GUI Workbench.
- Create the database first; keep the password out of your code.
:::
