import { createHash, randomBytes } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { CordisDynamicPackageId, CordisDynamicPluginId } from '@deepseek-ai/dsh-cordis-host-runner'
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'personal-evolution'
export const inject = ['agents', 'dynamicCordisRunner', 'systemPrompt', 'tools']

const EMPTY_STATE = Object.freeze({ version: 0, nextCandidate: 1, candidates: [] })

function sourceHash(source) {
  return createHash('sha256').update(source).digest('hex')
}

function candidateSnapshot(candidate) {
  return {
    id: candidate.id,
    name: candidate.name,
    purpose: candidate.purpose,
    status: candidate.status,
    sourceHash: candidate.sourceHash,
    createdAt: candidate.createdAt,
    decidedAt: candidate.decidedAt,
    decisionReason: candidate.decisionReason,
  }
}

function validateState(value) {
  if (value === null || typeof value !== 'object' || value.version !== 0
    || !Number.isSafeInteger(value.nextCandidate) || value.nextCandidate < 1
    || !Array.isArray(value.candidates)) {
    throw new Error('personal evolution state is malformed')
  }
  const ids = new Set()
  const hashes = new Set()
  for (const candidate of value.candidates) {
    if (candidate === null || typeof candidate !== 'object'
      || typeof candidate.id !== 'string' || ids.has(candidate.id)
      || typeof candidate.name !== 'string' || candidate.name.length === 0
      || typeof candidate.purpose !== 'string' || candidate.purpose.length === 0
      || typeof candidate.hostCode !== 'string' || candidate.hostCode.length === 0
      || typeof candidate.sourceHash !== 'string' || hashes.has(candidate.sourceHash)
      || candidate.sourceHash !== sourceHash(candidate.hostCode)
      || !['trial', 'accepted', 'rejected'].includes(candidate.status)
      || !Number.isSafeInteger(candidate.createdAt) || candidate.createdAt < 0
      || (candidate.status === 'trial'
        ? candidate.decidedAt !== undefined || candidate.decisionReason !== undefined
        : !Number.isSafeInteger(candidate.decidedAt) || candidate.decidedAt < candidate.createdAt
          || typeof candidate.decisionReason !== 'string'
          || candidate.decisionReason.trim().length === 0)) {
      throw new Error('personal evolution candidate is malformed')
    }
    ids.add(candidate.id)
    hashes.add(candidate.sourceHash)
  }
  return value
}

async function readState(path) {
  try {
    return validateState(JSON.parse(await readFile(path, 'utf8')))
  } catch (error) {
    if (error?.code === 'ENOENT') return structuredClone(EMPTY_STATE)
    throw error
  }
}

async function writeState(path, state) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  const temporary = `${path}.${randomBytes(6).toString('hex')}.tmp`
  try {
    await writeFile(temporary, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600, flag: 'wx' })
    await rename(temporary, path)
  } catch (error) {
    await rm(temporary, { force: true })
    throw error
  }
}

function currentTurnHumanText(ctx, agent) {
  if (!ctx.agents.roots().includes(agent)) return undefined
  const events = agent.session.events
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (event?.type === 'turn/end') return undefined
    if (event?.type === 'turn/start') {
      const messages = events.slice(index + 1).filter(candidate =>
        candidate.type === 'user/message' && candidate.data.source.kind === 'user')
      if (messages.length === 0) return undefined
      return messages.flatMap(message => message.data.content)
        .filter(block => block.type === 'text')
        .map(block => block.text)
        .join('\n')
    }
  }
  return undefined
}

function explicitVerdictLine(text, candidateId, decision) {
  const escapedId = candidateId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const verbs = decision === 'accepted'
    ? 'accept|approve|keep|接受|保留|同意'
    : 'reject|decline|remove|拒绝|淘汰|删除'
  const pattern = new RegExp(`^(?:${verbs})\\s+${escapedId}$`, 'iu')
  return text.split(/\r?\n/u).map(line => line.trim()).find(line => pattern.test(line))
}

export class PersonalEvolutionController {
  constructor(ctx, statePath) {
    this.ctx = ctx
    this.statePath = statePath
    this.statePromise = readState(statePath)
    this.tail = Promise.resolve()
    this.restorePromise = undefined
    this.runtimeCandidates = new Map()
  }

  list() {
    return this.statePromise.then(state => state.candidates.map(candidateSnapshot))
  }

  propose(agent, pluginIdValue, packageIdValue) {
    return this.enqueue(async (state) => {
      const pluginId = CordisDynamicPluginId(pluginIdValue)
      const packageId = CordisDynamicPackageId(packageIdValue)
      const inspected = this.ctx.dynamicCordisRunner.inspectPackage(agent, pluginId, packageId)
      if (inspected.code.host === undefined || inspected.code.client !== undefined) {
        throw new Error('only Host-only dynamic Packages can become personal evolution candidates')
      }
      if (inspected.currentPackageId !== packageId || inspected.activeRun?.packageId !== packageId) {
        throw new Error('the proposed Package must be the currently running version')
      }
      const hash = sourceHash(inspected.code.host)
      const existing = state.candidates.find(candidate => candidate.sourceHash === hash)
      if (existing !== undefined) {
        throw new Error(`the same implementation already exists as ${existing.id} (${existing.status})`)
      }
      const candidate = {
        id: `evo-${state.nextCandidate}`,
        name: inspected.name,
        purpose: inspected.purpose,
        hostCode: inspected.code.host,
        sourceHash: hash,
        status: 'trial',
        createdAt: Date.now(),
      }
      state.nextCandidate += 1
      state.candidates.push(candidate)
      await writeState(this.statePath, state)
      this.runtimeCandidates.set(candidate.id, { agent, pluginId })
      return candidateSnapshot(candidate)
    })
  }

