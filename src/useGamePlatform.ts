import { useEffect, useRef, useState } from 'react'

type InstallEvent = Event & {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}
type InstallNavigator = Navigator & {
  standalone?: boolean
  install?: () => Promise<unknown>
  getInstalledRelatedApps?: () => Promise<{ platform: string; url?: string; id?: string }[]>
}
const nav = navigator as InstallNavigator
const installKey = 'queens.installed.v1'
const appDisplay = matchMedia('(display-mode: standalone), (display-mode: minimal-ui), (display-mode: window-controls-overlay)')
const appMode = () => appDisplay.matches || nav.standalone === true
const appBase = new URL(import.meta.env.BASE_URL, document.baseURI)

function installEvidence() {
  try { return localStorage.getItem(installKey) } catch { return null }
}
function rememberedInstall() {
  const evidence = installEvidence()
  return evidence === 'yes' || evidence === 'listed'
}

export function useInstallation() {
  const [installed, setInstalled] = useState(() => appMode() || rememberedInstall())
  const [checked, setChecked] = useState(false)
  const [visit, setVisit] = useState(0)
  const [prompt, setPrompt] = useState<InstallEvent | null>(null)
  const [busy, setBusy] = useState(false)
  const [apiFailed, setApiFailed] = useState(false)
  const [preferDeferred, setPreferDeferred] = useState(false)
  const [message, setMessage] = useState('')
  const revision = useRef(0)
  const eligible = useRef(false)
  function remember(value: boolean, listed = false) {
    if (value) eligible.current = false
    setInstalled(value || appMode())
    try {
      if (value) localStorage.setItem(installKey, listed || installEvidence() === 'listed' ? 'listed' : 'yes')
      else localStorage.removeItem(installKey)
    } catch { /* Detection also works in memory. */ }
  }
  useEffect(() => {
    let active = true
    async function check() {
      const current = ++revision.current
      if (document.readyState !== 'complete') return
      if (appMode()) {
        remember(true)
        setChecked(true)
        return
      }
      let match: boolean | undefined
      if (nav.getInstalledRelatedApps && window.isSecureContext) {
        try {
          const apps = await nav.getInstalledRelatedApps()
          const manifest = new URL('manifest.webmanifest', appBase).href
          match = apps.some(app => app.platform === 'webapp' && (app.id === appBase.href || app.url === manifest))
        } catch { /* Some browsers expose this method only in the top-level document. */ }
      }
      if (!active || current !== revision.current) return
      if (match) {
        setPrompt(null)
        remember(true, true)
      } else if (eligible.current || (match === false && installEvidence() === 'listed')) {
        // Some browsers expose this method but never list installed PWAs.
        // A fresh eligibility event or a previously successful lookup confirms removal.
        remember(false)
      }
      setChecked(true)
    }
    function capture(event: Event) {
      event.preventDefault()
      if (appMode()) return
      eligible.current = true
      setPrompt(event as InstallEvent)
      // Chromium can offer its prompt even when it also lists an installed
      // app. Check the current listing before changing the offered UI.
      void check()
    }
    function confirmed() {
      revision.current++
      remember(true)
      setPrompt(null)
      setChecked(true)
    }
    function sync(event: StorageEvent) {
      if (event.key === installKey) setInstalled(rememberedInstall() || appMode())
    }
    function resumeVisit(event: PageTransitionEvent) {
      if (!event.persisted) return
      setChecked(false)
      setVisit(previous => previous + 1)
      void check()
    }
    const listeners = new AbortController()
    const opts = { signal: listeners.signal }
    window.addEventListener('beforeinstallprompt', capture, opts)
    window.addEventListener('appinstalled', confirmed, opts)
    window.addEventListener('storage', sync, opts)
    window.addEventListener('focus', check, opts)
    window.addEventListener('load', check, opts)
    window.addEventListener('pageshow', resumeVisit, opts)
    appDisplay.addEventListener('change', check, opts)
    void check()
    return () => { active = false; listeners.abort() }
  }, [])
  const native = !apiFailed && !(preferDeferred && prompt) && window.top === window.self && typeof nav.install === 'function'
  const canInstall = window.isSecureContext && (native || Boolean(prompt))
  async function request() {
    if (!canInstall || busy || installed) return
    setBusy(true)
    setMessage('')
    try {
      if (native) {
        await nav.install!()
        revision.current++
        remember(true)
      } else if (prompt) {
        if (preferDeferred) setApiFailed(true)
        setPrompt(null)
        await prompt.prompt()
        if ((await prompt.userChoice).outcome === 'accepted') {
          revision.current++
          remember(true)
        }
        else setMessage('Installation canceled. You can keep playing here.')
      }
    } catch (error) {
      if (native) setPreferDeferred(true)
      if (error instanceof DOMException && error.name === 'AbortError') setMessage('Installation canceled.')
      else {
        setApiFailed(true)
        setMessage(native && prompt ? 'Tap Install app to try the browser prompt.' : 'Installation didn’t finish. You can also use your browser menu.')
      }
    } finally { setBusy(false) }
  }
  return { installed, checked, visit, canInstall, busy, message, request }
}

