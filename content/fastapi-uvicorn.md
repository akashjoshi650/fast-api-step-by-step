::: learn
- What **FastAPI** is, and what **Uvicorn** is, and why you need both
- How to set up a project folder with a **virtual environment**
- What every part of `uvicorn books:app --reload` means
- How the decorator `@app.get("/books")` connects a URL to a function
- The free documentation pages FastAPI makes for you at **/docs**
:::

In this station we install FastAPI, write the first endpoint of the Books project and run it.

## 1. FastAPI vs Uvicorn

They're two different things, and you need both:

- **FastAPI** is the *framework*: the library you import in Python. You use it to describe your API: which URLs exist, what data they take, what they return.
- **Uvicorn** is the *server*: the program that actually listens on a port (8000 by default), receives HTTP requests from the browser, hands them to your FastAPI app, and sends the answers back.

::: analogy Think of it like a restaurant
**FastAPI** is the menu and the kitchen's recipe book: it says what dishes exist and how each one is made. **Uvicorn** is the waiter: it stands at the door, takes orders from customers, carries them to the kitchen and brings the plates back. A recipe book with no waiter serves nobody; a waiter with no recipe book has nothing to serve.
:::

Why "Fast"? Two reasons: it's one of the **fastest Python frameworks** (it's built on Starlette and runs async code), and it's **fast to write**: Python type hints like `book_title: str` are enough for FastAPI to read, check and document your data.

## 2. Setting up the project

A **virtual environment** is a private folder of Python packages just for this project, so FastAPI's version here never fights with another project's.

```bash
# 1. make a folder for the course and go into it
mkdir fastapi
cd fastapi

# 2. create a virtual environment called fastapienv
python -m venv fastapienv

# 3. switch it on (Windows)
fastapienv\Scripts\activate
# (Mac / Linux: source fastapienv/bin/activate)

# 4. install FastAPI and the Uvicorn server
pip install fastapi uvicorn
```

When the environment is on, your terminal line starts with `(fastapienv)`. Run `pip list` to check that `fastapi`, `uvicorn`, `starlette` and `pydantic` are there.

::: tip Use the same environment in your editor
In VS Code or PyCharm, pick the interpreter inside `fastapienv` (`fastapienv\Scripts\python.exe`). Otherwise the editor underlines `from fastapi import FastAPI` in red even though the code runs fine in the terminal.
:::

## 3. The first endpoint: books.py

Make a folder `Project 1` with a file `books.py`:

```python
from fastapi import FastAPI

app = FastAPI()


BOOKS = [
    {'title': 'Title One', 'author': 'Author One', 'category': 'science'},
    {'title': 'Title Two', 'author': 'Author Two', 'category': 'science'},
    {'title': 'Title Three', 'author': 'Author Three', 'category': 'history'},
    {'title': 'Title Four', 'author': 'Author Four', 'category': 'math'},
    {'title': 'Title Five', 'author': 'Author Five', 'category': 'math'},
    {'title': 'Title Six', 'author': 'Author Two', 'category': 'math'}
]


@app.get("/books")
async def read_all_books():
    return BOOKS
```

Line by line:

- **`from fastapi import FastAPI`** brings in the FastAPI class.
- **`app = FastAPI()`** creates the app. Remember the variable name `app`: Uvicorn needs it.
- **`BOOKS = [...]`** is our pretend database: a plain Python list of dictionaries. It lives in memory, so it resets every time the server restarts.
- **`@app.get("/books")`** is a **decorator**. It tells FastAPI: *when a GET request comes to `/books`, run the function below.*
- **`async def read_all_books():`** is the function that runs. `async` lets the server handle other requests while this one waits on something slow (later, a database). For now, think of it as a normal function.
- **`return BOOKS`** sends the list back. FastAPI turns the Python list into **JSON** automatically.

## 4. Running it: uvicorn books:app --reload

From inside the `Project 1` folder, with the environment on:

```bash
uvicorn books:app --reload
```

Click each part of the command to see what it means:

[[demo:uvicorncmd]]

Uvicorn prints something like this:

```text
INFO:     Will watch for changes in these directories: ['E:\\Projects\\FastAPI-The-Complete-Course-main\\Project 1']
INFO:     Uvicorn running on http://127.0.0.1:8000 (Press CTRL+C to quit)
INFO:     Started reloader process [12345] using WatchFiles
INFO:     Application startup complete.
```

Now open **http://127.0.0.1:8000/books** in the browser and you'll see the six books as JSON. Press **Ctrl + C** in the terminal to stop the server.

::: key --reload is for development only
With `--reload`, every time you save `books.py` the server restarts by itself. Handy while learning, but it also means **`BOOKS` goes back to the original six books** on every save. Anything you added with POST is gone. That's normal: it's a list in memory, not a database.
:::

::: warn Common errors when starting Uvicorn
- **`Could not import module "books"`**: you're in the wrong folder. `cd` into the folder that holds `books.py` first. The folder name has a space, so use quotes: `cd "Project 1"`.
- **`Attribute "app" not found in module "books"`**: the part after the colon must match the variable name. If you wrote `my_app = FastAPI()`, run `uvicorn books:my_app --reload`.
- **`[Errno 10048] ... address already in use`**: another server is still running on port 8000. Stop it with Ctrl + C, or use another port: `uvicorn books:app --reload --port 8001`.
- **`'uvicorn' is not recognized`**: the virtual environment isn't switched on. Run `fastapienv\Scripts\activate` again.
:::

## 5. Free docs at /docs

FastAPI reads your code and writes an interactive documentation page for it. With the server running, open:

| URL | What you get |
|---|---|
| `http://127.0.0.1:8000/docs` | **Swagger UI**: every endpoint, with a **Try it out** button to send real requests |
| `http://127.0.0.1:8000/redoc` | **ReDoc**: the same information as a clean, read-only page |
| `http://127.0.0.1:8000/openapi.json` | The raw **OpenAPI** description both pages are built from |

You'll use `/docs` all the time: it's the easiest way to send POST, PUT and DELETE requests, which a browser address bar can't do.

::: try Try it yourself
Add a second endpoint below the first, save, and check `/docs`. It shows up without restarting anything:

```python
@app.get("/api-endpoint")
async def first_api():
    return {"message": "Hello Akash!"}
```
:::

::: quiz
? In `uvicorn books:app --reload`, what is `books`?
- The name of the BOOKS list
+ The Python file `books.py`, without `.py`
- The URL path `/books`
> Before the colon is the module (file) name; after it is the variable that holds `FastAPI()`.
? You POST a new book, then save `books.py`. The new book is gone. Why?
- POST doesn't really save anything
+ `--reload` restarted the server, and BOOKS is a list in memory, so it was rebuilt from the code
- The browser cache cleared it
> The list only lives while the server process lives. Databases (a later station) fix this.
? Which one is the server that actually listens on port 8000?
- FastAPI
- Pydantic
+ Uvicorn
> FastAPI describes the app; Uvicorn runs it and handles the network.
? Where do you go to try your endpoints with a button, including POST and DELETE?
+ `/docs`
- `/books`
- `/openapi.json`
> `/docs` is Swagger UI. `/openapi.json` is the raw description it reads.
:::

::: remember
- **FastAPI** = the framework you write the app with. **Uvicorn** = the server that runs it.
- Always work inside a **virtual environment**: `python -m venv fastapienv`, then activate it.
- `uvicorn books:app --reload` → file `books.py`, variable `app`, restart on save.
- `@app.get("/books")` ties **GET /books** to the function under it; the return value becomes JSON.
- Open **/docs** to see and test every endpoint.
:::
