---
title: write the migration guide
site: claude
---
# Moving from 3 to 4

Most projects take under an hour. The two things that catch people are the new date handling and the fact that `load` now waits.

## Before you start

- Be on 3.9. It prints a warning for everything below, so you can fix most of it before you move.
- Commit what you have. The codemod edits files in place.
- Read the part about dates even if you think you don't use them.

## Run the codemod

```sh
npx shelf-codemod@4 ./src
```

It handles renames and import paths. It doesn't touch anything it isn't sure of, and leaves a `TODO(v4)` comment instead. Search for those when it's finished.

## Dates are dates now

In 3, a date came back as whatever string the database gave you. In 4 it's a real date, in UTC, always. If you were slicing strings to get the year, that code will throw.

```ts
// 3
const year = book.addedAt.slice(0, 4);

// 4
const year = book.addedAt.getUTCFullYear();
```

If you were sending those strings straight to a browser, nothing changes. They're written out in the same format as before.

## load waits

`load` used to return straight away and fill itself in later. That was convenient and it was also the cause of most of the bugs we get told about. Now it returns a promise, like everything else.

```ts
// 3
const shelf = load("fiction");
shelf.on("ready", () => print(shelf.books));

// 4
const shelf = await load("fiction");
print(shelf.books);
```

The codemod adds the `await`. It can't make the function around it `async` when that function is passed to something else, so check your event handlers.

## Smaller things

1. `shelf.size` is a property. It used to be a function, and calling it now tells you so.
2. `sort` returns a new list. The old one changed the shelf you gave it, which surprised everybody at least once.
3. `find` gives you `null` when there's nothing there. It used to be `undefined`, sometimes.
4. Plugins are plain functions. If you wrote one as a class, export its `run` method.

## Going back

The storage format hasn't changed, so you can go back to 3.9 without losing anything. We've kept 3.9 on security fixes until the spring.

## When it goes wrong

Look at the first error, not the last. Nearly every report we've had where the output was a hundred lines long came down to a single `load` without an `await` at the top.
