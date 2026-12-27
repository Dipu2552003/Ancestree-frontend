'use client'

// Add many photos to a public tree at once. Each file is matched to a person by
// its name; the owner checks the matches, then uploads. Photos go through the
// ordinary "edit person" request, so the usual permission checks apply.

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { IconPhotoPlus, IconX } from '@tabler/icons-react'
import { api, type StoryMapData } from '@/lib/api'
import { compressPhotoWithThumb } from '@/lib/image/compressPhoto'
import { matchPhoto, type PhotoMatch } from '@/lib/story/matchPhotos'
import type { PersonData } from '@/types'

export interface NewPhoto { photo: string; thumb: string }
type SavedMap = Omit<StoryMapData, 'unlinked' | 'treeName'>

interface Row {
  key: number
  name: string
  match: PhotoMatch
  /** What the owner picked instead: a person, 'all' namesakes, or '' for nobody. */
  picked?: string
  image?: NewPhoto
  unreadable?: boolean
  saved: string[]
  error?: string
}

interface Props {
  familyId: string
  people: Map<string, PersonData>
  map: StoryMapData
  onUploaded: (photos: Map<string, NewPhoto>) => void
  onMapSaved: (map: SavedMap) => void
  onClose: () => void
}

const MAX_FILES = 300
const EDGE = 'rgba(255,255,255,0.14)', MUTED = '#A39C90'
const button: CSSProperties = {
  minHeight: 38, padding: '0 16px', borderRadius: 9, border: `1px solid ${EDGE}`, background: 'transparent',
  color: 'inherit', font: 'inherit', fontSize: 13.5, fontWeight: 600, cursor: 'pointer',
}
const primary: CSSProperties = { ...button, background: '#E9D9B8', borderColor: '#E9D9B8', color: '#1A1714' }
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export default function StoryPhotos({ familyId, people, map, onUploaded, onMapSaved, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const nextKey = useRef(0)
  const stopped = useRef(false)
  const reading = useRef<Promise<void>>(Promise.resolve())

  const [rows, setRows] = useState<Row[]>([])
  const [shareName, setShareName] = useState(false)
  const [replace, setReplace] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [had] = useState(() => new Set([...people].filter(([, p]) => p.photoUrl).map(([id]) => id)))

  useEffect(() => {
    stopped.current = false
    dialog.current?.showModal()
    return () => { stopped.current = true }
  }, [])
  useEffect(() => {
    if (!busy) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [busy])

  const list = useMemo(() => [...people]
    .map(([id, p]) => ({ id, fullName: p.fullName, birthYear: p.birthYear, deathYear: p.deathYear }))
    .sort((a, b) => a.fullName.localeCompare(b.fullName)), [people])
  /** "Noah Tiedemann (b. 1920)", or a number where two people would read the same. */
  const labels = useMemo(() => {
    const base = list.map(p => p.birthYear ? `${p.fullName} (b. ${p.birthYear})` : p.fullName)
    const seen = new Map<string, number>()
    return new Map(list.map((p, i) => {
      const n = (seen.get(base[i]) ?? 0) + 1
      seen.set(base[i], n)
      return [p.id, base.indexOf(base[i]) === base.lastIndexOf(base[i]) ? base[i] : `${base[i]} · ${n}`]
    }))
  }, [list])

  const change = (key: number, part: Partial<Row>) => setRows(rs => rs.map(r => r.key === key ? { ...r, ...part } : r))

  const add = (files: File[]) => {
    const images = files.filter(f => f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|avif|heic)$/i.test(f.name))
    const room = images.slice(0, Math.max(0, MAX_FILES - rows.length))
    setNotice([
      files.length > images.length && `${count(files.length - images.length, 'file')} skipped: not a picture.`,
      images.length > room.length && `Only ${MAX_FILES} photos fit at once. ${images.length - room.length} left out.`,
    ].filter(Boolean).join(' '))
    const added = room.map(file => ({ file, row: { key: nextKey.current++, name: file.name, match: matchPhoto(file.name, list), saved: [] } as Row }))
    setRows(rs => [...rs, ...added.map(a => a.row)])
    // One at a time: a folder of large photos would otherwise fill the memory.
    reading.current = reading.current.then(async () => {
      for (const { file, row } of added) {
        if (stopped.current) return
        await compressPhotoWithThumb(file).then(image => change(row.key, { image }), () => change(row.key, { unreadable: true }))
      }
    })
  }

  // Who each photo goes to. The first photo for a person wins; a second is held back.
  const taken = new Set<string>()
  const plan = rows.map(row => {
    const { match, picked } = row
    const wanted = picked === 'all' ? match.ids
      : picked !== undefined ? (picked ? [picked] : [])
      : match.kind === 'one' || (match.kind === 'namesakes' && shareName) ? match.ids : []
    const free = wanted.filter(id => !taken.has(id))
    if (!row.unreadable) free.forEach(id => taken.add(id))
    const left = free.filter(id => !row.saved.includes(id))
    const ids = row.unreadable ? [] : left.filter(id => replace || !had.has(id))
    const value = picked ?? (wanted.length > 1 ? 'all' : wanted[0] ?? '')

    const note = row.unreadable ? 'This file can’t be opened. Try a JPG or PNG.'
      : row.error ? row.error
      : wanted.length && row.saved.length && !left.length ? 'Added'
      : wanted.length && !free.length ? 'Another photo here is already going to this person'
      : wanted.length && !ids.length ? 'Already has a photo'
      : ids.some(id => had.has(id)) ? 'Replaces the current photo'
      : wanted.length ? ''
      : picked === '' ? 'Won’t be added'
      : match.kind === 'namesakes' ? `${match.ids.length} people have this name. Choose one`
      : match.kind === 'unsure' ? 'More than one person fits. Choose one'
      : 'No one matches this file name. Choose a person'
    return { row, ids, wanted, value, note, replaces: free.some(id => had.has(id)), done: note === 'Added' }
  })
  const namesakes = rows.filter(r => r.match.kind === 'namesakes' && r.picked === undefined).length
  const replacing = plan.filter(p => p.replaces && !p.done && !p.row.unreadable).length
  const ready = plan.filter(p => p.ids.length)
  const preparing = rows.some(r => !r.image && !r.unreadable)
  const done = plan.filter(p => p.done).length

  const upload = async () => {
    setBusy(true); setNotice(''); stopped.current = false
    const uploaded = new Map<string, NewPhoto>()
    const queue = ready.map(p => ({ key: p.row.key, ids: p.ids, image: p.row.image!, saved: [...p.row.saved] }))
    const worker = async () => {
      for (let job = queue.shift(); job && !stopped.current; job = queue.shift()) {
        change(job.key, { error: undefined })
        try {
          for (const id of job.ids) {
            await api.projects.setPhoto(familyId, id, job.image)
            uploaded.set(id, job.image)
            job.saved.push(id)
          }
        } catch (err) {
          change(job.key, { error: err instanceof Error ? err.message : 'Couldn’t upload this photo. Try again.' })
        }
        change(job.key, { saved: job.saved })
      }
    }
    await Promise.all([worker(), worker(), worker()])
    if (uploaded.size) onUploaded(uploaded)

    // A crop was made for the old photo and would cut the new one in the wrong place.
    if (map.cards.some(c => c.crop && uploaded.has(c.personId))) {
      const next = {
        opensFirst: map.opensFirst, title: map.title,
        cards: map.cards.map(c => c.crop && uploaded.has(c.personId)
          ? { ...c, crop: c.crop.flip ? { x: 50, y: 50, zoom: 1, flip: true } : undefined } : c),
      }
      try {
        const { updatedAt } = await api.projects.saveStory(familyId, { ...next, basedOn: map.updatedAt })
        onMapSaved({ ...next, updatedAt })
      } catch {
        setNotice('The photos were added, but some still use the crop of the old photo. You can fix those in Arrange.')
      }
    }
    setBusy(false)
  }

  return (
    <dialog
      ref={dialog} className="story-photos" aria-labelledby="story-photos-title"
      onCancel={e => { if (busy) e.preventDefault() }} onClose={onClose}
      onDragOver={e => e.preventDefault()}
      onDrop={e => { e.preventDefault(); if (!busy) add([...e.dataTransfer.files]) }}
    >
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 16px 0 20px' }}>
        <h2 id="story-photos-title" style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Add photos</h2>
        <button type="button" aria-label="Close" disabled={busy} onClick={() => dialog.current?.close()}
          style={{ ...button, padding: 0, width: 38, border: 'none', display: 'grid', placeItems: 'center', opacity: busy ? 0.4 : 1 }}>
          <IconX size={18} />
        </button>
      </header>

      <div style={{ overflowY: 'auto', padding: '8px 20px 16px', flex: 1, minHeight: 0 }}>
        <p style={{ margin: '0 0 14px', fontSize: 13.5, lineHeight: 1.5, color: MUTED }}>
          Name each file after the person, like <span style={{ color: '#EDE6DA' }}>{list[0]?.fullName ?? 'Full Name'}.jpg</span>. Anyone
          who can see this tree will see the photos, so only add ones you’re allowed to use.
        </p>
        <input ref={picker} type="file" accept="image/*" multiple hidden
          onChange={e => { add([...e.target.files ?? []]); e.target.value = '' }} />
        <button type="button" disabled={busy} onClick={() => picker.current?.click()} style={{
          ...button, width: '100%', minHeight: rows.length ? 44 : 130, borderStyle: 'dashed', color: rows.length ? 'inherit' : MUTED,
          display: 'flex', flexDirection: rows.length ? 'row' : 'column', alignItems: 'center', justifyContent: 'center', gap: 8,
        }}>
          <IconPhotoPlus size={rows.length ? 17 : 26} stroke={1.6} /> {rows.length ? 'Choose more photos' : 'Choose photos, or drop them here'}
        </button>
        {notice && <p role="status" style={{ margin: '10px 0 0', fontSize: 13, color: '#F0C987' }}>{notice}</p>}

        {(namesakes > 0 || replacing > 0) && (
          <div style={{ display: 'grid', gap: 10, margin: '14px 0 0', fontSize: 13.5 }}>
            {namesakes > 0 && (
              <label className="story-photos-option">
                <input type="checkbox" checked={shareName} disabled={busy} onChange={e => setShareName(e.target.checked)} />
                <span>Use one photo for everyone with the same name ({count(namesakes, 'photo')})</span>
              </label>
            )}
            {replacing > 0 && (
              <label className="story-photos-option">
                <input type="checkbox" checked={replace} disabled={busy} onChange={e => setReplace(e.target.checked)} />
                <span>Replace photos people already have ({replacing}). The old ones can’t be brought back.</span>
              </label>
            )}
          </div>
        )}

        <ul style={{ listStyle: 'none', margin: '14px 0 0', padding: 0 }}>
          {plan.map(({ row, value, note, done: added }) => (
            <li key={row.key} className="story-photos-row">
              <span className="story-photos-thumb">{row.image && <img src={row.image.thumb} alt="" />}</span>
              <span style={{ flex: '1 1 170px', minWidth: 0 }}>
                <span title={row.name} style={{ display: 'block', fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.name}</span>
                <span style={{ display: 'block', minHeight: 17, fontSize: 12.5, color: row.error || row.unreadable ? '#FCA5A5' : added ? '#A7D7A9' : MUTED }}>{note}</span>
              </span>
              <select value={value} disabled={busy || row.unreadable || row.saved.length > 0} aria-label={`Who is in ${row.name}`}
                onChange={e => change(row.key, { picked: e.target.value, error: undefined })}>
                <option value="">No one</option>
                {row.match.kind === 'namesakes' && <option value="all">Everyone named {people.get(row.match.ids[0])?.fullName}</option>}
                {row.match.kind !== 'one' && row.match.ids.length > 0 && (
                  <optgroup label="Best matches">{row.match.ids.map(id => <option key={id} value={id}>{labels.get(id)}</option>)}</optgroup>
                )}
                <optgroup label="Everyone">
                  {list.filter(p => row.match.kind === 'one' || !(row.match.ids as string[]).includes(p.id)).map(p => <option key={p.id} value={p.id}>{labels.get(p.id)}</option>)}
                </optgroup>
              </select>
            </li>
          ))}
        </ul>
      </div>

      {rows.length > 0 && (
        <footer style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: '14px 20px', borderTop: `1px solid ${EDGE}` }}>
          <span role="status" style={{ marginRight: 'auto', fontSize: 13, color: MUTED }}>
            {[done && `${done} added`, preparing ? 'Preparing photos…' : ready.length && `${ready.length} ready`,
              rows.length - done - ready.length > 0 && `${rows.length - done - ready.length} not included`].filter(Boolean).join(' · ')}
          </span>
          {busy
            ? <button type="button" style={button} onClick={() => { stopped.current = true }}>Stop</button>
            : <button type="button" style={button} onClick={() => dialog.current?.close()}>{done ? 'Done' : 'Cancel'}</button>}
          {(busy || ready.length > 0) && (
            <button type="button" disabled={busy || preparing} onClick={upload} style={{ ...primary, opacity: busy || preparing ? 0.6 : 1 }}>
              {busy ? 'Uploading…' : `Add ${count(ready.length, 'photo')}`}
            </button>
          )}
        </footer>
      )}
    </dialog>
  )
}
