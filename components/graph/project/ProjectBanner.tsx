'use client'

// Top strip shown while a public project tree is in view: its name, your role,
// and the right next step — Manage (owner/maintainer), Request to contribute
// (signed-in visitor), or a pending note. Replaces the perspective banner.

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { IconArrowLeft, IconBinaryTree2, IconSettings, IconUserPlus, IconClock } from '@tabler/icons-react'
import { api, type ProjectRole } from '@/lib/api'

interface Props {
  familyId: string
  treeName: string
  isDark: boolean
  onBack: () => void
  onManage: () => void
}

const ROLE_LABEL: Record<ProjectRole, string> = { owner: 'Owner', maintainer: 'Maintainer', contributor: 'Contributor' }

export default function ProjectBanner({ familyId, treeName, isDark, onBack, onManage }: Props) {
  const [role, setRole] = useState<ProjectRole | null>(null)
  const [pending, setPending] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [requesting, setRequesting] = useState(false)

  useEffect(() => {
    let active = true
    api.projects.access(familyId)
      .then(a => { if (active) { setRole(a.role); setPending(a.pendingRequest); setLoaded(true) } })
      .catch(() => { if (active) setLoaded(true) })
    return () => { active = false }
  }, [familyId])

  const request = async () => {
    setRequesting(true)
    try { await api.projects.requestToContribute(familyId); setPending(true) }
    catch { /* already pending or a member — refetch the truth */ api.projects.access(familyId).then(a => { setRole(a.role); setPending(a.pendingRequest) }).catch(() => {}) }
    finally { setRequesting(false) }
  }

  const bg     = isDark ? 'rgba(26,20,16,0.92)' : 'rgb(var(--c-page-rgb) / 0.92)'
  const border = isDark ? 'rgba(255,255,255,0.08)' : 'rgb(var(--c-primary-rgb) / 0.18)'
  const text   = isDark ? '#E8DDD4' : '#3F3530'
  const muted  = isDark ? '#A6998A' : '#6B6052'
  const pill: React.CSSProperties = {
    display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 12px', borderRadius: 6,
    fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', textDecoration: 'none',
    background: isDark ? 'rgb(var(--c-primary-rgb) / 0.15)' : 'rgb(var(--c-primary-rgb) / 0.10)',
    border: `1px solid ${isDark ? 'rgb(var(--c-primary-rgb) / 0.3)' : 'rgb(var(--c-primary-rgb) / 0.25)'}`,
    color: 'var(--c-primary)', whiteSpace: 'nowrap',
  }

  const isMaintainer = role === 'owner' || role === 'maintainer'

  return (
    <div style={{
      position: 'absolute', top: 0, left: 0, right: 0, zIndex: 40,
      display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10,
      padding: '10px 18px', background: bg, borderBottom: `1px solid ${border}`,
      backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
        <IconBinaryTree2 size={15} color="var(--c-primary)" style={{ flexShrink: 0 }} />
        <span style={{ fontSize: 13, color: text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          <strong style={{ fontWeight: 700 }}>{treeName}</strong>
          <span style={{ color: muted }}> · public tree{role ? ` · ${ROLE_LABEL[role]}` : ''}</span>
        </span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
        {loaded && isMaintainer && (
          <button onClick={onManage} style={pill}><IconSettings size={13} /> Manage</button>
        )}
        {loaded && !role && !pending && (
          <button onClick={request} disabled={requesting} style={pill}>
            <IconUserPlus size={13} /> {requesting ? 'Asking…' : 'Request to contribute'}
          </button>
        )}
        {loaded && !role && pending && (
          <span style={{ ...pill, cursor: 'default' }}><IconClock size={13} /> Request pending</span>
        )}
        <Link href={`/t/${familyId}`} style={pill} title="The read-only page anyone can visit">Public page</Link>
        <button onClick={onBack} style={pill}><IconArrowLeft size={13} /> My tree</button>
      </div>
    </div>
  )
}
