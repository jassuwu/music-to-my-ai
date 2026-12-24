---
title: deal the cards fairly
site: slow
---
```js
function shuffle(deck) {
  let n = deck.length;
  while (n > 1) {
    const i = roll(n);
    n = n - 1;
    swap(deck, i, n);
  }
  return deck;
}
```
