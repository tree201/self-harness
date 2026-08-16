import assert from 'node:assert/strict'
import { join } from 'node:path'
import { runtimePatch } from './launch.mjs'
import { converse } from './plugin.mjs'

assert.equal(runtimePatch('/tmp/example root', true), [
  '- id: headless-startup',
  '  disabled: true',
  '',
  '- id: headless-runner',
  '  disabled: true',
  '',
  '- insert:',
  '    - id: cordis-host-runner',
  "      name: '@deepseek-ai/dsh-cordis-host-runner'",
  '    - id: tool-cordis',
  "      name: '@deepseek-ai/dsh-tool-cordis'",
  '    - id: personal-evolution',
  `      name: ${JSON.stringify(join('/tmp/example root', 'personal-evolution', 'plugin.mjs'))}`,
  '      inject: [agents, dynamicCordisRunner, systemPrompt, tools]',
  '      config:',
  `        stateFile: ${JSON.stringify(join('/tmp/example root', '.self-iteration', 'personal-evolution.json'))}`,
  '        minimumSuccessfulTrials: 3',
  '    - id: terminal-chat',
  `      name: ${JSON.stringify(join('/tmp/example root', 'terminal-chat', 'plugin.mjs'))}`,
  '      inject: [agentDefaultModel, agents, sessions]',
  '',
].join('\n'))

const oneShotPatch = runtimePatch('/tmp/example root', false)
assert.doesNotMatch(oneShotPatch, /headless-startup|headless-runner|terminal-chat/)
assert.match(oneShotPatch, /personal-evolution/)

const events = []
const agent = {
  session: { seq: 0, events },
  followup(message) {
    const turn = events.filter(event => event.type === 'turn/start').length + 1
    events.push({ seq: this.session.seq++, type: 'turn/start', data: { turn } })
    const text = message.content[0].text
    events.push({
      seq: this.session.seq++,
      type: 'assistant/message',
      data: { message: { content: [{ type: 'text', text: `reply:${text}` }] } },
    })
    events.push({
      seq: this.session.seq++,
      type: 'turn/end',
      data: { reason: { kind: 'completed' } },
    })
  },
  async whenIdle() {},
}
const flushes = []
const output = []
let prompts = 0

async function* lines() {
  yield 'first message'
  yield ''
  yield 'second message'
  yield '/exit'
  yield 'ignored'
}

await converse(agent, { async flush(session) { flushes.push(session.seq) } }, lines(), {
  output: { write(chunk) { output.push(chunk) } },
  error: { write() { throw new Error('unexpected terminal error') } },
  prompt() { prompts += 1 },
})

assert.deepEqual(output, ['\nreply:first message\n\n', '\nreply:second message\n\n'])
assert.deepEqual(flushes, [3, 6])
assert.equal(prompts, 3)
assert.equal(events.filter(event => event.type === 'turn/start').length, 2)
console.log('PASS personal evolution terminal chat')
