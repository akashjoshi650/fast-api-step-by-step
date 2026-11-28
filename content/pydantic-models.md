::: learn
- Why Project 2 swaps the list of dicts for a **`Book` class**
- How to write a class with `__init__` and make objects from it
- What **Pydantic** is, and how a `BaseModel` checks incoming data for you
- How `Field(...)` adds rules like minimum length and number ranges
- What the **422** error means, and how `**book_request.model_dump()` turns a request into a `Book`
- How `model_config` puts a ready-made example request in **/docs**
:::

## 1. Why change anything?

Project 1 worked, but the last station showed the weak spot: `Body()` takes **any** JSON. A typo like `"tittle"`, a missing author, a rating of `"five"`: all accepted, and the bugs show up later in a different endpoint. Project 2 fixes this in two steps:

1. Describe what a book **is**, using a Python **class**.
2. Describe what a **request** must look like, using **Pydantic**, and let FastAPI reject anything that doesn't fit, before your code even runs.

The books get richer too: an `id`, a `description`, a `rating` and a `published_date`.

## 2. The Book class

A **class** is a blueprint; an **object** is one thing built from it. `__init__` runs when you build an object and stores the values on it with `self.`:

```python
from fastapi import FastAPI

app = FastAPI()


class Book:
    id: int
    title: str
    author: str
    description: str
    rating: int
    published_date: int

    def __init__(self, id, title, author, description, rating, published_date):
        self.id = id
        self.title = title
        self.author = author
        self.description = description
        self.rating = rating
        self.published_date = published_date


BOOKS = [
    Book(1, 'Computer Science Pro', 'codingwithroby', 'A very nice book!', 5, 2030),
    Book(2, 'Be Fast with FastAPI', 'codingwithroby', 'A great book!', 5, 2030),
    Book(3, 'Master Endpoints', 'codingwithroby', 'A awesome book!', 5, 2029),
    Book(4, 'HP1', 'Author 1', 'Book Description', 2, 2028),
    Book(5, 'HP2', 'Author 2', 'Book Description', 3, 2027),
    Book(6, 'HP3', 'Author 3', 'Book Description', 1, 2026)
]


@app.get("/books")
async def read_all_books():
    return BOOKS
```

- The lines like **`id: int`** at the top are just labels for readers and editors. The real work is in `__init__`.
- **`Book(1, 'Computer Science Pro', ..., 2030)`** calls `__init__` with those values, in order.
- You read a value with a dot: `book.title`, not `book.get('title')` like before.
- `GET /books` still returns nice JSON: FastAPI knows how to turn simple objects into JSON.

::: analogy Think of it like an Aadhaar form
The **class** is the blank form: it lists the boxes (name, date of birth, address). Each filled-in form is an **object**. Every form has the same boxes, so whoever reads them always knows where the name is. A dict is like a blank sheet of paper: people can write anything, anywhere.
:::

## 3. Pydantic and BaseModel

**Pydantic** is a library (FastAPI installs it for you) that checks data against a description. You describe the shape by making a class that **inherits from `BaseModel`** and listing the fields with types. No `__init__` needed: Pydantic writes it.

```python
from pydantic import BaseModel


class BookRequest(BaseModel):
    id: int
    title: str
    author: str
    description: str
    rating: int
    published_date: int
```

Now use it as the type of the argument. FastAPI sees a `BaseModel` and knows it comes from the **body**, so you don't need `Body()` any more:

```python
@app.post("/create-book")
async def create_book(book_request: BookRequest):
    new_book = Book(**book_request.model_dump())
    BOOKS.append(new_book)
```

What happens on every request:

1. FastAPI reads the JSON body.
2. Pydantic checks it against `BookRequest`: every field there? Right types? It even converts safe cases, like `"5"` → `5`.
3. If something's wrong, FastAPI answers **422** with a list of the problems, and **your function never runs**.
4. If all is fine, `book_request` is a `BookRequest` object with clean data.

## 4. Turning the request into a Book

```python
new_book = Book(**book_request.model_dump())
```

Read it from the inside out:

