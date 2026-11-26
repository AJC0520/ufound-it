import { useMutation } from '@apollo/client/react'
import { Trash2 } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { DELETE_SIGHTING_MUTATION } from '../graphql/mutations'
import { PROFILE_QUERY } from '../graphql/queries'
import type { UfoSighting } from '../types/ufo-sighting'
import { formatLocation } from '../utils/format-sighting'
import './DeleteSightingButton.css'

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
  const triggerRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const descriptionId = useId()

  if (!sighting.ownedByMe) return null

  function openDialog() {
    if (pending.current || loading) return
    dialogRef.current?.showModal()
    // Cancel gets focus, not Delete, so a stray Enter keeps the sighting.
    cancelRef.current?.focus()
  }

  function confirmDelete() {
    dialogRef.current?.close()
    void handleDelete()
  }

  async function handleDelete() {
    if (pending.current || loading) return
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
        ref={triggerRef}
        aria-label={`Delete sighting in ${formatLocation(sighting)}`}
        aria-disabled={loading}
        onClick={openDialog}
      >
        <Trash2 size={16} aria-hidden="true" />{' '}
        {loading ? 'Deleting…' : 'Delete'}
      </button>
      {/* Browsers return focus to the trigger on close, but not all do it
          reliably, so it is also done here. Esc closes the dialog natively. */}
      <dialog
        ref={dialogRef}
        className="delete-dialog"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        onClose={() => triggerRef.current?.focus()}
      >
        <h2 id={titleId} className="delete-dialog__title">
          Delete this sighting?
        </h2>
        <p id={descriptionId}>
          Your sighting in {formatLocation(sighting)} will be deleted. This
          cannot be undone.
        </p>
        <div className="delete-dialog__actions">
          <button
            type="button"
            ref={cancelRef}
            className="delete-dialog__button"
            onClick={() => dialogRef.current?.close()}
          >
            Cancel
          </button>
          <button
            type="button"
            className="delete-dialog__button delete-dialog__button--danger"
            onClick={confirmDelete}
          >
            <Trash2 size={16} aria-hidden="true" /> Delete
          </button>
        </div>
      </dialog>
      {failed && (
        <p className="sighting-delete-error" role="alert">
          Could not delete your sighting. Check your connection and try again.
        </p>
      )}
    </div>
  )
}

export default DeleteSightingButton
