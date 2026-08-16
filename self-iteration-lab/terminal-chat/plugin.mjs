import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'
import { installModelSelection } from '@deepseek-ai/dsh-agent'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'

export const name = 'terminal-chat'
export const inject = ['agentDefaultModel', 'agents', 'sessions']

export const internals = {
  input: process.stdin,
  output: process.stdout,
  error: process.stderr,
}

export function summarize(events, firstSeq) {
  let started = false
  let text = ''
  let reason
  for (const event of events) {
    if (event.seq < firstSeq) continue
    if (event.type === 'turn/start') {
      started = true
      continue
    }
    if (!started) continue
    if (event.type === 'assistant/message') {
      const joined = event.data.message.content
        .filter(block => block.type === 'text')
        .map(block => block.text)
        .join('')
      if (joined !== '') text = joined
    }
    if (event.type === 'turn/end') reason = event.data.reason
  }
  return { text, reason }
}

export async function converse(agent, sessions, lines, io) {
  for await (const raw of lines) {
    const text = raw.trim()
    if (text === '') {
      io.prompt()
      continue
    }
    if (text === '/exit' || text === '/quit') break
    const firstSeq = agent.session.seq
    agent.followup(createUserMessage({
      content: [{ type: 'text', text }],
      source: { kind: 'user' },
    }))
    await agent.whenIdle()
    await sessions.flush(agent.session)
    const outcome = summarize(agent.session.events, firstSeq)
    if (outcome.text !== '') io.output.write(`\n${outcome.text}\n\n`)
    if (outcome.reason?.kind === 'error') {
      io.error.write(`${outcome.reason.error.code}: ${outcome.reason.error.message}\n`)
    }
    io.prompt()
  }
}

async function run(ctx, exit) {
  await ctx.get('loader')?.await()
  const agents = ctx.get('agents')
  const defaultModel = ctx.get('agentDefaultModel')
  const sessions = ctx.get('sessions')
  if (agents === undefined || defaultModel === undefined || sessions === undefined) return

  const selection = defaultModel.currentSelection()
  const { agent } = await agents.create({
    sessionId: SessionId(`session-${randomUUID()}`),
    meta: { cwd: process.cwd() },
    agentOptions: { provider: selection.provider, model: selection.model },
    setup: (agentCtx) => {
      installModelSelection(agentCtx, { current: selection, assembled: undefined })
    },
  })
  await agent.whenIdle()

  const terminal = createInterface({ input: internals.input, output: internals.output })
  terminal.setPrompt('you> ')
  internals.output.write('Personal evolution terminal. Type /exit to quit.\n\n')
  terminal.prompt()
  try {
    await converse(agent, sessions, terminal, {
      output: internals.output,
      error: internals.error,
      prompt: () => terminal.prompt(),
    })
  } finally {
    terminal.close()
    await sessions.flush(agent.session)
    exit(0)
  }
}

export function apply(ctx) {
  const exit = ctx.get('appExit')
  if (exit === undefined) {
    throw new Error('terminal-chat: the launcher must provide ctx.appExit before the tree mounts')
  }
  void run(ctx, exit).catch((error) => {
    internals.error.write(`dsh: ${error instanceof Error ? error.message : String(error)}\n`)
    exit(1)
  })
}
