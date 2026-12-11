import assert from "node:assert/strict"
import { test } from "node:test"
import { DialogLoadError, LazyDialog, isChunkLoadFailure, loadDialogModule } from "@/components/schedule/lazy-dialog"

const Editor = () => null
const offline = () => new DialogLoadError(new TypeError("Failed to fetch dynamically imported module"))

function dialog(open: boolean) {
  const calls = { loadError: 0 }
  const props = { load: () => Promise.resolve(Editor), open, onLoadError: () => { calls.loadError++ }, children: () => "dialog" }
  return { instance: new LazyDialog(props), props, calls }
}

const chunkError = (message: string) => Object.assign(new Error(message), { name: "ChunkLoadError" })

test("a dialog whose code fails to download is a load error, and one that loads is used as is", async () => {
  const failures = [
    // Turbopack, as Next 16 builds it, and webpack.
    chunkError("Failed to load chunk /_next/static/chunks/abc.js from module 123: TypeError: Failed to fetch"),
    chunkError("Loading chunk 42 failed."),
    // A browser's own import(): Chrome, Firefox, Safari.
    new TypeError("Failed to fetch dynamically imported module: https://example.com/a.js"),
    new TypeError("error loading dynamically imported module: https://example.com/a.js"),
    new TypeError("Importing a module script failed."),
  ]
  for (const failure of failures) {
    assert.equal(isChunkLoadFailure(failure), true, failure.message)
    await assert.rejects(loadDialogModule(() => Promise.reject(failure)), (error: unknown) => error instanceof DialogLoadError && error.cause === failure)
  }
  assert.deepEqual(await loadDialogModule(() => Promise.resolve(Editor)), { default: Editor })
})

test("a dialog module that throws while it runs is a bug, not a load error", async () => {
  for (const bug of [new ReferenceError("editorState is not defined"), new TypeError("Cannot read properties of undefined (reading 'map')"), new Error("Failed to save"), "a thrown string"]) {
    assert.equal(isChunkLoadFailure(bug), false, String(bug))
    await assert.rejects(loadDialogModule(() => Promise.reject(bug)), (error: unknown) => error === bug)
  }
  // It reaches the page's error screen even while the dialog is closed.
  const { instance, calls } = dialog(false)
  const bug = new ReferenceError("editorState is not defined")
  const rejected = await loadDialogModule(() => Promise.reject(bug)).then(() => assert.fail("expected a rejection"), (error: unknown) => error as Error)
  Object.assign(instance.state, LazyDialog.getDerivedStateFromError(rejected))
  instance.componentDidCatch(rejected)
  assert.equal(calls.loadError, 0)
  assert.throws(() => instance.render(), bug)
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

test("a closed dialog stays unmounted until first opened, then stays mounted when closed", () => {
  let rendered = 0
  let loaded = 0
  const props = {
    load: () => {
      loaded++
      return Promise.resolve(Editor)
    },
    open: false,
    onLoadError: () => {},
    children: () => {
      rendered++
      return "dialog"
    },
  }
  const instance = new LazyDialog(props)
  assert.equal(instance.render(), null)
  assert.equal(rendered, 0)
  assert.equal(loaded, 0)

  Object.assign(instance, { props: { ...props, open: true } })
  assert.notEqual(instance.render(), null)
  assert.equal(rendered, 1)
  instance.componentDidUpdate()

  Object.assign(instance, { props: { ...props, open: false } })
  assert.notEqual(instance.render(), null)
  assert.equal(rendered, 2)
})
