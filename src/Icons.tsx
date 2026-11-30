import type { CSSProperties } from 'react'

export function Crown({ gold = false, outline = false }: { gold?: boolean; outline?: boolean }) {
  return <svg aria-hidden="true" viewBox="0 0 36 32" fill="none" className="crown-icon">
    <path d="m4 9 8.4 5.5L18 4l5.6 10.5L32 9l-3.2 14.5H7.2Z"
      fill={outline ? 'none' : gold ? '#FFD585' : 'currentColor'} stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />
    <path d="M8 27.2h20" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    {[ [3.5,7.5], [18,3], [32.5,7.5] ].map(([cx,cy]) => <circle key={cx} cx={cx} cy={cy} r="1.9" fill="currentColor" />)}
    {!outline && <path d="m18 14 2.7 3.2L18 20.4l-2.7-3.2Z" fill={gold ? '#6C4B90' : '#FFF8E6'} />}
  </svg>
}

const paths = {
  help: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9.3a2.6 2.6 0 1 1 4.3 2c-1.4 1-1.8 1.2-1.8 2.9m0 2.5h.01" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  back: <path d="M19 12H5m7-7-7 7 7 7" />,
  time: <><circle cx="12" cy="13.5" r="7.5" /><path d="M12 9.5v4l2.5 1.4M9.5 2.5h5M12 3v3m6.5.7 1.3-1.3" /></>,
  undo: <><path d="m8.5 5-5 5 5 5" /><path d="M4 10h9a6 6 0 0 1 6 6v2" /></>,
  hint: <><path d="M8.8 15.5c-.3-1.8-3-2.5-3-6.5a6.2 6.2 0 1 1 12.4 0c0 4-2.7 4.7-3 6.5ZM9.5 18.3h5m-4.3 2.6h3.6" /></>,
  reset: <><path d="M4.2 10a8 8 0 1 1 .7 6M4 4.4v5.8h5.8" /></>,
  grid: <><rect x="3.5" y="3.5" width="17" height="17" rx="2" /><path d="M9 4v16m6-16v16M4 9h16M4 15h16" /></>,
  lines: <><path d="M8 3v18m8-18v18M3 8h18M3 16h18" /><path d="M3 8h18" strokeWidth="4" /></>,
  regions: <><path d="M3.5 4h10v5h6.8v11H9.5v-6h-6Z" /><path d="M9.5 9h4M9.5 9v5" strokeDasharray="1 3" /></>,
  space: <><rect x="3" y="3" width="6" height="6" rx="1" /><rect x="15" y="15" width="6" height="6" rx="1" /><path d="m9.5 14.5 5-5" /></>,
  tap: <><path d="M8.6 13V5.4a1.6 1.6 0 0 1 3.2 0v5l4.8.9a3.4 3.4 0 0 1 2.6 3.7l-.6 4a2.4 2.4 0 0 1-2.4 2H11a3.4 3.4 0 0 1-2.8-1.5l-4-5.7c-1.1-1.6.8-3.3 2.2-2.2Z" /></>,
  cross: <path d="m6 6 12 12M18 6 6 18" />,
  check: <path d="m4 12 5 5L20 6" />,
}

export function Icon({ name, style }: { name: keyof typeof paths; style?: CSSProperties }) {
  return <svg aria-hidden="true" className="icon" style={style} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>
}
