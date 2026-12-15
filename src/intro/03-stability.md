# Stability

Some arrangements satisfy the rule so exactly that nothing ever changes. Each
live cell has two or three neighbours; each empty cell nearby has fewer than
three. They are called **still lifes**.

```life speed=2 pad=3 cell=16
!Name: block, beehive, loaf, boat, tub
OO....OO.....OO....OO.....O.
OO...O..O...O..O...O.O...O.O
......OO.....O.O....O.....O.
..............O.............
```

Nothing is holding these together. They persist because the rule happens to
return each of them to itself.

Still lifes matter later: they are the walls and reflectors that make
[[Logic|logic gates]] possible.

Next: patterns that return to themselves, but only after a few steps —
[[Oscillation]].