  decide(agent, candidateId, decision) {
    const humanText = currentTurnHumanText(this.ctx, agent)
    const verdictLine = humanText === undefined
      ? undefined
      : explicitVerdictLine(humanText, candidateId, decision)
    if (verdictLine === undefined) {
      return Promise.reject(new Error(
        `the user must explicitly ${decision === 'accepted' ? 'accept' : 'reject'} ${candidateId} in the current turn`,
      ))
    }
    return this.enqueue(async (state) => {
      const candidate = state.candidates.find(item => item.id === candidateId)
      if (candidate === undefined) throw new Error(`unknown evolution candidate ${candidateId}`)
      if (candidate.status !== 'trial') {
        throw new Error(`evolution candidate ${candidateId} is already ${candidate.status}`)
      }
      candidate.status = decision
      candidate.decidedAt = Date.now()
      candidate.decisionReason = verdictLine
      await writeState(this.statePath, state)
      if (decision === 'rejected') {
        const runtime = this.runtimeCandidates.get(candidate.id)
        if (runtime !== undefined) {
          await this.ctx.dynamicCordisRunner.undefine(runtime.agent, runtime.pluginId)
          this.runtimeCandidates.delete(candidate.id)
        }
      }
      return candidateSnapshot(candidate)
    })
  }

  restore(agent) {
    this.restorePromise ??= this.statePromise.then(async (state) => {
      for (const candidate of state.candidates) {
        if (candidate.status !== 'accepted') continue
        const receipt = this.ctx.dynamicCordisRunner.define({
          sessionId: agent.id,
          plugin: { kind: 'new', idPrefix: 'evo' },
          name: candidate.name,
          purpose: candidate.purpose,
          code: { host: candidate.hostCode },
        })
        const result = await this.ctx.dynamicCordisRunner.run(
          agent,
          receipt.pluginId,
          receipt.packageId,
          'run',
        )
        if (!result.ok) {
          throw new Error(`failed to restore ${candidate.id}: ${result.message}`)
        }
        this.runtimeCandidates.set(candidate.id, { agent, pluginId: receipt.pluginId })
      }
    })
    return this.restorePromise
  }

  enqueue(operation) {
    const result = this.tail.then(async () => {
      const state = await this.statePromise
      return operation(state)
    })
    this.tail = result.then(() => undefined, () => undefined)
    return result
  }
}

export function apply(ctx, config = {}) {
  const statePath = resolve(config.stateFile ?? './.self-iteration/personal-evolution.json')
  const controller = new PersonalEvolutionController(ctx, statePath)

  ctx.systemPrompt.section({
    name: 'personal-evolution',
    order: 116,
    text: 'Use evolution_list before proposing a durable improvement. evolution_propose may register only a currently running Host-only Cordis Package. Only a direct user request can accept or reject a candidate. Rejected implementations must not be proposed again.',
  })

  ctx.on('agent/pre-step', async ({ agent }, next) => {
    if (ctx.agents.roots().includes(agent)) await controller.restore(agent)
    return next()
  })

  ctx.tools.register(defineTool({
    name: 'evolution_list',
    description: 'List personal evolution candidates and their human verdicts. Call before proposing an improvement so rejected or accepted implementations are not repeated.',
    parameters: {},
    output: { schema: { type: 'json' } },
    execute: () => controller.list(),
  }))

  ctx.tools.register(defineTool({
    name: 'evolution_propose',
    description: 'Register the currently running Host-only dynamic Cordis Package as a trial candidate. This records the implementation but does not accept it.',
    parameters: {
      plugin_id: { type: 'string', required: true, description: 'Exact dynamic Plugin ID.' },
      package_id: { type: 'string', required: true, description: 'Exact currently running Package ID.' },
    },
    output: { schema: { type: 'json' } },
    execute: (args, exec) => {
      if (exec.agent === undefined) throw new Error('evolution_propose requires an Agent-backed session')
      return controller.propose(exec.agent, args.plugin_id, args.package_id)
    },
  }))

  ctx.tools.register(defineTool({
    name: 'evolution_decide',
    description: 'Accept or reject one trial candidate only when the direct user writes a complete verdict command line. The controller records that user-authored command. Accepted Host components restore after restart; rejected runtime components are removed and their implementation remains blocked from reproposal.',
    parameters: {
      candidate_id: { type: 'string', required: true, description: 'Exact candidate ID returned by evolution_list or evolution_propose.' },
      decision: { type: 'string', required: true, enum: ['accepted', 'rejected'] },
    },
    output: { schema: { type: 'json' } },
    execute: (args, exec) => {
      if (exec.agent === undefined) throw new Error('evolution_decide requires an Agent-backed session')
      return controller.decide(exec.agent, args.candidate_id, args.decision)
    },
  }))
}
