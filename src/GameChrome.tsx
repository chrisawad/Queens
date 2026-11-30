import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import confetti from 'canvas-confetti'
import { Crown } from './Icons'
import { replaySeed } from './session'
import { appleMobile, useGameUpdate, useInstallation } from './useGamePlatform'
import './game-chrome.css'

type Panel = 'install' | 'settings' | 'share' | 'update'
const gameUrl = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')!.href
const prefKey = 'queens.preferences.v1'
const boardSideKey = 'queens.landscapeBoardSide'
export type BoardSide = 'left' | 'right'
const panelTitles: Record<Panel, string> = { install: 'Install Queens', settings: 'Settings', share: 'Share Queens', update: 'Update available' }

export function readBoardSide(): BoardSide {
  try { return localStorage.getItem(boardSideKey) === 'left' ? 'left' : 'right' }
  catch { return 'right' }
}

export function saveBoardSide(side: BoardSide): void {
  try { localStorage.setItem(boardSideKey, side) } catch { /* The current game still uses the selected side. */ }
}

function readPreferences() {
  try {
    const stored = JSON.parse(localStorage.getItem(prefKey) ?? 'null')
    return { sound: stored?.sound !== false, confetti: stored?.confetti !== false }
  } catch { return { sound: true, confetti: true } }
}

export function ToolbarIcon({ name }: { name: 'share' | 'settings' | 'download' | 'close' | 'link' }) {
  const artwork = {
    share: <><circle cx="18" cy="5" r="2.6" /><circle cx="5" cy="12" r="2.6" /><circle cx="18" cy="19" r="2.6" /><path d="m7.4 10.7 8.2-4.4M7.4 13.3l8.2 4.4" /></>,
    settings: <><path d="m9.5 3-.5 2-2 1-2-.6-2 3.3 1.5 1.5v3L3 14.7 5 18l2-.6 2 1 .5 2h4.1l.5-2 2-1 2 .6 2-3.3-1.5-1.5v-3L20.1 8.7l-2-3.3-2 .6-2-1-.5-2Z"/><circle cx="11.6" cy="11.7" r="3" /></>,
    download: <><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4" /></>,
    close: <path d="m6 6 12 12M18 6 6 18" />,
    link: <><path d="m9 15 6-6M9 9l2-2 2-2a4.2 4.2 0 0 1 6 6l-3 3M15 15l-2 2-2 2a4.2 4.2 0 0 1-6-6l3-3" /></>,
  }
  return <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{artwork[name]}</svg>
}

export async function shareLink(data: ShareData): Promise<boolean> {
  if (!navigator.share || (navigator.canShare && !navigator.canShare(data))) return false
  try {
    await navigator.share(data)
    return true
  } catch (error) {
    return error instanceof DOMException && error.name === 'AbortError'
  }
}

export function LinkCopy({ url = gameUrl, label = 'Game link', hideUrl = false }: { url?: string; label?: string; hideUrl?: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const [status, setStatus] = useState('')
  const [manualCopy, setManualCopy] = useState(false)
  useEffect(() => {
    if (manualCopy) input.current?.focus()
  }, [manualCopy])
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setStatus('Link copied.')
    } catch {
      if (hideUrl && !manualCopy) setManualCopy(true)
      else {
        input.current?.focus()
        input.current?.select()
      }
      setStatus('Use your device’s Copy command to copy the selected link.')
    }
  }
  return <div className="game-link-copy"><div><input ref={input} hidden={hideUrl && !manualCopy} readOnly aria-label={label} value={url} onFocus={event => event.currentTarget.select()} />
    <button type="button" onClick={copy}><ToolbarIcon name="link" />Copy link</button></div>
    <span role="status">{status}</span></div>
}

function InstallSteps({ embedded }: { embedded: boolean }) {
  const ua = navigator.userAgent
  const gameName = window.isSecureContext ? 'Queens' : <a href={gameUrl}>Queens</a>
  if (appleMobile) return <ol className="install-steps">
    <li>{embedded ? <>Use <strong>Open in Safari</strong> in this window’s menu, or copy the game link below and open it in Safari. Tap <strong>Share</strong>.</>
      : <>Open {gameName} in Safari and tap <strong>Share</strong>.</>}</li>
    <li>Choose <strong>Add to Home Screen</strong>. Turn on <strong>Open as Web App</strong> if offered, then tap <strong>Add</strong>.</li>
  </ol>
  if (/Android/i.test(ua)) return <ol className="install-steps">
    <li>{embedded ? <>Choose <strong>Open in Chrome</strong> in this window’s menu, or copy the game link below and open it in Chrome.</>
      : <>Open {gameName} in Chrome.</>}</li>
    <li>Tap Chrome’s <strong>⋮ menu</strong>, choose <strong>Install app</strong> or <strong>Add to Home screen</strong>, and follow the prompt.</li>
  </ol>
  if (!window.isSecureContext) return <p className="install-steps">To install from this preview, open <a href={gameUrl}>Queens over HTTPS</a>.</p>
  if (/Macintosh/.test(ua) && /Version\/.*Safari\//.test(ua)) {
    return <p className="install-steps">In Safari, choose <strong>File → Add to Dock</strong>, then select <strong>Add</strong>.</p>
  }
  return <p className="install-steps">Open Queens in Chrome or Edge and choose the <strong>install option</strong> in the address bar or browser menu.</p>
}

