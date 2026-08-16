import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PersonalEvolutionController } from './plugin.mjs'

function agentWith(sourceKind, text = '') {
  return {
    id: 'session-1',
    session: {
      events: [
        { type: 'turn/start' },
        {
          type: 'user/message',
          data: { source: { kind: sourceKind }, content: [{ type: 'text', text }] },
        },
      ],
    },
  }
}

function context(agent) {
  const definitions = []
  const runs = []
  const removed = []
  const packages = new Map([
    ['plugin-1/pkg-1', {
      pluginId: 'plugin-1',
      packageId: 'pkg-1',
      name: 'Fast lookup',
      purpose: 'Reduce repeated lookup work.',
      code: { host: 'return { name: "fast-lookup", apply() {} }' },
      currentPackageId: 'pkg-1',
      activeRun: { pluginRunId: 'run-1', packageId: 'pkg-1' },
    }],
    ['plugin-2/pkg-2', {
      pluginId: 'plugin-2',
      packageId: 'pkg-2',
      name: 'Accepted helper',
      purpose: 'Keep an accepted behavior.',
      code: { host: 'return { name: "accepted-helper", apply() {} }' },
      currentPackageId: 'pkg-2',
      activeRun: { pluginRunId: 'run-2', packageId: 'pkg-2' },
    }],
  ])
  let next = 10
  return {
    definitions,
    runs,
    removed,
    agents: { roots: () => [agent] },
    dynamicCordisRunner: {
      inspectPackage(_agent, pluginId, packageId) {
        const value = packages.get(`${pluginId}/${packageId}`)
        if (value === undefined) throw new Error('missing fixture package')
        return value
      },
      define(request) {
        definitions.push(request)
        return { pluginId: `restored-${next}`, packageId: `pkg-${next++}` }
      },
      async run(_agent, pluginId, packageId, mode) {
        runs.push({ pluginId, packageId, mode })
        return { ok: true, status: 'running', pluginId, packageId, pluginRunId: 'run-restored', mode, waitingFor: [] }
      },
      async undefine(_agent, pluginId) {
        removed.push(pluginId)
        return { ok: true, wasRunning: true }
      },
    },
  }
}

const directory = await mkdtemp(join(tmpdir(), 'personal-evolution-'))
const statePath = join(directory, 'state.json')
try {
  const human = agentWith('user', 'Please investigate this task.')
  const ctx = context(human)
  const controller = new PersonalEvolutionController(ctx, statePath)

  const rejected = await controller.propose(human, 'plugin-1', 'pkg-1')
  assert.equal(rejected.status, 'trial')
  await assert.rejects(
    controller.decide(agentWith('plugin', `accept ${rejected.id}`), rejected.id, 'accepted'),
    /user must explicitly accept/,
  )
  await assert.rejects(
    controller.decide(human, rejected.id, 'rejected'),
    /user must explicitly reject/,
  )
  human.session.events[1].data.content[0].text = `不要拒绝 ${rejected.id}`
  await assert.rejects(
    controller.decide(human, rejected.id, 'rejected'),
    /user must explicitly reject/,
  )
  human.session.events[1].data.content[0].text = `请检查结果\n拒绝 ${rejected.id}`
  const rejectedVerdict = await controller.decide(human, rejected.id, 'rejected')
  assert.equal(rejectedVerdict.status, 'rejected')
  assert.equal(rejectedVerdict.decisionReason, `拒绝 ${rejected.id}`)
  assert.deepEqual(ctx.removed, ['plugin-1'])
  await assert.rejects(
    controller.propose(human, 'plugin-1', 'pkg-1'),
    /same implementation already exists/,
  )

  const accepted = await controller.propose(human, 'plugin-2', 'pkg-2')
  human.session.events[1].data.content[0].text = `keep ${accepted.id}`
  const acceptedVerdict = await controller.decide(human, accepted.id, 'accepted')
  assert.equal(acceptedVerdict.status, 'accepted')

  const stored = JSON.parse(await readFile(statePath, 'utf8'))
  assert.deepEqual(stored.candidates.map(candidate => candidate.status), ['rejected', 'accepted'])
  assert.equal(stored.candidates[0].decisionReason, `拒绝 ${rejected.id}`)
  assert.equal(stored.candidates[1].decisionReason, `keep ${accepted.id}`)

  const resumedAgent = agentWith('user')
  const resumedCtx = context(resumedAgent)
  const resumed = new PersonalEvolutionController(resumedCtx, statePath)
  await resumed.restore(resumedAgent)
  assert.equal(resumedCtx.definitions.length, 1)
  assert.equal(resumedCtx.definitions[0].name, 'Accepted helper')
  assert.equal(resumedCtx.definitions[0].code.host, 'return { name: "accepted-helper", apply() {} }')
  assert.equal(resumedCtx.runs.length, 1)
  assert.equal(resumedCtx.runs[0].mode, 'run')

  const corruptPath = join(directory, 'corrupt.json')
  const corruptSource = 'return { name: "corrupt", apply() {} }'
  await writeFile(corruptPath, JSON.stringify({
    version: 0,
    nextCandidate: 2,
    candidates: [{
      id: 'evo-1',
      name: 'Corrupt',
      purpose: 'Must not restore tampered source.',
      hostCode: corruptSource,
      sourceHash: createHash('sha256').update('different source').digest('hex'),
      status: 'accepted',
      createdAt: 1,
      decidedAt: 2,
      decisionReason: 'Accepted before tampering.',
    }],
  }))
  const corrupt = new PersonalEvolutionController(context(resumedAgent), corruptPath)
  await assert.rejects(corrupt.list(), /candidate is malformed/)

  console.log('PASS personal evolution controller')
} finally {
  await rm(directory, { recursive: true, force: true })
}
