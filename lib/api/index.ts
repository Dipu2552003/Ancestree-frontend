import { auth }          from './auth'
import { graph }         from './graph'
import { persons }       from './persons'
import { invite }        from './invite'
import { relationships } from './relationships'
import { search }        from './search'
import { merges }        from './merges'
import { notifications } from './notifications'
import { history }       from './history'
import { community }     from './community'
import { family }        from './family'
import { projects }      from './projects'

/** Aggregate API surface — preserves the original `api.<domain>.<call>()`
 *  shape so all existing call sites (`import { api } from '@/lib/api'`)
 *  keep working unchanged. */
export const api = {
  auth, graph, persons, invite, relationships, search, merges, notifications, history, community, family, projects,
}

// Token helpers + fetch wrapper + depth constants
export {
  setToken, getToken, clearToken, setActFamily,
  ANCESTOR_DEPTH_DEFAULT, DESCENDANT_DEPTH_DEFAULT, DEPTH_LOAD_STEP,
  COLD_START_TIMEOUT_MS, RequestTimeoutError, isColdStartError,
} from './client'

// Shared response/payload types
export type {
  ConflictType, SearchResult, MergeConflict, PotentialMatch, SameTreeMatch,
  PossibleMatchNotificationDetails, AppNotification, SentMergeRequest,
} from './types'

export type { HistoryOperation, UndoResult } from './history'
export type { FamilyAdmin, FamilyAdminsResponse } from './family'
export type { MyTree, PublicTree, FamilySearchResult, ContributionRequest, CreateTreeInput, Suggestion, SuggestionInput, SuggestionFields, SuggestionKind, SuggestionRelation, ProjectRole, FamilyKind, StoryMapData } from './projects'
export type { CommunityMerge, CommunityInfo, CommunityMember, CommunityFamily, CommunityHealth, CommunityHome } from './community'
