::: learn
- Why we write tests, and the difference between **unit** and **integration** tests
- **pytest** from zero: test files, `assert`, running tests, reading the output
- **Fixtures**: setup and cleanup with `@pytest.fixture` and `yield`
- **TestClient**: calling your API in a test without starting Uvicorn
- A separate **test database**, and `app.dependency_overrides` to swap `get_db` and `get_current_user`
- Every test file of the Todo app, line by line, plus async tests and `pytest.raises`
:::

This is **Project 4** of the course: the Todo app gets a full test suite. Tests are what let you change code later without being scared of breaking something, and interviewers love to ask about them.

## 1. Why test?

Every time you change the Todo app, you'd have to open /docs and click through ~15 endpoints by hand to check nothing broke. Tests do that clicking for you in a second, every time.

| Kind | Tests | Example |
|---|---|---|
| **Unit test** | one small piece on its own | `authenticate_user('akash', 'wrong', db)` returns `False` |
| **Integration test** | pieces working together through the real app | `POST /todo` with JSON → 201 → the row is really in the database |

::: analogy Think of it like a car factory
A unit test checks one part on the bench: does this brake pad grip? An integration test puts the car on the track: press the pedal, does the car stop? You want both: the bench finds which part is broken, the track proves the whole thing works.
:::

## 2. Folder changes for Project 4

To let tests import the app, Project 4 turns `TodoApp` into a proper package with **relative imports**:

```python
# main.py
from .models import Base
from .database import engine
from .routers import auth, todos, admin, users

# models.py
from .database import Base

# routers/todos.py (and the others)
from ..models import Todos          # two dots = the folder above routers/
from ..database import SessionLocal
```

Because of the dots, you now run things from the folder **above** `TodoApp` (`Project 4`):

```bash
cd "Project 4"
uvicorn TodoApp.main:app --reload
pytest
```

`main.py` also gets a tiny endpoint that's handy for tests and for servers checking the app is alive:

```python
@app.get("/healthy")
def health_check():
    return {'status': 'Healthy'}
```

The tests live in a new package:

```text
Project 4/
└── TodoApp/
    ├── main.py, models.py, database.py, routers/...
    └── test/
        ├── __init__.py
        ├── utils.py          ← shared setup: test DB, overrides, fixtures
        ├── test_example.py   ← pytest basics
        ├── test_main.py      ← /healthy
        ├── test_todos.py
        ├── test_admin.py
        ├── test_users.py
        └── test_auth.py
```

```bash
pip install pytest httpx pytest-asyncio
```

- **`pytest`**: the test runner.
- **`httpx`**: FastAPI's `TestClient` is built on it.
- **`pytest-asyncio`**: lets you test `async def` functions.

## 3. pytest basics

pytest finds files named **`test_*.py`** and runs every function named **`test_*`** in them. Inside, you use plain **`assert`**: if the condition is false, the test fails.

```python
def test_equal_or_not_equal():
    assert 3 == 3
    assert 3 != 1


def test_is_instance():
    assert isinstance('this is a string', str)
    assert not isinstance('10', int)


def test_boolean():
    validated = True
    assert validated is True
    assert ('hello' == 'world') is False


def test_greater_and_less_than():
    assert 7 > 3
    assert 4 < 10


def test_list():
    num_list = [1, 2, 3, 4, 5]
    any_list = [False, False]
    assert 1 in num_list
    assert 7 not in num_list
    assert all(num_list)        # every item is truthy
    assert not any(any_list)    # no item is truthy
```

Run them:

```bash
pytest                       # everything
pytest -v                    # one line per test, with names
pytest TodoApp/test/test_todos.py              # one file
pytest TodoApp/test/test_todos.py::test_create_todo   # one test
pytest -k "password"         # tests whose name contains "password"
pytest -x                    # stop at the first failure
```

Output: a **`.`** for each pass, **`F`** for a failure, and at the end a summary like `25 passed in 1.8s`. For a failure, pytest shows the line and both values, e.g. `assert 404 == 200`.

::: tip A sneaky bug in the course's test_example.py
```python
def test_type():
    assert type('Hello' is str)
```
`'Hello' is str` is `False`, and `type(False)` is the class `bool`, which is always truthy, so this test **can never fail**. What was meant is `assert type('Hello') is str`. A good reminder: a test that can't fail tests nothing.
:::

## 4. Fixtures: shared setup

A **fixture** is a function that prepares something a test needs. A test asks for it by having an argument with the fixture's name:

```python
import pytest


class Student:
    def __init__(self, first_name: str, last_name: str, major: str, years: int):
        self.first_name = first_name
        self.last_name = last_name
        self.major = major
        self.years = years


@pytest.fixture
def default_employee():
    return Student('John', 'Doe', 'Computer Science', 3)


def test_person_initialization(default_employee):
    assert default_employee.first_name == 'John', 'First name should be John'
    assert default_employee.last_name == 'Doe', 'Last name should be Doe'
    assert default_employee.major == 'Computer Science'
    assert default_employee.years == 3
```

- pytest sees the argument `default_employee`, runs the fixture with that name, and passes in what it returns. Every test gets a **fresh** one.
- The text after the comma in `assert x, 'message'` is printed when it fails.
- With **`yield`** instead of `return`, code after the `yield` runs **after** the test: perfect for cleanup (section 7).

## 5. TestClient: calling the API in a test

```python
from fastapi.testclient import TestClient
from ..main import app
from fastapi import status

client = TestClient(app)


def test_return_health_check():
    response = client.get("/healthy")
    assert response.status_code == status.HTTP_200_OK
    assert response.json() == {'status': 'Healthy'}
```

**`TestClient(app)`** sends requests straight into your app in memory: no Uvicorn, no network, no port. It has `.get`, `.post(json=...)`, `.put`, `.delete`, and the response has `.status_code` and `.json()`.

## 6. A separate test database

Tests create and delete data. They must **never** touch your real `todosapp.db`. `test/utils.py` makes a separate SQLite file:

```python
from sqlalchemy import create_engine, text
from sqlalchemy.pool import StaticPool
from sqlalchemy.orm import sessionmaker
from ..database import Base
from ..main import app
from fastapi.testclient import TestClient
import pytest
from ..models import Todos, Users
from ..routers.auth import bcrypt_context

SQLALCHEMY_DATABASE_URL = "sqlite:///./testdb.db"

engine = create_engine(
    SQLALCHEMY_DATABASE_URL,
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)

TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base.metadata.create_all(bind=engine)
```

- **`testdb.db`**: a throwaway database just for tests.
- **`poolclass=StaticPool`**: use **one** shared connection for everything. The test code and the app (running inside TestClient) then see the same data straight away.
- **`create_all`** builds the `users` and `todos` tables in the test database.

## 7. dependency_overrides: swapping the real pieces

The endpoints ask for `db: db_dependency` (the real database) and `user: user_dependency` (a real JWT). In tests we want the test database and a pretend logged-in user. FastAPI lets you **replace any dependency**:

```python
def override_get_db():
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()


def override_get_current_user():
    return {'username': 'codingwithrobytest', 'id': 1, 'user_role': 'admin'}


client = TestClient(app)
```

and at the top of each test file:

```python
from ..routers.todos import get_db, get_current_user

app.dependency_overrides[get_db] = override_get_db
app.dependency_overrides[get_current_user] = override_get_current_user
```

**`app.dependency_overrides`** is a dictionary: *"whenever an endpoint depends on `get_db`, call `override_get_db` instead"*. Now every request in the tests uses `testdb.db` and is "logged in" as user 1, an admin, with no token needed.

See what each override changes:

[[demo:overrides]]

### Fixtures that put data in, then clean up

```python
@pytest.fixture
def test_todo():
    todo = Todos(
        title="Learn to code!",
        description="Need to learn everyday!",
        priority=5,
        complete=False,
        owner_id=1,
    )

    db = TestingSessionLocal()
    db.add(todo)
    db.commit()
    yield todo
    with engine.connect() as connection:
        connection.execute(text("DELETE FROM todos;"))
        connection.commit()


@pytest.fixture
def test_user():
    user = Users(
        username="codingwithrobytest",
        email="codingwithrobytest@email.com",
        first_name="Eric",
        last_name="Roby",
        hashed_password=bcrypt_context.hash("testpassword"),
        role="admin",
        phone_number="(111)-111-1111"
    )
    db = TestingSessionLocal()
    db.add(user)
    db.commit()
    yield user
    with engine.connect() as connection:
        connection.execute(text("DELETE FROM users;"))
        connection.commit()
```

- **Before `yield`**: insert one known todo (or user). Its id will be **1**, since the table is empty.
- **`yield todo`**: the test runs now.
- **After `yield`**: empty the table, so the next test starts clean. **`text("DELETE FROM todos;")`** runs raw SQL.

