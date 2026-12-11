"use client"

import * as React from "react"

/** The code for a dialog could not be downloaded. Any other error is a real bug. */
export class DialogLoadError extends Error {
  constructor(cause: unknown) {
    super("The dialog code could not be loaded.", { cause })
    this.name = "DialogLoadError"
  }
}

// What a failed download looks like. Turbopack and webpack name their error ChunkLoadError.
// A browser's own import() fails with one of these messages (Chrome and Edge, Firefox, Safari).
const MODULE_FETCH_FAILED = /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed/i

/** True when the dialog's code could not be downloaded, not when it downloaded and then threw. */
export function isChunkLoadFailure(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false
  const { name, message } = error as { name?: unknown; message?: unknown }
  return name === "ChunkLoadError" || (typeof message === "string" && MODULE_FETCH_FAILED.test(message))
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- any dialog component
type AnyComponent = React.ComponentType<any>

/**
 * The module shape React.lazy wants. A failed download becomes a DialogLoadError. Any other
 * rejection, such as a module that throws while it runs, is passed on as it is, so it reaches
 * the page's error screen instead of being reported as a connection problem.
 */
export function loadDialogModule<C extends AnyComponent>(load: () => Promise<C>): Promise<{ default: C }> {
  return load().then(
    (component) => ({ default: component }),
    (error: unknown) => {
      throw isChunkLoadFailure(error) ? new DialogLoadError(error) : error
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
 * A lazily loaded dialog that survives a failed download. Closed dialogs stay unmounted
 * until first opened so their chunks do not load on startup. Once opened, the dialog stays
 * mounted across close transitions so focus restoration works cleanly. Opening again after
 * a failed download tries a fresh copy, and a failure while open calls onLoadError. Any
 * other error goes on to the page's own error screen.
 */
export class LazyDialog<C extends AnyComponent> extends React.Component<LazyDialogProps<C>, LazyDialogState<C>> {
  private hasOpened: boolean

  constructor(props: LazyDialogProps<C>) {
    super(props)
    this.hasOpened = props.open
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

  componentDidMount() {
    if (this.props.open) this.hasOpened = true
  }

  componentDidUpdate() {
    if (this.props.open) this.hasOpened = true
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
    if (!this.props.open && !this.hasOpened) return null
    return <React.Suspense fallback={null}>{this.props.children(Dialog)}</React.Suspense>
  }
}