export function useGameUpdate(beforeUpdate: () => void) {
  const [available, setAvailable] = useState<ServiceWorker | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const registration = useRef<ServiceWorkerRegistration | undefined>(undefined)
  const consent = useRef(false)
  const timeout = useRef(0)
  const checkpoint = useRef(beforeUpdate)
  checkpoint.current = beforeUpdate
  function reload() {
    if (!consent.current) return
    consent.current = false
    window.clearTimeout(timeout.current)
    checkpoint.current()
    location.reload()
  }
  useEffect(() => {
    if (!import.meta.env.PROD || !window.isSecureContext || !navigator.serviceWorker) return
    const signals = new AbortController()
    const opts = { signal: signals.signal }
    let lastCheck = Date.now()
    function checkWaiting() {
      const reg = registration.current
      if (reg?.waiting && navigator.serviceWorker.controller) setAvailable(reg.waiting)
    }
    function watch() {
      const worker = registration.current?.installing
      worker?.addEventListener('statechange', checkWaiting, opts)
      checkWaiting()
    }
    function check() {
      checkWaiting()
      const reg = registration.current
      if (reg && !document.hidden && navigator.onLine && !reg.installing && Date.now() - lastCheck > 60000) {
        lastCheck = Date.now()
        void reg.update().catch(() => {})
      }
    }
    navigator.serviceWorker.addEventListener('controllerchange', reload, opts)
    void navigator.serviceWorker.register(new URL('sw.js', appBase), { updateViaCache: 'none' }).then(reg => {
      if (signals.signal.aborted) return
      registration.current = reg
      reg.addEventListener('updatefound', watch, opts)
      watch()
      if (reg.active && navigator.onLine && !reg.installing) void reg.update().catch(() => {})
    }).catch(() => { /* An online game is still available if offline caching fails. */ })
    document.addEventListener('visibilitychange', check, opts)
    window.addEventListener('focus', check, opts)
    window.addEventListener('pageshow', check, opts)
    window.addEventListener('online', check, opts)
    const interval = window.setInterval(check, 5 * 60000)
    return () => {
      signals.abort()
      window.clearInterval(interval)
      window.clearTimeout(timeout.current)
    }
  }, [])
  function apply() {
    if (!available || consent.current) return
    consent.current = true
    checkpoint.current()
    setBusy(true)
    setMessage('')
    const worker = registration.current?.waiting
    // A second window may already have activated this release.
    if (!worker) { reload(); return }
    function retry() {
      consent.current = false
      setBusy(false)
      setMessage('The update didn’t finish. You can retry or keep playing.')
    }
    try {
      worker.postMessage({ type: 'ACTIVATE_UPDATE' })
      timeout.current = window.setTimeout(retry, 15000)
    } catch { retry() }
  }
  return { available, busy, message, apply }
}
