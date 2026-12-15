# Recursion

If Life can compute, it can compute Life.

The **OTCA metapixel**, built by Brice Due in 2006, is a Life pattern
**2048 x 2048** cells across that behaves exactly like a single Life cell. It
holds one bit of state. It reads the state of its eight neighbouring metapixels.
Every **35328** generations it applies the rule and updates itself.

Inside, [[Creation|guns]] fire streams of [[Movement|gliders]] along tracks,
[[Logic|collisions]] count the neighbours, and [[Stability|still lifes]] hold
the answer. Its display — the large square that reads as "on" or "off" — is a
grid of cells kept lit by that machinery.

So a board of metapixels *is* a Life board, one level up. Slow it down by
35328 and shrink it by 2048, and you cannot tell the difference.

Below is an ordinary Life board. Imagine each of these cells is itself a
2048-wide machine, taking 35328 steps to make each move you see here.

```life speed=2 pad=3 cell=18
.O.
..O
OOO
```

Next: what happens when you follow that all the way down — [[Quine]].
