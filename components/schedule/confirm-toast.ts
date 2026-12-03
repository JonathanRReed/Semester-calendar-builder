import { toast } from "sonner"

let confirmCount = 0

/**
 * Ask before a change that clears data. The toast stays until the visitor picks
 * an answer, and focus moves to its Cancel button so a keyboard user can reach it:
 * Tab goes on to the confirm button. Focus returns to `returnTo`, or the control
 * that had focus, when it closes. Returns the toast's id so the caller can dismiss it.
 */
export function confirmToast(message: string, confirmLabel: string, onConfirm: () => void, returnTo?: HTMLElement | null): string | number {
  const opener = returnTo ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null)
  const marker = `confirm-toast-${++confirmCount}`
  // Move focus out before the toast goes. Sonner may send it to an element it remembered from
  // an earlier toast as focus leaves, so focus the opener a second time when that happens.
  const giveFocusBack = () => {
    if (!opener?.isConnected) return
    opener.focus({ preventScroll: true })
    if (document.activeElement !== opener) opener.focus({ preventScroll: true })
  }

  const id = toast.warning(message, {
    duration: Infinity,
    className: marker,
    action: {
      label: confirmLabel,
      onClick: () => {
        giveFocusBack()
        onConfirm()
      },
    },
    cancel: { label: "Cancel", onClick: giveFocusBack },
  })

  // The toast renders on a later frame. Give up after about half a second.
  let tries = 0
  const focusCancel = () => {
    const cancel = document.querySelector<HTMLButtonElement>(`.${marker} [data-cancel]`)
    if (cancel) {
      // Sonner remembers the element focus came from and gives focus back to it when the
      // toast closes, so focus comes from the opener, not a menu item that is about to go.
      if (opener?.isConnected && document.activeElement !== opener) opener.focus({ preventScroll: true })
      cancel.focus()
    }
    else if (++tries < 30) window.requestAnimationFrame(focusCancel)
  }
  window.requestAnimationFrame(focusCancel)
  return id
}
