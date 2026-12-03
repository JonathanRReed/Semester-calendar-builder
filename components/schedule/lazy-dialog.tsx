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

interface LazyDialogProps<C extends AnyComponent> {
  load: () => Promise<C>
  open: boolean
  /** The visitor asked for the dialog and its code could not be loaded. Say so and close it. */
  onLoadError: () => void
  children: (Dialog: React.LazyExoticComponent<C>) => React.ReactNode
}

interface LazyDialogState<C extends AnyComponent> {
  Dialog: React.LazyExoticComponent<C>
  error: Error | null
  wasOpen: boolean
}

/**
 * A lazily loaded dialog that survives a failed download. The dialogs load while the page
 * loads; a failure then renders nothing and leaves the page alone. Opening the dialog later
 * downloads the code again, and a failure while it is open calls onLoadError. Any other
 * error goes on to the page's own error screen.
 */
export class LazyDialog<C extends AnyComponent> extends React.Component<LazyDialogProps<C>, LazyDialogState<C>> {
  constructor(props: LazyDialogProps<C>) {
    super(props)
    this.state = { Dialog: lazyDialog(props.load), error: null, wasOpen: props.open }
  }

  static getDerivedStateFromError(error: Error): Partial<LazyDialogState<AnyComponent>> {
    return { error }
  }

  static getDerivedStateFromProps(
    props: LazyDialogProps<AnyComponent>,
    state: LazyDialogState<AnyComponent>,
  ): Partial<LazyDialogState<AnyComponent>> | null {
    if (props.open === state.wasOpen) return null
    // Opened again after a failed download: try a fresh download.
    if (props.open && state.error instanceof DialogLoadError) return { Dialog: lazyDialog(props.load), error: null, wasOpen: true }
    return { wasOpen: props.open }
  }

  componentDidCatch(error: Error) {
    if (error instanceof DialogLoadError && this.props.open) this.props.onLoadError()
  }

  render() {
    const { Dialog, error } = this.state
    if (error) {
      if (!(error instanceof DialogLoadError)) throw error
      return null
    }
    return <React.Suspense fallback={null}>{this.props.children(Dialog)}</React.Suspense>
  }
}
