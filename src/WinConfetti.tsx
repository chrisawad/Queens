import { useEffect, useRef } from 'react'
import confetti from 'canvas-confetti'

// GlowWords' two side cannons, overhead shower, and final paired bursts.
export default function WinConfetti() {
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
