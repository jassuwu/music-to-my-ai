---
title: my timer won't stop. why?
site: chatgpt
---
The timer never clears because `stop` closes over the first value of `id`. Keep it in a ref, so both functions look at the same box:

```ts
function useInterval(callback: () => void, delay: number) {
  const id = useRef<number | null>(null);
  const saved = useRef(callback);

  useEffect(() => {
    saved.current = callback;
  }, [callback]);

  const stop = useCallback(() => {
    if (id.current === null) return;
    clearInterval(id.current);
    id.current = null;
  }, []);

  useEffect(() => {
    id.current = setInterval(() => saved.current(), delay);
    return stop;
  }, [delay, stop]);

  return stop;
}
```

Two things changed. The callback lives in a ref, so a new one each render doesn't restart the clock. And `stop` is safe to call twice, which matters in strict mode, where every effect runs, stops, and runs again.
