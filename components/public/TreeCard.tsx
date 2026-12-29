'use client'

// Card over a public tree opened by family (/t/<id>): what the tree is, who
// owns it and who contributes, and the next step for the viewer. Project trees
// take owner-approved contributors; personal public trees don't.

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { IconUsers, IconUserPlus, IconClock, IconPencil } from '@tabler/icons-react'
import { api, getToken, type ProjectRole, type PublicTree } from '@/lib/api'
import { getTheme } from '@/lib/theme'

interface Props { familyId: string; isDark: boolean; isMobile: boolean }

export default function TreeCard({ familyId, isDark, isMobile }: Props) {
  const t = getTheme(isDark)
  const [tree, setTree] = useState<PublicTree | null>(null)
  const [access, setAccess] = useState<{ role: ProjectRole | null; pendingRequest: boolean } | null>(null)
  const [signedIn, setSignedIn] = useState(() => !!getToken())
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    api.projects.get(familyId).then(p => { if (active) setTree(p) }).catch(() => {})
    if (signedIn) api.projects.access(familyId).then(a => { if (active) setAccess(a) }).catch(() => { if (active) setSignedIn(!!getToken()) })   // session ran out
    return () => { active = false }
  }, [familyId, signedIn])

  if (!tree) return null
  const isProject = tree.kind === 'project'

  const ask = async () => {
    setAsking(true); setError('')
    try { await api.projects.requestToContribute(familyId); setAccess({ role: null, pendingRequest: true }) }
    catch (err) { setError(err instanceof Error ? err.message : 'Couldn’t send your request. Try again.') }
    finally { setAsking(false) }
  }

  const btn: React.CSSProperties = {
    display: 'inline-flex', alignItems: 'center', gap: 7, padding: '9px 16px', borderRadius: 10, border: 'none',
    fontSize: 13.5, fontWeight: 700, fontFamily: 'inherit', color: '#fff', textDecoration: 'none', cursor: 'pointer',
    background: 'var(--c-primary)',
  }
  const note: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 13, color: t.textMuted }

  let action: React.ReactNode = null
  if (isProject) {
    const suggest = <Link href={`/graph?family=${familyId}&suggest=1`} style={btn}><IconPencil size={15} /> Suggest a change</Link>
    if (!signedIn) action = <Link href={`/login?next=${encodeURIComponent(`/t/${familyId}`)}`} style={btn}><IconUserPlus size={15} /> Sign in to contribute</Link>
    else if (access?.role) action = <Link href={`/graph?family=${familyId}`} style={btn}><IconPencil size={15} /> Edit this tree</Link>
    else if (access?.pendingRequest) action = <>{suggest}<span style={note}><IconClock size={15} /> Your request is waiting for the owner</span></>
    else if (access) action = <>{suggest}<button onClick={ask} disabled={asking} style={{ ...btn, color: 'var(--c-primary)', background: 'rgb(var(--c-primary-rgb) / 0.10)', opacity: asking ? 0.6 : 1 }}><IconUserPlus size={15} /> {asking ? 'Asking…' : 'Request to contribute'}</button></>
  }

  const shownContributors = tree.contributors.slice(0, 4).map(c => c.name ?? 'Someone')
  const more = tree.contributors.length - shownContributors.length

  return (
    <div style={{
      position: 'absolute', zIndex: 20, left: isMobile ? 12 : 22, right: isMobile ? 12 : 'auto',
      bottom: isMobile ? 16 : 22, maxWidth: isMobile ? undefined : 380,
      background: t.cardBg, border: `1.5px solid ${t.controlBorder}`, borderRadius: 16,
      padding: '16px 18px', boxShadow: '0 10px 30px rgba(0,0,0,0.10)',
    }}>
      <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: t.textMuted }}>
        {isProject ? 'Public tree' : 'Personal family tree'}
      </div>
      <h1 style={{ margin: '4px 0 0', fontSize: 20, fontWeight: 800, letterSpacing: '-0.02em', color: t.text }}>{tree.name}</h1>
      {tree.description && <p style={{ margin: '6px 0 0', fontSize: 13.5, lineHeight: 1.5, color: t.textMuted }}>{tree.description}</p>}
      <p style={{ margin: '10px 0 0', display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: t.textMuted }}>
        <IconUsers size={14} /> {tree.people} {tree.people === 1 ? 'person' : 'people'}
        {tree.ownerName && <> · started by <strong style={{ color: t.text, fontWeight: 600 }}>{tree.ownerName}</strong></>}
      </p>
      {isProject && shownContributors.length > 0 && (
        <p style={{ margin: '4px 0 0', fontSize: 13, color: t.textMuted }}>
          Contributors: {shownContributors.join(', ')}{more > 0 ? ` and ${more} more` : ''}
        </p>
      )}
      {action && <div style={{ marginTop: 14, display: 'flex', flexWrap: 'wrap', gap: 8 }}>{action}</div>}
      {error && <p role="alert" style={{ margin: '8px 0 0', fontSize: 13, color: '#DC2626' }}>{error}</p>}
    </div>
  )
}
