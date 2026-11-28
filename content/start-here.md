::: learn
- How these notes are organised, and how they grow as I learn
- What an API is, and what FastAPI does, in one minute
- The words you'll hear all the time: API, endpoint, HTTP method, JSON, server
:::

Welcome! These are my **FastAPI** notes, written while I follow the Udemy course *FastAPI – The Complete Course*. They're for **beginners**: if a word sounds scary, it's explained the first time it shows up. If you know basic Python (variables, lists, dictionaries, functions, `for` loops), you're ready.

## How every station works

Each chapter is a station on the map. At every station you'll find the same things:

- **"Think of it like…" boxes** that explain an idea with something from everyday life.
- **My real code, one piece at a time.** Every code block has a **Copy** button.
- **Live demos** you can click right inside the page. Some of them are a pretend FastAPI server running in your browser, so you can send requests without starting anything.
- **"Careful" boxes** for the common errors, and **"Things that broke"** boxes for real errors I hit.
- **A short quiz** at the end, and a **"Remember"** list with the few things to keep.

When you finish a station, press **Mark this station as done** at the bottom. Your progress shows on the map on the home page (saved in this browser only).

## FastAPI in one minute

Apps don't talk to databases directly. Your phone's food app, a React website, another server: they all send a **request** to a program on a server, and that program sends back a **response**, usually some **JSON** data. That program in the middle is an **API** (Application Programming Interface).

**FastAPI** is a Python library for writing that program. You write normal Python functions, put a small label on top saying which URL they answer, and FastAPI does the rest: reading the request, checking the data, turning your return value into JSON, and even writing documentation pages for you.

::: analogy Think of it like a railway enquiry counter
You walk up to the counter (the **API**) and ask a question in a fixed format: *"Train 12560, status?"*. The clerk doesn't let you walk into the control room (the **database**). They look it up and give you an answer in a fixed format. Different windows handle different jobs: one for enquiry, one for booking, one for cancellation. In FastAPI, each window is an **endpoint**, and the kind of job (look up, book, change, cancel) is the **HTTP method**.
:::

This is the smallest FastAPI app there is. The next station shows how to run it.

```python
from fastapi import FastAPI

app = FastAPI()


@app.get("/")
async def home():
    return {"message": "Hello from FastAPI!"}
```

## The words you'll hear all the time

| Word | What it is | Example |
|---|---|---|
| **API** | A program that answers requests from other programs | Our Books API |
| **Endpoint** | One URL + method that the API answers | `GET /books` |
| **HTTP method** | The kind of job you're asking for | `GET` read, `POST` create, `PUT` update, `DELETE` remove |
| **Path** | The part of the URL after the domain | `/books/Title One` |
| **JSON** | The text format data travels in; looks like a Python dict | `{"title": "Title One"}` |
| **Server** | The program that listens for requests and runs your code | **Uvicorn** |

Try it: this is a pretend version of the Books API we build in Project 1. Pick a request, send it, and look at what comes back.

[[demo:roundtrip]]

::: key The big idea
A client sends a **request** (method + path, sometimes some data). The API runs **one Python function** for it and sends back a **response** (a status code + JSON). Almost everything in FastAPI is about deciding *which* function runs and *what data* it gets.
:::

## How these notes grow

The map on the home page shows the whole course, but most stations are **dashed** at first. Each one lights up when I reach that part of the course and write it up, so this guide is a record of real learning. When I hit a real error, it goes into a **Things that broke** box in the station where it happened.

## A study plan that works

1. **Watch a lecture, then type the code yourself.** Don't copy-paste; typos teach you the error messages.
2. **Open `/docs` and try every endpoint** you write. It's the fastest way to see what your API really does.
3. **Read the matching station here** to make sure the *why* is clear.
4. **Change one thing and predict the result** before you run it. Swap the order of two routes, rename a parameter, send bad data.
5. **Build a tiny API of your own** after Project 2 (movies, recipes, cricket scores). Recruiters love a small, clean FastAPI project on GitHub.

::: quiz
? What does an API mainly do?
- It stores data on your hard disk
+ It receives requests from other programs and sends back responses
- It draws the web page in the browser
> The API sits in the middle: clients ask, it does the work (often with a database), and answers, usually in JSON.
? Which HTTP method do you use to read data?
+ GET
- POST
- DELETE
> GET reads. POST creates, PUT/PATCH update, DELETE removes.
? In FastAPI, what usually decides which function runs?
- The name of the function
+ The HTTP method and the path in the request
- The order you call the functions in
> The decorator, like `@app.get("/books")`, ties a method + path to a function. The function's name doesn't matter to the client.
:::

::: remember
- An **API** answers requests from other programs, usually with **JSON**.
- An **endpoint** = an HTTP **method** + a **path**, e.g. `GET /books`.
- In FastAPI you write a normal Python function and put `@app.get(...)` (or post/put/delete) on top.
- What you `return` (a dict or a list) becomes the JSON response.
:::
