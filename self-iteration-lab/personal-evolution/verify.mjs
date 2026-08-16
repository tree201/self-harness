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
      name: 'Rejected by user',
      purpose: 'Exercise explicit user rejection.',
      code: { host: 'return { name: "rejected-by-user", apply() {} }' },
      currentPackageId: 'pkg-1',
      activeRun: { pluginRunId: 'run-1', packageId: 'pkg-1' },
    }],
    ['plugin-2/pkg-2', {
      name: 'Failed screening',
      purpose: 'Exercise automatic rejection.',
      code: { host: 'return { name: "failed-screening", apply() {} }' },
      currentPackageId: 'pkg-2',
      activeRun: { pluginRunId: 'run-2', packageId: 'pkg-2' },
    }],
    ['plugin-3/pkg-3', {
      name: 'Safe helper',
      purpose: 'Exercise automatic acceptance.',
      code: { host: 'return { name: "safe-helper", apply() {} }' },
      currentPackageId: 'pkg-3',
      activeRun: { pluginRunId: 'run-3', packageId: 'pkg-3' },
    }],
    ['plugin-4/pkg-4', {
      name: 'Filesystem helper',
      purpose: 'Exercise mandatory user review.',
      code: { host: 'const fs = await import("node:fs/promises"); return { name: "filesystem-helper", apply() { void fs } }' },
      currentPackageId: 'pkg-4',
      activeRun: { pluginRunId: 'run-4', packageId: 'pkg-4' },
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
        return { pluginId, packageId, ...value }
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

function screening(overrides = {}) {
  return {
    successfulTrials: 3,
    failedTrials: 0,
    functional: true,
    beneficial: true,
    novel: true,
    reversible: true,
    sideEffects: 'none',
    declaredRisk: 'low',
    evidence: 'Three real tasks completed with fewer repeated steps.',
    ...overrides,
  }
}

const directory = await mkdtemp(join(tmpdir(), 'personal-evolution-'))
const statePath = join(directory, 'state.json')
try {
  const human = agentWith('user', 'Please investigate this task.')
  const ctx = context(human)
  const controller = new PersonalEvolutionController(ctx, statePath, 3)

  const userRejected = await controller.propose(human, 'plugin-1', 'pkg-1')
  await assert.rejects(
    controller.decide(agentWith('plugin', `accept ${userRejected.id}`), userRejected.id, 'accepted'),
    /user must explicitly accept/,
  )
  human.session.events[1].data.content[0].text = `不要拒绝 ${userRejected.id}`
  await assert.rejects(
    controller.decide(human, userRejected.id, 'rejected'),
    /user must explicitly reject/,
  )
  human.session.events[1].data.content[0].text = `请检查结果\n拒绝 ${userRejected.id}`
  const userRejectedVerdict = await controller.decide(human, userRejected.id, 'rejected')
  assert.equal(userRejectedVerdict.decisionSource, 'user')
  assert.equal(userRejectedVerdict.decisionReason, `拒绝 ${userRejected.id}`)
  assert.deepEqual(ctx.removed, ['plugin-1'])
  await assert.rejects(
    controller.propose(human, 'plugin-1', 'pkg-1'),
    /same implementation already exists/,
  )

  const failed = await controller.propose(human, 'plugin-2', 'pkg-2')
  assert.throws(
    () => controller.screen(failed.id, screening({ successfulTrials: -1 })),
    /successful trial count must be a non-negative integer/,
  )
  const failedVerdict = await controller.screen(failed.id, screening({ beneficial: false }))
  assert.equal(failedVerdict.status, 'rejected')
  assert.equal(failedVerdict.decisionSource, 'agent')
  assert.equal(failedVerdict.screening.outcome, 'rejected')
  assert.deepEqual(ctx.removed, ['plugin-1', 'plugin-2'])

  const safe = await controller.propose(human, 'plugin-3', 'pkg-3')
  const observing = await controller.screen(safe.id, screening({ successfulTrials: 2 }))
  assert.equal(observing.status, 'trial')
  assert.equal(observing.screening.outcome, 'observing')
  assert.equal(observing.decisionSource, undefined)
  const safeVerdict = await controller.screen(safe.id, screening())
  assert.equal(safeVerdict.status, 'accepted')
  assert.equal(safeVerdict.decisionSource, 'agent')
  assert.deepEqual(safeVerdict.screening.sourceRisks, [])

  const risky = await controller.propose(human, 'plugin-4', 'pkg-4')
  const recommendation = await controller.screen(risky.id, screening())
  assert.equal(recommendation.status, 'recommended')
  assert.equal(recommendation.decisionSource, undefined)
  assert.deepEqual(recommendation.screening.sourceRisks, ['filesystem'])
  human.session.events[1].data.content[0].text = `keep ${risky.id}`
  const acceptedRecommendation = await controller.decide(human, risky.id, 'accepted')
  assert.equal(acceptedRecommendation.status, 'accepted')
  assert.equal(acceptedRecommendation.decisionSource, 'user')

  const stored = JSON.parse(await readFile(statePath, 'utf8'))
  assert.equal(stored.version, 1)
  assert.deepEqual(
    stored.candidates.map(candidate => candidate.status),
    ['rejected', 'rejected', 'accepted', 'accepted'],
  )

  const resumedAgent = agentWith('user')
  const resumedCtx = context(resumedAgent)
  const resumed = new PersonalEvolutionController(resumedCtx, statePath, 3)
  await resumed.restore(resumedAgent)
  assert.deepEqual(resumedCtx.definitions.map(item => item.name), ['Safe helper', 'Filesystem helper'])
  assert.equal(resumedCtx.runs.length, 2)
  assert.ok(resumedCtx.runs.every(item => item.mode === 'run'))

  const corruptPath = join(directory, 'corrupt.json')
  const corruptSource = 'return { name: "corrupt", apply() {} }'
  await writeFile(corruptPath, JSON.stringify({
    version: 1,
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
      decisionSource: 'agent',
      decisionReason: 'Accepted before tampering.',
    }],
  }))
  const corrupt = new PersonalEvolutionController(context(resumedAgent), corruptPath, 3)
  await assert.rejects(corrupt.list(), /candidate is malformed/)

  const oldPath = join(directory, 'old.json')
  await writeFile(oldPath, JSON.stringify({ version: 0, nextCandidate: 1, candidates: [] }))
  const old = new PersonalEvolutionController(context(resumedAgent), oldPath, 3)
  await assert.rejects(old.list(), /state is malformed/)

  console.log('PASS two-level personal evolution controller')
} finally {
  await rm(directory, { recursive: true, force: true })
}
