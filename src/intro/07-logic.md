# Logic

Two gliders that meet can annihilate each other. That is enough to compute.

Treat "a glider arrives here at this moment" as **1** and "no glider" as **0**.
Aim one stream at another so that a glider in stream A destroys a glider in
stream B, and the output is B with A removed — the gate **B AND NOT A**. From
that single gate every other gate can be built.

Collisions do not always cancel. Some leave a still life behind, which can
block a later glider, or be deleted by one:

```life speed=6 pad=6 cell=9
!Name: two gliders meeting
.O..........
..O.........
OOO.........
............
............
............
.........OO.
........O.O.
..........O.
```

Add [[Stability|still lifes]] as walls and reflectors, [[Creation|guns]] as
clocks, and gliders as wires, and you have a computer — one built out of
nothing but the rule.

If Life can compute, it can run *anything* a computer can run. Including, as it
turns out, Life itself.

Next: [[Recursion]].
