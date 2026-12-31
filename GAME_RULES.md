# Queens rules

## How to play

Place exactly one queen in every row, every column, and every colored region. A 7 × 7 board has seven regions and needs seven queens.

Queens must have space between them. Two queens cannot occupy squares that share an edge or a corner. Two queens may share a longer diagonal if they are at least two rows and two columns apart and belong to different regions.

## Marking the board

Tap or click an empty square once to mark it with an X. Tap the same square again to place a queen. A third tap clears the square. Drag across empty squares to mark them with Xs in one stroke. You can cross existing Xs and queens as you drag. Undo removes the Xs added by the last stroke. X marks are optional notes for squares you have ruled out. Only queens count toward completion.

## Working through a puzzle

- If a region has just one square, its queen belongs there.
- After placing a queen, you can mark the other squares in its row, column, and region with Xs. You can also mark every square that touches it, including diagonal neighbors.
- If a row, column, or region has just one possible square left, its queen belongs in that square.
- If two rows can only use the same two columns, each needs one of them. Cross out the squares in those columns in every other row. The same reasoning works for three rows and three columns, and for groups of colored regions.

**Hint** explains one move without changing your marks. Circles show the squares to consider. Dashed outlines show where to act. When a hint rules out several squares, you can tap or drag to mark them and the remaining outlines stay visible. For a longer deduction, select **See steps** to follow the possible placements and see which rule each one would break.

In Chris’s example board, count rows from the top and columns from the left. The green region is a single square at row 2, column 4, so place its queen there. Cross out the rest of row 2 and column 4. The four squares at rows 1 and 3 in columns 3 and 5 also share a corner with this queen, so cross them out.

```text
       1 2 3 4 5 6 7
Row 1  · · X X X · ·
Row 2  X X X Q X X X
Row 3  · · X X X · ·
Row 4  · · · X · · ·
Row 5  · · · X · · ·
Row 6  · · · X · · ·
Row 7  · · · X · · ·
```

`Q` is the green queen. Each dot is a square you can leave blank after this move. Row 4, column 6, for example, is far enough down the diagonal that this queen leaves it available.

You win as soon as every row, column, and region contains one queen and no two queens touch. You can leave all other squares blank.
