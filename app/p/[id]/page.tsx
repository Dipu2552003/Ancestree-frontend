'use client'

// Public, read-only view of a public tree from one person (landing person
// search). The viewer itself lives in components/public/PublicTreeView.

import { useParams } from 'next/navigation'
import PublicTreeView from '@/components/public/PublicTreeView'

export default function PublicPersonTreePage() {
  const params = useParams()
  const personId = (Array.isArray(params?.id) ? params.id[0] : params?.id) ?? ''
  return <PublicTreeView personId={personId} />
}
