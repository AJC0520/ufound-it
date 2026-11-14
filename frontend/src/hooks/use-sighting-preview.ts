import type L from 'leaflet'
import { useEffect, useRef, useState } from 'react'
import type { SightingCluster } from '../graphql/queries'

// The preview opens as soon as the pointer is on a sighting, and waits with
// fetching on its own (see SightingPreview). It closes a little after the
// pointer leaves, so there is time to move onto the card.
const PREVIEW_CLOSE_MS = 250

/**
 * The preview card of a single sighting on the cluster map: when it opens
 * and closes, for a mouse, a touch and the keyboard. A mouse opens it by
 * hovering, a touch by the first tap, since a touch has no hover. Returns
 * the handlers for the circles, the card and the list under the map.
 */
export function useSightingPreview(
  map: L.Map | null,
  clusters: SightingCluster[],
) {
  // The single sighting whose preview is open, see SightingPreview.
  const [preview, setPreview] = useState<SightingCluster | null>(null)
  const previewTimer = useRef<number>(undefined)
  // How the map was last pressed. A touch has no hover, so its first tap on
  // a sighting opens the preview, and the card opens the sighting.
  const lastPointer = useRef('mouse')
  // Whether the pointer is on the preview card, see schedulePreview.
  const onCard = useRef(false)

  /**
   * Opens the preview of a single sighting, or closes it with null. A delayed
   * close is skipped while the pointer is on the card: moving quickly from
   * the dot straight onto it, the card's pointerenter comes before the dot's
   * mouseout, which would otherwise close the card under the pointer.
   */
  function schedulePreview(cluster: SightingCluster | null, delay = 0) {
    window.clearTimeout(previewTimer.current)
    if (delay === 0) {
      if (!cluster) onCard.current = false
      setPreview(cluster)
    } else {
      previewTimer.current = window.setTimeout(() => {
        if (!cluster && onCard.current) return
        setPreview(cluster)
      }, delay)
    }
  }
  const openPreview = (cluster: SightingCluster) => schedulePreview(cluster)
  const closePreviewSoon = () => schedulePreview(null, PREVIEW_CLOSE_MS)

  const enterCard = () => {
    onCard.current = true
    window.clearTimeout(previewTimer.current)
  }
  // Leaving closes the card only for a mouse. A finger also "leaves" when
  // it is lifted, and on a touch screen the card closes when the map is
  // tapped instead.
  const leaveCard = (pointerType: string) => {
    onCard.current = false
    if (pointerType === 'mouse') closePreviewSoon()
  }

  useEffect(() => () => window.clearTimeout(previewTimer.current), [])

  // Pressing the map anywhere else closes the preview, as tapping beside
  // it on a touch screen is the only way to.
  useEffect(() => {
    if (!map) return
    const container = map.getContainer()
    const remember = (event: PointerEvent) => {
      lastPointer.current = event.pointerType
    }
    const close = () => {
      window.clearTimeout(previewTimer.current)
      onCard.current = false
      setPreview(null)
    }
    // pointerover too, so a mouse is noticed as soon as it moves onto a dot,
    // also after the screen was last touched.
    for (const type of ['pointerdown', 'pointerover'] as const) {
      container.addEventListener(type, remember, { capture: true })
    }
    map.on('click', close)
    return () => {
      for (const type of ['pointerdown', 'pointerover'] as const) {
        container.removeEventListener(type, remember, { capture: true })
      }
      map.off('click', close)
    }
  }, [map])

  // The preview is only shown while its sighting is still on the map, so a
  // zoom or a new filter that removes it closes it too.
  const previewed =
    preview &&
    clusters.find(
      (cluster) =>
        cluster.count === 1 && cluster.sightingId === preview.sightingId,
    )

  // A card that goes away under the pointer sends no pointerleave.
  useEffect(() => {
    if (!previewed) onCard.current = false
  }, [previewed])

  // A single sighting in the list shows the same preview, so it works with
  // the keyboard as well. Groups only get the highlight.
  const listHandlers = (cluster: SightingCluster) =>
    cluster.count === 1
      ? {
          onPointerEnter: () => openPreview(cluster),
          onPointerLeave: closePreviewSoon,
          onFocus: () => openPreview(cluster),
          onBlur: () => schedulePreview(null),
        }
      : {}

  /**
   * A circle on the map was pressed. A tap on a single sighting opens its
   * preview first, and `activate` is what pressing it does otherwise.
   */
  function pressMarker(cluster: SightingCluster, activate: () => void) {
    const previewing = previewed?.sightingId === cluster.sightingId
    if (cluster.count === 1 && lastPointer.current !== 'mouse' && !previewing) {
      openPreview(cluster)
    } else {
      activate()
    }
  }

  // A single sighting opens its preview, a group gets the same highlight as
  // when its card in the list is hovered, through `hover`.
  //
  // Only for a mouse. A tap also sends a hover first, which would open the
  // preview, so the tap would then open the sighting. A tap opens the
  // preview in pressMarker instead.
  function enterMarker(
    cluster: SightingCluster,
    hover: (hovered: boolean) => void,
  ) {
    if (lastPointer.current !== 'mouse') return
    if (cluster.count === 1) openPreview(cluster)
    else hover(true)
  }

  // Also only for a mouse. A tap swaps in the highlighted icon, and the
  // browser then sends a mouseout from the old one, which would close the
  // card the tap just opened.
  function leaveMarker(
    cluster: SightingCluster,
    hover: (hovered: boolean) => void,
  ) {
    if (lastPointer.current !== 'mouse') return
    if (cluster.count === 1) closePreviewSoon()
    else hover(false)
  }

  return {
    /** The previewed sighting, if it is still on the map. */
    previewed: previewed || null,
    cardHandlers: { onPointerEnter: enterCard, onPointerLeave: leaveCard },
    listHandlers,
    pressMarker,
    enterMarker,
    leaveMarker,
  }
}

export type PreviewListHandlers = ReturnType<
  typeof useSightingPreview
>['listHandlers']
