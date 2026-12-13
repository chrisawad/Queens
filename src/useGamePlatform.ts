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
const appDisplay = matchMedia('(display-mode: standalone), (display-mode: minimal-ui), (display-mode: window-controls-overlay)')
const appBase = new URL(import.meta.env.BASE_URL, document.baseURI)
const manifestUrl = new URL('manifest.webmanifest', appBase).href
const installCheckGraceMs = 750
const canceledMessage = 'Installation canceled. You can keep playing here.'
export const appleMobile = /iPhone|iPad|iPod/i.test(nav.userAgent)
  || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1)
const referrer = document.referrer ? new URL(document.referrer) : null
const dashboardReferrer = referrer?.hostname === 'games.chrisawad.com'
  || (referrer?.hostname === 'chrisawad.github.io' && /^\/Games-Dashboard(?:\/|$)/i.test(referrer.pathname))
const androidAppReferrer = /Android/i.test(nav.userAgent) && referrer?.protocol === 'android-app:'
  && !referrer.hostname.startsWith('org.chromium.webapk.')

function dashboardLaunch(hash: string) {
  return new URLSearchParams(hash.slice(1)).getAll('from').includes('games-dashboard')
}

function embeddedLaunch() {
  if (window.top !== window.self || dashboardLaunch(location.hash) || dashboardReferrer || androidAppReferrer) return true
  const ua = nav.userAgent
  if (/\bwv\b|FBAN|FBAV|FB_IAB|Instagram|MicroMessenger|\bLine\/|LinkedInApp|GSA\/|Snapchat|TikTok|BytedanceWebview|Pinterest|Twitter for/i.test(ua)) return true
  if (/Android/i.test(ua) && /Version\/4\.0.*Chrome\//i.test(ua)) return true
  // An iOS Home Screen app may also omit the Safari product token.
  return appleMobile && /AppleWebKit/i.test(ua) && !/Safari\//i.test(ua) && nav.standalone !== true
}

function inQueensWindow() {
  return !embeddedLaunch() && (appDisplay.matches || nav.standalone === true)
}

export function useInstallation() {
  const [installed, setInstalled] = useState(inQueensWindow)
  const [checked, setChecked] = useState(false)
  const [visit, setVisit] = useState(0)
  const [prompt, setPrompt] = useState<InstallEvent | null>(null)
  const [busy, setBusy] = useState(false)
  const [apiFailed, setApiFailed] = useState(false)
  const [preferDeferred, setPreferDeferred] = useState(false)
  const [message, setMessage] = useState('')
  const revision = useRef(0)
  const installedThisVisit = useRef(false)
  function confirmInstall() {
    revision.current++
    installedThisVisit.current = true
    setInstalled(true)
    setPrompt(null)
    setChecked(true)
  }
  useEffect(() => {
    let active = true
    // Give a responsive browser time to confirm installation. A stalled lookup
    // or load event must still let the player see manual instructions.
    const allowHelp = () => setChecked(true)
    let helpTimer = window.setTimeout(allowHelp, installCheckGraceMs)
    async function check() {
      const current = ++revision.current
      if (inQueensWindow() || installedThisVisit.current) {
        setInstalled(true)
        setChecked(true)
        return
      }
      if (document.readyState !== 'complete') return
      let match: boolean | undefined
      try {
        if (window.isSecureContext && nav.getInstalledRelatedApps) {
          const apps = await nav.getInstalledRelatedApps()
          match = apps.some(app => app.platform === 'webapp' && (app.id ? app.id === appBase.href : app.url === manifestUrl))
        }
      } catch { /* Embedded browsers may deny the current-install lookup. */ }
      if (!active || current !== revision.current) return
      if (match !== undefined) setInstalled(match)
      if (match) setPrompt(null)
      setChecked(true)
    }
    function capture(event: Event) {
      event.preventDefault()
      if (inQueensWindow()) return
      installedThisVisit.current = false
      setMessage('')
      setPrompt(event as InstallEvent)
      // Chromium can offer its prompt even when it also lists an installed
      // app. Check the current listing before changing the offered UI.
      void check()
    }
    function newVisit() {
      installedThisVisit.current = false
      setInstalled(inQueensWindow())
      setMessage('')
      setChecked(false)
      setVisit(previous => previous + 1)
      window.clearTimeout(helpTimer)
      helpTimer = window.setTimeout(allowHelp, installCheckGraceMs)
      void check()
    }
    function resumeVisit(event: PageTransitionEvent) {
      if (event.persisted) newVisit()
    }
    function changedHash(event: HashChangeEvent) {
      if (dashboardLaunch(location.hash) && !dashboardLaunch(new URL(event.oldURL).hash)) newVisit()
    }
    const listeners = new AbortController()
    const opts = { signal: listeners.signal }
    window.addEventListener('beforeinstallprompt', capture, opts)
    window.addEventListener('appinstalled', confirmInstall, opts)
    window.addEventListener('hashchange', changedHash, opts)
    window.addEventListener('focus', check, opts)
    window.addEventListener('load', check, opts)
    window.addEventListener('pageshow', resumeVisit, opts)
    appDisplay.addEventListener('change', check, opts)
    void check()
    return () => { active = false; window.clearTimeout(helpTimer); listeners.abort() }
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
        confirmInstall()
      } else if (prompt) {
        if (preferDeferred) setApiFailed(true)
        setPrompt(null)
        await prompt.prompt()
        if ((await prompt.userChoice).outcome === 'accepted') {
          confirmInstall()
        }
        else setMessage(canceledMessage)
      }
    } catch (error) {
      if (native) setPreferDeferred(true)
      if (error instanceof DOMException && error.name === 'AbortError') setMessage(canceledMessage)
      else {
        setApiFailed(true)
        setMessage('The installer could not open. Try again or use your browser’s install menu.')
      }
    } finally { setBusy(false) }
  }
  return { installed, checked, visit, embedded: embeddedLaunch(), canInstall, busy, message, request, clearMessage: () => setMessage('') }
}

export function useGameUpdate(beforeUpdate: () => void) {
  const [available, setAvailable] = useState<ServiceWorker | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const registration = useRef<ServiceWorkerRegistration | undefined>(undefined)
  const consent = useRef(false)
  const timeout = useRef(0)
  const checkpoint = useRef(beforeUpdate)
  useEffect(() => { checkpoint.current = beforeUpdate }, [beforeUpdate])
  function reload() {
    if (!consent.current) return
    consent.current = false
    window.clearTimeout(timeout.current)
    checkpoint.current()
    location.reload()
  }
  useEffect(() => {
    if (!import.meta.env.PROD || !window.isSecureContext) return
    let serviceWorker: ServiceWorkerContainer
    try { serviceWorker = navigator.serviceWorker } catch { return /* Blocked by the embedding browser. */ }
    if (!serviceWorker) return
    const signals = new AbortController()
    const opts = { signal: signals.signal }
    let lastCheck = Date.now()
    function checkWaiting() {
      const reg = registration.current
      if (reg?.waiting && serviceWorker.controller) setAvailable(reg.waiting)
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
    serviceWorker.addEventListener('controllerchange', reload, opts)
    async function register() {
      const reg = await serviceWorker.register(new URL('sw.js', appBase), { updateViaCache: 'none' })
      if (signals.signal.aborted) return
      registration.current = reg
      reg.addEventListener('updatefound', watch, opts)
      watch()
      if (reg.active && navigator.onLine && !reg.installing) void reg.update().catch(() => {})
    }
    void register().catch(() => { /* An online game is still available if offline caching fails. */ })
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
