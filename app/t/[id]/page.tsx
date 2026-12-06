'use client'

// Public, read-only view of a whole public tree by family (landing family
// search, a tree's shareable link). Opens at the tree's root with a tree card.

import { useParams } from 'next/navigation'
import PublicTreeView from '@/components/public/PublicTreeView'

export default function PublicFamilyTreePage() {
  const params = useParams()
  const familyId = (Array.isArray(params?.id) ? params.id[0] : params?.id) ?? ''
  return <PublicTreeView familyId={familyId} />
}