The test files start with **`from .utils import *`**, which brings in `client`, `app`, `TestingSessionLocal`, the overrides and the fixtures.

## 8. Testing the todo endpoints

```python
def test_read_all_authenticated(test_todo):
    response = client.get("/")
    assert response.status_code == status.HTTP_200_OK
    assert response.json() == [{'complete': False, 'title': 'Learn to code!',
                                'description': 'Need to learn everyday!', 'id': 1,
                                'priority': 5, 'owner_id': 1}]


def test_read_one_authenticated_not_found():
    response = client.get("/todo/999")
    assert response.status_code == 404
    assert response.json() == {'detail': 'Todo not found.'}


def test_create_todo(test_todo):
    request_data = {
        'title': 'New Todo!',
        'description': 'New todo description',
        'priority': 5,
        'complete': False,
    }

    response = client.post('/todo/', json=request_data)
    assert response.status_code == 201

    db = TestingSessionLocal()
    model = db.query(Todos).filter(Todos.id == 2).first()
    assert model.title == request_data.get('title')
    assert model.description == request_data.get('description')
    assert model.priority == request_data.get('priority')
    assert model.complete == request_data.get('complete')


def test_update_todo(test_todo):
    request_data = {
        'title': 'Change the title of the todo already saved!',
        'description': 'Need to learn everyday!',
        'priority': 5,
        'complete': False,
    }

    response = client.put('/todo/1', json=request_data)
    assert response.status_code == 204
    db = TestingSessionLocal()
    model = db.query(Todos).filter(Todos.id == 1).first()
    assert model.title == 'Change the title of the todo already saved!'


def test_delete_todo(test_todo):
    response = client.delete('/todo/1')
    assert response.status_code == 204
    db = TestingSessionLocal()
    model = db.query(Todos).filter(Todos.id == 1).first()
    assert model is None
```

The pattern for every test: **arrange** (the fixture puts data in) → **act** (one request) → **assert** (check the status, the JSON, and the database itself). Checking the database matters: a 201 means nothing if the row wasn't actually saved.

Notice there's a "happy path" test **and** a "not found" test for each endpoint (`test_update_todo_not_found`, `test_delete_todo_not_found` use id 999). Error paths break just as often as happy ones.

::: tip Why does `client.post('/todo/')` work when the route is `/todo`?
FastAPI answers `/todo/` with a **307 redirect** to `/todo`, and TestClient follows redirects, re-sending the POST. It works, but it's cleaner to call the exact path, `client.post('/todo', ...)`.
:::

## 9. Admin and users tests

```python
# test_admin.py
def test_admin_read_all_authenticated(test_todo):
    response = client.get("/admin/todo")
    assert response.status_code == status.HTTP_200_OK
    assert response.json() == [{'complete': False, 'title': 'Learn to code!',
                                'description': 'Need to learn everyday!', 'id': 1,
                                'priority': 5, 'owner_id': 1}]


def test_admin_delete_todo_not_found():
    response = client.delete("/admin/todo/9999")
    assert response.status_code == 404
    assert response.json() == {'detail': 'Todo not found.'}
```

```python
# test_users.py
def test_return_user(test_user):
    response = client.get("/user")
    assert response.status_code == status.HTTP_200_OK
    assert response.json()['username'] == 'codingwithrobytest'
    assert response.json()['role'] == 'admin'
    assert response.json()['phone_number'] == '(111)-111-1111'


def test_change_password_success(test_user):
    response = client.put("/user/password", json={"password": "testpassword",
                                                  "new_password": "newpassword"})
    assert response.status_code == status.HTTP_204_NO_CONTENT


def test_change_password_invalid_current_password(test_user):
    response = client.put("/user/password", json={"password": "wrong_password",
                                                  "new_password": "newpassword"})
    assert response.status_code == status.HTTP_401_UNAUTHORIZED
    assert response.json() == {'detail': 'Error on password change'}


def test_change_phone_number_success(test_user):
    response = client.put("/user/phonenumber/2222222222")
    assert response.status_code == status.HTTP_204_NO_CONTENT
```

The admin tests pass because `override_get_current_user` returns `user_role: 'admin'`. To test the "not admin" case, you'd set a different override in that test.

## 10. Testing auth: unit tests, async and pytest.raises

