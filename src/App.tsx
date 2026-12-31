import { lazy, Suspense, type CSSProperties } from 'react'
import { Crown, Icon } from './Icons'
import { GameChrome, WinCelebration } from './GameChrome'
import { GameBoard } from './GameBoard'
import { colors, regionColors, regionKey } from './boardRules'
import { HintSteps } from './HintSteps'
import { GameClock } from './GameClock'
import { checkpointSession, savedElsewhere } from './session'
import { ModePicker, OpeningScoreDialog, ScoreDialog } from './RankedPlay'
import { useGameSession } from './useGameSession'
import { useLeaderboard } from './useLeaderboard'
import { useGameDialogs, type Modal } from './useGameDialogs'
import { useInstallation } from './useGamePlatform'
import { useGamePreferences } from './useGamePreferences'

const HistoryDialog = lazy(() => import('./HistoryDialog'))

const rules = [
  { icon: 'lines', title: 'Rows & columns', detail: 'Place one queen in each row and column.' },
  { icon: 'regions', title: 'Color regions', detail: 'Each colored region needs exactly one queen.' },
  { icon: 'space', title: 'Give queens space', detail: 'Queens cannot touch, even at the corners.' },
] as const

function RuleList() {
  return <ul className="rule-list">{rules.map(({ icon, title, detail }) =>
    <li key={icon}><span className={'rule-icon ' + icon}><Icon name={icon} /></span>
      <div><strong>{title}</strong><p>{detail}</p></div></li>)}</ul>
}

