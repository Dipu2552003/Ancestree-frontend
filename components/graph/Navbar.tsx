'use client'

import { useState, useEffect, useRef } from 'react'
import { useRouter } from '@/hooks/useAppRouter'
import { motion, AnimatePresence } from 'framer-motion'
import {
  IconHome2, IconPlus, IconX,
  IconArrowUp, IconArrowDown, IconHeart, IconTrash, IconLoader2,
  IconLogout, IconPencil, IconEye, IconUsers, IconHandClick,
  IconChecklist, IconBinaryTree2, IconCurrentLocation,
} from '@tabler/icons-react'
import type { WomanView } from '@/lib/layouts/familySideFilter'
import { getTheme } from '@/lib/theme'
import { Z } from '@/lib/zIndex'
import { clearToken } from '@/lib/api'
import { useIsMobile } from '@/hooks/useIsMobile'

export type RelAction = 'father' | 'mother' | 'son' | 'daughter' | 'brother' | 'sister' | 'spouse'

interface NavbarProps {
  familyName: string
  /** Breadcrumb journey trail, stacked just above the navbar pill. */
  timeline?: React.ReactNode
  selectedNodeId: string | null
  selectedNodeName: string
  /** Gender of the selected node — drives the spouse button label
   *  (male → Wife, female → Husband, unknown → Spouse). */
  selectedGender?: string | null
  canDeleteSelected: boolean
  /** Tooltip explaining why the trash button is disabled. */
  deleteDisabledReason?: string
  /** Other-parent name when the person's children stay linked through them —
   *  shown as a note in the delete confirm popup. */
  deleteChildrenNote?: string | null
  panelMode: 'none' | 'edit' | 'view'
  /** Whether the selected node's profile may be edited by the viewer. Owned
   *  (claimed-by-someone-else) nodes are read-only, so the Edit button hides. */
  canEditSelected: boolean
  onHome: () => void
  /** What that button is called. "Home" is kept for community members, whose
   *  second press leaves for the community website; elsewhere it only re-centres. */
  homeLabel?: string
  /** Clear the current node selection (from the selected-person chip's ✕). */
  onDeselect?: () => void
  onStartWizard: (action: RelAction) => void
  onDeleteSelected: () => Promise<void>
  onEdit: () => void
  onView: () => void
  isMarriedWoman: boolean
  womanView: WomanView
  onWomanViewChange: (v: WomanView) => void
  isDark: boolean
  forceAddOpen?: number
  /** Community/family admin — shows the Select (Multi / All) navbar entry. */
  isAdmin?: boolean
  /** Start a manual multi-select (anchored on the current view). */
  onMultiSelect?: () => void
  /** Select the whole bloodline of the person currently in view. */
  onSelectAll?: () => void
}

const RELATIONS: {
  action: RelAction
  label: string
  icon: React.ReactNode
  color: string
}[] = [
    { action: 'father', label: 'Father', icon: <IconArrowUp size={18} />, color: '#4F86C6' },
    { action: 'mother', label: 'Mother', icon: <IconArrowUp size={18} />, color: '#C06FAE' },
    { action: 'son', label: 'Son', icon: <IconArrowDown size={18} />, color: '#2EAA7C' },
    { action: 'daughter', label: 'Daughter', icon: <IconArrowDown size={18} />, color: '#9C6FD6' },
    { action: 'brother', label: 'Brother', icon: <IconUsers size={18} />, color: '#0E9F78' },
    { action: 'sister', label: 'Sister', icon: <IconUsers size={18} />, color: '#A855F7' },
    { action: 'spouse', label: 'Spouse', icon: <IconHeart size={18} />, color: 'var(--c-primary)' },
  ]

type DeleteState = 'idle' | 'confirm' | 'deleting'

