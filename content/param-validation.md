::: learn
- Why Project 2 finds books by **id** instead of by title
- How `Path(gt=0)` puts rules on a **path parameter**
- How `Query(gt=0, lt=6)` puts rules on a **query parameter**
- The new endpoints: books by **rating** and by **published date**
- A route-order trap: `/books/publish` without the slash
:::

`Field` checks the **body**. But the path and the query string are user input too: someone can ask for `/books/-5` or `/books/?book_rating=500`. This station puts rules on those, using `Path()` and `Query()`.

## 1. Finding a book by id

In Project 1 we found books by title, which breaks as soon as two books share a title or someone mistypes a capital letter. Now every book has an **id**, so the path takes a number:

```python
from fastapi import FastAPI, Path


@app.get("/books/{book_id}")
async def read_book(book_id: int = Path(gt=0)):
    for book in BOOKS:
        if book.id == book_id:
            return book
```

- **`book_id: int`**: FastAPI converts the text from the URL (`"3"`) into the number `3`. If it can't (`/books/abc`), it answers **422** and your function never runs.
- **`= Path(gt=0)`**: an extra rule for this path parameter: it must be **greater than 0**. `/books/0` and `/books/-1` now get a 422 too.
- **`book.id == book_id`**: comparing numbers, so no `.casefold()` needed.

::: key Path, Query, Field: same rules, different places
`Field(...)` is for fields **in a Pydantic model** (the body). `Path(...)` is for **path parameters**. `Query(...)` is for **query parameters**. They all take the same rules: `gt`, `ge`, `lt`, `le` for numbers, `min_length`, `max_length` for text.
:::

## 2. Filtering by rating with Query()

```python
from fastapi import Query


@app.get("/books/")
async def read_book_by_rating(book_rating: int = Query(gt=0, lt=6)):
    books_to_return = []
    for book in BOOKS:
        if book.rating == book_rating:
            books_to_return.append(book)
    return books_to_return
```

`GET /books/?book_rating=5` returns the three 5-star books. `book_rating=7` gets a 422 (*Input should be less than 6*), and leaving it out gets a 422 too (*Field required*), because a query parameter with no default is required.

## 3. Filtering by published date

This was the assignment: return all books published in a given year.

```python
@app.get("/books/publish/")
async def read_books_by_publish_date(published_date: int = Query(gt=1999, lt=2031)):
    books_to_return = []
    for book in BOOKS:
        if book.published_date == published_date:
            books_to_return.append(book)
    return books_to_return
```

`GET /books/publish/?published_date=2030` → the two books from 2030. The `Query` rule matches the `Field` rule in `BookRequest` (2000 to 2030), so you can't search for a year no book is allowed to have.

::: warn Trap: /books/publish without the slash
The route is `/books/publish/` **with** a trailing slash. Send `/books/publish?published_date=2030` (no slash) and it doesn't match that route. It matches `/books/{book_id}` instead, with `book_id = "publish"`, and you get a 422: *Input should be a valid integer*. The error looks like it's about the year, but it's about the **path**. Try it in the demo below (**Forgot the /**).

Two ways out: always type the slash, or write the route as `/books/publish` (no slash) and put it **above** `/books/{book_id}`, so the fixed path is checked first, like the `/books/mybook` example in Project 1.
:::

## 4. Path vs query parameters, side by side

### Path parameters: `/books/3`

```python
@app.get('/books/{book_id}')
async def read_book(book_id: int = Path(gt=0)):
```

- The value is **part of the route**: it fills the `{book_id}` slot.
- It's **always required**. Without it, the URL is a different path.
- Use it to **point at one specific item**: "book number 3".
- The slot can match **any text**, so `/books/published_date` matched this route too. That's what caused an earlier 422 of mine: FastAPI tried to turn `"published_date"` into an integer `book_id`.
- To validate it, use **`Path(...)`**, like `gt=0`.

### Query parameters: `/books/?rating=5`