```python
from .utils import *
from ..routers.auth import get_db, authenticate_user, create_access_token, SECRET_KEY, ALGORITHM, get_current_user
from jose import jwt
from datetime import timedelta
import pytest
from fastapi import HTTPException

app.dependency_overrides[get_db] = override_get_db


def test_authenticate_user(test_user):
    db = TestingSessionLocal()

    authenticated_user = authenticate_user(test_user.username, 'testpassword', db)
    assert authenticated_user is not None
    assert authenticated_user.username == test_user.username

    non_existent_user = authenticate_user('WrongUserName', 'testpassword', db)
    assert non_existent_user is False

    wrong_password_user = authenticate_user(test_user.username, 'wrongpassword', db)
    assert wrong_password_user is False


def test_create_access_token():
    token = create_access_token('testuser', 1, 'user', timedelta(days=1))

    decoded_token = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM],
                               options={'verify_signature': False})

    assert decoded_token['sub'] == 'testuser'
    assert decoded_token['id'] == 1
    assert decoded_token['role'] == 'user'


@pytest.mark.asyncio
async def test_get_current_user_valid_token():
    encode = {'sub': 'testuser', 'id': 1, 'role': 'admin'}
    token = jwt.encode(encode, SECRET_KEY, algorithm=ALGORITHM)

    user = await get_current_user(token=token)
    assert user == {'username': 'testuser', 'id': 1, 'user_role': 'admin'}


@pytest.mark.asyncio
async def test_get_current_user_missing_payload():
    encode = {'role': 'user'}
    token = jwt.encode(encode, SECRET_KEY, algorithm=ALGORITHM)

    with pytest.raises(HTTPException) as excinfo:
        await get_current_user(token=token)

    assert excinfo.value.status_code == 401
    assert excinfo.value.detail == 'Could not validate user.'
```

- These call the functions **directly**: unit tests, no HTTP.
- **`options={'verify_signature': False}`**: decode just to read the claims. (Here it would also verify fine, since we know the key; the option shows how to peek at any token.)
- **`@pytest.mark.asyncio`** + `async def`: `get_current_user` is `async`, so the test must `await` it. `pytest-asyncio` provides the marker.
- **`with pytest.raises(HTTPException) as excinfo:`**: the test **passes only if** that exception is raised inside the block. `excinfo.value` is the exception, so you can check its `status_code` and `detail`.

::: warn Common problems
- **`ImportError: attempted relative import with no known parent package`**: you ran `pytest` or `uvicorn` from inside `TodoApp`. Run from `Project 4`, and make sure `TodoApp/__init__.py` and `test/__init__.py` exist.
- **Tests pass alone but fail together**: some data wasn't cleaned up. Make sure every fixture deletes what it added after `yield`.
- **A test changed your real database**: an override is missing (or set in the wrong file), so the real `get_db` was used.
- **`async def functions are not natively supported`**: install `pytest-asyncio` and add `@pytest.mark.asyncio`.
:::

::: quiz
? Which functions does pytest run?
- Every function in the project
+ Functions named `test_*` in files named `test_*.py`
- Only functions decorated with `@test`
> The naming convention is how pytest discovers tests.
? What does `app.dependency_overrides[get_db] = override_get_db` do?
+ Every endpoint that depends on `get_db` gets `override_get_db` instead
- It deletes the real database
- It runs `get_db` twice
> That's how tests use `testdb.db` and a pretend user.
? In a fixture with `yield`, when does the code after `yield` run?
- Before the test
+ After the test finishes
- Only if the test fails
> Setup before yield, cleanup after.
? Why does `test_create_todo` query the database after the request?
- To make the test slower
+ A 201 status alone doesn't prove the row was really saved
- Because `response.json()` is empty
> Check the effect, not just the status code.
? What does `with pytest.raises(HTTPException):` check?
+ That the code inside raises an HTTPException; the test fails if it doesn't
- That no exception happens
- That the server returns 500
> Use it to test error paths of plain functions.
:::

::: remember
- **Unit** tests check one function; **integration** tests go through the app with `TestClient`.
- pytest: files `test_*.py`, functions `test_*`, plain `assert`. `pytest -v`, `-k`, `-x`.
- **Fixtures** (`@pytest.fixture`) prepare data; with `yield`, cleanup runs after the test.
- Use a separate **test database** (`StaticPool` so everyone shares one connection).
- **`app.dependency_overrides`** swaps `get_db` and `get_current_user` for test versions.
- Test the happy path **and** the error paths; check the database, not just the status.
- `@pytest.mark.asyncio` for async functions; `pytest.raises` for expected exceptions.
:::
