/** One file the visitor picked. Only the most recent pick may change the schedule. */
export type FileRequest = {
  /** True while no later file has been picked. Check before each write. */
  isLatest: () => boolean
  /** Run `cleanup` when a later file is picked, or at once if one already was. */
  onReplaced: (cleanup: () => void) => void
}

/**
 * Hands out a request per picked file. Picking a file makes every earlier request
 * stale, so a slow read or a restore prompt still on screen from an earlier file
 * can't overwrite what the later file did. Stale requests run their cleanups,
 * which is where a pending prompt is dismissed.
 */
export function createLatestRequests() {
  let latest = 0
  let cleanups: Array<() => void> = []

  return {
    next(): FileRequest {
      const earlier = cleanups
      cleanups = []
      const id = ++latest
      for (const cleanup of earlier) cleanup()
      return {
        isLatest: () => id === latest,
        onReplaced: (cleanup) => {
          if (id === latest) cleanups.push(cleanup)
          else cleanup()
        },
      }
    },
  }
}
