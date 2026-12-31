import { capitalize, squareName, type Hint, type Proof } from './hints'
import { Icon } from './Icons'
import type { Puzzle } from './puzzle'

function Reasoning({ proof }: { proof: Proof }) {
  const { group, choices } = proof
  if (!choices.length) return <p className="hint-blocked">{capitalize(group)} has nowhere left for a queen.</p>
  if (choices.length === 1) {
    const only = choices[0]!
    return <>
      <p>{capitalize(group)} has just one option. Put a queen in <strong>{only.square}</strong>.</p>
      <Reasoning proof={only.result} />
    </>
  }
  return <>
    <p>{capitalize(group)} has {choices.length} options. Check each one.</p>
    {choices.map(({ square, result }) => <details key={square}>
      <summary>Try {square}</summary>
      <Reasoning proof={result} />
    </details>)}
  </>
}

export function HintSteps({ puzzle, hint }: { puzzle: Puzzle; hint: Hint }) {
  const square = squareName(puzzle, hint.cell)
  const crossed = hint.action === 'place'
  return <>
    <header className="dialog-close-heading">
      <h1 id="dialog-title">Why this square?</h1>
      <form method="dialog"><button className="dialog-icon-button" aria-label="Close explanation"><Icon name="cross" /></button></form>
    </header>
    <p id="dialog-description">{hint.sources.length > 0 && 'Start with an empty board. '}
      {crossed ? 'Suppose we leave the X in ' : 'Suppose there’s a queen in '}<strong>{square}</strong>.</p>
    <div className="hint-proof">{hint.proof && <Reasoning proof={hint.proof} />}</div>
    <p>{crossed ? 'That square is needed. Tap the X to place a queen.' :
      hint.action === 'remove' ? 'That queen cannot stay. Tap it to clear the square.' : 'A queen cannot go there. Mark the square with an X.'}</p>
    <form method="dialog"><button className="primary">Back to board</button></form>
  </>
}
