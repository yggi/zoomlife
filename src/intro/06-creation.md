# Creation

A pattern that grows without limit sounds impossible under such a mean rule,
but it is not. A **glider gun** oscillates like any other oscillator, except
that once per period it throws off a [[Movement|glider]] and keeps going.

This is Bill Gosper's gun, found in 1970. It has period 30: every thirty steps,
one more glider leaves.

```life speed=10 wrap pad=2 cell=5
........................O...........
......................O.O...........
............OO......OO............OO
...........O...O....OO............OO
OO........O.....O...OO..............
OO........O...O.OO....O.O...........
..........O.....O.......O...........
...........O...O....................
............OO......................
```

The population never settles. Guns were the first proof that Life patterns can
grow forever, and they are the power supply for everything after: a gun is a
source of signals, and a signal is something you can compute with.

Next: what you can build once you can send and block signals — [[Logic]].
