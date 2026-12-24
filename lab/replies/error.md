---
title: TypeError: undefined is not a function
site: claude
---
`flags.map` is failing because `flags` is a string, not a list. When there's only one flag on the command line, the parser hands it back bare:

```js
parse(["--loud"])            // { flags: "loud" }
parse(["--loud", "--long"])  // { flags: ["loud", "long"] }
```

So it works in every test that passes two. Wrap it where it comes in:

```js
const list = [flags ?? []].flat();
```

Then nothing downstream has to know.