export default function Navbar({
  familyName, timeline, selectedNodeId, selectedNodeName, selectedGender,
  canDeleteSelected, deleteDisabledReason, deleteChildrenNote, panelMode,
  canEditSelected,
  onHome, homeLabel = 'Home', onDeselect, onStartWizard, onDeleteSelected,
  onEdit,
  isMarriedWoman, womanView, onWomanViewChange, isDark,
  forceAddOpen,
  isAdmin, onMultiSelect, onSelectAll,
}: NavbarProps) {
  const router = useRouter()
  const isMobile = useIsMobile()
  const [addOpen, setAddOpen] = useState(false)
  const [selectOpen, setSelectOpen] = useState(false)
  const [deleteState, setDeleteState] = useState<DeleteState>('idle')
  const [deleteError, setDeleteError] = useState('')
  const menuRef = useRef<HTMLDivElement>(null)

  const closeAdd = () => setAddOpen(false)

  const handleLogout = () => {
    clearToken()
    localStorage.removeItem('user')
    // Drop the community association so a normal sign-in isn't bounced back
    // to /community/{slug}. Only a fresh community login should re-set this.
    localStorage.removeItem('community_slug')
    router.replace('/login')
  }

  const handleRelationSelect = (action: RelAction) => {
    closeAdd()
    onStartWizard(action)
  }

  // Spouse's gender is the opposite of the anchor's — label the button
  // accordingly. Unknown/other anchor → fall back to the neutral "Spouse".
  const spouseLabel = selectedGender === 'male' ? 'Wife'
    : selectedGender === 'female' ? 'Husband'
      : 'Spouse'

  useEffect(() => {
    if (!addOpen && !selectOpen && deleteState === 'idle') return
    const handler = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) {
        closeAdd()
        setSelectOpen(false)
        setDeleteState('idle')
        setDeleteError('')
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [addOpen, selectOpen, deleteState])

  useEffect(() => {
    if (!selectedNodeId) {
      closeAdd()
      setDeleteState('idle')
      setDeleteError('')
    }
  }, [selectedNodeId])

  useEffect(() => {
    if (forceAddOpen && addEnabled) setAddOpen(true)
  }, [forceAddOpen]) // eslint-disable-line react-hooks/exhaustive-deps

  // Briefly nudge the user to pick a person when they tap an action that needs
  // a selection but none is set.
  const [selectHint, setSelectHint] = useState(false)
  const hintTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const nudgeSelect = () => {
    setSelectHint(true)
    if (hintTimer.current) clearTimeout(hintTimer.current)
    hintTimer.current = setTimeout(() => setSelectHint(false), 2400)
  }
  // Dismiss the hint as soon as a person is selected; clean up on unmount.
  useEffect(() => { if (selectedNodeId) setSelectHint(false) }, [selectedNodeId])
  useEffect(() => () => { if (hintTimer.current) clearTimeout(hintTimer.current) }, [])

  const t = getTheme(isDark)

  const addEnabled = !!selectedNodeId

  const delEnabled = canDeleteSelected
  const delColor = delEnabled ? '#EF4444' : (isDark ? '#4A3F35' : '#C4A882')
  const delBg = deleteState !== 'idle'
    ? (isDark ? 'rgba(239,68,68,0.18)' : 'rgba(239,68,68,0.10)')
    : delEnabled
      ? (isDark ? 'rgba(239,68,68,0.10)' : 'rgba(239,68,68,0.06)')
      : (isDark ? '#2A2520' : '#F5F0EA')

  const editActive = panelMode === 'edit'
  const actionEnabled = !!selectedNodeId
  // Edit affordance: enabled only when the selected node is editable. Hidden
  // entirely once an un-editable (owned) node is selected, so other family
  // members never see an Edit control for someone else's account. With nothing
  // selected it stays visible-but-disabled ("Select a person first").
  const editEnabled = canEditSelected
  const editVisible = !selectedNodeId || canEditSelected

  // Enabled (a node is selected) buttons get a saffron tint + colour so the
  // navbar visibly "wakes up" on selection — not just a near-identical grey.
  const actionBg = (active: boolean) => active
    ? (isDark ? 'rgb(var(--c-primary-rgb) / 0.22)' : 'rgb(var(--c-primary-rgb) / 0.12)')
    : actionEnabled
      ? (isDark ? 'rgb(var(--c-primary-rgb) / 0.12)' : 'rgb(var(--c-primary-rgb) / 0.07)')
      : (isDark ? '#2A2520' : '#F5F0EA')

  const actionColor = (active: boolean) => active
    ? 'var(--c-primary)'
    : actionEnabled
      ? 'var(--c-primary)'
      : (isDark ? '#4A3F35' : '#C4A882')

  return (
    <div
      ref={menuRef}
      style={{
        position: 'fixed',
        bottom: isMobile ? 'max(16px, calc(env(safe-area-inset-bottom) + 8px))' : '24px',
        left: '50%',
        transform: 'translateX(-50%)', zIndex: Z.navbar,
        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px',
        maxWidth: 'calc(100vw - 24px)',
      }}
    >
      {/* ── Journey trail — sits above everything, just above the pill ── */}
      {timeline}

      {/* ── Add relation menu ── */}
      <AnimatePresence>
        {addOpen && (
          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 400, damping: 30 }}
            style={{
              background: t.panelBg,
              border: `1px solid ${t.borderNeutral}`,
              borderRadius: '16px',
              padding: '16px',
              boxShadow: t.shadow,
              width: '260px',
              maxWidth: 'calc(100vw - 32px)',
            }}
          >
            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
              <div>
                <p style={{ margin: 0, fontSize: '11px', color: t.textMuted, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
                  Add relation
                </p>
                <p style={{ margin: 0, fontSize: '13px', fontWeight: 600, color: t.text, maxWidth: '180px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {selectedNodeName || 'Selected person'}
                </p>
              </div>
              <button onClick={closeAdd} style={{ background: 'none', border: 'none', cursor: 'pointer', color: t.textMuted, padding: '2px', display: 'flex' }}>
                <IconX size={15} />
              </button>
            </div>

            {/* Relation type grid */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
              {RELATIONS.map(r => (
                <button
                  key={r.action}
                  onClick={() => handleRelationSelect(r.action)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '8px',
                    padding: '9px 12px', borderRadius: '10px',
                    border: 'none', cursor: 'pointer', fontFamily: 'inherit',
                    background: 'transparent', color: t.text,
                    fontSize: '12.5px', fontWeight: 500,
                    transition: 'background 0.12s',
                    gridColumn: r.action === 'spouse' ? '1 / -1' : 'auto',
                    justifyContent: r.action === 'spouse' ? 'center' : 'flex-start',
                  }}
                  onMouseEnter={e => (e.currentTarget.style.background = t.itemHoverBg)}
                  onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                >
                  <span style={{ color: r.color, display: 'flex' }}>{r.icon}</span>
                  {r.action === 'spouse' ? spouseLabel : r.label}
                </button>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Delete / Remove-from-tree confirm popup ── */}
      <AnimatePresence>
        {deleteState !== 'idle' && (
          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 400, damping: 30 }}
            style={{
              background: t.panelBg,
              border: `1px solid rgba(239,68,68,0.30)`,
              borderRadius: '16px',
              padding: '16px',
              boxShadow: t.shadow,
              width: '260px',
              maxWidth: 'calc(100vw - 32px)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
              <p style={{ margin: 0, fontSize: '11px', color: '#EF4444', letterSpacing: '0.06em', textTransform: 'uppercase', fontWeight: 600 }}>
                Remove person
              </p>
              <button
                onClick={() => { setDeleteState('idle'); setDeleteError('') }}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: t.textMuted, padding: '2px', display: 'flex' }}
              >
                <IconX size={15} />
              </button>
            </div>

            <p style={{ margin: '0 0 12px', fontSize: '13px', color: t.text, lineHeight: 1.45 }}>
              Remove <strong>{selectedNodeName}</strong> and all their connections from the tree? This cannot be undone.
            </p>

            {deleteChildrenNote && (
              <p style={{
                margin: '0 0 12px', padding: '8px 10px', borderRadius: '8px',
                background: isDark ? 'rgb(var(--c-secondary-rgb) / 0.12)' : '#FFFBEB',
                border: `1px solid ${isDark ? 'rgb(var(--c-secondary-rgb) / 0.25)' : '#FDE68A'}`,
                fontSize: '12px', color: isDark ? '#FCD34D' : '#B45309', lineHeight: 1.45,
              }}>
                Their children will stay in the tree, linked to <strong>{deleteChildrenNote}</strong>.
              </p>
            )}

            {deleteError && (
              <p style={{ margin: '0 0 10px', fontSize: '11.5px', color: '#EF4444' }}>{deleteError}</p>
            )}

            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                onClick={() => { setDeleteState('idle'); setDeleteError('') }}
                disabled={deleteState === 'deleting'}
                style={{
                  flex: 1, height: '36px', borderRadius: '10px',
                  border: `1px solid ${t.borderNeutral}`,
                  background: 'transparent', cursor: 'pointer',
                  fontSize: '13px', fontFamily: 'inherit', color: t.textMuted,
                }}
              >
                Cancel
              </button>
              <button
                onClick={async () => {
                  setDeleteState('deleting')
                  setDeleteError('')
                  try {
                    await onDeleteSelected()
                    setDeleteState('idle')
                  } catch (err: unknown) {
                    setDeleteState('confirm')
                    setDeleteError(err instanceof Error ? err.message : 'Action failed')
                  }
                }}
                disabled={deleteState === 'deleting'}
                style={{
                  flex: 1, height: '36px', borderRadius: '10px',
                  border: 'none',
                  cursor: deleteState === 'deleting' ? 'default' : 'pointer',
                  background: '#EF4444', color: '#fff',
                  fontSize: '13px', fontWeight: 600, fontFamily: 'inherit',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                  opacity: deleteState === 'deleting' ? 0.75 : 1,
                  transition: 'opacity 0.15s',
                }}
              >
                {deleteState === 'deleting'
                  ? <><motion.div animate={{ rotate: 360 }} transition={{ duration: 0.7, repeat: Infinity, ease: 'linear' }}><IconLoader2 size={14} /></motion.div>Deleting…</>
                  : <><IconTrash size={14} />Delete</>
                }
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Mayka / Sasural toggle (married women only) ── */}
      {isMarriedWoman && (
        <motion.div
          initial={{ opacity: 0, y: 6, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 6, scale: 0.97 }}
          transition={{ type: 'spring', stiffness: 400, damping: 30 }}
          style={{
            background: t.cardBg,
            border: `1px solid ${t.borderNeutral}`,
            borderRadius: '14px',
            boxShadow: t.shadow,
            display: 'flex',
            padding: '4px',
            gap: '2px',
          }}
        >
          {(['sasural', 'mayka'] as WomanView[]).map(v => {
            const active = womanView === v
            return (
              <button
                key={v}
                onClick={() => onWomanViewChange(v)}
                title={v === 'sasural' ? 'Sasural — husband\'s family side' : 'Mayka — birth / parents\' side'}
                style={{
                  padding: '5px 16px',
                  borderRadius: '10px',
                  border: 'none',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  letterSpacing: '0.03em',
                  background: active
                    ? (isDark ? 'rgb(var(--c-primary-rgb) / 0.18)' : 'rgb(var(--c-primary-rgb) / 0.10)')
                    : 'transparent',
                  color: active ? 'var(--c-primary)' : t.textMuted,
                  transition: 'background 0.15s, color 0.15s',
                  display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1px',
                }}
                onMouseEnter={e => { if (!active) e.currentTarget.style.background = t.itemHoverBg }}
                onMouseLeave={e => { if (!active) e.currentTarget.style.background = 'transparent' }}
              >
                <span style={{ fontSize: '12px', fontWeight: active ? 700 : 500 }}>
                  {v === 'sasural' ? 'Sasural' : 'Mayka'}
                </span>
                <span style={{ fontSize: '8.5px', letterSpacing: '0.04em', opacity: 0.65, fontWeight: 500 }}>
                  {v === 'sasural' ? "husband's side" : 'birth side'}
                </span>
              </button>
            )
          })}
        </motion.div>
      )}

      {/* ── "Select a person" hint — shown when an action needs a selection ── */}
      <AnimatePresence>
        {selectHint && !selectedNodeId && (
          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 400, damping: 30 }}
            style={{
              background: 'var(--c-primary)', color: '#fff',
              borderRadius: '12px', padding: '8px 14px',
              boxShadow: t.shadow, maxWidth: 'calc(100vw - 32px)',
              fontSize: '12.5px', fontWeight: 600, letterSpacing: '0.01em',
              display: 'flex', alignItems: 'center', gap: '7px', whiteSpace: 'nowrap',
            }}
          >
            <IconHandClick size={15} stroke={2} />
            {isMobile ? 'Tap a person to add, edit or view' : 'Click a person to add, edit or view'}
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Select (admin) popup — Multi / All ── */}
      <AnimatePresence>
        {selectOpen && (
          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 400, damping: 30 }}
            style={{
              background: t.panelBg, border: `1px solid ${t.borderNeutral}`,
              borderRadius: '16px', padding: '10px', boxShadow: t.shadow,
              width: '260px', maxWidth: 'calc(100vw - 32px)',
              display: 'flex', flexDirection: 'column', gap: '4px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '2px 6px 6px' }}>
              <p style={{ margin: 0, fontSize: '11px', color: t.textMuted, letterSpacing: '0.06em', textTransform: 'uppercase' }}>Select people</p>
              <button onClick={() => setSelectOpen(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: t.textMuted, padding: 2, display: 'flex' }}>
                <IconX size={15} />
              </button>
            </div>
            {onMultiSelect && (
              <SelectRow isDark={isDark} icon={<IconChecklist size={18} />} title="Multi" sub="Pick people one by one"
                onClick={() => { setSelectOpen(false); onMultiSelect() }} />
            )}
            {onSelectAll && (
              <SelectRow isDark={isDark} icon={<IconBinaryTree2 size={18} />} title="All" sub="This person's whole bloodline"
                onClick={() => { setSelectOpen(false); onSelectAll() }} />
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Selected-person chip — makes it unmistakable WHICH node the navbar
          actions now apply to (shown whenever a node is selected). ── */}
      {selectedNodeId && (
        <motion.div
          initial={{ opacity: 0, y: 6, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ type: 'spring', stiffness: 420, damping: 30 }}
          style={{
            display: 'flex', alignItems: 'center', gap: 8,
            padding: '5px 6px 5px 12px', borderRadius: 999,
            background: isDark ? 'rgb(var(--c-primary-rgb) / 0.14)' : 'rgb(var(--c-primary-rgb) / 0.09)',
            border: `1px solid ${isDark ? 'rgb(var(--c-primary-rgb) / 0.32)' : 'rgb(var(--c-primary-rgb) / 0.22)'}`,
            boxShadow: t.shadow, maxWidth: 'calc(100vw - 24px)',
          }}
        >
          <span style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--c-primary)', flexShrink: 0 }} />
          <span style={{
            fontSize: 12.5, fontWeight: 700, color: 'var(--c-primary)',
            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
          }}>
            {selectedNodeName || 'Selected'}
          </span>
          {onDeselect && (
            <button
              onClick={onDeselect}
              aria-label="Deselect"
              style={{ display: 'flex', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--c-primary)', opacity: 0.7, padding: '2px' }}
            >
              <IconX size={14} />
            </button>
          )}
        </motion.div>
      )}

      {/* ── Navbar pill ── */}
      <div style={{
        background: t.cardBg,
        border: `1px solid ${t.borderNeutral}`,
        borderRadius: '20px',
        boxShadow: t.shadow,
        display: 'flex', alignItems: 'center',
        padding: isMobile ? '5px 6px' : '6px 8px',
        gap: isMobile ? '0px' : '2px',
        // Fit any phone: compact items keep it within the viewport, and a rare
        // ultra-narrow screen can scroll the row rather than clip a button.
        maxWidth: '100%',
        overflowX: isMobile ? 'auto' : 'visible',
        scrollbarWidth: 'none',
      }}>

        {/* Home — the anchor action, always visible and accented so it's the
            obvious way back to your own node from anywhere in the tree. */}
        <NavItem isDark={isDark} onClick={onHome} label={homeLabel} dataTour="nav-home" compact={isMobile}>
          {homeLabel === 'Home'
            ? <IconHome2 size={19} color="var(--c-primary)" strokeWidth={2.2} />
            : <IconCurrentLocation size={19} color="var(--c-primary)" strokeWidth={2.2} />}
        </NavItem>

        <Divider isDark={isDark} compact={isMobile} />

        {/* + Add */}
        <div style={{ padding: '0 2px' }}>
          <motion.button
            data-tour="nav-add"
            onClick={() => { if (!addEnabled) { nudgeSelect(); return } if (addOpen) closeAdd(); else setAddOpen(true) }}
            whileHover={addEnabled ? { scale: 1.04 } : {}}
            whileTap={addEnabled ? { scale: 0.96 } : {}}
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              gap: isMobile ? 0 : '5px',
              padding: isMobile ? '8px 10px' : '8px 14px', borderRadius: '14px',
              background: actionBg(addOpen), border: 'none',
              color: actionColor(addOpen), fontFamily: 'inherit',
              fontSize: '13px', fontWeight: addOpen ? 700 : 500,
              cursor: addEnabled ? 'pointer' : 'default',
              transition: 'background 0.2s, color 0.2s',
              letterSpacing: '0.01em',
              minWidth: isMobile ? '40px' : undefined,
            }}
            title={addEnabled ? `Add relation to ${selectedNodeName}` : 'Select a person first'}
          >
            <IconPlus size={15} strokeWidth={2.5} />
            {!isMobile && 'Add'}
          </motion.button>
        </div>

        {/* Edit */}
        {editVisible && (
          <div style={{ padding: '0 2px' }}>
            <motion.button
              data-tour="nav-edit"
              onClick={() => editEnabled ? onEdit() : nudgeSelect()}
              whileHover={editEnabled ? { scale: 1.04 } : {}}
              whileTap={editEnabled ? { scale: 0.96 } : {}}
              style={{
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                gap: isMobile ? 0 : '5px',
                padding: isMobile ? '8px 10px' : '8px 14px', borderRadius: '14px',
                background: actionBg(editActive), border: 'none',
                color: actionColor(editActive), fontFamily: 'inherit',
                fontSize: '13px', fontWeight: editActive ? 700 : 500,
                cursor: editEnabled ? 'pointer' : 'default',
                transition: 'background 0.2s, color 0.2s',
                letterSpacing: '0.01em',
                minWidth: isMobile ? '40px' : undefined,
              }}
              title={editEnabled ? `Edit ${selectedNodeName}` : 'Select a person first'}
            >
              <IconPencil size={15} strokeWidth={2} />
              {!isMobile && 'Edit'}
            </motion.button>
          </div>
        )}

        <Divider isDark={isDark} compact={isMobile} />

        {/* Select — Multi (anyone who can make a home) / All bloodline (admin). The
            caller decides which rows to enable by passing the handlers. */}
        {(onMultiSelect || onSelectAll) && (
          <NavItem isDark={isDark} onClick={() => setSelectOpen(v => !v)} label="Select" compact={isMobile}>
            <IconChecklist size={19} color={selectOpen ? 'var(--c-primary)' : t.textMuted} />
          </NavItem>
        )}

        {/* 🗑 Delete */}
        <div style={{ padding: '0 2px' }}>
          <motion.button
            onClick={() => {
              if (!delEnabled) { if (!selectedNodeId) nudgeSelect(); return }
              if (deleteState !== 'idle') { setDeleteState('idle'); setDeleteError('') }
              else setDeleteState('confirm')
            }}
            whileHover={delEnabled ? { scale: 1.04 } : {}}
            whileTap={delEnabled ? { scale: 0.96 } : {}}
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              width: '36px', height: '36px', borderRadius: '12px',
              background: delBg, border: 'none',
              color: delColor, fontFamily: 'inherit',
              cursor: delEnabled ? 'pointer' : 'default',
              transition: 'background 0.2s, color 0.2s',
            }}
            title={!selectedNodeId
              ? 'Select a person first'
              : !delEnabled
                ? (deleteDisabledReason ?? 'This person cannot be removed')
                : `Remove ${selectedNodeName}`}
          >
            <IconTrash size={16} strokeWidth={1.8} />
          </motion.button>
        </div>

        <Divider isDark={isDark} compact={isMobile} />

        {/* Logout */}
        <NavItem isDark={isDark} onClick={handleLogout} label="Logout" compact={isMobile}>
          <IconLogout size={19} color={isDark ? '#9A6A5A' : '#C4A882'} />
        </NavItem>
      </div>
    </div>
  )
}

// A row in the Select popup (Multi / All).
function SelectRow({ icon, title, sub, onClick, isDark }: {
  icon: React.ReactNode; title: string; sub: string; onClick: () => void; isDark: boolean
}) {
  const t = getTheme(isDark)
  const [hovered, setHovered] = useState(false)
  return (
    <button
      onClick={onClick}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        display: 'flex', alignItems: 'center', gap: 11, width: '100%', textAlign: 'left',
        padding: '9px 10px', borderRadius: 11, border: 'none', cursor: 'pointer', fontFamily: 'inherit',
        background: hovered ? t.itemHoverBg : 'transparent', transition: 'background 0.12s',
      }}
    >
      <span style={{ display: 'flex', color: 'var(--c-primary)' }}>{icon}</span>
      <span style={{ minWidth: 0 }}>
        <span style={{ display: 'block', fontSize: 13.5, fontWeight: 700, color: t.text }}>{title}</span>
        <span style={{ display: 'block', fontSize: 11.5, color: t.textMuted }}>{sub}</span>
      </span>
    </button>
  )
}

function NavItem({ children, onClick, label, isDark, dataTour, compact }: {
  children: React.ReactNode
  onClick: () => void
  label?: string
  isDark: boolean
  dataTour?: string
  compact?: boolean
}) {
  const [hovered, setHovered] = useState(false)
  const hoverBg = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)'

  return (
    <button
      data-tour={dataTour}
      onClick={onClick}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        display: 'flex', flexDirection: 'column', alignItems: 'center',
        gap: '2px', padding: compact ? '7px 6px' : '8px 10px', borderRadius: '14px',
        background: hovered ? hoverBg : 'transparent',
        border: 'none', cursor: 'pointer', fontFamily: 'inherit',
        transition: 'background 0.12s', minWidth: compact ? '38px' : '44px', flexShrink: 0,
      }}
    >
      {children}
      {label && (
        <span style={{
          fontSize: '9.5px', color: isDark ? '#5A4A38' : '#B8956A',
          letterSpacing: '0.04em', fontWeight: 500, whiteSpace: 'nowrap',
        }}>
          {label}
        </span>
      )}
    </button>
  )
}

function Divider({ isDark, compact }: { isDark: boolean; compact?: boolean }) {
  return (
    <div style={{
      width: '1px', height: '24px', flexShrink: 0,
      background: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)',
      margin: compact ? '0 2px' : '0 4px',
    }} />
  )
}
