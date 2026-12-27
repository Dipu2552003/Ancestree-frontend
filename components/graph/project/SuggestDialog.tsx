'use client'

// Suggest a change to a public tree you don't edit: add a relative, correct
// someone's details, or ask for a removal. Nothing changes until the owner or a
// maintainer accepts it. Below the form: what you've already suggested here.

import { useCallback, useEffect, useState } from 'react'
import { api, type Suggestion, type SuggestionFields, type SuggestionKind, type SuggestionRelation } from '@/lib/api'
import type { PersonData } from '@/types'
import { getTheme } from '@/lib/theme'
import ProjectModal, { fieldStyle, ghostButtonStyle, primaryButtonStyle } from './ProjectModal'
import { suggestionTitle } from './suggestionText'

export interface SuggestStart { personId?: string; kind?: SuggestionKind; relation?: SuggestionRelation }

interface Props {
  familyId: string
  treeName: string
  people: { id: string; data: PersonData }[]
  start: SuggestStart
  isDark: boolean
  onClose: () => void
}

const KINDS: { key: SuggestionKind; label: string }[] = [
  { key: 'add', label: 'Add someone' },
  { key: 'edit', label: 'Correct details' },
  { key: 'remove', label: 'Remove someone' },
]
const RELATIONS: SuggestionRelation[] = ['father', 'mother', 'spouse', 'son', 'daughter', 'brother', 'sister']
const STATUS = { pending: 'Waiting', accepted: 'Accepted', declined: 'Declined' } as const

const EMPTY = { name: '', gender: '', born: '', died: '', deceased: false, birthPlace: '', occupation: '', bio: '' }
type Form = typeof EMPTY

const formFrom = (p?: PersonData): Form => !p ? EMPTY : {
  name: p.fullName ?? '', gender: p.gender ?? '',
  born: p.birthYear ? String(p.birthYear) : '', died: p.deathYear ? String(p.deathYear) : '',
  deceased: !p.isAlive, birthPlace: p.birthPlace ?? '', occupation: p.occupation ?? '', bio: p.bio ?? '',
}

/** Only what differs from `base`, in the API's shape. */
function changed(form: Form, base: Form): SuggestionFields {
  const out: SuggestionFields = {}
  const text = (v: string) => v.trim() || null
  const num = (v: string) => (v.trim() ? Number(v) : null)
  if (form.name.trim() !== base.name) out.full_name = form.name.trim()
  if (form.gender !== base.gender) out.gender = (form.gender || null) as SuggestionFields['gender']
  if (form.born !== base.born) out.birth_year = num(form.born)
  if (form.died !== base.died) out.death_year = num(form.died)
  if (form.deceased !== base.deceased) out.is_alive = !form.deceased
  if (form.birthPlace.trim() !== base.birthPlace) out.birth_place = text(form.birthPlace)
  if (form.occupation.trim() !== base.occupation) out.occupation = text(form.occupation)
  if (form.bio.trim() !== base.bio) out.bio = text(form.bio)
  return out
}

const badYear = (v: string) => v.trim() !== '' && !/^[12]\d{3}$/.test(v.trim())

