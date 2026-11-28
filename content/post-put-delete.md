::: learn
- How to receive data in the **request body** with `Body()`
- **POST** to create a book, **PUT** to update one, **DELETE** to remove one
- What `Annotated[dict, Body()]` means
- The difference between **PUT** and **PATCH**
- Why `Body()` with a plain dict is risky (and why Project 2 brings in Pydantic)
:::

GET requests only *read*. To change data, the client has to **send** data: a new book, or the new version of one. That data travels in the **request body**.

## 1. The request body

A **GET** request is just a method and a URL. A **POST** or **PUT** request also carries a **body**: a chunk of JSON, like this:

```json
{
  "title": "Title Seven",
  "author": "Author Two",
  "category": "math"
}
```

::: analogy Think of it like a courier parcel
The URL is the **address on the parcel**: where it's going. The body is **what's inside the parcel**. A GET request is just knocking on the door to ask something, so it has no parcel. A POST request hands over a parcel to be stored.
:::

To tell FastAPI "this argument comes from the body", import **`Body`**:

```python
from fastapi import Body, FastAPI
```

## 2. POST: create a book

```python
@app.post("/books/create_book")
async def create_book(new_book=Body()):
    BOOKS.append(new_book)
```

- **`@app.post(...)`**: this function answers POST requests.
- **`new_book=Body()`**: read the JSON body and give it to me as `new_book` (a Python dict).
- **`BOOKS.append(new_book)`**: add it to the list.

In my practice file I wrote the newer, recommended style, and returned the list so I can see the result straight away in `/docs`:

```python
from typing import Annotated

@app.post("/books/create_book")
async def create_book(new_book: Annotated[dict, Body()]):
    BOOKS.append(new_book)
    return BOOKS
```

**`Annotated[dict, Body()]`** reads as: *the type is `dict`, and the extra info for FastAPI is "take it from the Body"*. It means the same as `new_book=Body()`, but the type is written where type hints normally go, so your editor understands it too. FastAPI's docs now recommend the `Annotated` style.

You can't send a POST from the browser's address bar. Open **/docs**, expand **POST /books/create_book**, press **Try it out**, paste the JSON above and press **Execute**.

## 3. PUT: update a book

PUT sends the **whole new version** of a book. We find the book with the same title and replace it:

```python
@app.put("/books/update_book")
async def update_book(updated_book=Body()):
    for i in range(len(BOOKS)):
        if BOOKS[i].get('title').casefold() == updated_book.get('title').casefold():
            BOOKS[i] = updated_book
```

My version uses **`enumerate`**, which hands you the index *and* the item together, so there's no `BOOKS[i]` lookup on every line:

```python
@app.put("/books/update_book")
async def update_book(update_book: Annotated[dict, Body()]):
    for index, book in enumerate(BOOKS):
        if book.get("title").casefold() == update_book.get("title").casefold():
            BOOKS[index] = update_book
            return BOOKS
```

::: key PUT vs PATCH
**PUT** replaces the **whole** thing: send every field, and what you send becomes the new book. If you leave out `category`, the stored book no longer has a category.
**PATCH** changes **only the fields you send**: `{"category": "history"}` would change just the category. The course uses PUT for updates; PATCH is written with `@app.patch(...)` the same way, but your code has to merge the new fields into the old ones.
:::

## 4. DELETE: remove a book

DELETE doesn't need a body: the title in the **path** says which book to remove.

```python
@app.delete("/books/delete_book/{book_title}")
async def delete_book(book_title: str):
    for i in range(len(BOOKS)):
        if BOOKS[i].get('title').casefold() == book_title.casefold():
            BOOKS.pop(i)
            break
```

**`break` matters here.** Once you `pop` an item, the list is one shorter, but `range(len(BOOKS))` was worked out at the start. Keep looping and you'd run off the end with an `IndexError`. We only want to delete one book anyway, so stop as soon as it's found.

## 5. Try the whole API

This is a pretend copy of my `books_prac.py` running in your browser. Send GETs, create a book, update it, delete it. Press **Restart server** to see what `--reload` does to the data.

[[demo:booksapi]]

::: warn Body() with a plain dict accepts anything
Try sending `{"tittle": "Oops"}` (a typo) to create_book above. It's **accepted**. Now search for a title that isn't in the list, like `GET /books/Nothing`: the loop reaches the bad book, `book.get('title')` is `None`, and `None.casefold()` is an error, so the server answers **500 Internal Server Error**. A plain dict has no rules about which fields must exist or what type they are. Fixing this is exactly what **Project 2 and Pydantic** are for.
:::

::: quiz
? Where does the data for a new book travel in a POST request?
- In the URL path
- In the query string
+ In the request body
> The body carries the JSON. The path says where it goes.
? What's the difference between PUT and PATCH?
+ PUT replaces the whole item; PATCH changes only the fields you send
- PUT creates, PATCH deletes
- There is no difference
> PUT = full replacement. PATCH = partial update.
? Why is there a `break` after `BOOKS.pop(i)` in delete_book?
- To make the function return faster to the user
+ The list just got shorter, so carrying on with the old indexes could go past the end
- `pop` doesn't work without it
> Removing an item while looping over indexes shifts everything after it. Stop once the book is deleted.
? `Annotated[dict, Body()]` means…
- The body must be empty
+ The value is a dict, and FastAPI should read it from the request body
- Two arguments: a dict and a body
> Annotated = type + extra info for FastAPI. Same meaning as `new_book=Body()`.
:::

::: remember
- Data to create or change things goes in the **request body** as JSON. Read it with `Body()`.
- `@app.post` create · `@app.put` replace · `@app.patch` partial update · `@app.delete` remove.
- `Annotated[dict, Body()]` is the modern way to write `=Body()`.
- Use **/docs → Try it out** to send POST, PUT and DELETE requests.
- A plain dict body has **no validation**: wrong or missing fields get in. Pydantic fixes that.
:::