export default function App() {
  const dialogs = useGameDialogs()
  const { modal, setModal, dialog, sharedBoard, historyOpen, historyBoard, results, chromeOpen, paused } = dialogs
  const session = useGameSession(dialogs.resetDialogs)
  const { game, puzzle, position, hint, mode, replay: isReplay, queueCaughtUp, chooseMode, send, currentTime } = session
  const { boardSide, leaderboardFirst, changeBoardSide, changeLeaderboardFirst, regionLetters, changeRegionLetters } = useGamePreferences()
  const install = useInstallation()
  function openInstall() {
    install.clearMessage()
    dialogs.setPanel('install')
  }
  const { timedAttempt, canShowOpening, autoPromote, promotionFailed, promoting, promotion,
    promoteBoard, setOpeningDismissed, verifyScore, notice } = useLeaderboard(session, dialogs.showScores)
  const ranked = mode.kind === 'ranked' ? mode.attempt : undefined
  const choosing = mode.kind === 'choosing' ? mode.requestId : undefined
  const boardNumber = String(ranked?.board ?? game.number).padStart(3, '0')
  const activeScores = results.view === 'scores' || (ranked && game.finished && dialogs.dismissedScore !== ranked.id)
  const scoreBoard = sharedBoard ?? historyBoard?.board ?? (!historyOpen && activeScores ? ranked?.board ?? game.promoted : undefined)
  const isGameStandings = !sharedBoard && !historyOpen
  const scoreNotice = results.view === 'scores' ? results.notice : undefined

  function startBoard() {
    dialogs.resetDialogs()
    session.startBoard()
  }
  function showHint() {
    send({ type: 'hint', elapsedMs: currentTime.current() })
  }
  function closeScores() { dialogs.closeScores(ranked?.id) }
  function showScoreHistory() {
    closeScores()
    dialogs.openHistory()
  }
  function open(action: Modal) {
    const scored = !timedAttempt || game.rankedVerified
    if (action === 'new' && ((game.finished && scored) || (!game.ranked && game.marks.every(mark => mark === 'empty')))) {
      startBoard()
      return
    }
    setModal(action)
  }
  function close() {
    const confirmed = dialog.current?.returnValue === 'confirm'
    if (dialog.current) dialog.current.returnValue = ''
    if (confirmed && !savedElsewhere()) {
      if (modal === 'new') startBoard()
      if (modal === 'hint') showHint()
    }
    setModal(null)
  }

  return <div className="app-shell" data-board-side={boardSide}><div className="game-workspace">
    <header className="masthead"><div className="masthead-inner">
      <div className="brand"><span className="brand-seal"><Crown gold /></span><h1>Queens</h1></div>
      <nav aria-label="Game controls">
        <button className="help-button" aria-label="How to play" onClick={() => open('help')}><Icon name="help" /><span>How to play</span></button>
        <button className="primary" aria-label={isReplay ? 'Restart replay' : 'New board'} onClick={isReplay ? startBoard : () => open('new')}>
          <Icon name={isReplay ? 'reset' : 'plus'} /><span className="new-label">{isReplay ? 'Restart' : 'New board'}</span></button>
        <GameChrome boardSide={boardSide} onBoardSideChange={changeBoardSide}
          leaderboardFirst={leaderboardFirst} onLeaderboardFirstChange={changeLeaderboardFirst}
          beforeUpdate={() => checkpointSession(game, currentTime.current())} panel={dialogs.panel} setPanel={dialogs.setPanel}
          install={install} openInstall={openInstall} regionLetters={regionLetters} onRegionLettersChange={changeRegionLetters}
          onLeaderboardHistory={() => dialogs.openHistory()}
          boardAction={!isReplay && !game.choosing && !game.ranked && !game.finished && (
            game.promoted ? <p role="status">Board added to the leaderboard.</p> : <>
              <button type="button" className="chrome-full" disabled={promoting} onClick={() => void promoteBoard(game)}>
                <Crown gold />{promoting ? 'Promoting…' : 'Promote board'}</button>
              {promotion && <p role="alert">{promotion}</p>}
            </>
          )} />
      </nav>
    </div></header>

    <main className="game-layout" aria-labelledby="board-title">
      <div className="play-area">
        <div className="board-heading">
          <div><div className="board-size"><Icon name="grid" />7 × 7 logic puzzle</div>
            <h2 id="board-title">{isReplay ? 'Practice replay' : <>Board <span>{boardNumber}</span></>}</h2></div>
          <GameClock game={game} paused={paused} currentTime={currentTime} />
        </div>
        <div className={'board-frame' + (position.won ? ' complete' : '')}>
          <GameBoard key={game.number + ':' + game.seed} puzzle={puzzle} showLetters={regionLetters} marks={game.marks}
            conflicts={position.conflicts} hint={hint} finished={game.finished}
            choosing={!!choosing} disabled={!!modal || chromeOpen}
            label={isReplay ? 'Practice replay' : 'Board ' + boardNumber}
            onCycle={cell => send({ type: 'cycle', cell, elapsedMs: currentTime.current() })}
            onCrossOut={cells => send({ type: 'crossOut', cells, elapsedMs: currentTime.current() })} />
          {choosing && !sharedBoard && <ModePicker key={choosing} requestId={choosing} onChoose={chooseMode}
            onInstall={install.checked && !install.installed ? openInstall : undefined}
            leaderboardFirst={leaderboardFirst} onLeaderboardFirstChange={changeLeaderboardFirst} />}
        </div>
        <div className={'board-note' + (hint ? ' hint-note' : position.reason ? ' conflict-note' : '')} role={promotionFailed ? 'alert' : 'status'}>
          {hint ? <><Icon name="hint" /><span>{hint.text}
            {hint.proof && <> <button className="hint-steps-link" aria-haspopup="dialog" onClick={() => open('reason')}>See steps</button></>}
          </span></> : position.reason ? <><Icon name="help" /><span>{position.reason}</span></> :
            promotionFailed ? <span>{promotion}</span> :
            position.won ? <><Icon name="check" /><span>All seven queens are in place.</span></> :
            queueCaughtUp && !game.history.length ? <span>Ranked queue caught up. Playing Standard.</span> :
            <><span className="note-step"><b aria-hidden="true">×</b> Tap or drag to mark</span>
              <span className="note-step"><Crown /> Tap twice for a queen</span></>}
        </div>
        <div className="board-tools" role="group" aria-label="Board controls">
          <button disabled={!game.history.length || Boolean(game.ranked && game.finished)} onClick={() => send({ type: 'undo', elapsedMs: currentTime.current() })}><Icon name="undo" />Undo</button>
          {game.finished && isReplay ? <button onClick={startBoard}><Icon name="reset" />Replay</button> :
            game.finished ? <button disabled={autoPromote && !promotionFailed && !canShowOpening}
              aria-label={promotionFailed ? 'Retry leaderboard promotion' : canShowOpening ? undefined : 'View leaderboard scores'}
              onClick={() => promotionFailed ? void promoteBoard(game) : canShowOpening ? setOpeningDismissed(false) : dialogs.showScores()}>
              <Crown gold />{promotionFailed ? 'Retry' : canShowOpening ? 'Post time' : 'Scores'}</button> :
            <button className="hint-button" disabled={Boolean(game.choosing)} aria-haspopup={timedAttempt ? 'dialog' : undefined}
              onClick={() => timedAttempt ? open('hint') : showHint()}><Icon name="hint" />Hint</button>}
          <button disabled={Boolean(game.ranked && game.finished) || (!game.history.length && game.marks.every(mark => mark === 'empty'))}
            onClick={() => send({ type: 'reset', elapsedMs: currentTime.current() })}><Icon name="reset" />Reset</button>
        </div>
      </div>

      <aside className="side-rail" aria-label="Puzzle progress and rules">
        <section className={'court-card' + (position.won ? ' won' : '')} aria-labelledby="court-title">
          <div className="court-art" aria-hidden="true" />
          <div className="court-body">
            <div className="court-heading"><h2 id="court-title">{position.won ? 'Court complete!' : 'Your court'}</h2>
              <span className="court-count"><b>{position.queens.length}</b> / 7</span></div>
            <p>{position.won ? 'Seven queens, perfectly placed.' : 'Queens placed'}</p>
            <div className="crown-track" role="group" aria-label="Region progress">
              {colors.map(([name, color], i) => {
                const occupied = position.queens.filter(cell => puzzle.regions[cell] === i)
                return <span key={name} className={'crown-slot' + (occupied.length ? ' occupied' : '')}
                  style={{ '--region': color } as CSSProperties} role="img" aria-label={name + ' region ' + regionKey(i) + ': ' + occupied.length + (occupied.length === 1 ? ' queen' : ' queens')}>
                  {regionLetters && <span className="slot-key" aria-hidden="true">{regionKey(i)}</span>}
                  <Crown outline={!occupied.length} /></span>
              })}
            </div>
            {position.won && !isReplay && <button className="primary play-again" onClick={() => open('new')}><Icon name="plus" />Play another board</button>}
          </div>
        </section>
        <section className="rules-card" aria-labelledby="quick-rules"><h2 id="quick-rules">Quick rules</h2><RuleList /></section>
      </aside>
    </main></div>
    <WinCelebration won={position.won} />
    {canShowOpening && !game.dismissedPromotion && !modal && !chromeOpen && !scoreBoard && !historyOpen && (
      <OpeningScoreDialog key={game.standardRun} busy={promoting} error={promotion}
        post={name => void promoteBoard(game, name)} dismiss={() => setOpeningDismissed(true)} onNextBoard={() => open('new')} />)}
    {historyOpen && !chromeOpen && !modal && <Suspense fallback={null}>
      <HistoryDialog regionColors={regionColors} selectBoard={dialogs.openHistory} close={dialogs.closeHistory} />
    </Suspense>}
    {scoreBoard && !chromeOpen && !modal &&
      <ScoreDialog key={(sharedBoard ? 'shared-' : historyBoard ? 'history-' : 'game-') + scoreBoard} board={scoreBoard}
        personal={!sharedBoard && Boolean(historyBoard || ranked || game.openingHandled)}
        verify={isGameStandings && timedAttempt ? verifyScore : undefined}
        notice={isGameStandings ? scoreNotice || notice : undefined}
        replaySeed={sharedBoard ? undefined : historyBoard?.seed}
        onNextBoard={isGameStandings && game.finished ? () => open('new') : undefined}
        fromHistory={!sharedBoard && Boolean(historyBoard)} close={closeScores} showHistory={showScoreHistory} />}
    <dialog ref={dialog} aria-labelledby="dialog-title" aria-describedby={modal === 'help' ? undefined : 'dialog-description'} onClose={close}>
      {modal === 'reason' && hint?.proof ? <HintSteps hint={hint} puzzle={puzzle} /> : modal === 'help' ? <>
        <span className="dialog-seal"><Crown gold /></span><h1 id="dialog-title">How to play</h1><RuleList />
        <h2>Mark a square</h2>
        <div className="tap-sequence">
          <span><i><Icon name="cross" /></i>First tap</span>
          <span><i><Crown /></i>Second tap</span>
          <span><i></i>Third tap</span>
        </div>
        <p>Drag across empty squares to mark them with Xs. Undo removes the whole stroke. Tap an X for a queen, then tap again to clear. Queens may share a longer diagonal.</p>
        <p className="keyboard-tip">Use the arrow keys to move and Enter or Space to mark a square.</p>
        <form method="dialog"><button className="primary" autoFocus>Got it</button></form>
      </> : <>
        <span className="dialog-seal"><Icon name={modal === 'hint' ? 'hint' : 'grid'} /></span>
        <h1 id="dialog-title">{modal === 'hint' ? 'Use a hint?' : 'Start a new board?'}</h1>
        <p id="dialog-description">{modal === 'hint' ? 'If you use a hint, your time won’t be recorded on the leaderboard for this game.' :
          (timedAttempt ? (game.finished ? 'Your score is awaiting verification. Starting a new board discards this pending result.' :
            'Leave this attempt and move on to a new board.') : 'Your current board and its marks will be replaced by a fresh puzzle.')}</p>
        <form method="dialog"><button value="cancel" autoFocus>Cancel</button>
          <button className="primary" value="confirm">{modal === 'hint' ? 'Use hint' : 'New board'}</button></form>
      </>}
    </dialog>
  </div>
}
