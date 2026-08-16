import { spawn } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const labRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const repositoryRoot = resolve(labRoot, '..')

export function runtimePatch(root, interactive) {
  const rows = []
  if (interactive) {
    rows.push(
      '- id: headless-startup',
      '  disabled: true',
      '',
      '- id: headless-runner',
      '  disabled: true',
      '',
    )
  }
  rows.push(
    '- insert:',
    '    - id: cordis-host-runner',
    "      name: '@deepseek-ai/dsh-cordis-host-runner'",
    '    - id: tool-cordis',
    "      name: '@deepseek-ai/dsh-tool-cordis'",
    '    - id: personal-evolution',
    `      name: ${JSON.stringify(join(root, 'personal-evolution', 'plugin.mjs'))}`,
    '      inject: [agents, dynamicCordisRunner, systemPrompt, tools]',
    '      config:',
    `        stateFile: ${JSON.stringify(join(root, '.self-iteration', 'personal-evolution.json'))}`,
    '        minimumSuccessfulTrials: 3',
  )
  if (interactive) {
    rows.push(
      '    - id: terminal-chat',
      `      name: ${JSON.stringify(join(root, 'terminal-chat', 'plugin.mjs'))}`,
      '      inject: [agentDefaultModel, agents, sessions]',
    )
  }
  rows.push('')
  return rows.join('\n')
}

async function launch() {
  const interactive = process.argv[2] !== '--one-shot'
  const args = interactive ? [] : process.argv.slice(3).filter(arg => arg !== '--')
  const directory = await mkdtemp(join(tmpdir(), 'dsh-personal-evolution-'))
  const patch = join(directory, 'absolute-plugins.cordis.yml')
  try {
    await writeFile(patch, runtimePatch(labRoot, interactive), { mode: 0o600 })
    const child = spawn('pnpm', [
      '--dir', repositoryRoot,
      'dsh',
      '--profile', 'headless',
      '--patch', patch,
      ...args,
    ], { cwd: repositoryRoot, stdio: 'inherit' })
    const code = await new Promise((resolveCode, reject) => {
      child.once('error', reject)
      child.once('exit', (exitCode, signal) => {
        if (signal !== null) reject(new Error(`dsh exited with signal ${signal}`))
        else resolveCode(exitCode ?? 1)
      })
    })
    process.exitCode = code
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await launch()
}
