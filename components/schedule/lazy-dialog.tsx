"use client"

import * as React from "react"

/** The code for a dialog could not be downloaded. Any other error is a real bug. */
export class DialogLoadError extends Error {
  constructor(cause: unknown) {
    super("The dialog code could not be loaded.", { cause })
    this.name = "DialogLoadError"
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- any dialog component
type AnyComponent = React.ComponentType<any>

/** The module shape React.lazy wants. A failed download becomes a DialogLoadError. */
export function loadDialogModule<C extends AnyComponent>(load: () => Promise<C>): Promise<{ default: C }> {
  return load().then(
    (component) => ({ default: component }),
    (error: unknown) => {
      throw new DialogLoadError(error)
    },
  )
}

const lazyDialog = <C extends AnyComponent>(load: () => Promise<C>) => React.lazy(() => loadDialogModule(load))

interface DialogLoadBoundaryProps {
  open: boolean
  /** The visitor asked for the dialog and its code could not be loaded. Say so and close it. */
  onLoadError: () => void
  /** Make a fresh lazy component, so the next open downloads the code again. */
  onRetry: () => void
  children: React.ReactNode
}

interface DialogLoadBoundaryState {
  error: Error | null
}

/**
 * Keeps a dialog whose code fails to download from taking the page down. The dialogs
 * load while the page loads; a failure then renders nothing. Opening the dialog later
 * tries the download again, and a second failure calls onLoadError.
 */
export class DialogLoadBoundary extends React.Component<DialogLoadBoundaryProps, DialogLoadBoundaryState> {
  state: DialogLoadBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): DialogLoadBoundaryState {
    return { error }
  }

  componentDidCatch(error: Error) {
    if (error instanceof DialogLoadError && this.props.open) this.props.onLoadError()
  }

  componentDidUpdate(prev: DialogLoadBoundaryProps) {
    if (this.state.error instanceof DialogLoadError && this.props.open && !prev.open) {
      this.props.onRetry()
      this.setState({ error: null })
    }
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    // Anything but a failed download goes on to the page's own error screen.
    if (!(error instanceof DialogLoadError)) throw error
    return null
  }
}

interface LazyDialogProps<C extends AnyComponent> {
  load: () => Promise<C>
  open: boolean
  onLoadError: () => void
  children: (Dialog: React.LazyExoticComponent<C>) => React.ReactNode
}

/** Render a lazily loaded dialog that survives a failed download. */
export function LazyDialog<C extends AnyComponent>({ load, open, onLoadError, children }: LazyDialogProps<C>) {
  const [Dialog, setDialog] = React.useState(() => lazyDialog(load))
  return (
    <DialogLoadBoundary open={open} onLoadError={onLoadError} onRetry={() => setDialog(() => lazyDialog(load))}>
      <React.Suspense fallback={null}>{children(Dialog)}</React.Suspense>
    </DialogLoadBoundary>
  )
}
