import { appleMobile } from './useGamePlatform'

export default function InstallSteps({ embedded, gameUrl }: { embedded: boolean; gameUrl: string }) {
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
