---
title: fix the flaky test
site: claude
---
<thinking>
Run it a few times first and see how often it fails.
</thinking>

I'll run it in a loop to see how flaky it really is.

<!-- wait 6 -->

Three failures in fifty. They all fail on the same line, and always when the two timers land in the same millisecond. Let me look at how it sorts them.

<!-- wait 4 -->

Found it. The queue sorts by time and nothing else, so two jobs with the same time come out in whichever order they went in, and that changes:

```ts
jobs.sort((a, b) => a.at - b.at || a.id - b.id);
```

Running it again.

<!-- wait 9 -->

Two hundred runs, no failures. The test was right and the queue was wrong, so I left the test alone.
