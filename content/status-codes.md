::: learn
- What HTTP **status codes** are, and the five families (1xx to 5xx)
- How to set one per endpoint with `status_code=status.HTTP_201_CREATED`
- Why **201** for create and **204** for update and delete
- How `raise HTTPException(status_code=404, ...)` stops a function and sends an error
- How the finished `update_book` and `delete_book` work, with the `book_changed` flag
:::

This is the last station of Project 2. So far, every successful request got **200 OK**, even when nothing was found. Now each endpoint tells the client exactly what happened.

## 1. What a status code is

Every response starts with a three-digit number that says how the request went, before the client even reads the body. The first digit gives the family:

| Family | Meaning | Ones you'll use |
|---|---|---|
| **1xx** | Information: "keep going" | rarely seen |
| **2xx** | **Success** | **200** OK · **201** Created · **204** No Content |
| **3xx** | Redirect: "look somewhere else" | 307 Temporary Redirect |
| **4xx** | **The client made a mistake** | 400 Bad Request · 401 Unauthorized · **404** Not Found · **422** Unprocessable Entity |
| **5xx** | **The server broke** | **500** Internal Server Error |

::: analogy Think of it like an India Post tracking status
"Delivered" (2xx), "Redirected to another post office" (3xx), "Address incomplete, returned to sender" (4xx: the sender's fault), "Delayed due to a problem at the sorting centre" (5xx: the post office's fault). You know what happened without opening the parcel.
:::

## 2. Setting the success code

Import the named constants from Starlette (the library FastAPI is built on) and pass one to the decorator:

```python
from starlette import status


@app.get("/books", status_code=status.HTTP_200_OK)
async def read_all_books():
    return BOOKS


@app.post("/create-book", status_code=status.HTTP_201_CREATED)
async def create_book(book_request: BookRequest):
    new_book = Book(**book_request.model_dump())
    BOOKS.append(find_book_id(new_book))
```

- **`status_code=...`** is the code sent when the function finishes normally.
- **`status.HTTP_201_CREATED`** is just the number `201` with a readable name. `status_code=201` works too, but the name says what it means.
- **200** is the default for GET, so writing it is optional; the course writes it on every endpoint to be clear.
- **201 Created** is the standard answer to "I made a new thing".

## 3. 204 No Content for update and delete

```python
@app.put("/books/update_book", status_code=status.HTTP_204_NO_CONTENT)
async def update_book(book: BookRequest):
    ...


@app.delete("/books/{book_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_book(book_id: int = Path(gt=0)):
    ...
```

**204** means *it worked, and there's nothing to send back*. A 204 response has **no body at all**, so these functions don't return anything.

Notice the DELETE path is now `/books/{book_id}`, the **same path** as `read_book`. That's fine: FastAPI matches the method too, so `GET /books/3` reads book 3 and `DELETE /books/3` deletes it. That's the REST style: same URL for the thing, different method for the action.

## 4. HTTPException: sending an error on purpose

When a book isn't found, the function should say so with a **404**, not a 200 with `null`:

```python
from fastapi import HTTPException


@app.get("/books/{book_id}", status_code=status.HTTP_200_OK)
async def read_book(book_id: int = Path(gt=0)):
    for book in BOOKS:
        if book.id == book_id:
            return book
    raise HTTPException(status_code=404, detail='Item not found')
```

- If the loop finds the book, `return book` ends the function with **200**.
- If the loop ends without finding it, we reach **`raise HTTPException(...)`**.
- **`raise`** (not `return`) throws the exception. The function stops right there, and FastAPI turns the exception into a response: status **404**, body `{"detail": "Item not found"}`.
- The `status_code` in the decorator is only for success. An `HTTPException` overrides it.

## 5. update_book: the book_changed flag

```python
@app.put("/books/update_book", status_code=status.HTTP_204_NO_CONTENT)
async def update_book(book: BookRequest):
    book_changed = False
    for i in range(len(BOOKS)):
        if BOOKS[i].id == book.id:
            BOOKS[i] = book
            book_changed = True
    if not book_changed:
        raise HTTPException(status_code=404, detail='Item not found')
```

- **`book_changed = False`** before the loop: "I haven't found it yet".
- Inside, when the id matches, the book is replaced and the flag becomes `True`.
- After the loop, **`if not book_changed`** means the id was never found, so raise a 404. Otherwise the function ends and the client gets **204**.
- The request must include the **`id`** this time: it's how we know which book to replace. Without it, `book.id` is `None`, nothing matches, and you get a 404.

::: tip Small thing to notice
`BOOKS[i] = book` stores the **`BookRequest`** object itself, not a `Book`. It works because both have the same attributes (`id`, `title`, ...), so `GET` still shows it correctly. To keep the list tidy you could store `Book(**book.model_dump())` instead.
:::

## 6. delete_book

```python
@app.delete("/books/{book_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_book(book_id: int = Path(gt=0)):
    book_changed = False
    for i in range(len(BOOKS)):
        if BOOKS[i].id == book_id:
            BOOKS.pop(i)
            book_changed = True
            break
    if not book_changed:
        raise HTTPException(status_code=404, detail='Item not found')
```

Same pattern: find, remove, `break` (the list just got shorter, as in Project 1), and 404 if nothing was removed. Delete the same id twice and the second call gets a **404**.

## 7. The whole Project 2 API

This is my finished `books2.py` running in your browser. Create a book (it gets id 7), read it, update it, delete it, then delete it again.

[[demo:books2api]]

## 8. Which code comes from where

| Situation | Status | Who sends it |
|---|---|---|
| Found / listed | 200 | your function, via `status_code=` |
| Created | 201 | your function, via `status_code=` |
| Updated / deleted | 204 | your function, via `status_code=` |
| Id not in the list | 404 | your code: `raise HTTPException` |
| Path that doesn't exist at all | 404 | FastAPI: `{"detail": "Not Found"}` |
| Bad type or broken `Field`/`Path`/`Query` rule | 422 | FastAPI, before your function runs |
| Your code crashes | 500 | the server |

::: quiz
? Which status code fits "I created a new book"?
- 200
+ 201
- 204
> 201 Created. 200 is a general OK; 204 means success with no body.
? Why do `update_book` and `delete_book` return nothing?
- They forgot a return statement
+ They use 204 No Content, which never has a body
- FastAPI can't return lists from PUT
> 204 means "done, nothing to show".
? What happens at `raise HTTPException(status_code=404, detail='Item not found')`?
+ The function stops, and the client gets 404 with `{"detail": "Item not found"}`
- The error is printed but the client still gets 200
- The server crashes with 500
> HTTPException is FastAPI's way to send an error response on purpose.
? A 4xx code means…
- The server has a bug
+ The client sent something wrong or asked for something that isn't there
- The request was successful
> 4xx = client side (bad data, missing item, not logged in). 5xx = server side.
? What's `book_changed` for in `update_book`?
- It counts how many books there are
+ It remembers whether a matching book was found, so we can raise 404 if not
- It tells FastAPI to send 204
> After the loop, `if not book_changed` → nothing matched → 404.
:::

::: remember
- Status code families: **2xx** success, **4xx** client's mistake, **5xx** server's fault.
- Set the success code with `status_code=status.HTTP_201_CREATED` (or 200, 204) in the decorator.
- **200** read · **201** created · **204** updated or deleted, with no body.
- `raise HTTPException(status_code=404, detail='Item not found')` stops the function and sends an error.
- The **flag pattern**: start `False`, set `True` when found, raise 404 if still `False` after the loop.
:::
