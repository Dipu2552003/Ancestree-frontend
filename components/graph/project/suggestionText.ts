// Plain-language wording for suggested changes, shared by the suggester's list
// and the owner's review panel.
import type { Suggestion, SuggestionFields } from '@/lib/api'

const LABELS: Record<keyof SuggestionFields, string> = {
  full_name: 'Name', gender: 'Gender', birth_year: 'Born', death_year: 'Died',
  is_alive: 'Living', birth_place: 'Birthplace', occupation: 'Occupation', bio: 'About',
}

export function suggestionTitle(s: Suggestion): string {
  const who = s.personName ?? 'someone no longer in the tree'
  if (s.kind === 'add') return `Add ${s.fields.full_name} as ${who}’s ${s.relation}`
  return s.kind === 'edit' ? `Correct ${who}` : `Remove ${who}`
}

const show = (v: unknown) => (v === true ? 'Yes' : v === false ? 'No' : v === null || v === undefined || v === '' ? 'empty' : String(v))

/** One line per suggested field; `before` only for corrections. */
export function suggestionLines(s: Suggestion): { label: string; before?: string; after: string }[] {
  return (Object.keys(s.fields) as (keyof SuggestionFields)[])
    .filter(k => !(s.kind === 'add' && k === 'full_name'))   // already in the title
    .map(k => ({
      label: LABELS[k] ?? k,
      ...(s.kind === 'edit' ? { before: show(s.current[k]) } : {}),
      after: show(s.fields[k]),
    }))
}
