'use client'

// NodePanel — slide-in editor for a single person node.
//
// Owns:
//   • draft state (mirror of PersonData with all-string field values)
//   • save lifecycle (idle → saving → saved → idle)
//   • collapsible section open/closed state
//   • derived `connections` list from rawEdges/rawNodes
//
// Section bodies, the sticky header, and the shared form closures live in
// ./nodeEditor/. The orchestrator composes them.

import { useRef, useState, useEffect, useCallback, useMemo } from 'react'
import { motion } from 'framer-motion'
import { IconTrash } from '@tabler/icons-react'
import { useGraphStore } from '@/store/graphStore'
import { useIsMobile } from '@/hooks/useIsMobile'
import type { Node, Edge } from '@xyflow/react'
import type { PersonData, SavePayload, EdgeData } from '@/types'
import { canEditPersonProfile } from '@/types'
import { getTheme } from '@/lib/theme'
import { compareSiblings } from '@/lib/graph/siblingSort'
import {
  SectionHeader, ReadOnlyNotice, InviteToClaimCard, PhotoEditor,
  ConnectionsList, AddRelationButton, ArrangeOrderCard, SaveButton, NodePanelHeader,
  IdentitySection, BirthDeathSection,
  ContactSection, CurrentLocationSection, NativeOriginSection, WorkEducationSection,
  buildFormApi, yearProblem,
  initDraft, draftToPartialPersonData, draftToSavePayload, isDraftDirty, composeFullName,
  type SectionKey, type Draft, type SaveState, type ConnectionRow, type ArrangePerson,
} from './nodeEditor'

interface NodePanelProps {
  node: Node
  onClose: () => void
  onUpdate: (id: string, data: Partial<PersonData>) => void
  onSave?: (id: string, data: SavePayload) => Promise<void>
  rawEdges?: Edge[]
  rawNodes?: Node[]
  /** Community field rulebook + option lists — tailors which fields show, their
   *  dropdown values, and auto-filled constants. Null → built-in fields. */
  fieldConfig?: import('@/lib/community/fieldConfig').FieldConfig | null
  onViewNode?: (id: string) => void
  onRemoveConnection?: (edgeId: string) => Promise<void>
  onRequestAddRelation?: () => void
  /** Whether this node may be deleted (same rule as the navbar trash button). */
  canDelete?: boolean
  /** Why deletion is blocked — shown when canDelete is false. */
  deleteDisabledReason?: string
  /** Other-parent name when a deleted parent's children stay linked through them. */
  deleteChildrenNote?: string | null
  onDelete?: () => Promise<void>
  /** Manual sibling order — saves child_order for ALL of parentId's children. */
  onReorderChildren?: (parentId: string, orderedChildIds: string[]) => Promise<void>
}

