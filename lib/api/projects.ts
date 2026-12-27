import type { Edge, Node } from '@xyflow/react'
import type { StoryCard } from '@/lib/story/storyMap'
import { req, COLD_START_TIMEOUT_MS } from './client'

// Public "project" trees — a public family you can own without being a node in
// it, grown by owner-approved contributors. Edits inside a project use the
// normal persons/relationships calls; the backend authorises them via the
// X-Act-Family header the graph sets from meta.familyId.

export type ProjectRole = 'owner' | 'maintainer' | 'contributor'
export type FamilyKind = 'personal' | 'project'

export interface MyTree {
  id: string
  name: string
  kind: FamilyKind
  visibility: string
  inCommunity: boolean
  role: ProjectRole | null
  rootPersonId: string | null
  people: number
}

export interface PublicTree {
  id: string
  name: string
  description: string | null
  kind: FamilyKind
  rootPersonId: string | null
  ownerName: string | null
  people: number
  createdAt: string
  contributors: { userId: string; name: string | null; role: ProjectRole | null }[]
}

export interface FamilySearchResult {
  id: string
  name: string
  description: string | null
  kind: FamilyKind
  rootPersonId: string | null
  people: number
  contributors: number
}

export interface ContributionRequest {
  id: string
  userId: string
  name: string | null
  message: string | null
  createdAt: string
}

export type SuggestionKind = 'add' | 'edit' | 'remove'
export type SuggestionRelation = 'father' | 'mother' | 'spouse' | 'son' | 'daughter' | 'brother' | 'sister'

export interface SuggestionFields {
  full_name?: string
  gender?: 'male' | 'female' | 'other' | 'unknown' | null
  birth_year?: number | null
  death_year?: number | null
  is_alive?: boolean
  birth_place?: string | null
  occupation?: string | null
  bio?: string | null
}

export interface SuggestionInput {
  kind: SuggestionKind
  /** Who to add a relative to, correct, or remove. */
  person_id: string
  relation?: SuggestionRelation
  fields?: SuggestionFields
  message?: string | null
}

export interface Suggestion {
  id: string
  kind: SuggestionKind
  relation: SuggestionRelation | null
  fields: SuggestionFields
  /** What the tree says now for each suggested field (corrections only). */
  current: Partial<Record<keyof SuggestionFields, unknown>>
  message: string | null
  status: 'pending' | 'accepted' | 'declined'
  createdAt: string
  byName: string | null
  personId: string
  /** null = that person has since left the tree. */
  personName: string | null
}

export interface CreateTreeInput {
  name: string
  description?: string | null
  root: {
    full_name: string
    gender?: 'male' | 'female' | 'other' | 'unknown' | null
    birth_year?: number | null
    death_year?: number | null
  }
}

/** Where the owner placed each card on a public tree's story map. */
export interface StoryMapData {
  cards: StoryCard[]
  /** Heading over the map; null = the tree's name. */
  title: string | null
  treeName: string
  opensFirst: boolean
  /** null = never arranged. */
  updatedAt: string | null
  /** People with no path to the tree's root; the family view leaves them out. */
  unlinked: { nodes: Node[]; edges: Edge[] }
}

const enc = encodeURIComponent

export const projects = {
  /** Trees you can edit: your own family + public trees you own or contribute to. */
  mine: () => req<{ trees: MyTree[] }>('/api/projects/mine'),

  create: (input: CreateTreeInput) =>
    req<{ id: string; name: string; rootPersonId: string }>('/api/projects', {
      method: 'POST', body: JSON.stringify(input),
    }),

  /** Public card — works for guests. */
  get: (familyId: string) =>
    req<PublicTree>(`/api/projects/${enc(familyId)}`, {}, { timeoutMs: COLD_START_TIMEOUT_MS }),

  /** Story map of a public tree — works for guests. */
  story: (familyId: string) => req<StoryMapData>(`/api/projects/${enc(familyId)}/story`),

  storyAccess: (familyId: string) => req<{ canArrange: boolean }>(`/api/projects/${enc(familyId)}/story/access`),

  saveStory: (familyId: string, map: Pick<StoryMapData, 'cards' | 'opensFirst' | 'title'> & { basedOn: string | null }) =>
    req<{ updatedAt: string }>(`/api/projects/${enc(familyId)}/story`, { method: 'PUT', body: JSON.stringify(map) }),

  removeStory: (familyId: string) => req<{ removed: true }>(`/api/projects/${enc(familyId)}/story`, { method: 'DELETE' }),

  /** Set someone's photo. Names the tree, so it can never land in another one. */
  setPhoto: (familyId: string, personId: string, { photo, thumb }: { photo: string; thumb: string }) =>
    req<unknown>(`/api/persons/${enc(personId)}`, {
      method: 'PATCH', headers: { 'X-Act-Family': familyId },
      body: JSON.stringify({ photo_url: photo, photo_thumbnail_url: thumb }),
    }),

  access: (familyId: string) =>
    req<{ role: ProjectRole | null; pendingRequest: boolean; toReview: number }>(`/api/projects/${enc(familyId)}/access`),

  requestToContribute: (familyId: string, message?: string) =>
    req<{ id: string; status: 'pending' }>(`/api/projects/${enc(familyId)}/requests`, {
      method: 'POST', body: JSON.stringify({ message: message || null }),
    }),

  requests: (familyId: string) =>
    req<{ requests: ContributionRequest[] }>(`/api/projects/${enc(familyId)}/requests`),

  decide: (familyId: string, requestId: string, approve: boolean) =>
    req<{ status: 'approved' | 'declined' }>(
      `/api/projects/${enc(familyId)}/requests/${enc(requestId)}/${approve ? 'approve' : 'decline'}`,
      { method: 'POST' },
    ),

  /** Suggest a change without being a contributor; the owner reviews it. */
  suggest: (familyId: string, input: SuggestionInput) =>
    req<{ id: string; status: 'pending' }>(`/api/projects/${enc(familyId)}/suggestions`, {
      method: 'POST', body: JSON.stringify(input),
    }),

  /** Waiting suggestions (owner/maintainers), or your own latest ones. */
  suggestions: (familyId: string, mine = false) =>
    req<{ suggestions: Suggestion[] }>(`/api/projects/${enc(familyId)}/suggestions${mine ? '?mine=1' : ''}`),

  decideSuggestion: (familyId: string, suggestionId: string, accept: boolean) =>
    req<{ status: 'accepted' | 'declined' }>(
      `/api/projects/${enc(familyId)}/suggestions/${enc(suggestionId)}/${accept ? 'accept' : 'decline'}`,
      { method: 'POST' },
    ),

  withdrawSuggestion: (familyId: string, suggestionId: string) =>
    req<{ withdrawn: true }>(`/api/projects/${enc(familyId)}/suggestions/${enc(suggestionId)}`, { method: 'DELETE' }),

  removeContributor: (familyId: string, userId: string) =>
    req<{ removed: true }>(`/api/projects/${enc(familyId)}/contributors/${enc(userId)}`, { method: 'DELETE' }),
}