- **`book_request.model_dump()`** turns the Pydantic object into a plain dict: `{'id': 7, 'title': 'New', ...}`. (Older Pydantic v1 code calls this `.dict()`; you'll see both in tutorials. In Pydantic v2, use `model_dump()`.)
- **`**`** unpacks the dict into **keyword arguments**, so the line means `Book(id=7, title='New', author=..., description=..., rating=..., published_date=...)`.
- That calls `Book.__init__`, and we get a real `Book` object to store.

::: key Why two classes?
`Book` is how we **store** a book inside the app. `BookRequest` is the **rules for incoming data**. Keeping them separate means the rules for what a client may send can differ from what we keep, for example the client shouldn't choose the `id` (next section).
:::

## 5. Field: adding rules

Types alone allow an empty title or a rating of 500. **`Field`** adds limits:

```python
from typing import Optional
from pydantic import BaseModel, Field


class BookRequest(BaseModel):
    id: Optional[int] = Field(description='ID is not needed on create', default=None)
    title: str = Field(min_length=3)
    author: str = Field(min_length=1)
    description: str = Field(min_length=1, max_length=100)
    rating: int = Field(gt=0, lt=6)
    published_date: int = Field(gt=1999, lt=2031)
```

| Rule | Means |
|---|---|
| `min_length=3` / `max_length=100` | the text must be at least 3 / at most 100 characters |
| `gt=0` / `lt=6` | number **g**reater **t**han 0 and **l**ess **t**han 6, so 1 to 5 |
| `gt=1999, lt=2031` | a year from 2000 to 2030 |
| `ge` / `le` | greater-or-equal / less-or-equal |
| `Optional[int] = Field(default=None)` | the field may be left out; it's then `None` |

Try breaking the rules. This runs the same checks Pydantic does and shows the response FastAPI would send:

[[demo:pydantic]]

## 6. Reading a 422 error

Send a title that's too short and FastAPI answers **422 Unprocessable Entity**:

```json
{
  "detail": [
    {
      "type": "string_too_short",
      "loc": ["body", "title"],
      "msg": "String should have at least 3 characters",
      "input": "Hi",
      "ctx": {"min_length": 3}
    }
  ]
}
```

- **`loc`**: *where* the problem is: in the body, field `title`.
- **`msg`**: what's wrong, in plain English.
- **`input`**: what you actually sent.
- If several fields are wrong, you get one entry per problem, all at once.

## 7. Letting the server choose the id

The client shouldn't pick an `id` (two clients could pick the same one). So `id` is optional in the request, and the server sets it to the last book's id + 1:

```python
@app.post("/create-book")
async def create_book(book_request: BookRequest):
    new_book = Book(**book_request.model_dump())
    BOOKS.append(find_book_id(new_book))


def find_book_id(book: Book):
    book.id = 1 if len(BOOKS) == 0 else BOOKS[-1].id + 1
    return book
```

**`BOOKS[-1]`** is the last item in the list. The one-line `if` reads: *if the list is empty, use 1, otherwise last id + 1*.

## 8. A ready-made example in /docs

Open `/docs`, expand **POST /create-book** and press **Try it out**. By default the request body box is filled with made-up placeholder values, like `"string"` for every text field. They tell you the types, but not what a real book looks like.

You can give Swagger a better example by adding **`model_config`** inside `BookRequest`:

```python
class BookRequest(BaseModel):
    id: Optional[int] = Field(description='ID is not needed on create', default=None)
    title: str = Field(min_length=3)
    author: str = Field(min_length=1)
    description: str = Field(min_length=1, max_length=100)
    rating: int = Field(gt=0, lt=6)
    published_date: int = Field(gt=1999, lt=2031)

    model_config = {
        "json_schema_extra": {
            "example": {
                "title": "A new book",
                "author": "codingwithroby",
                "description": "A new description of a book",
                "rating": 5,
                'published_date': 2029
            }
        }
    }
```

- **`model_config`** is a dictionary of settings for this one Pydantic model. It sits **inside** the class, at the same indentation as the fields.
- **`json_schema_extra`** means *"add this extra information to the model's JSON schema"*. The **JSON schema** is the description of the model that FastAPI puts into `/openapi.json`, and `/docs` is built from that.
- **`"example": {...}`** is the body Swagger shows, and pre-fills when you press **Try it out**. Notice there's **no `id`**: the server sets it, so the example doesn't suggest sending one.

::: key The example is only for the docs
`model_config` doesn't change validation at all. The `Field` rules still decide what's accepted. If the example breaks a rule (say `'published_date': 2040`), `/docs` will still show it, and the request will still get a 422. Keep the example valid so whoever uses your API can press **Execute** and see it work.
:::

::: warn Adding a field means three places
When `published_date` was added, it had to go into the `Book` class, its `__init__`, **and** `BookRequest`. Miss `__init__` and `Book(**book_request.model_dump())` fails with *unexpected keyword argument 'published_date'*. Put a field in the example but not in the model, and Pydantic quietly ignores it when the request comes in.
:::

::: tip Older code
In Pydantic v1 tutorials you'll see the same thing written as an inner class: `class Config:` with `schema_extra = {...}` inside. In Pydantic v2, use `model_config = {...}` with `json_schema_extra`.
:::

::: quiz
? Where does FastAPI read a `BaseModel` argument like `book_request: BookRequest` from?
- The query string
+ The request body
- The path
> Pydantic models are read from the JSON body. You don't need `Body()` for them.
? A request sends `"rating": 9` and the model has `rating: int = Field(gt=0, lt=6)`. What happens?
- The book is saved with rating 9
- The rating is changed to 5
+ FastAPI answers 422 and the function never runs
> Validation happens before your code. The 422 response lists what's wrong.
? What does `Book(**book_request.model_dump())` do?
+ Turns the request into a dict, then passes each key as a named argument to `Book`
- Multiplies the book by two
- Saves the book to the database
> `model_dump()` → dict, `**` → keyword arguments, `Book(...)` → a new Book object.
? In Pydantic v2, which method turns a model into a dict?
- `.dict()`
+ `.model_dump()`
- `.to_json()`
> `.dict()` is the old v1 name. It still appears in older tutorials.
? What does `model_config = {"json_schema_extra": {"example": {...}}}` change?
- It adds new validation rules to the model
+ It only adds an example request to the docs at /docs
- It sets default values for missing fields
> It's extra information for the JSON schema, so Swagger can show and pre-fill a realistic body. Validation still comes from the types and `Field` rules.
:::

::: remember
- A **class** is a blueprint; `__init__` fills in each object. Read values with `book.title`.
- A **Pydantic `BaseModel`** describes the request; FastAPI checks every body against it.
- Bad data gets a **422** with `loc` and `msg` for every problem, and your function doesn't run.
- `Field(min_length=..., max_length=..., gt=..., lt=...)` adds rules on top of types.
- `Book(**request.model_dump())` turns a request model into a stored object.
- `model_config = {"json_schema_extra": {"example": {...}}}` puts a valid example body in **/docs**; it doesn't change validation.
:::