export default function NodePanel({ node, onClose, onUpdate, onSave, rawEdges, rawNodes, fieldConfig, onViewNode, onRemoveConnection, onRequestAddRelation, canDelete, deleteDisabledReason, deleteChildrenNote, onDelete, onReorderChildren }: NodePanelProps) {
  const { isDark } = useGraphStore()
  const isMobile = useIsMobile()
  const d = node.data as unknown as PersonData
  const canEditProfile = canEditPersonProfile(d)

  const [draft, setDraft] = useState<Draft>(() => initDraft(d))
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const [deleteState, setDeleteState] = useState<'idle' | 'confirm' | 'deleting'>('idle')
  const [nameError, setNameError] = useState('')
  const [focused, setFocused] = useState<string | null>(null)

  // Collapsible sections — initialised open for any section that has at
  // least one field populated, so users see existing data on open.
  const initSections = useCallback(() => {
    const anyOf = (keys: string[]) => keys.some(k => Boolean((d as unknown as Record<string, unknown>)[k]))
    return {
      contact:         anyOf(['phone', 'whatsapp', 'email']),
      currentLocation: anyOf(['currentAddress', 'currentCity', 'currentState', 'currentCountry', 'currentPincode']),
      nativeOrigin:    anyOf(['nativeVillage', 'nativeTehsil', 'nativeDistrict', 'nativeState', 'nativeCountry']),
      workEducation:   anyOf(['occupation', 'occupationDetail', 'education', 'bio']),
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node.id])
  const [sectionsOpen, setSectionsOpen] = useState<Record<SectionKey, boolean>>(initSections)
  useEffect(() => { setSectionsOpen(initSections()) }, [initSections])

  const connections: ConnectionRow[] = useMemo(() => {
    if (!rawEdges || !rawNodes) return []
    const nodeMap = new Map(rawNodes.map(n => [n.id, n]))
    return rawEdges
      .filter(e => e.source === node.id || e.target === node.id)
      .map(e => {
        const rel = (e.data as unknown as EdgeData)?.relType
        if (!rel) return null
        const otherId = e.source === node.id ? e.target : e.source
        const other   = nodeMap.get(otherId)
        const od      = other?.data as unknown as PersonData | undefined
        let relLabel: string
        if (rel === 'SPOUSE_OF') relLabel = 'Spouse'
        else if (rel === 'SIBLING_OF') relLabel = 'Sibling'
        else if (rel === 'PARENT_OF' && e.source === node.id) relLabel = 'Child'
        else relLabel = 'Parent'
        return { edgeId: e.id, personId: otherId, fullName: od?.fullName ?? 'Unknown', photoUrl: od?.photoUrl as string | undefined, nodeState: od?.nodeState ?? 'proxy', relLabel }
      })
      .filter(Boolean) as ConnectionRow[]
  }, [rawEdges, rawNodes, node.id])

  // Marital status is derived, never stored: married when the person has a
  // spouse connection or any child; single otherwise.
  const maritalStatus: 'single' | 'married' = useMemo(
    () => connections.some(c => c.relLabel === 'Spouse' || c.relLabel === 'Child') ? 'married' : 'single',
    [connections],
  )

  // Arrangeable groups for manual sibling order (always wins, even over DOB):
  //   • this node's own children  → reorder as their parent
  //   • this node + its siblings  → reorder via the shared parent
  // Rows come out in current display order (child_order → birthYear → name → id,
  // same rule as the layout).
  const arrangeGroups = useMemo(() => {
    if (!onReorderChildren || !rawEdges || !rawNodes) return []
    const nodeMap = new Map(rawNodes.map(n => [n.id, n]))
    const pd = (id: string) => nodeMap.get(id)?.data as PersonData | undefined

    const childrenOf  = new Map<string, string[]>()
    const parentsOf   = new Map<string, string[]>()
    const childOrder  = new Map<string, number>()
    for (const e of rawEdges) {
      if ((e.data as unknown as EdgeData)?.relType !== 'PARENT_OF') continue
      if (!nodeMap.has(e.source) || !nodeMap.has(e.target)) continue
      childrenOf.set(e.source, [...(childrenOf.get(e.source) ?? []), e.target])
      parentsOf.set(e.target, [...(parentsOf.get(e.target) ?? []), e.source])
      const co = (e.data as unknown as EdgeData)?.childOrder
      if (co != null) childOrder.set(e.target, co)
    }

    const toPeople = (ids: string[]): ArrangePerson[] =>
      ids
        .map(id => ({
          id,
          name:       pd(id)?.fullName ?? 'Unknown',
          birthYear:  pd(id)?.birthYear ?? null,
          childOrder: childOrder.get(id) ?? null,
          personCode: pd(id)?.personCode ?? null,
        }))
        .sort(compareSiblings)

    const groups: { key: string; title: string; parentId: string; people: ArrangePerson[] }[] = []

    const ownChildren = childrenOf.get(node.id) ?? []
    if (ownChildren.length >= 2) {
      groups.push({ key: 'children', title: 'Arrange children', parentId: node.id, people: toPeople(ownChildren) })
    }

    // Siblings via the parent with the most children (works with one or both
    // parents known; both parents' edges carry the same child_order).
    const parents = parentsOf.get(node.id) ?? []
    const viaParent = parents
      .map(p => ({ parentId: p, kids: childrenOf.get(p) ?? [] }))
      .sort((a, b) => b.kids.length - a.kids.length)[0]
    if (viaParent && viaParent.kids.length >= 2) {
      groups.push({ key: 'siblings', title: 'Arrange siblings', parentId: viaParent.parentId, people: toPeople(viaParent.kids) })
    }

    return groups
  }, [onReorderChildren, rawEdges, rawNodes, node.id])

  const nameInputRef = useRef<HTMLInputElement>(null)

  // Auto-focus the first-name field if the person was created without a name
  // (the wizard skips the name step in some flows — this lets the user fill
  // it in immediately).
  useEffect(() => {
    if (d.fullName !== 'Unknown') return
    const id = setTimeout(() => { nameInputRef.current?.focus(); nameInputRef.current?.select() }, 120)
    return () => clearTimeout(id)
  }, [d.fullName])

  const orig    = initDraft(d)
  const isDirty = isDraftDirty(draft, orig)

  const commitDraft = useCallback(() => {
    onUpdate(node.id, draftToPartialPersonData(draft))
  }, [draft, node.id, onUpdate])

  const handleSave = useCallback(async () => {
    if (!composeFullName(draft)) {
      setNameError('First name is required')
      nameInputRef.current?.focus()
      return
    }
    if (yearProblem(draft)) return   // the reason is shown beside the year
    setNameError('')
    setSaveState('saving')
    const payload = draftToSavePayload(draft)
    try {
      if (onSave) await onSave(node.id, payload)
      commitDraft()
      setSaveState('saved')
    } catch (err: unknown) {
      setSaveState('idle')
      setNameError(err instanceof Error ? err.message : 'Save failed')
    }
  }, [draft, node.id, onSave, commitDraft])

  // Auto-reset the "Saved" indicator after 2s.
  useEffect(() => {
    if (saveState !== 'saved') return
    const id = setTimeout(() => setSaveState('idle'), 2000)
    return () => clearTimeout(id)
  }, [saveState])

  // Ctrl/Cmd + S quick-save.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 's') {
        e.preventDefault()
        if (isDirty) handleSave()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [handleSave, isDirty])

  // ── Auto-save ──────────────────────────────────────────────────────────────
  // Persist edits ~900ms after the user stops changing fields, so there's no
  // explicit Save step. Guarded by a signature of the draft we last kicked off a
  // save for: normalisation round-trips ("ram" → "Ram", a birth year derived
  // from the date) leave the draft "dirty" against the persisted row, which would
  // otherwise retrigger the save forever. The guard resets when the node changes.
  const savedSigRef = useRef('')
  useEffect(() => { savedSigRef.current = '' }, [node.id])
  useEffect(() => {
    if (!canEditProfile || !isDirty || saveState === 'saving') return
    if (!composeFullName(draft)) return           // never autosave an empty name
    if (yearProblem(draft)) return                // or a half-typed year
    const sig = JSON.stringify(draft)
    if (sig === savedSigRef.current) return        // already saved this exact draft
    const id = setTimeout(() => { savedSigRef.current = sig; handleSave() }, 900)
    return () => clearTimeout(id)
  }, [draft, isDirty, saveState, canEditProfile, handleSave])

  // Closing the panel (or switching person) inside that 900ms used to drop the
  // last edit. Keep a "save what's left" function current and run it on unmount.
  // ponytail: a failure here only reaches the console — the panel that shows
  // save errors is gone. Add a toast if that ever bites.
  const flushRef = useRef<(() => void) | null>(null)
  useEffect(() => {
    const sig = JSON.stringify(draft)
    const pending = canEditProfile && isDirty && deleteState !== 'deleting'
      && !!composeFullName(draft) && !yearProblem(draft) && sig !== savedSigRef.current
    flushRef.current = pending && onSave
      ? () => { onSave(node.id, draftToSavePayload(draft)).then(commitDraft).catch(err => console.error('Could not save the last edit', err)) }
      : null
  })
  useEffect(() => () => flushRef.current?.(), [])

  const handleDelete = useCallback(async () => {
    if (!onDelete) return
    setDeleteState('deleting')
    try {
      await onDelete()
      // On success the node is gone and the panel unmounts as selection clears.
    } catch {
      setDeleteState('idle')
    }
  }, [onDelete])

  const t    = getTheme(isDark)
  const form = buildFormApi({ draft, setDraft, focused, setFocused, nameError, setNameError, isDark, fieldConfig })

  return (
    <motion.div
      initial={isMobile ? { y: '100%' } : { x: 320 }}
      animate={isMobile ? { y: 0 } : { x: 0 }}
      exit={isMobile ? { y: '100%' } : { x: 320 }}
      transition={{ type: 'spring', stiffness: 300, damping: 30 }}
      style={isMobile ? {
        position: 'fixed', bottom: 0, left: 0, right: 0, height: '85vh',
        background: t.panelBg, zIndex: 111,
        display: 'flex', flexDirection: 'column',
        borderTop: `1.5px solid ${t.border}`,
        borderRadius: '16px 16px 0 0',
        overflowY: 'auto',
      } : {
        position: 'fixed', top: 0, right: 0, height: '100vh', width: '320px',
        background: t.panelBg, zIndex: 100,
        display: 'flex', flexDirection: 'column',
        borderLeft: `1.5px solid ${t.border}`,
        overflowY: 'auto',
      }}
    >
      {/* Drag handle — mobile only */}
      {isMobile && (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '10px 0 4px', flexShrink: 0, pointerEvents: 'none' }}>
          <div style={{ width: '40px', height: '4px', borderRadius: '2px', background: isDark ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.15)' }} />
        </div>
      )}

      <NodePanelHeader
        isDark={isDark} isMobile={isMobile}
        isDirty={isDirty} saveState={saveState}
        onClose={onClose}
      />

      {!canEditProfile && <ReadOnlyNotice fullName={d.fullName} isDark={isDark} />}

      {d.canInvite && <InviteToClaimCard nodeId={node.id} fullName={d.fullName} isDark={isDark} />}

      {canEditProfile && (<>
        <PhotoEditor
          photoUrl={draft.photoUrl}
          altName={d.fullName}
          isDark={isDark}
          onChange={(dataUrl, thumbUrl) => setDraft(p => ({ ...p, photoUrl: dataUrl, photoThumbnailUrl: thumbUrl }))}
        />

        <IdentitySection      form={form} nameInputRef={nameInputRef} maritalStatus={maritalStatus} fieldConfig={fieldConfig} />
        <BirthDeathSection    form={form} />
        <ContactSection         form={form} isOpen={sectionsOpen.contact}         onToggle={() => setSectionsOpen(p => ({ ...p, contact: !p.contact }))} />
        <CurrentLocationSection form={form} isOpen={sectionsOpen.currentLocation} onToggle={() => setSectionsOpen(p => ({ ...p, currentLocation: !p.currentLocation }))} />
        <NativeOriginSection    form={form} fieldConfig={fieldConfig} isOpen={sectionsOpen.nativeOrigin}    onToggle={() => setSectionsOpen(p => ({ ...p, nativeOrigin: !p.nativeOrigin }))} />
        <WorkEducationSection   form={form} isOpen={sectionsOpen.workEducation}   onToggle={() => setSectionsOpen(p => ({ ...p, workEducation: !p.workEducation }))} />

        <SaveButton saveState={saveState} isDirty={isDirty} isDark={isDark} onSave={handleSave} auto />
      </>)}

      {connections.length > 0 && (<>
        <SectionHeader title="Connections" isDark={isDark} />
        <ConnectionsList
          connections={connections}
          isDark={isDark}
          onViewNode={onViewNode}
          onRemoveConnection={onRemoveConnection}
        />
      </>)}

      {/* Manual sibling order — shown when this node has 2+ children or 2+
          siblings. Ages still win; the order matters for year-less members. */}
      {arrangeGroups.map(g => (
        <ArrangeOrderCard
          key={`${node.id}-${g.key}`}
          title={g.title}
          people={g.people}
          isDark={isDark}
          onSave={ids => onReorderChildren!(g.parentId, ids)}
        />
      ))}

      {onRequestAddRelation && (
        <AddRelationButton
          isDark={isDark}
          onClick={() => {
            // Commit in-flight edits so they aren't lost when the wizard
            // takes over the screen.
            if (isDirty && composeFullName(draft)) commitDraft()
            onRequestAddRelation()
          }}
        />
      )}

      {/* Delete node — gated by the same rule as the navbar trash button. */}
      {onDelete && (
        <div style={{ padding: '6px 16px 22px' }}>
          <div style={{ height: 1, background: t.border, margin: '2px 0 14px' }} />
          {canDelete ? (
            deleteState === 'idle' ? (
              <button
                onClick={() => setDeleteState('confirm')}
                style={{
                  width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7,
                  padding: '10px', borderRadius: 11,
                  border: `1px solid ${isDark ? 'rgba(239,68,68,0.30)' : 'rgba(239,68,68,0.25)'}`,
                  background: isDark ? 'rgba(239,68,68,0.10)' : 'rgba(239,68,68,0.06)',
                  color: '#EF4444', fontSize: 13, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer',
                }}
              >
                <IconTrash size={15} /> Delete node
              </button>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                <div style={{ fontSize: 12, color: t.textMuted, lineHeight: 1.5 }}>
                  Remove <strong style={{ color: t.text }}>{d.fullName}</strong> from the tree?
                  {deleteChildrenNote && <> Their children stay linked through <strong style={{ color: t.text }}>{deleteChildrenNote}</strong>.</>}
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    onClick={() => setDeleteState('idle')}
                    disabled={deleteState === 'deleting'}
                    style={{
                      flex: 1, padding: '9px', borderRadius: 10,
                      border: `1px solid ${t.border}`, background: 'transparent',
                      color: t.text, fontSize: 12.5, fontWeight: 600, fontFamily: 'inherit',
                      cursor: deleteState === 'deleting' ? 'default' : 'pointer',
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleDelete}
                    disabled={deleteState === 'deleting'}
                    style={{
                      flex: 1, padding: '9px', borderRadius: 10, border: 'none',
                      background: '#EF4444', color: '#fff', fontSize: 12.5, fontWeight: 600,
                      fontFamily: 'inherit', cursor: deleteState === 'deleting' ? 'default' : 'pointer',
                      opacity: deleteState === 'deleting' ? 0.8 : 1,
                    }}
                  >
                    {deleteState === 'deleting' ? 'Removing…' : 'Yes, remove'}
                  </button>
                </div>
              </div>
            )
          ) : (
            <>
              <button
                disabled
                title={deleteDisabledReason}
                style={{
                  width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7,
                  padding: '10px', borderRadius: 11, border: `1px solid ${t.border}`,
                  background: 'transparent', color: t.textMuted,
                  fontSize: 13, fontWeight: 600, fontFamily: 'inherit', cursor: 'default', opacity: 0.7,
                }}
              >
                <IconTrash size={15} /> Delete node
              </button>
              {deleteDisabledReason && (
                <div style={{ fontSize: 11, color: t.textMuted, marginTop: 7, lineHeight: 1.4, textAlign: 'center' }}>
                  {deleteDisabledReason}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </motion.div>
  )
}
