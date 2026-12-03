import assert from "node:assert/strict"
import { test } from "node:test"
import { DialogLoadBoundary, DialogLoadError, loadDialogModule } from "@/components/schedule/lazy-dialog"

function boundary(open: boolean) {
  const calls = { loadError: 0, retry: 0, states: [] as unknown[] }
  const props = { open, onLoadError: () => { calls.loadError++ }, onRetry: () => { calls.retry++ }, children: "dialog" }
  const instance = new DialogLoadBoundary(props)
  instance.setState = ((state: unknown) => { calls.states.push(state) }) as typeof instance.setState
  return { instance, props, calls }
}

test("a dialog whose code fails to download is a load error, and one that loads is used as is", async () => {
  const failure = new TypeError("Failed to fetch dynamically imported module")
  await assert.rejects(loadDialogModule(() => Promise.reject(failure)), (error: unknown) => error instanceof DialogLoadError && error.cause === failure)
  const Dialog = () => null
  assert.deepEqual(await loadDialogModule(() => Promise.resolve(Dialog)), { default: Dialog })
})

test("a failed download while the page loads renders nothing and leaves the page alone", () => {
  const { instance, calls } = boundary(false)
  instance.state = DialogLoadBoundary.getDerivedStateFromError(new DialogLoadError(new Error("offline")))
  instance.componentDidCatch(instance.state.error!)
  assert.equal(instance.render(), null)
  assert.equal(calls.loadError, 0)
})

test("opening the dialog after a failed download tries again", () => {
  const { instance, props, calls } = boundary(true)
  instance.state = { error: new DialogLoadError(new Error("offline")) }
  instance.componentDidUpdate({ ...props, open: false })
  assert.equal(calls.retry, 1)
  assert.deepEqual(calls.states, [{ error: null }])
})

test("a failed download while the visitor is opening the dialog says so", () => {
  const { instance, calls } = boundary(true)
  instance.componentDidCatch(new DialogLoadError(new Error("offline")))
  assert.equal(calls.loadError, 1)
})

test("any other error still reaches the page's error screen", () => {
  const { instance, calls } = boundary(true)
  const bug = new Error("bug in the dialog")
  instance.state = DialogLoadBoundary.getDerivedStateFromError(bug)
  instance.componentDidCatch(bug)
  assert.equal(calls.loadError, 0)
  assert.throws(() => instance.render(), bug)
})
