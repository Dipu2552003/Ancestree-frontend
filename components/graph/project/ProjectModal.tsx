'use client'

// Shared shell for the public-tree dialogs (new tree, manage tree): a dimmed
// backdrop, a centred card, Esc / backdrop click to close.

import { useEffect, type ReactNode } from 'react'
import { IconX } from '@tabler/icons-react'
import { getTheme } from '@/lib/theme'

interface Props {
  title: string
  subtitle?: string
  isDark: boolean
  onClose: () => void
  children: ReactNode
  width?: number
}

export default function ProjectModal({ title, subtitle, isDark, onClose, children, width = 440 }: Props) {
  const t = getTheme(isDark)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      role="presentation"
      onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}
      style={{
        position: 'fixed', inset: 0, zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: 16, background: isDark ? 'rgba(0,0,0,0.6)' : 'rgba(30,24,18,0.35)', backdropFilter: 'blur(3px)',
      }}
    >
      <div
        role="dialog" aria-modal="true" aria-label={title}
        style={{
          width: '100%', maxWidth: width, maxHeight: 'calc(100dvh - 32px)', overflowY: 'auto',
          background: t.cardBg, color: t.text, borderRadius: 16, border: `1px solid ${t.borderNeutral}`,
          boxShadow: '0 24px 60px rgba(0,0,0,0.25)', padding: '20px 22px 22px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 16 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, letterSpacing: '-0.01em' }}>{title}</h2>
            {subtitle && <p style={{ margin: '4px 0 0', fontSize: 13.5, color: t.textMuted, lineHeight: 1.5 }}>{subtitle}</p>}
          </div>
          <button
            onClick={onClose} aria-label="Close"
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: t.textMuted, padding: 4, display: 'flex' }}
          >
            <IconX size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

// Small shared styles for the dialogs' form controls.
export function fieldStyle(isDark: boolean): React.CSSProperties {
  const t = getTheme(isDark)
  return {
    width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 10, fontSize: 14,
    fontFamily: 'inherit', color: t.text, background: t.inputBg, border: `1px solid ${t.borderNeutral}`, outline: 'none',
  }
}

export function primaryButtonStyle(disabled = false): React.CSSProperties {
  return {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
    padding: '10px 18px', borderRadius: 10, border: 'none', cursor: disabled ? 'default' : 'pointer',
    fontSize: 14, fontWeight: 700, fontFamily: 'inherit', color: '#fff',
    background: 'var(--c-primary)', opacity: disabled ? 0.6 : 1,
  }
}

export function ghostButtonStyle(isDark: boolean): React.CSSProperties {
  const t = getTheme(isDark)
  return {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
    padding: '8px 14px', borderRadius: 10, cursor: 'pointer', fontSize: 13, fontWeight: 600, fontFamily: 'inherit',
    color: t.text, background: 'transparent', border: `1px solid ${t.borderNeutral}`,
  }
}
