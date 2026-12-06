'use client'

// "My trees" popover, opened from the family badge (non-community users).
// Lists your own tree plus every public tree you own or contribute to, and
// offers "New public tree".

import { useEffect, useRef, useState } from 'react'
import { IconPlus, IconCheck, IconWorld, IconHome } from '@tabler/icons-react'
import { api, type MyTree } from '@/lib/api'
import { getTheme } from '@/lib/theme'

interface Props {
  isDark: boolean
  top: number
  currentFamilyId: string | null
  onOpenTree: (tree: MyTree) => void
  onNewTree: () => void
  onClose: () => void
}

const ROLE_LABEL = { owner: 'Owner', maintainer: 'Maintainer', contributor: 'Contributor' } as const

export default function TreeSwitcher({ isDark, top, currentFamilyId, onOpenTree, onNewTree, onClose }: Props) {
  const t = getTheme(isDark)
  const ref = useRef<HTMLDivElement>(null)
  const [trees, setTrees] = useState<MyTree[] | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    api.projects.mine().then(r => setTrees(r.trees)).catch(() => setError(true))
  }, [])

  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) onClose() }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    // Defer so the click that opened the popover doesn't immediately close it.
    const id = setTimeout(() => document.addEventListener('mousedown', onDown), 0)
    window.addEventListener('keydown', onKey)
    return () => { clearTimeout(id); document.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey) }
  }, [onClose])

  const personal = trees?.filter(tr => tr.kind === 'personal') ?? []
  const projects = trees?.filter(tr => tr.kind === 'project') ?? []

  const item = (tr: MyTree) => {
    const current = tr.id === currentFamilyId
    return (
      <button
        key={tr.id}
        onClick={() => onOpenTree(tr)}
        style={{
          width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '9px 10px', borderRadius: 10,
          border: 'none', cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit', color: t.text,
          background: current ? t.itemHoverBg : 'transparent',
        }}
        onMouseEnter={e => { if (!current) e.currentTarget.style.background = t.itemHoverBg }}
        onMouseLeave={e => { if (!current) e.currentTarget.style.background = 'transparent' }}
      >
        {tr.kind === 'project'
          ? <IconWorld size={16} color="var(--c-primary)" style={{ flexShrink: 0 }} />
          : <IconHome size={16} color="var(--c-primary)" style={{ flexShrink: 0 }} />}
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tr.name}</span>
          <span style={{ display: 'block', fontSize: 12, color: t.textMuted }}>
            {tr.kind === 'project' ? `${tr.role ? ROLE_LABEL[tr.role] : ''} · ` : 'Your tree · '}{tr.people} {tr.people === 1 ? 'person' : 'people'}
          </span>
        </span>
        {current && <IconCheck size={15} color="var(--c-primary)" />}
      </button>
    )
  }

  const heading: React.CSSProperties = { margin: '6px 10px 4px', fontSize: 11, fontWeight: 700, letterSpacing: '0.07em', textTransform: 'uppercase', color: t.textMuted }

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="My trees"
      style={{
        position: 'absolute', top, left: 16, zIndex: 60, width: 300, maxWidth: 'calc(100vw - 32px)',
        maxHeight: 'min(70vh, 520px)', overflowY: 'auto',
        background: t.cardBg, border: `1px solid ${t.borderNeutral}`, borderRadius: 14, padding: 8,
        boxShadow: isDark ? '0 16px 40px rgba(0,0,0,0.55)' : '0 16px 40px rgba(0,0,0,0.14)',
      }}
    >
      {!trees && !error && <p style={{ margin: 10, fontSize: 13, color: t.textMuted }}>Loading your trees…</p>}
      {error && <p style={{ margin: 10, fontSize: 13, color: t.textMuted }}>Couldn’t load your trees. Try again.</p>}
      {personal.length > 0 && <><p style={heading}>Your tree</p>{personal.map(item)}</>}
      {projects.length > 0 && <><p style={heading}>Public trees</p>{projects.map(item)}</>}
      {trees && (
        <button
          onClick={onNewTree}
          style={{
            width: '100%', display: 'flex', alignItems: 'center', gap: 8, marginTop: 6, padding: '10px', borderRadius: 10,
            cursor: 'pointer', fontFamily: 'inherit', fontSize: 14, fontWeight: 600, color: 'var(--c-primary)',
            background: 'transparent', border: `1px dashed ${t.borderNeutral}`,
          }}
        >
          <IconPlus size={16} /> New public tree
        </button>
      )}
    </div>
  )
}
