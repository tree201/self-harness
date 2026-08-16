import { createHash, randomBytes } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { CordisDynamicPackageId, CordisDynamicPluginId } from '@deepseek-ai/dsh-cordis-host-runner'
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'personal-evolution'
export const inject = ['agents', 'dynamicCordisRunner', 'systemPrompt', 'tools']

const EMPTY_STATE = Object.freeze({ version: 1, nextCandidate: 1, candidates: [] })
const SOURCE_RISK_PATTERNS = [
  ['credentials', /process\.env|credential|api[_-]?key|secret|token/iu],
  ['filesystem', /node:fs|writeFile|appendFile|unlink|rename|chmod|mkdir|\brm\s*\(/u],
  ['network', /node:(?:http|https|net|tls|dns|dgram)|\bfetch\s*\(|WebSocket/iu],
  ['process', /node:child_process|\b(?:spawn|exec|fork)\s*\(/u],
  ['dynamic-code', /\beval\s*\(|\bFunction\s*\(/u],
]

function sourceHash(source) {
  return createHash('sha256').update(source).digest('hex')
}

function sourceRiskIndicators(source) {
  return SOURCE_RISK_PATTERNS.filter(([, pattern]) => pattern.test(source)).map(([name]) => name)
}

function candidateSnapshot(candidate) {
  return {
    id: candidate.id,
    name: candidate.name,
    purpose: candidate.purpose,
    status: candidate.status,
    sourceHash: candidate.sourceHash,
    createdAt: candidate.createdAt,
    screening: candidate.screening,
    decidedAt: candidate.decidedAt,
    decisionSource: candidate.decisionSource,
    decisionReason: candidate.decisionReason,
  }
}

function validScreening(screening, createdAt) {
  return screening !== null && typeof screening === 'object'
    && Number.isSafeInteger(screening.screenedAt) && screening.screenedAt >= createdAt
    && Number.isSafeInteger(screening.successfulTrials) && screening.successfulTrials >= 0
    && Number.isSafeInteger(screening.failedTrials) && screening.failedTrials >= 0
    && typeof screening.functional === 'boolean'
    && typeof screening.beneficial === 'boolean'
    && typeof screening.novel === 'boolean'
    && typeof screening.reversible === 'boolean'
    && ['none', 'low', 'medium', 'high'].includes(screening.sideEffects)
    && ['low', 'medium', 'high'].includes(screening.declaredRisk)
    && typeof screening.evidence === 'string' && screening.evidence.trim().length > 0
    && Array.isArray(screening.sourceRisks)
    && screening.sourceRisks.every(item => typeof item === 'string')
    && ['observing', 'accepted', 'recommended', 'rejected'].includes(screening.outcome)
    && typeof screening.summary === 'string' && screening.summary.trim().length > 0
}

function validateState(value) {
  if (value === null || typeof value !== 'object' || value.version !== 1
    || !Number.isSafeInteger(value.nextCandidate) || value.nextCandidate < 1
    || !Array.isArray(value.candidates)) {
    throw new Error('personal evolution state is malformed')
  }
  const ids = new Set()
  const hashes = new Set()
  for (const candidate of value.candidates) {
    const open = candidate?.status === 'trial' || candidate?.status === 'recommended'
    if (candidate === null || typeof candidate !== 'object'
      || typeof candidate.id !== 'string' || ids.has(candidate.id)
      || typeof candidate.name !== 'string' || candidate.name.length === 0
      || typeof candidate.purpose !== 'string' || candidate.purpose.length === 0
      || typeof candidate.hostCode !== 'string' || candidate.hostCode.length === 0
      || typeof candidate.sourceHash !== 'string' || hashes.has(candidate.sourceHash)
      || candidate.sourceHash !== sourceHash(candidate.hostCode)
      || !['trial', 'recommended', 'accepted', 'rejected'].includes(candidate.status)
      || !Number.isSafeInteger(candidate.createdAt) || candidate.createdAt < 0
      || (candidate.screening !== undefined && !validScreening(candidate.screening, candidate.createdAt))
      || (candidate.status === 'trial' && candidate.screening !== undefined
        && candidate.screening.outcome !== 'observing')
      || (candidate.status === 'recommended' && candidate.screening?.outcome !== 'recommended')
      || (candidate.decisionSource === 'agent' && candidate.screening?.outcome !== candidate.status)
      || (open
        ? candidate.decidedAt !== undefined || candidate.decisionSource !== undefined
          || candidate.decisionReason !== undefined
        : !Number.isSafeInteger(candidate.decidedAt) || candidate.decidedAt < candidate.createdAt
          || !['agent', 'user'].includes(candidate.decisionSource)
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
  constructor(ctx, statePath, minimumSuccessfulTrials) {
    if (!Number.isSafeInteger(minimumSuccessfulTrials) || minimumSuccessfulTrials < 1) {
      throw new Error('minimumSuccessfulTrials must be a positive integer')
    }
    this.ctx = ctx
    this.statePath = statePath
    this.minimumSuccessfulTrials = minimumSuccessfulTrials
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

  screen(candidateId, report) {
    if (!Number.isSafeInteger(report.successfulTrials) || report.successfulTrials < 0) {
      throw new Error('successful trial count must be a non-negative integer')
    }
    if (!Number.isSafeInteger(report.failedTrials) || report.failedTrials < 0) {
      throw new Error('failed trial count must be a non-negative integer')
    }
    return this.enqueue(async (state) => {
      const candidate = state.candidates.find(item => item.id === candidateId)
      if (candidate === undefined) throw new Error(`unknown evolution candidate ${candidateId}`)
      if (candidate.status !== 'trial') {
        throw new Error(`evolution candidate ${candidateId} is already ${candidate.status}`)
      }
      const evidence = report.evidence.trim()
      if (evidence.length === 0) throw new Error('screening evidence must contain non-whitespace text')
      const sourceRisks = sourceRiskIndicators(candidate.hostCode)
      const hardChecksPass = report.functional && report.beneficial && report.novel
        && report.reversible && report.failedTrials === 0
      const enoughEvidence = report.successfulTrials >= this.minimumSuccessfulTrials
      let outcome
      let summary
      if (!hardChecksPass) {
        outcome = 'rejected'
        summary = 'automatic screening rejected the candidate because one or more hard checks failed'
      } else if (!enoughEvidence) {
        outcome = 'observing'
        summary = `automatic screening needs at least ${this.minimumSuccessfulTrials} successful trials`
      } else if (report.declaredRisk === 'low' && report.sideEffects === 'none'
        && sourceRisks.length === 0) {
        outcome = 'accepted'
        summary = 'automatic screening accepted a low-risk candidate with sufficient trial evidence'
      } else {
        outcome = 'recommended'
        summary = 'automatic screening passed the candidate to the user because risk or side effects require review'
      }
      candidate.screening = {
        screenedAt: Date.now(),
        successfulTrials: report.successfulTrials,
        failedTrials: report.failedTrials,
        functional: report.functional,
        beneficial: report.beneficial,
        novel: report.novel,
        reversible: report.reversible,
        sideEffects: report.sideEffects,
        declaredRisk: report.declaredRisk,
        evidence,
        sourceRisks,
        outcome,
        summary,
      }
      candidate.status = outcome === 'observing' ? 'trial' : outcome
      if (outcome === 'accepted' || outcome === 'rejected') {
        candidate.decidedAt = candidate.screening.screenedAt
        candidate.decisionSource = 'agent'
        candidate.decisionReason = summary
      }
      await writeState(this.statePath, state)
      if (outcome === 'rejected') await this.removeRuntime(candidate.id)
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
      if (!['trial', 'recommended'].includes(candidate.status)) {
        throw new Error(`evolution candidate ${candidateId} is already ${candidate.status}`)
      }
      candidate.status = decision
      candidate.decidedAt = Date.now()
      candidate.decisionSource = 'user'
      candidate.decisionReason = verdictLine
      await writeState(this.statePath, state)
      if (decision === 'rejected') await this.removeRuntime(candidate.id)
      return candidateSnapshot(candidate)
    })
  }

  async removeRuntime(candidateId) {
    const runtime = this.runtimeCandidates.get(candidateId)
    if (runtime === undefined) return
    await this.ctx.dynamicCordisRunner.undefine(runtime.agent, runtime.pluginId)
    this.runtimeCandidates.delete(candidateId)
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
  const minimumSuccessfulTrials = config.minimumSuccessfulTrials ?? 3
  const controller = new PersonalEvolutionController(ctx, statePath, minimumSuccessfulTrials)

  ctx.systemPrompt.section({
    name: 'personal-evolution',
    order: 116,
    text: 'Use evolution_list before proposing a durable improvement. Register only a currently running Host-only Cordis Package. Exercise each trial in real work, then call evolution_screen with concrete evidence. Failed hard checks are rejected automatically. Only low-risk candidates with no side effects or source risk indicators are accepted automatically; all others require a direct user verdict. Rejected implementations must not be proposed again.',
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
    name: 'evolution_screen',
    description: 'Submit structured trial evidence for one candidate. The controller applies fixed hard checks and source-risk detection: failed checks are rejected, safe low-risk candidates are accepted, and all other passing candidates are recommended for user review.',
    parameters: {
      candidate_id: { type: 'string', required: true, description: 'Exact trial candidate ID.' },
      successful_trials: { type: 'integer', required: true },
      failed_trials: { type: 'integer', required: true },
      functional: { type: 'boolean', required: true },
      beneficial: { type: 'boolean', required: true },
      novel: { type: 'boolean', required: true },
      reversible: { type: 'boolean', required: true },
      side_effects: { type: 'string', required: true, enum: ['none', 'low', 'medium', 'high'] },
      declared_risk: { type: 'string', required: true, enum: ['low', 'medium', 'high'] },
      evidence: { type: 'string', required: true, description: 'Concrete trial observations without hidden user data.' },
    },
    output: { schema: { type: 'json' } },
    execute: args => controller.screen(args.candidate_id, {
      successfulTrials: args.successful_trials,
      failedTrials: args.failed_trials,
      functional: args.functional,
      beneficial: args.beneficial,
      novel: args.novel,
      reversible: args.reversible,
      sideEffects: args.side_effects,
      declaredRisk: args.declared_risk,
      evidence: args.evidence,
    }),
  }))

  ctx.tools.register(defineTool({
    name: 'evolution_decide',
    description: 'Accept or reject one trial or recommended candidate only when the direct user writes a complete verdict command line. The controller records that user-authored command. Accepted Host components restore after restart; rejected runtime components are removed and their implementation remains blocked from reproposal.',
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
