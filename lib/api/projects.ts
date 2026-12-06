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

  access: (familyId: string) =>
    req<{ role: ProjectRole | null; pendingRequest: boolean }>(`/api/projects/${enc(familyId)}/access`),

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

  removeContributor: (familyId: string, userId: string) =>
    req<{ removed: true }>(`/api/projects/${enc(familyId)}/contributors/${enc(userId)}`, { method: 'DELETE' }),
}