export default function SuggestDialog({ familyId, treeName, people, start, isDark, onClose }: Props) {
  const t = getTheme(isDark)
  const personOf = (id: string) => people.find(p => p.id === id)?.data
  const firstId = start.personId && personOf(start.personId) ? start.personId : people[0]?.id ?? ''
  const firstKind = start.kind ?? 'add'

  const [kind, setKind] = useState<SuggestionKind>(firstKind)
  const [personId, setPersonId] = useState(firstId)
  const [relation, setRelation] = useState<SuggestionRelation>(start.relation ?? 'son')
  const [form, setForm] = useState<Form>(() => (firstKind === 'edit' ? formFrom(personOf(firstId)) : EMPTY))
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const [mine, setMine] = useState<Suggestion[]>([])

  const loadMine = useCallback(() =>
    api.projects.suggestions(familyId, true).then(r => setMine(r.suggestions)).catch(() => {}), [familyId])
  useEffect(() => { void loadMine() }, [loadMine])

  const sorted = [...people].sort((a, b) => a.data.fullName.localeCompare(b.data.fullName))
  const target = personOf(personId)
  const targetName = target?.fullName ?? 'this person'
  const set = (patch: Partial<Form>) => { setForm(f => ({ ...f, ...patch })); setError(''); setSent(false) }
  const pick = (nextKind: SuggestionKind, nextId: string) => {
    setKind(nextKind); setPersonId(nextId); setError(''); setSent(false)
    // Correcting starts from what the tree says; adding keeps what you typed.
    if (nextKind === 'edit') setForm(formFrom(personOf(nextId)))
    else if (kind === 'edit') setForm(EMPTY)
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (kind !== 'remove') {
      if (!form.name.trim()) { setError('Add their name.'); return }
      if (badYear(form.born) || badYear(form.died)) { setError('Years need four digits, like 1869.'); return }
    }
    const fields = changed(form, kind === 'edit' ? formFrom(target) : EMPTY)
    if (kind === 'edit' && Object.keys(fields).length === 0) { setError('Change at least one detail first.'); return }

    setSaving(true); setError('')
    try {
      await api.projects.suggest(familyId, {
        kind, person_id: personId, message: message.trim() || null,
        ...(kind === 'add' ? { relation } : {}),
        ...(kind !== 'remove' ? { fields } : {}),
      })
      setSent(true); setMessage('')
      setForm(kind === 'edit' ? formFrom(target) : EMPTY)
      await loadMine()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Couldn’t send your suggestion. Try again.')
    } finally { setSaving(false) }
  }

  const withdraw = async (id: string) => {
    try { await api.projects.withdrawSuggestion(familyId, id) }
    catch (err) { setError(err instanceof Error ? err.message : 'Couldn’t withdraw it. Try again.') }
    await loadMine()
  }

  const label: React.CSSProperties = { display: 'block', fontSize: 12.5, fontWeight: 600, color: t.textMuted, margin: '0 0 6px' }
  const field = fieldStyle(isDark)

  return (
    <ProjectModal
      title="Suggest a change"
      subtitle={`The owner of ${treeName} reviews it before anything changes.`}
      isDark={isDark} onClose={onClose} width={480}
    >
      <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div role="group" aria-label="Kind of change" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {KINDS.map(k => (
            <button
              key={k.key} type="button" aria-pressed={kind === k.key} onClick={() => pick(k.key, personId)}
              style={{
                ...ghostButtonStyle(isDark), padding: '8px 12px',
                ...(kind === k.key ? { color: 'var(--c-primary)', border: '1px solid var(--c-primary)', background: 'rgb(var(--c-primary-rgb) / 0.08)' } : {}),
              }}
            >{k.label}</button>
          ))}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: kind === 'add' ? '1fr 1fr' : '1fr', gap: 8 }}>
          {kind === 'add' && (
            <div>
              <label style={label} htmlFor="sg-rel">They are the</label>
              <select id="sg-rel" value={relation} onChange={e => { setRelation(e.target.value as SuggestionRelation); setError('') }} style={field}>
                {RELATIONS.map(r => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
          )}
          <div>
            <label style={label} htmlFor="sg-person">{kind === 'add' ? 'of' : 'Who'}</label>
            <select id="sg-person" value={personId} onChange={e => pick(kind, e.target.value)} style={field}>
              {sorted.map(p => (
                <option key={p.id} value={p.id}>{p.data.fullName}{p.data.birthYear ? ` (b. ${p.data.birthYear})` : ''}</option>
              ))}
            </select>
          </div>
        </div>

        {kind !== 'remove' && (
          <>
            <div>
              <label style={label} htmlFor="sg-name">Full name</label>
              <input id="sg-name" value={form.name} onChange={e => set({ name: e.target.value })} maxLength={200} style={field} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div>
                <label style={label} htmlFor="sg-born">Born (year)</label>
                <input id="sg-born" value={form.born} onChange={e => set({ born: e.target.value })} inputMode="numeric" style={field} />
              </div>
              <div>
                <label style={label} htmlFor="sg-died">Died (year)</label>
                <input id="sg-died" value={form.died} onChange={e => set({ died: e.target.value, ...(e.target.value ? { deceased: true } : {}) })} inputMode="numeric" style={field} />
              </div>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5 }}>
              <input type="checkbox" checked={form.deceased} onChange={e => set({ deceased: e.target.checked, ...(e.target.checked ? {} : { died: '' }) })} />
              No longer living
            </label>
            {(kind === 'edit' || relation === 'spouse') && (
              <div>
                <label style={label} htmlFor="sg-gender">Gender</label>
                <select id="sg-gender" value={form.gender} onChange={e => set({ gender: e.target.value })} style={field}>
                  <option value="">Not stated</option>
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                  <option value="other">Other</option>
                  <option value="unknown">Unknown</option>
                </select>
              </div>
            )}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div>
                <label style={label} htmlFor="sg-place">Birthplace</label>
                <input id="sg-place" value={form.birthPlace} onChange={e => set({ birthPlace: e.target.value })} maxLength={200} style={field} />
              </div>
              <div>
                <label style={label} htmlFor="sg-job">Occupation</label>
                <input id="sg-job" value={form.occupation} onChange={e => set({ occupation: e.target.value })} maxLength={200} style={field} />
              </div>
            </div>
            <div>
              <label style={label} htmlFor="sg-bio">About them</label>
              <textarea id="sg-bio" value={form.bio} onChange={e => set({ bio: e.target.value })} maxLength={2000} rows={2} style={{ ...field, resize: 'vertical' }} />
            </div>
          </>
        )}

        <div>
          <label style={label} htmlFor="sg-why">How do you know? <span style={{ fontWeight: 400 }}>(helps the owner decide)</span></label>
          <textarea id="sg-why" value={message} onChange={e => setMessage(e.target.value)} maxLength={500} rows={2} style={{ ...field, resize: 'vertical' }} />
        </div>

        {error && <p role="alert" style={{ margin: 0, fontSize: 13, color: '#DC2626' }}>{error}</p>}
        {sent && <p role="status" style={{ margin: 0, fontSize: 13, color: '#15803D' }}>Sent. You’ll get a notification when the owner decides.</p>}

        <button type="submit" disabled={saving || !personId} style={{ ...primaryButtonStyle(saving), alignSelf: 'flex-end' }}>
          {saving ? 'Sending…' : kind === 'remove' ? `Suggest removing ${targetName}` : 'Send suggestion'}
        </button>
      </form>

      {mine.length > 0 && (
        <div style={{ marginTop: 20 }}>
          <h3 style={{ margin: '0 0 4px', fontSize: 14, fontWeight: 700 }}>Your suggestions</h3>
          {mine.map(s => (
            <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderTop: `1px solid ${t.borderNeutral}`, fontSize: 13.5 }}>
              <span style={{ flex: 1, minWidth: 0 }}>{suggestionTitle(s)}</span>
              <span style={{ fontSize: 12.5, color: s.status === 'accepted' ? '#15803D' : t.textMuted }}>{STATUS[s.status]}</span>
              {s.status === 'pending' && (
                <button type="button" onClick={() => withdraw(s.id)} style={{ ...ghostButtonStyle(isDark), padding: '5px 10px', fontSize: 12 }}>Withdraw</button>
              )}
            </div>
          ))}
        </div>
      )}
    </ProjectModal>
  )
}
