# Rules of Life and Death

Each cell counts its eight neighbours — the cells touching it, corners
included. Then, all at once, every cell changes together:

- a **dead** cell with exactly **three** live neighbours becomes alive
- a **live** cell with **two or three** live neighbours stays alive
- every other cell is dead next step

That is the whole rule. It is usually written **B3/S23**: born on three,
survives on two or three.

Too few neighbours and a cell dies out; too many and it is crowded out. Watch a
single line of three: the ends have one neighbour each and die, while the two
cells above and below the middle have exactly three and are born.

```life speed=2 pad=3 cell=22
OOO
```

Nothing here decides anything. The pattern is not following a plan — the same
rule is applied to every cell at every step, and the behaviour is what is left
over.

Next: some patterns settle down and never change again — [[Stability]].
