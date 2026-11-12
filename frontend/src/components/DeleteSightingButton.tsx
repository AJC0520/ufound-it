import { useMutation } from '@apollo/client/react'
import { Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { DELETE_SIGHTING_MUTATION } from '../graphql/mutations'
import { PROFILE_QUERY } from '../graphql/queries'
import type { UfoSighting } from '../types/ufo-sighting'
import { formatLocation } from '../utils/format-sighting'

function DeleteSightingButton({
  sighting,
  onDeleted,
}: {
  sighting: UfoSighting
  onDeleted: () => void
}) {
  const [deleteSighting, { loading }] = useMutation(DELETE_SIGHTING_MUTATION)
  const [failed, setFailed] = useState(false)
  const pending = useRef(false)

  if (!sighting.ownedByMe) return null

  async function handleDelete() {
    if (pending.current || loading) return
    if (
      !window.confirm(
        `Delete your sighting in ${formatLocation(sighting)}? This cannot be undone.`,
      )
    )
      return
    pending.current = true
    setFailed(false)
    try {
      const { data } = await deleteSighting({
        variables: { id: sighting.id },
        update: (cache, { data: result }) => {
          if (!result) return
          const id = result.deleteSighting
          // The end cursor is left as it is. The next page is found by the
          // last report's position, so it still works if that report is
          // the one deleted.
          cache.updateQuery({ query: PROFILE_QUERY }, (current) => {
            if (!current?.me) return current
            const { sightings } = current.me
            const edges = sightings.edges.filter((edge) => edge.node.id !== id)
            return {
              ...current,
              me: {
                ...current.me,
                sightings: {
                  ...sightings,
                  edges,
                  totalCount:
                    sightings.totalCount -
                    (sightings.edges.length - edges.length),
                },
              },
            }
          })
          cache.evict({ id: cache.identify({ __typename: 'Sighting', id }) })
          cache.evict({ fieldName: 'sighting', args: { id } })
          cache.evict({ fieldName: 'sightings' })
          cache.evict({ fieldName: 'sightingClusters' })
          cache.evict({ fieldName: 'onThisDay' })
          cache.gc()
        },
      })
      if (!data) throw new Error('deleteSighting returned no data')
      onDeleted()
    } catch {
      setFailed(true)
    } finally {
      pending.current = false
    }
  }

  return (
    <div className="sighting-delete-control">
      <button
        type="button"
        className="sighting-edit sighting-delete"
        aria-label={`Delete sighting in ${formatLocation(sighting)}`}
        aria-disabled={loading}
        onClick={() => {
          void handleDelete()
        }}
      >
        <Trash2 size={16} aria-hidden="true" />{' '}
        {loading ? 'Deleting…' : 'Delete'}
      </button>
      {failed && (
        <p className="sighting-delete-error" role="alert">
          Could not delete your sighting. Check your connection and try again.
        </p>
      )}
    </div>
  )
}

export default DeleteSightingButton
