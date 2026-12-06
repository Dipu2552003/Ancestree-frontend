'use client'

// "New public tree" — create a public tree you own without being a node in it
// (e.g. "Gandhi family"). It's seeded with its first (root) person; others can
// then ask to contribute and you approve them.

import { useState } from 'react'
import { api } from '@/lib/api'
import { getTheme } from '@/lib/theme'
import ProjectModal, { fieldStyle, primaryButtonStyle } from './ProjectModal'

interface Props {
  isDark: boolean
  onClose: () => void
  onCreated: (familyId: string) => void
}

const year = (v: string) => {
  const n = Number(v)
  return v.trim() && Number.isInteger(n) && n > 0 && n < 3000 ? n : null
}

export default function NewTreeDialog({ isDark, onClose, onCreated }: Props) {
  const t = getTheme(isDark)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [rootName, setRootName] = useState('')
  const [gender, setGender] = useState<'male' | 'female' | ''>('')
  const [born, setBorn] = useState('')
  const [died, setDied] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (name.trim().length < 2) { setError('Give the tree a name (at least 2 letters).'); return }
    if (!rootName.trim()) { setError('Add the first person — the tree grows from them.'); return }
    if ((born && year(born) === null) || (died && year(died) === null)) { setError('Years must be whole numbers, like 1869.'); return }
    setSaving(true)
    setError('')
    try {
      const created = await api.projects.create({
        name: name.trim(),
        description: description.trim() || null,
        root: { full_name: rootName.trim(), gender: gender || null, birth_year: year(born), death_year: year(died) },
      })
      onCreated(created.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Couldn’t create the tree. Try again.')
      setSaving(false)
    }
  }

  const label: React.CSSProperties = { display: 'block', fontSize: 12.5, fontWeight: 600, color: t.textMuted, margin: '0 0 6px' }

  return (
    <ProjectModal
      title="New public tree"
      subtitle="A public tree you own without being in it — like the Gandhi family. People can ask to contribute; you approve them."
      isDark={isDark}
      onClose={onClose}
    >
      <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div>
          <label style={label} htmlFor="nt-name">Tree name</label>
          <input id="nt-name" value={name} onChange={e => { setName(e.target.value); setError('') }}
            placeholder="Gandhi family" maxLength={80} style={fieldStyle(isDark)} autoFocus />
        </div>
        <div>
          <label style={label} htmlFor="nt-desc">About this tree <span style={{ fontWeight: 400 }}>(optional)</span></label>
          <textarea id="nt-desc" value={description} onChange={e => setDescription(e.target.value)}
            placeholder="The family of Mohandas Karamchand Gandhi." maxLength={500} rows={2}
            style={{ ...fieldStyle(isDark), resize: 'vertical' }} />
        </div>

        <div style={{ borderTop: `1px solid ${t.borderNeutral}`, paddingTop: 14 }}>
          <label style={label} htmlFor="nt-root">First person</label>
          <input id="nt-root" value={rootName} onChange={e => { setRootName(e.target.value); setError('') }}
            placeholder="Mohandas Karamchand Gandhi" maxLength={120} style={fieldStyle(isDark)} />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, marginTop: 8 }}>
            <select value={gender} onChange={e => setGender(e.target.value as typeof gender)} aria-label="Gender" style={fieldStyle(isDark)}>
              <option value="">Gender</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
            </select>
            <input value={born} onChange={e => setBorn(e.target.value)} placeholder="Born" inputMode="numeric" aria-label="Birth year" style={fieldStyle(isDark)} />
            <input value={died} onChange={e => setDied(e.target.value)} placeholder="Died" inputMode="numeric" aria-label="Death year" style={fieldStyle(isDark)} />
          </div>
        </div>

        {error && <p role="alert" style={{ margin: 0, fontSize: 13, color: '#DC2626' }}>{error}</p>}

        <button type="submit" disabled={saving} style={{ ...primaryButtonStyle(saving), alignSelf: 'flex-end' }}>
          {saving ? 'Creating…' : 'Create tree'}
        </button>
      </form>
    </ProjectModal>
  )
}
