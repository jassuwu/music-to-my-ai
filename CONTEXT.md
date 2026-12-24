# Context

Glossary for Music to My AI, a browser extension that turns streaming LLM replies into music. ("Music to My Agents" was the working title and is still the directory name.)

- **Reply**: one assistant answer while it's still growing on the page.
- **Arrival**: text that landed and where (prose, code, list…). Has words in it, so it never leaves the tab.
- **Stroke**: what the player is told about an arrival: how long, how it ended, what kind of place it was in, whether it reads like a question, and a `grain` (0-1) to tell equal ones apart. No words, and nothing you could look a word up with: in the extension `grain` is a dice throw.
- **Gesture**: a **Note** or a **Damp** (a hand on the strings). Every note names its `cause`: the time of the text, or the end, that made it. Nothing starts because time passed. This is the one rule kept from version one.
- **Direction**: one answer to "what should this sound like". A **composer** (strokes in, gestures out) and an **instrument** (gestures in, samples out). What the popup calls a sound.
- **Pack**: the recordings an instrument needs, with where each came from and its licence.
- **Band**: every reply that's playing, one composer and one instrument between them. Runs on the audio thread.
- **Scene**: what a composer is told besides the text: how **near** you are (1 looking at it, 0 the next room), how **tired** the day is, how many **voices**, whose **seat** this is, the hour.
- **House**: who's in which room, when to be quiet, what counts as someone else making sound.
- **Stage**: the band inside a browser. The extension has one for all tabs, in a hidden page called the **player**.
- **Watcher**: finds the reply in a chat page and says begin, arrive, end. Two sites are measured (`TUNED`), the rest are guessed (`GUESSED`).
- **Day**: a simulated working day of replies, tabs and calls, used to find out what's unbearable by lunch. `lab/day.ts`.
