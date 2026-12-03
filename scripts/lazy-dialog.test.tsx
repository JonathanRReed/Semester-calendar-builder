import assert from "node:assert/strict"
import { test } from "node:test"
import { DialogLoadError, LazyDialog, loadDialogModule } from "@/components/schedule/lazy-dialog"

const Editor = () => null
const offline = () => new DialogLoadError(new TypeError("Failed to fetch dynamically imported module"))

function dialog(open: boolean) {
  const calls = { loadError: 0 }
  const props = { load: () => Promise.resolve(Editor), open, onLoadError: () => { calls.loadError++ }, children: () => "dialog" }
  return { instance: new LazyDialog(props), props, calls }
}

test("a dialog whose code fails to download is a load error, and one that loads is used as is", async () => {
  const failure = new TypeError("Failed to fetch dynamically imported module")
  await assert.rejects(loadDialogModule(() => Promise.reject(failure)), (error: unknown) => error instanceof DialogLoadError && error.cause === failure)
  assert.deepEqual(await loadDialogModule(() => Promise.resolve(Editor)), { default: Editor })
})

test("a failed download while the page loads renders nothing and leaves the page alone", () => {
  const { instance, calls } = dialog(false)
  const error = offline()
  Object.assign(instance.state, LazyDialog.getDerivedStateFromError(error))
  instance.componentDidCatch(error)
  assert.equal(instance.render(), null)
  assert.equal(calls.loadError, 0)
})

test("opening the dialog after a failed download downloads it again", () => {
  const { instance, props } = dialog(false)
  const first = instance.state.Dialog
  Object.assign(instance.state, LazyDialog.getDerivedStateFromError(offline()))
  const next = LazyDialog.getDerivedStateFromProps({ ...props, open: true }, instance.state)
  assert.equal(next?.error, null)
  assert.equal(next?.wasOpen, true)
  assert.ok(next?.Dialog && next.Dialog !== first)
  // A dialog that loaded keeps its component when it opens and closes.
  const { instance: loaded, props: loadedProps } = dialog(false)
  assert.deepEqual(LazyDialog.getDerivedStateFromProps({ ...loadedProps, open: true }, loaded.state), { wasOpen: true })
})

test("a failed download while the visitor is opening the dialog says so", () => {
  const { instance, calls } = dialog(true)
  instance.componentDidCatch(offline())
  assert.equal(calls.loadError, 1)
})

test("any other error still reaches the page's error screen", () => {
  const { instance, calls } = dialog(true)
  const bug = new Error("bug in the dialog")
  Object.assign(instance.state, LazyDialog.getDerivedStateFromError(bug))
  instance.componentDidCatch(bug)
  assert.equal(calls.loadError, 0)
  assert.throws(() => instance.render(), bug)
})
