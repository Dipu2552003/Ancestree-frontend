'use client'

// Owner / maintainer panel for a public tree: approve or decline contribution
// requests, remove contributors, copy the public link.

import { useCallback, useEffect, useState } from 'react'
import { IconCheck, IconX, IconCopy, IconUserMinus } from '@tabler/icons-react'
import { api, type ContributionRequest, type PublicTree } from '@/lib/api'
import { getTheme } from '@/lib/theme'
import ProjectModal, { ghostButtonStyle, primaryButtonStyle } from './ProjectModal'

interface Props {
  familyId: string
  isDark: boolean
  onClose: () => void
}

const ROLE_LABEL = { owner: 'Owner', maintainer: 'Maintainer', contributor: 'Contributor' } as const

export default function ManageTreePanel({ familyId, isDark, onClose }: Props) {
  const t = getTheme(isDark)
  const [tree, setTree] = useState<PublicTree | null>(null)
  const [requests, setRequests] = useState<ContributionRequest[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const load = useCallback(() =>
    Promise.all([api.projects.get(familyId), api.projects.requests(familyId)])
      .then(([card, reqs]) => { setTree(card); setRequests(reqs.requests); setError('') })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Couldn’t load this tree.')),
  [familyId])

  useEffect(() => { void load() }, [load])

  const decide = async (id: string, approve: boolean) => {
    setBusy(id)
    try { await api.projects.decide(familyId, id, approve); await load() }
    catch (err) { setError(err instanceof Error ? err.message : 'That didn’t work. Try again.') }
    finally { setBusy(null) }
  }

  const remove = async (userId: string, name: string | null) => {
    if (!window.confirm(`Remove ${name ?? 'this contributor'}? They'll no longer be able to edit this tree.`)) return
    setBusy(userId)
    try { await api.projects.removeContributor(familyId, userId); await load() }
    catch (err) { setError(err instanceof Error ? err.message : 'That didn’t work. Try again.') }
    finally { setBusy(null) }
  }

  const publicUrl = typeof window !== 'undefined' ? `${window.location.origin}/t/${familyId}` : `/t/${familyId}`
  const copy = async () => {
    try { await navigator.clipboard.writeText(publicUrl); setCopied(true); setTimeout(() => setCopied(false), 1600) }
    catch { /* clipboard blocked — the link is visible to copy by hand */ }
  }

  const section: React.CSSProperties = { fontSize: 12, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: t.textMuted, margin: '0 0 8px' }
  const row: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderTop: `1px solid ${t.borderNeutral}` }

  return (
    <ProjectModal title={tree ? `Manage ${tree.name}` : 'Manage tree'} subtitle="Only people you approve can edit this tree. Everyone can view it." isDark={isDark} onClose={onClose} width={480}>
      {error && <p role="alert" style={{ margin: '0 0 12px', fontSize: 13, color: '#DC2626' }}>{error}</p>}

      <p style={section}>Requests to contribute</p>
      {requests.length === 0 ? (
        <p style={{ margin: '0 0 18px', fontSize: 13.5, color: t.textMuted }}>No one is waiting for approval.</p>
      ) : (
        <div style={{ marginBottom: 18 }}>
          {requests.map(r => (
            <div key={r.id} style={row}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 600 }}>{r.name ?? 'Someone'}</div>
                {r.message && <div style={{ fontSize: 13, color: t.textMuted, marginTop: 2 }}>“{r.message}”</div>}
              </div>
              <button onClick={() => decide(r.id, false)} disabled={busy === r.id} style={ghostButtonStyle(isDark)} aria-label={`Decline ${r.name ?? 'request'}`}>
                <IconX size={14} /> Decline
              </button>
              <button onClick={() => decide(r.id, true)} disabled={busy === r.id} style={{ ...primaryButtonStyle(busy === r.id), padding: '8px 14px', fontSize: 13 }}>
                <IconCheck size={14} /> Approve
              </button>
            </div>
          ))}
        </div>
      )}

      <p style={section}>Contributors</p>
      <div style={{ marginBottom: 18 }}>
        {(tree?.contributors ?? []).map(c => (
          <div key={c.userId} style={row}>
            <div style={{ flex: 1, fontSize: 14, fontWeight: 600 }}>{c.name ?? 'Unnamed'}</div>
            <span style={{ fontSize: 12, color: t.textMuted }}>{c.role ? ROLE_LABEL[c.role] : ''}</span>
            {c.role !== 'owner' && (
              <button onClick={() => remove(c.userId, c.name)} disabled={busy === c.userId} style={ghostButtonStyle(isDark)} aria-label={`Remove ${c.name ?? 'contributor'}`}>
                <IconUserMinus size={14} />
              </button>
            )}
          </div>
        ))}
      </div>

      <p style={section}>Public link</p>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <code style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12.5, padding: '9px 10px', borderRadius: 8, background: t.inputBg, border: `1px solid ${t.borderNeutral}` }}>
          {publicUrl}
        </code>
        <button onClick={copy} style={ghostButtonStyle(isDark)}>
          {copied ? <><IconCheck size={14} /> Copied</> : <><IconCopy size={14} /> Copy</>}
        </button>
      </div>
    </ProjectModal>
  )
}
