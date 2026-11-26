import { useMutation } from '@apollo/client/react'
import { useRef, useState } from 'react'
import {
  FAVORITE_SIGHTING_MUTATION,
  UNFAVORITE_SIGHTING_MUTATION,
} from '../graphql/mutations'
import {
  localStorageAuthStorage,
  StorageBlockedError,
} from '../graphql/auth-link'
import { useCreateAnonymousUser } from './use-auth'

export type FavoriteFailure = 'storage-blocked' | 'request'

/**
 * Saves or removes a favorite of one sighting.
 *
 * The cache is updated before the server has answered, with the state the
 * answer is expected to have. Every list and page that shows the sighting
 * changes at once, without asking for it again, and Apollo puts the old
 * state back if the request fails. `failure` then says why, so the button
 * can say so: `'storage-blocked'` when the browser can't keep a user key,
 * which trying again won't fix, and `'request'` for anything else.
 *
 * A browser that has no key yet gets a user first, which is the user's first
 * favorite. That one waits for the new user, and the next ones do not.
 */
export function useFavorite(
  sightingId: string,
  /**
   * Called when a request fails. For a button that leaves the page with the
   * sighting, which is gone when `failed` is set, so it cannot show it.
   */
  onError?: () => void,
) {
  const [favorite] = useMutation(FAVORITE_SIGHTING_MUTATION)
  const [unfavorite] = useMutation(UNFAVORITE_SIGHTING_MUTATION)
  const { ensureUser } = useCreateAnonymousUser()
  const [failure, setFailure] = useState<FavoriteFailure | null>(null)
  // Two requests for the same sighting could arrive in the wrong order, so a
  // press while one is on its way is ignored.
  const busy = useRef(false)

  async function setFavorited(saved: boolean) {
    if (busy.current) return
    busy.current = true
    setFailure(null)
    try {
      // Only a browser without a key waits. With one, the cache is updated
      // in the press itself.
      if (!localStorageAuthStorage.getKey()) await ensureUser()
      const sighting = {
        __typename: 'Sighting' as const,
        id: sightingId,
        favoritedByMe: saved,
      }
      if (saved) {
        await favorite({
          variables: { id: sightingId },
          optimisticResponse: { favoriteSighting: sighting },
        })
      } else {
        await unfavorite({
          variables: { id: sightingId },
          optimisticResponse: { unfavoriteSighting: sighting },
        })
      }
    } catch (error) {
      setFailure(
        error instanceof StorageBlockedError ? 'storage-blocked' : 'request',
      )
      onError?.()
    } finally {
      busy.current = false
    }
  }

  return { setFavorited, failure }
}
