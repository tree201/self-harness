import assert from 'node:assert/strict'
import { Context } from '../vendor/cordis/lib/index.js'

const ctx = new Context()
const definitions = new Map()
let activeRun
let nextPackageId = 1
const trace = []

function inspect() {
  return {
    definitions: [...definitions.values()].map(definition => ({
      packageId: definition.packageId,
      version: definition.version,
    })),
    active: activeRun && {
      packageId: activeRun.packageId,
      version: activeRun.version,
      effects: activeRun.fiber.getEffects().map(effect => effect.label),
    },
    serviceVersion: ctx.get('iterationCapability')?.version,
  }
}

function define(version) {
  const packageId = `pkg-${nextPackageId++}`
  const definition = {
    packageId,
    version,
    plugin(pluginCtx) {
      pluginCtx.provide('iterationCapability', {
        version,
        execute(input) {
          return `${version}:${input}`
        },
      })
      pluginCtx.on('iteration/probe', (input) => {
        trace.push(`${version}:event:${input}`)
      })
      pluginCtx.effect(() => {
        trace.push(`${version}:start`)
        return () => {
          trace.push(`${version}:stop`)
        }
      }, `iteration-${version}`)
    },
  }
  definitions.set(packageId, definition)
  return packageId
}

async function run(packageId) {
  const definition = definitions.get(packageId)
  assert.ok(definition, `unknown package: ${packageId}`)
  assert.equal(activeRun, undefined, 'stop the active Fiber before running another version')

  const fiber = ctx.plugin(definition.plugin)
  await fiber.await()
  activeRun = { ...definition, fiber }
  return fiber
}

async function stop() {
  assert.ok(activeRun, 'no active Fiber')
  const previous = activeRun
  activeRun = undefined
  await previous.fiber.dispose()
}

function undefine(packageId) {
  assert.notEqual(activeRun?.packageId, packageId, 'cannot undefine an active Package')
  assert.equal(definitions.delete(packageId), true, `unknown package: ${packageId}`)
}

function verifyCapability(version, input) {
  const capability = ctx.get('iterationCapability')
  assert.ok(capability, 'dynamic capability is not installed')
  assert.equal(capability.version, version)
  assert.equal(capability.execute(input), `${version}:${input}`)
  ctx.emit('iteration/probe', input)
}

console.log('1. inspect empty runtime')
assert.deepEqual(inspect(), {
  definitions: [],
  active: undefined,
  serviceVersion: undefined,
})

console.log('2. define and run v1')
const v1 = define('v1')
const v1Fiber = await run(v1)
verifyCapability('v1', 'alpha')
assert.equal(v1Fiber.uid === null, false)
assert.deepEqual(inspect(), {
  definitions: [{ packageId: v1, version: 'v1' }],
  active: {
    packageId: v1,
    version: 'v1',
    effects: [
      'ctx.provide("iterationCapability")',
      'ctx.on("iteration/probe")',
      'iteration-v1',
    ],
  },
  serviceVersion: 'v1',
})

console.log('3. stop v1 and prove Fiber disposal removed every contribution')
await stop()
assert.equal(v1Fiber.uid, null)
assert.equal(ctx.get('iterationCapability'), undefined)
ctx.emit('iteration/probe', 'after-v1-stop')
assert.deepEqual(trace, ['v1:start', 'v1:event:alpha', 'v1:stop'])

console.log('4. define and run v2')
const v2 = define('v2')
const v2Fiber = await run(v2)
verifyCapability('v2', 'beta')
assert.equal(v2Fiber.uid === null, false)
assert.equal(ctx.get('iterationCapability').version, 'v2')

console.log('5. stop v2, then undefine both immutable Packages')
await stop()
assert.equal(v2Fiber.uid, null)
assert.equal(ctx.get('iterationCapability'), undefined)
ctx.emit('iteration/probe', 'after-v2-stop')
undefine(v1)
undefine(v2)
assert.deepEqual(inspect(), {
  definitions: [],
  active: undefined,
  serviceVersion: undefined,
})
assert.deepEqual(trace, [
  'v1:start',
  'v1:event:alpha',
  'v1:stop',
  'v2:start',
  'v2:event:beta',
  'v2:stop',
])

console.log('\nPASS: inspect → define v1 → run → verify → stop → define v2 → run → verify → stop → undefine')
console.log(JSON.stringify({ trace, final: inspect() }, null, 2))
