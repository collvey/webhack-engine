# Text windows

The engine shows some texts in a window of their own: a level's story in the
quest, an entry of the encyclopedia, the discoveries, the dungeon overview, the
Oracle's words. The headless port sends their lines as `MESSAGE` events, like
any message, with two more fields:

- `page` (number): the window. Lines with the same `page`, one after another,
  are one text.
- `gap` (true): an empty line stood before this one.

A client that knows nothing of them shows the lines as messages.

Not marked, because nobody asked to read them: what lies on the hero's square,
the story told as a game starts, and everything after the hero's death.