interface ChromeProps {
  boardSide: BoardSide
  onBoardSideChange: (side: BoardSide) => void
  leaderboardFirst: boolean
  onLeaderboardFirstChange: (enabled: boolean) => void
  beforeUpdate: () => void
  onDialogChange: (open: boolean) => void
  onLeaderboardHistory: () => void
  boardAction?: ReactNode
}

export function GameChrome({ boardSide, onBoardSideChange, leaderboardFirst, onLeaderboardFirstChange,
  beforeUpdate, onDialogChange, onLeaderboardHistory, boardAction }: ChromeProps) {
  const install = useInstallation()
  const update = useGameUpdate(beforeUpdate)
  const [panel, setPanel] = useState<Panel | null>(null)
  const [preferences, setPreferences] = useState(readPreferences)
  const dialog = useRef<HTMLDialogElement>(null)
  const lastInstallOffer = useRef<number | null>(null)
  const offeredUpdate = useRef<ServiceWorker | null>(null)
  const nativeInstall = install.canInstall || install.busy
  const visible = panel !== null
  useEffect(() => { onDialogChange(visible) }, [visible, onDialogChange])
  useEffect(() => {
    if (panel && dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [panel])
  useEffect(() => {
    if (panel === 'install' && install.installed) dialog.current?.close()
  }, [panel, install.installed])
  useEffect(() => {
    function offer() {
      if (document.hidden || replaySeed !== null) return
      if (panel === 'install') lastInstallOffer.current = install.visit
      const otherDialog = [...document.querySelectorAll('dialog[open]')].some(element => element !== dialog.current)
      if (otherDialog || panel || !install.checked) return
      if (!install.installed && lastInstallOffer.current !== install.visit) {
        lastInstallOffer.current = install.visit
        setPanel('install')
      } else if (update.available && offeredUpdate.current !== update.available) {
        offeredUpdate.current = update.available
        setPanel('update')
      }
    }
    offer()
    document.addEventListener('visibilitychange', offer)
    document.addEventListener('close', offer, true)
    return () => {
      document.removeEventListener('visibilitychange', offer)
      document.removeEventListener('close', offer, true)
    }
  }, [panel, install.checked, install.installed, install.visit, update.available])

  async function share() {
    if (!await shareLink({ title: 'Queens', url: gameUrl })) setPanel('share')
  }
  function toggle(key: keyof typeof preferences) {
    const next = { ...preferences, [key]: !preferences[key] }
    setPreferences(next)
    try { localStorage.setItem(prefKey, JSON.stringify(next)) } catch { /* Keep the preference for this visit. */ }
    visitPreferences = next
  }
  function close() { dialog.current?.close() }
  function openInstall() {
    install.clearMessage()
    setPanel('install')
  }
  return <>
    <button type="button" className="chrome-tool history-tool" aria-label="Leaderboard history" title="Leaderboard history"
      aria-haspopup="dialog" onClick={onLeaderboardHistory}><Crown gold /></button>
    <button type="button" className="chrome-tool" aria-label="Share" title="Share" onClick={share}><ToolbarIcon name="share" /></button>
    <button type="button" className="chrome-tool" aria-label="Settings" title="Settings" aria-haspopup="dialog" onClick={() => setPanel('settings')}><ToolbarIcon name="settings" /></button>
    {panel && <dialog className="game-chrome-dialog" ref={dialog} aria-labelledby="chrome-title" aria-describedby={panel === 'install' ? 'install-description' : undefined} onClose={() => setPanel(null)}
      onCancel={event => { if (update.busy && panel === 'update') event.preventDefault() }}>
      <span className="chrome-emblem">{panel === 'install' ? <Crown gold /> : <ToolbarIcon name={panel === 'update' ? 'download' : panel} />}</span>
      <h2 id="chrome-title">{panelTitles[panel]}</h2>
      {panel === 'install' && <>
        <p id="install-description">Keep Queens on your home screen and play offline after your first visit.</p>
        {!nativeInstall && <>
          <InstallSteps embedded={install.embedded} />
          <details className="install-copy" open={install.embedded}><summary>Copy the game link</summary><LinkCopy /></details>
        </>}
        {nativeInstall && <button className="primary chrome-full" type="button" autoFocus aria-disabled={install.busy} onClick={install.request}><ToolbarIcon name="download" />{install.busy ? 'Installing…' : 'Install app'}</button>}
        {install.message && <p role="status">{install.message}</p>}
        <button className="chrome-back" type="button" onClick={close}>Not now</button>
      </>}
      {panel === 'settings' && <>
        <div className="settings-layout">
          <fieldset className="board-position">
            <legend>Landscape board position</legend>
            <div className="position-choices">{(['left', 'right'] as const).map(side =>
              <label key={side} htmlFor={'board-' + side}>
                <input id={'board-' + side} type="radio" name="board-position" value={side}
                  checked={boardSide === side} onChange={() => onBoardSideChange(side)} />
                {side === 'left' ? 'Left' : 'Right'}
              </label>)}</div>
          </fieldset>
          <div className="chrome-options">
            <label className="leaderboard-first-option">Play leaderboard first<input type="checkbox" checked={leaderboardFirst}
              onChange={event => onLeaderboardFirstChange(event.target.checked)} /></label>
            <label>Win sound<input type="checkbox" checked={preferences.sound} onChange={() => toggle('sound')} /></label>
            <label>Win confetti<input type="checkbox" checked={preferences.confetti} onChange={() => toggle('confetti')} /></label>
          </div>
        </div>
        <div className="settings-actions">
          {boardAction}
          <button type="button" className="chrome-full" onClick={() => { close(); onLeaderboardHistory() }}><Crown gold />Leaderboard history</button>
          {!install.installed && <button className="chrome-full" onClick={openInstall}><ToolbarIcon name="download" />Install Queens</button>}
          {update.available && <button className="chrome-full" onClick={() => setPanel('update')}>Update available</button>}
          <button type="button" className="primary chrome-full" onClick={close}>Done</button>
        </div>
      </>}
      {panel === 'share' && <><p>Send someone the link to play Queens.</p><LinkCopy /><button type="button" className="chrome-back" onClick={close}>Done</button></>}
      {panel === 'update' && <><p>A new version of Queens is ready. Updating reloads the game and restores your current board, marks, and timer.</p>
        {update.message && <p role="status">{update.message}</p>}
        <div className="chrome-actions"><button type="button" disabled={update.busy} onClick={close}>Cancel</button>
          <button type="button" className="primary" aria-disabled={update.busy} onClick={update.apply}>{update.busy ? 'Updating…' : 'Update now'}</button></div></>}
    </dialog>}
  </>
}

let visitPreferences: ReturnType<typeof readPreferences> | undefined

// GlowWords' two side cannons, overhead shower, and final paired bursts.
function WinConfetti() {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (!canvas.current || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const shoot = confetti.create(canvas.current, { resize: true, disableForReducedMotion: true })
    const burst = (options: confetti.Options) => void shoot({
      colors: ['#7254F5', '#FF4F87', '#FFB800', '#12C9A5', '#18A8F2', '#FFD585'],
      spread: 85, ticks: 180, gravity: 1.05, scalar: 1.1, ...options,
    })
    burst({ particleCount: 100, angle: 60, startVelocity: 55, origin: { x: 0.04, y: 0.8 } })
    burst({ particleCount: 100, angle: 120, startVelocity: 55, origin: { x: 0.96, y: 0.8 } })
    const shower = window.setTimeout(() => burst({ particleCount: 100, spread: 170, startVelocity: 32, origin: { x: 0.5, y: 0.25 } }), 260)
    const finale = window.setTimeout(() => {
      burst({ particleCount: 65, angle: 65, startVelocity: 42, origin: { x: 0.1, y: 0.65 } })
      burst({ particleCount: 65, angle: 115, startVelocity: 42, origin: { x: 0.9, y: 0.65 } })
    }, 550)
    return () => { clearTimeout(shower); clearTimeout(finale); shoot.reset() }
  }, [])
  return <canvas className="win-confetti" aria-hidden="true" ref={canvas} />
}

function winChime() {
  try {
    const context = new AudioContext()
    if (context.state === 'suspended') void context.resume().catch(() => {})
    const gain = context.createGain()
    gain.connect(context.destination)
    gain.gain.setValueAtTime(0.001, context.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.12, context.currentTime + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 1.05)
    ;[523.25, 659.25, 783.99, 1046.5].forEach((frequency, index) => {
      const note = context.createOscillator()
      note.type = index % 2 ? 'triangle' : 'sine'
      note.frequency.value = frequency
      note.connect(gain)
      const start = context.currentTime + index * 0.16
      note.start(start)
      note.stop(start + 0.34)
    })
    window.setTimeout(() => void context.close().catch(() => {}), 1400)
  } catch { /* The visual result remains available when the browser blocks audio. */ }
}

export function WinCelebration({ won }: { won: boolean }) {
  const previous = useRef(won)
  const [active, setActive] = useState(false)
  useEffect(() => {
    const newWin = won && !previous.current
    previous.current = won
    if (!newWin) { setActive(false); return }
    const preferences = visitPreferences ?? readPreferences()
    if (preferences.sound) winChime()
    if (!preferences.confetti || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    setActive(true)
    const timer = window.setTimeout(() => setActive(false), 3800)
    return () => window.clearTimeout(timer)
  }, [won])
  return active ? <WinConfetti /> : null
}