```python
@app.get('/books/')
async def read_book_by_rating(rating: int):
```

- The value comes **after the `?`**. To send several, join them with `&`, e.g. `?rating=5&published_date=2029`.
- FastAPI's rule: **a function argument that isn't in the `{}` of the path becomes a query parameter.**
- It's **required unless you give it a default**. `rating: int = 3` or `rating: Optional[int] = None` makes it optional.
- Use it to **filter, sort or search** a collection: "books with rating 5".
- It plays **no part in choosing the route**. That's why two `GET /books/` endpoints clashed when I had both: FastAPI can't tell them apart by `?rating=` versus `?published_date=`. It always runs the first one, which then complains that `rating` is missing. (That's why the published-date filter lives at its own path, `/books/publish/`.)
- To validate it, use **`Query(...)`**, e.g. `rating: int = Query(gt=0, lt=6)`.

### Quick rule of thumb

| | Path | Query |
|---|---|---|
| **URL** | `/books/3` | `/books/?rating=5` |
| **Purpose** | identify a resource | filter or modify a result |
| **Required?** | always | only if no default |
| **Validation** | `Path()` | `Query()` |
| **Affects route matching?** | yes | no |

## 5. Try every check

[[demo:books2validate]]

Look at the difference between the two kinds of failure:

| Request | Who answers | Status |
|---|---|---|
| `/books/0`, `/books/abc`, `?book_rating=7`, no rating | **FastAPI**, before your function runs | **422** |
| `/books/99` | **your code**: the loop finds nothing | **404** (see the next station) |

## 6. The imports for this part

```python
from typing import Optional
from fastapi import FastAPI, Path, Query, HTTPException, Body
from pydantic import BaseModel, Field
from starlette import status
```

`HTTPException` and `status` are the next station. `Body` isn't used any more in Project 2: a Pydantic model argument is read from the body automatically.

::: quiz
? What does `book_id: int = Path(gt=0)` reject?
- Only ids that aren't in BOOKS
+ Anything that isn't a whole number greater than 0, like `abc`, `0` or `-1`
- Nothing; it just adds documentation
> The `int` type rejects text, and `gt=0` rejects 0 and negatives. Both give a 422 before your function runs.
? You have two endpoints, both `@app.get("/books/")`: one takes `rating`, the other `published_date`. What does `/books/?published_date=2029` do?
- FastAPI picks the one whose query parameter matches
+ It runs the first one, which fails with 422 because `rating` is missing
- It runs both and merges the results
> Query parameters play no part in choosing the route. Give each filter its own path, like `/books/publish/`.
? Which one do you use to add rules to a query parameter?
- `Field()`
- `Path()`
+ `Query()`
> Field = body (model fields), Path = path parameters, Query = query parameters.
? You call `/books/publish?published_date=2030` (no slash) and get "Input should be a valid integer" for `book_id`. Why?
+ The path matched `/books/{book_id}` with `book_id = "publish"`
- 2030 is outside the allowed range
- Query parameters can't be numbers
> Without the trailing slash, `/books/publish` looks like `/books/<something>`, so the id route catches it.
? `GET /books/99` finds no book. In this station's code (before HTTPException), what does the client get?
- 404
- 422
+ 200 with `null`
> The function just ends without returning, so FastAPI sends `null` with 200. That's why the next station adds HTTPException.
:::

::: remember
- Use **ids** to point at one item; they're unique and easy to compare.
- `Path(gt=0)` = rules for a **path** parameter; `Query(gt=0, lt=6)` = rules for a **query** parameter; `Field` = rules for **body** fields.
- Wrong type or broken rule → **422** from FastAPI, before your code runs.
- A query parameter without a default value is **required**; `= None` or `= 3` makes it optional.
- Path parameters **choose the route**; query parameters **don't**. Two routes with the same path can't be told apart by their query parameters.
- Watch trailing slashes: `/books/publish` can be caught by `/books/{book_id}`.
:::
