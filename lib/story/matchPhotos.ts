// Works out who a photo is of from its file name: "Jonas_Kahnwald.jpg",
// "kahnwald jonas (2).png" and "Vijay Khandelwal 1950.jpg" all find their person.
// It only suggests; the owner sees every match before anything is uploaded.

export interface Nameable { id: string; fullName: string; birthYear?: number | null; deathYear?: number | null }

export type PhotoMatch =
  | { kind: 'one'; ids: [string] }
  /** Several people with exactly the same name. */
  | { kind: 'namesakes'; ids: string[] }
  /** Several different people fit, e.g. only a surname was given. */
  | { kind: 'unsure'; ids: string[] }
  | { kind: 'none'; ids: [] }

/** Words cameras and phones add, ignored unless they are part of someone's name. */
const NOISE = new Set(['img', 'image', 'photo', 'pic', 'picture', 'dsc', 'pxl', 'whatsapp', 'screenshot', 'copy', 'final', 'edited', 'portrait', 'at', 'of'])

function words(text: string): string[] {
  return text
    .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')                    // JonasKahnwald
    .replace(/(?<!\p{L})(\p{L})[. ]+(?=\p{L}(?!\p{L}))/gu, '$1')  // H.G. = HG
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC') // é → e, but keep Hindi vowel signs
    .toLowerCase().replace(/ß/g, 'ss')
    .split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean)
    .map(w => w.replace(/([aou])e/g, '$1'))                    // Krueger = Krüger
}

const has = (all: string[], some: string[]) => some.every(w => all.includes(w))
const sameName = (a: string, b: string) => words(a).sort().join(' ') === words(b).sort().join(' ')

export function matchPhoto(fileName: string, people: Nameable[]): PhotoMatch {
  const all = words(fileName.replace(/\.[^.]+$/, ''))
  const years = all.filter(w => /^(1\d|20)\d\d$/.test(w)).map(Number)
  const file = all.filter(w => !/\d/.test(w))
  const plain = file.filter(w => !NOISE.has(w))
  if (!file.length) return { kind: 'none', ids: [] }

  const named = people.map(person => ({ person, name: words(person.fullName) })).filter(p => p.name.length)
  // Best kind of match first: the whole name, then the name plus other words, then part of a name.
  const whole = named.filter(p => has(file, p.name) && has(p.name, plain))
  const inside = named.filter(p => has(file, p.name))
  const longest = Math.max(0, ...inside.map(p => p.name.length))
  const part = plain.length ? named.filter(p => has(p.name, plain)) : []
  let found = [whole, inside.filter(p => p.name.length === longest), part].find(f => f.length) ?? []

  const byYear = found.filter(({ person: p }) => years.some(y => y === p.birthYear || y === p.deathYear))
  if (byYear.length) found = byYear

  const ids = found.map(p => p.person.id)
  if (!ids.length) return { kind: 'none', ids: [] }
  if (ids.length === 1) return { kind: 'one', ids: [ids[0]] }
  const same = found.every(p => sameName(p.person.fullName, found[0].person.fullName))
  return { kind: same ? 'namesakes' : 'unsure', ids }
}
