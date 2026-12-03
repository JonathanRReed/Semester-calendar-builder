import assert from "node:assert/strict"
import { test } from "node:test"
import { createLatestRequests, type FileRequest } from "@/lib/latest-request"

// The same steps the Manage Data menu takes for a backup file: once the file is read,
// a partial backup asks first and a whole one restores at once. Every write checks
// that no later file was picked.
function picker() {
  const requests = createLatestRequests()
  const writes: string[] = []
  const prompts = new Map<string, () => void>()
  const dismissed: string[] = []

  const pick = (name: string) => {
    const request = requests.next()
    return {
      request,
      /** The file finished reading. */
      read: (partial: boolean) => afterRead(name, request, partial),
    }
  }
  const afterRead = (name: string, request: FileRequest, partial: boolean) => {
    if (!request.isLatest()) return
    const restore = () => {
      if (!request.isLatest()) return
      writes.push(name)
    }
    if (partial) {
      prompts.set(name, restore)
      request.onReplaced(() => {
        prompts.delete(name)
        dismissed.push(name)
      })
    } else restore()
  }
  return { pick, writes, prompts, dismissed }
}

test("an earlier backup's prompt can't replace a later restore", () => {
  const { pick, writes, prompts, dismissed } = picker()
  pick("a.json").read(true)
  const confirmA = prompts.get("a.json")
  assert.ok(confirmA)
  pick("b.json").read(false)
  assert.deepEqual(writes, ["b.json"])
  // Picking B closed A's prompt; a click that still lands on it writes nothing.
  assert.deepEqual(dismissed, ["a.json"])
  assert.equal(prompts.has("a.json"), false)
  confirmA()
  assert.deepEqual(writes, ["b.json"])
})

test("an earlier file that finishes reading after a later restore is ignored", () => {
  const { pick, writes, prompts } = picker()
  const a = pick("a.json")
  pick("b.json").read(false)
  a.read(true)
  a.read(false)
  assert.deepEqual(writes, ["b.json"])
  assert.equal(prompts.size, 0)
})

test("the latest file still restores, and its own prompt stays until a later pick", () => {
  const { pick, writes, prompts, dismissed } = picker()
  pick("a.json").read(true)
  assert.deepEqual(dismissed, [])
  prompts.get("a.json")?.()
  assert.deepEqual(writes, ["a.json"])
})

test("a cleanup added after a later pick runs at once", () => {
  const requests = createLatestRequests()
  const first = requests.next()
  requests.next()
  let ran = 0
  first.onReplaced(() => ran++)
  assert.equal(ran, 1)
  assert.equal(first.isLatest(), false)
})
