# Quine

A **quine** is a program that prints its own source. The tower here is the same
idea in space and time.

Take a board of [[Recursion|metapixels]]. Each is made of Life cells. Group
those cells into metapixels again, and you have the same board one level down.
Do it upward instead, and you have the same board one level up. There is no
bottom and no top — every level looks like every other, and the only difference
is scale and speed:

- **2048x** smaller in each direction
- **35328x** faster
- so about **17x** faster across the screen, which is why zooming in feels like
  time speeding up

This is a **strange loop**: a hierarchy that, followed far enough in one
direction, arrives back where it started. Douglas Hofstadter's name for the
shape, from *Gödel, Escher, Bach*.

Which level is the real one? None of them. The view you began at is called
depth 0 only because it is where you happened to be looking. Zoom out and it
becomes depth -1 of something else.

> A cell is a world. A world is a cell.

The main view is that object. Pinch to zoom without limit, drag to pan, and
long-press a cell to select it and watch where it goes.

Further reading: [LifeWiki on the OTCA metapixel](https://conwaylife.com/wiki/OTCA_metapixel)
and [Golly](https://golly.sourceforge.io/), which can run it.
