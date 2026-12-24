---
title: split this file up
site: claude
---
<thinking>
The file does three things. It parses the timetable, it works out connections, and it draws the board. The parsing has no idea about the other two so it can move out first. The connections code reaches into the board's state in two places, line 80 or so and again near the end. That's the actual knot.
</thinking>

It's three files wearing one coat. I'd take them apart in this order, because each step leaves you with something that still runs.

1. Move the parsing out. Nothing depends on how it works, only on what it returns.
2. Give the connections code the platform list as an argument, instead of letting it reach into the board.
3. What's left is the board. Leave it where it is.

Here's the first one:

```ts
export interface Departure {
  readonly line: string;
  readonly platform: number;
  readonly at: Date;
}

export function parseTimetable(raw: string): Departure[] {
  const out: Departure[] = [];
  for (const row of raw.split("\n")) {
    const [line, platform, time] = row.split("|");
    if (!line || !platform || !time) continue;
    out.push({
      line: line.trim(),
      platform: Number(platform),
      at: today(time.trim()),
    });
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime());
}

function today(clock: string): Date {
  const [h = 0, m = 0] = clock.split(":").map(Number);
  const d = new Date();
  d.setHours(h, m, 0, 0);
  // After midnight, "00:12" means tomorrow.
  if (d.getTime() < Date.now() - 12 * 3600_000) {
    d.setDate(d.getDate() + 1);
  }
  return d;
}
```

And the second is a one-line change at the call site:

```ts
const next = connections(departures, board.platforms);
```

I haven't touched the drawing code. It's long, but it's long in the way drawing code is, and splitting it would only spread it out.
