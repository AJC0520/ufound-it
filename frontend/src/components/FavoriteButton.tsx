import { Heart, HeartOff } from 'lucide-react'
import { useId } from 'react'
import { useFavorite } from '../hooks/use-favorite'
import type { UfoSighting } from '../types/ufo-sighting'
import './FavoriteButton.css'

interface FavoriteButtonProps {
  sighting: Pick<UfoSighting, 'id' | 'favoritedByMe'>
  /**
   * The id of the sighting's title. The button is called just "Favorite", so
   * in a list this says which sighting it is, after the name.
   */
  describedBy?: string
}

function ErrorMessage({ id, text }: { id: string; text: string }) {
  return (
    <p className="favorite-button__error" id={id} role="alert">
      {text}
    </p>
  )
}

/**
 * A button that saves a sighting as a favorite, or removes it again. It is a
 * toggle: the name stays "Favorite" and `aria-pressed` says if it is saved,
 * which a screen reader announces as "pressed". The filled heart shows it
 * too, so the state is not only a colour.
 */
export function FavoriteButton({ sighting, describedBy }: FavoriteButtonProps) {
  const { setFavorited, failure } = useFavorite(sighting.id)
  const errorId = useId()
  const saved = sighting.favoritedByMe

  return (
    <>
      <button
        type="button"
        className="favorite-button"
        aria-pressed={saved}
        aria-describedby={
          [describedBy, failure && errorId].filter(Boolean).join(' ') ||
          undefined
        }
        onClick={() => void setFavorited(!saved)}
      >
        <Heart
          size={16}
          aria-hidden="true"
          fill={saved ? 'currentColor' : 'none'}
        />{' '}
        Favorite
      </button>
      {failure && (
        <ErrorMessage
          id={errorId}
          text={
            failure === 'storage-blocked'
              ? 'Your browser blocks site data, which favorites need. Allow it for this site to save favorites.'
              : 'Could not save the favorite. Try again.'
          }
        />
      )}
    </>
  )
}

interface UnfavoriteButtonProps extends FavoriteButtonProps {
  /**
   * Called as the sighting is removed, before it leaves the list, so focus
   * can be moved somewhere that stays.
   */
  onRemove?: () => void
  /**
   * Called if the server did not remove it. The sighting is back in the list
   * by then, and this button was unmounted while it was gone, so the page
   * has to show the message.
   */
  onError?: () => void
}

/**
 * Removes a favorite from the list of them. It is not a toggle: the sighting
 * leaves the list, so the name says what it does.
 */
export function UnfavoriteButton({
  sighting,
  describedBy,
  onRemove,
  onError,
}: UnfavoriteButtonProps) {
  const { setFavorited } = useFavorite(sighting.id, onError)

  return (
    <button
      type="button"
      className="favorite-button"
      aria-describedby={describedBy}
      onClick={() => {
        onRemove?.()
        void setFavorited(false)
      }}
    >
      <HeartOff size={16} aria-hidden="true" /> Unfavorite
    </button>
  )
}
