# Oscillation

A pattern need not return to itself immediately. If it comes back after **n**
steps, it is an **oscillator** of period n.

The blinker from [[Rules of Life and Death|the rules]] has period 2. The toad
and beacon also have period 2; the pulsar on the right has period 3.

```life speed=3 pad=2 cell=12
!Name: blinker, toad, beacon
OOO...........OO.........
.......OOO....OO.........
......OOO.......OO.......
................OO.......
```

```life speed=4 pad=2 cell=9
!Name: pulsar, period 3
..OOO...OOO..
.............
O....O.O....O
O....O.O....O
O....O.O....O
..OOO...OOO..
.............
..OOO...OOO..
O....O.O....O
O....O.O....O
O....O.O....O
.............
..OOO...OOO..
```

A period is a clock. Something that returns to its own state after a fixed
number of steps can be counted on, and later the whole tower is built on one:
the metapixel has a period of **35328**.

Next: patterns that return to themselves *somewhere else* — [[Movement]].
