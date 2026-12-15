# Movement

Not only [[Oscillation|oscillation]] is possible, but also **movement**. If a
pattern returns to its own shape after n steps but shifted by some distance, it
travels. These are **spaceships**.

## Gliders

The most famous is the **glider**: five cells that return to their own shape
after **four** steps, one cell right and one cell down. It crosses the board
diagonally, forever, unless something is in the way.

```life speed=6 wrap pad=8 cell=8
.O.
..O
OOO
```

Nothing propels it. The rule turns the shape into a copy of itself, displaced —
and that is all motion is here.

Bigger ships travel straight rather than diagonally:

```life speed=6 wrap pad=6 cell=8
!Name: lightweight, middleweight, heavyweight spaceships
.O..O.........O..O..........O..O.....
O.............O.............O........
O...O........O...O.........O....O....
OOOO.........O...O.........O.....O...
.............OOOOO.........O.....O...
...........................OOOOOO....
```

A glider is a message. It carries one bit — *something arrived here, at this
time, from that direction* — and everything built later is made of them.

Next: where do gliders come from? [[Creation]].
