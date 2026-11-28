::: learn
- What **REST** means, and how GET, POST, PUT, PATCH and DELETE map to CRUD
- **Path parameters**: `/books/{book_title}`, and why spaces show up as `%20`
- Why the **order of your routes** matters, and the bug it causes
- **Query parameters**: `/books/?category=science`
- How to use a path parameter and a query parameter **together**
:::

Project 1 is a small **Books API**. All of it works on the `BOOKS` list from the last station. This station is about reading data: the **GET** requests.

## 1. REST and the HTTP methods

**REST** is a set of habits for designing APIs. The main habit: the URL names *the thing* (`/books`), and the **HTTP method** says *what to do* with it. The four basic jobs on data are called **CRUD**:

| CRUD job | HTTP method | Books example |
|---|---|---|
| **C**reate | `POST` | add a new book |
| **R**ead | `GET` | get all books, or one book |
| **U**pdate | `PUT` (whole thing) / `PATCH` (some fields) | change a book |
| **D**elete | `DELETE` | remove a book |

In FastAPI each method has its own decorator: `@app.get`, `@app.post`, `@app.put`, `@app.patch`, `@app.delete`. This station is all `@app.get`; the next one does the rest.

## 2. Path parameters: one book by its title

A **path parameter** is a part of the path that changes. You put it in curly brackets, and give the function an argument **with the same name**:

```python
@app.get("/books/{book_title}")
async def read_book(book_title: str):
    for book in BOOKS:
        if book.get('title').casefold() == book_title.casefold():
            return book
```

- **`{book_title}`** says: whatever is written here in the URL, catch it.
- **`book_title: str`** receives it. The type hint `str` tells FastAPI what type to expect (if you wrote `int`, FastAPI would reject `abc` with an error).
- **`.casefold()`** makes both sides lowercase-ish so `title one` matches `Title One`. It's like `.lower()`, but also handles letters from other languages correctly.
- If nothing matches, the function ends without a `return`, so Python returns `None` and the response is `null`. (Project 2 changes this to a proper **404 Not Found**.)

::: key Spaces in URLs become %20
A URL can't contain a real space. When you type `/books/Title One`, the browser sends `/books/Title%20One`. **`%20` is the code for a space.** FastAPI decodes it before giving it to you, so `book_title` is `"Title One"` again.
:::

## 3. Route order: the first match wins

FastAPI checks your routes **from top to bottom** and runs the **first** one that matches. That causes a classic bug. Say you add a fixed route for a favourite book:

```python
@app.get("/books/{book_title}")      # dynamic: matches ANY /books/something
async def read_book(book_title: str):
    ...

@app.get("/books/mybook")            # fixed: never reached!
async def read_favourite_book():
    return {'title': 'My Favourite Book'}
```

A request to `/books/mybook` matches the first route (with `book_title = "mybook"`), so the second one never runs. **Put fixed paths above dynamic ones.** See it happen:

[[demo:routeorder]]

## 4. Query parameters: filter by category

A **query parameter** comes after a `?` in the URL as `name=value`. Several are joined with `&`: `/books/?category=math&author=Author%20Two`.

In FastAPI you don't write it in the path at all. Any function argument that **isn't** in the path becomes a query parameter:

```python
@app.get("/books/")
async def read_category_by_query(category: str):
    books_to_return = []
    for book in BOOKS:
        if book.get('category').casefold() == category.casefold():
            books_to_return.append(book)
    return books_to_return
```

`GET /books/?category=science` returns the two science books. In my practice file I wrote the same thing as a **list comprehension**, which does the loop in one line:

```python
@app.get("/books/")
async def read_category_by_query(category: str):
    books = [book for book in BOOKS if book.get("category").casefold() == category.casefold()]
    return books
```

::: tip Path or query: which one?
Use a **path** parameter to point at **one specific thing** (`/books/Title One`). Use a **query** parameter to **filter, sort or search** a list (`/books/?category=math`). A query parameter declared like `category: str` is **required**; if it's missing, FastAPI answers with a 422 error saying the field is missing.
:::

## 5. Path and query together

You can mix both. Here the author comes from the path and the category from the query:

```python
@app.get("/books/{book_author}/")
async def read_author_category_by_query(book_author: str, category: str):
    books = [book for book in BOOKS
             if book.get("author").casefold() == book_author.casefold()
             and book.get("category").casefold() == category.casefold()]
    return books
```

`GET /books/Author Two/?category=math` → only *Title Six*. FastAPI knows `book_author` is a path parameter because `{book_author}` is in the path, and `category` is a query parameter because it isn't.

Take any URL apart here to see which piece goes where:

[[demo:urlparts]]

## 6. The assignment: all books by one author

The course asks for an endpoint that returns every book by an author. I solved it with a path parameter on its own path:

```python
@app.get("/books/by_author/{book_author}")
async def get_books_by_author(book_author: str):
    books = []
    for book in BOOKS:
        if book.get("author").casefold() == book_author.casefold():
            books.append(book)
    return books
```

The course's version uses a query parameter instead (`/books/byauthor/?author=Author Two`). Both are fine. Notice where it sits: `/books/by_author/{book_author}` has **two** parts after `/books`, so it doesn't clash with `/books/{book_title}`, which only catches one part.

::: quiz
? What does `%20` mean in `/books/Title%20One`?
- A typo in the URL
+ A space
- The 20th book
> URLs can't contain spaces, so they're encoded as %20. FastAPI decodes it back to a space for you.
? `@app.get("/books/{book_title}")` is written above `@app.get("/books/mybook")`. What does `GET /books/mybook` run?
+ `read_book`, with `book_title = "mybook"`
- The `/books/mybook` route, because it's an exact match
- Both, one after the other
> FastAPI runs the first route that matches, top to bottom. Fixed paths must go above dynamic ones.
? In `async def read_category_by_query(category: str)` on path `/books/`, what is `category`?
- A path parameter
+ A query parameter
- The request body
> It's not in the path, so FastAPI reads it from the query string: `/books/?category=math`.
? You want to filter a list of books by category. Which is the usual choice?
- A path parameter: `/books/math`
+ A query parameter: `/books/?category=math`
- A POST request
> Paths point at one thing; queries filter, sort and search lists.
:::

::: remember
- REST: the URL names the thing, the method says what to do. GET read · POST create · PUT/PATCH update · DELETE remove.
- **Path parameter**: `{name}` in the path + an argument with the same name.
- **Query parameter**: any argument that's not in the path, sent as `?name=value`.
- Routes are matched **top to bottom**; put fixed paths like `/books/mybook` above `/books/{book_title}`.
- `%20` is a space. `.casefold()` makes comparisons ignore upper/lower case.
:::
