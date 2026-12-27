'use client'

// Public, read-only view of a public tree from one person (landing person
// search). The viewer itself lives in components/public/PublicTreeView.

import { Suspense } from 'react'
import { useParams, useSearchParams } from 'next/navigation'
import PublicTreeView from '@/components/public/PublicTreeView'

function PersonTree() {
  const params = useParams()
  const personId = (Array.isArray(params?.id) ? params.id[0] : params?.id) ?? ''
  // ?view=tree — "View their family tree" goes straight to the tree, not the profile.
  const openOnTree = useSearchParams().get('view') === 'tree'
  return <PublicTreeView key={personId} personId={personId} openOnTree={openOnTree} />
}

export default function PublicPersonTreePage() {
  return <Suspense><PersonTree /></Suspense>
}
