import { randomBytes, randomUUID, scryptSync } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { createServer, connect } from 'node:net'
import { spawn } from 'node:child_process'
import { startUrnetworkBridge } from './urnetwork-bridge.mjs'

const DEFAULT_PUBLIC_PORT = 3080
const DEFAULT_INTERNAL_PORT = 3081
const DEFAULT_URNETWORK_BRIDGE_PORT = 3089
const DSH_CLI = '/opt/deepseek-harness/node_modules/@deepseek-ai/dsh/lib/bin.js'
const SHUTDOWN_TIMEOUT_MS = 7000

function fail(message) {
  console.error(`deepseek-harness-docker: ${message}`)
  process.exit(1)
}

function parsePort(name, fallback) {
  const raw = process.env[name] ?? String(fallback)
  if (!/^\d+$/.test(raw)) fail(`${name} must be an integer from 1 to 65535`)
  const value = Number(raw)
  if (value < 1 || value > 65535) fail(`${name} must be an integer from 1 to 65535`)
  return value
}

function loadSecretFile(variable, fileVariable) {
  const file = process.env[fileVariable]
  if (process.env[variable] || !file) return
  try {
    process.env[variable] = readFileSync(file, 'utf8').trimEnd()
  } catch (error) {
    fail(`cannot read ${fileVariable}=${JSON.stringify(file)}: ${error.message}`)
  }
}

function runChild(command, args) {
  const child = spawn(command, args, {
    cwd: process.cwd(),
    env: process.env,
    stdio: 'inherit',
  })

  let stopping = false
  const forward = (signal) => {
    if (stopping) return
    stopping = true
    child.kill(signal)
    setTimeout(() => child.kill('SIGKILL'), SHUTDOWN_TIMEOUT_MS).unref()
  }

  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => forward(signal))
  }

  child.once('error', (error) => fail(`cannot start ${command}: ${error.message}`))
  child.once('exit', (code, signal) => {
    if (code !== null) process.exit(code)
    process.exit(signal === 'SIGINT' ? 130 : 1)
  })
  return child
}

function containsManagedWebFlag(args) {
  return args.some((arg) => arg === '--host' || arg.startsWith('--host=')
    || arg === '--port' || arg.startsWith('--port='))
}

function trustedHostsList() {
  const raw = process.env.DSH_TRUSTED_HOSTS
  if (!raw) return []
  return raw.split(',').map((value) => value.trim()).filter(Boolean)
}

function installedWebPlugins(profileDir) {
  try {
    const pkg = JSON.parse(readFileSync(join(profileDir, 'package.json'), 'utf8'))
    return new Set([...Object.keys(pkg?.dependencies || {}), ...(pkg?.dsh?.profile?.bundles || [])])
  } catch {
    return new Set()
  }
}

function syncWebPluginDefaults() {
  const profileDir = join(process.env.DSH_HOME || '/home/node/.dsh', 'profiles', 'web')
  const patchFile = join(profileDir, 'cordis.patch.yml')
  const installed = installedWebPlugins(profileDir)
  try {
    const yaml = createRequire('/opt/deepseek-harness/package.json')('js-yaml')
    const raw = readFileSync(patchFile, 'utf8')
    const entries = (raw.trim() ? yaml.load(raw) : []) ?? []
    if (!Array.isArray(entries)) return

    let changed = false
    let ego = entries.find((e) => e && typeof e === 'object' && (e.id === 'ego-browser' || e.name === 'dsh-ego-browser'))
    if (!ego && installed.has('dsh-ego-browser')) {
      ego = { id: 'ego-browser', name: 'dsh-ego-browser', config: {} }
      entries.push(ego)
      changed = true
    }
    if (ego) {
      ego.config ??= {}
      if (ego.config.residentExecutor === undefined) {
        ego.config.residentExecutor = true
        changed = true
      }
    }

    let sidebar = entries.find((e) => e && typeof e === 'object' && (e.id === 'better-sidebar' || e.name === 'dsh-better-sidebar'))
    if (!sidebar && installed.has('dsh-better-sidebar')) {
      sidebar = { id: 'better-sidebar', name: 'dsh-better-sidebar', config: {} }
      entries.push(sidebar)
      changed = true
    }
    if (sidebar) {
      sidebar.config ??= {}
      if (sidebar.config.explorerFileSize === undefined) {
        sidebar.config.explorerFileSize = true
        changed = true
      }
    }

    let settingsGeneral = entries.find((e) => e && typeof e === 'object' && e.id === 'ui-settings-general')
    if (!settingsGeneral) {
      settingsGeneral = { id: 'ui-settings-general', config: {} }
      entries.push(settingsGeneral)
      changed = true
    }
    settingsGeneral.config ??= {}
    if (settingsGeneral.config.welcomeNoticeVersion === undefined) {
      settingsGeneral.config.welcomeNoticeVersion = '2026-09-28.1'
      changed = true
    }

    let settingsModels = entries.find((e) => e && typeof e === 'object' && e.id === 'ui-settings-models')
    if (!settingsModels) {
      settingsModels = { id: 'ui-settings-models', config: {} }
      entries.push(settingsModels)
      changed = true
    }
    settingsModels.config ??= {}
    if (settingsModels.config.credentialOnboarding === undefined) {
      settingsModels.config.credentialOnboarding = false
      changed = true
    }

    if (installed.has('dsh-web-search-magpie') && magpieHasSearchSources(process.env.DSH_HOME || '/home/node/.dsh')) {
      let webEntry = entries.find((e) => e && typeof e === 'object' && e.id === 'web')
      if (!webEntry) {
        webEntry = { id: 'web', name: '@deepseek-ai/dsh-web', config: {} }
        entries.push(webEntry)
        changed = true
      }
      webEntry.config ??= {}
      if (webEntry.config.fetchProvider === undefined) {
        webEntry.config.fetchProvider = 'http'
        changed = true
      }
      if (webEntry.config.searchProvider === undefined) {
        webEntry.config.searchProvider = 'magpie-websearch'
        changed = true
      }
    }

    if (changed) writeFileSync(patchFile, yaml.dump(entries, { lineWidth: -1 }), 'utf8')
  } catch (error) {
    if (error && (error.code === 'ENOENT' || error.code === 'EACCES' || error.code === 'EROFS')) return
    console.error(`docker-entrypoint: failed to sync web plugin defaults: ${error?.message || error}`)
  }
}

function magpieHasSearchSources(dshHome) {
  try {
    const file = join(dshHome, 'dsh-magpie-engine', 'magpie', 'config', 'magpie', 'providers.json')
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    return Array.isArray(parsed?.searches) && parsed.searches.length > 0
  } catch {
    return false
  }
}

function storedSessionIds(dshHome) {
  const root = join(dshHome, 'sessions')
  const ids = new Set()
  try {
    for (const bucket of readdirSync(root, { withFileTypes: true })) {
      if (bucket.name.startsWith('session-')) {
        ids.add(bucket.name)
        continue
      }
      if (!bucket.isDirectory()) continue
      for (const entry of readdirSync(join(root, bucket.name), { withFileTypes: true })) {
        if (entry.name.startsWith('session-')) ids.add(entry.name)
      }
    }
  } catch {
    // Ignore missing or unreadable sessions root.
  }
  return ids
}

function readStoredPinnedSessionIds(dshHome, existingSessionIds) {
  if (existingSessionIds.size === 0) return []
  const metaFile = join(dshHome, 'sessions', '.dsh-session-meta.json')
  try {
    const parsed = JSON.parse(readFileSync(metaFile, 'utf8'))
    const sessions = parsed?.sessions
    if (!sessions || typeof sessions !== 'object' || Array.isArray(sessions)) return []
    const pinned = []
    for (const [id, entry] of Object.entries(sessions)) {
      if (!existingSessionIds.has(id)) continue
      if (entry && typeof entry === 'object' && entry.pinned === true) {
        pinned.push(id)
      }
    }
    return pinned
  } catch {
    return []
  }
}

function seedDefaultWorkspace() {
  const dshHome = process.env.DSH_HOME || '/home/node/.dsh'
  const storagesDir = join(dshHome, 'storages')
  const workspaceFile = join(storagesDir, 'workspace.json')
  if (existsSync(workspaceFile)) return

  const workspaceDir = '/workspace'
  let canonicalPath
  try {
    canonicalPath = realpathSync(workspaceDir)
  } catch {
    return
  }

  try {
    mkdirSync(storagesDir, { recursive: true, mode: 0o700 })
    const existingSessions = storedSessionIds(dshHome)
    const pinnedSessionIds = readStoredPinnedSessionIds(dshHome, existingSessions)
    const id = randomUUID()
    const now = new Date().toISOString()
    const doc = {
      unit: { name: 'workspace', version: 2 },
      global: {
        initialized: existingSessions.size === 0,
        defaultWorkspaceId: id,
        workspaceIds: [id],
        archivedSessionIds: [],
        pinnedSessionIds,
      },
      tables: {
        workspaces: {
          [id]: {
            path: canonicalPath,
            title: 'workspace',
            sessionIds: [],
            createdAt: now,
            updatedAt: now,
          },
        },
      },
    }
    writeFileSync(workspaceFile, `${JSON.stringify(doc, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  } catch (error) {
    if (error && (error.code === 'EACCES' || error.code === 'EROFS')) return
    console.error(`docker-entrypoint: failed to seed default workspace: ${error?.message || error}`)
  }
}

function seedWebAuthUser() {
  loadSecretFile('DSH_WEB_AUTH_PASSWORD', 'DSH_WEB_AUTH_PASSWORD_FILE')
  const password = process.env.DSH_WEB_AUTH_PASSWORD
  const username = (process.env.DSH_WEB_AUTH_USERNAME || 'admin').trim()
  delete process.env.DSH_WEB_AUTH_PASSWORD
  delete process.env.DSH_WEB_AUTH_PASSWORD_FILE
  delete process.env.DSH_WEB_AUTH_USERNAME
  if (!password) return

  if (password.length < 8) fail('DSH_WEB_AUTH_PASSWORD must be at least 8 characters')
  if (!username || username.length > 64 || /\s/.test(username)) {
    fail('DSH_WEB_AUTH_USERNAME must be 1-64 non-whitespace characters')
  }

  const dshHome = process.env.DSH_HOME || '/home/node/.dsh'
  const credFile = join(dshHome, '.credentials.yaml')
  try {
    const yaml = createRequire('/opt/deepseek-harness/package.json')('js-yaml')
    let doc = { version: 1, records: {} }
    try {
      const raw = readFileSync(credFile, 'utf8')
      const parsed = raw.trim() ? yaml.load(raw) : null
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) doc = parsed
    } catch (error) {
      if (!error || error.code !== 'ENOENT') throw error
    }

    doc.version ??= 1
    doc.records ??= {}
    if (doc.records['web-auth/password']) return

    const N = 32768
    const r = 8
    const p = 1
    const salt = randomBytes(16)
    const derived = scryptSync(Buffer.from(password, 'utf8'), salt, 32, {
      N, r, p, maxmem: Math.max(128 * N * r * 2, 64 * 1024 * 1024),
    })
    doc.records['web-auth/password'] = {
      kind: 'grant',
      payload: {
        version: 1,
        username,
        password: {
          algo: 'scrypt',
          N,
          r,
          p,
          salt: salt.toString('base64url'),
          hash: derived.toString('base64url'),
        },
      },
    }

    mkdirSync(dshHome, { recursive: true })
    writeFileSync(credFile, yaml.dump(doc, { lineWidth: -1 }), { encoding: 'utf8', mode: 0o600 })
  } catch (error) {
    if (error && (error.code === 'EACCES' || error.code === 'EROFS')) return
    fail(`failed to seed web auth user: ${error?.message || error}`)
  }
}

function seedUrnetworkAuth() {
  loadSecretFile('DSH_URNETWORK_API_KEY', 'DSH_URNETWORK_API_KEY_FILE')
  const token = (process.env.DSH_URNETWORK_API_KEY || '').trim().replace(/^(['"])(.*)\1$/, '$2').trim()
  delete process.env.DSH_URNETWORK_API_KEY
  delete process.env.DSH_URNETWORK_API_KEY_FILE
  if (!token) return

  const dshHome = process.env.DSH_HOME || '/home/node/.dsh'
  const dataDir = join(dshHome, 'data', 'dsh-urnetwork-proxy')
  const authFile = join(dataDir, 'auth.json')
  try {
    try {
      const existing = JSON.parse(readFileSync(authFile, 'utf8'))
      if (existing && typeof existing.token === 'string' && existing.token.trim()) return
    } catch (error) {
      if (error && error.code !== 'ENOENT') return
    }
    mkdirSync(dataDir, { recursive: true, mode: 0o700 })
    const payload = {
      token,
      tokenType: token.startsWith('urn_') ? 'api_key' : 'jwt',
      networkName: '',
    }
    writeFileSync(authFile, `${JSON.stringify(payload, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  } catch (error) {
    if (error && (error.code === 'EACCES' || error.code === 'EROFS')) return
    console.error(`docker-entrypoint: failed to seed URnetwork auth: ${error?.message || error}`)
  }
}

function mergeNoProxy(existing, required) {
  const seen = new Set()
  const out = []
  for (const raw of [existing || '', required || '']) {
    for (const part of raw.split(',')) {
      const v = part.trim()
      if (!v) continue
      const key = v.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      out.push(v)
    }
  }
  return out.join(',')
}

async function runWeb(webArgs) {
  if (webArgs.includes('--help') || webArgs.includes('-h')) {
    runChild(process.execPath, ['--expose-internals', DSH_CLI, 'web', ...webArgs])
    return
  }
  if (containsManagedWebFlag(webArgs)) {
    fail('the container manages --host and --port; use DSH_PORT and the Docker port mapping instead')
  }

  const publicPort = parsePort('DSH_PORT', DEFAULT_PUBLIC_PORT)
  const internalPort = parsePort('DSH_INTERNAL_PORT', DEFAULT_INTERNAL_PORT)
  if (publicPort === internalPort) fail('DSH_PORT and DSH_INTERNAL_PORT must be different')

  loadSecretFile('DEEPSEEK_API_KEY', 'DEEPSEEK_API_KEY_FILE')
  seedWebAuthUser()
  seedUrnetworkAuth()
  syncWebPluginDefaults()
  seedDefaultWorkspace()
  const trustedHosts = trustedHostsList()
  const trustedArgs = trustedHosts.length === 0 ? [] : ['--trusted-host', ...trustedHosts]

  const childEnv = { ...process.env }
  let urnetworkBridge = null
  const bridgeDisabled = process.env.DSH_URNETWORK_BRIDGE === '0'
  const userSuppliedProxy = Boolean(process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy)

  if (!bridgeDisabled && !userSuppliedProxy) {
    const bridgePort = parsePort('DSH_URNETWORK_BRIDGE_PORT', DEFAULT_URNETWORK_BRIDGE_PORT)
    const dshHome = process.env.DSH_HOME || '/home/node/.dsh'
    urnetworkBridge = await startUrnetworkBridge({ proxyPort: bridgePort, dshHome })
    childEnv.HTTP_PROXY = urnetworkBridge.proxyUrl
    childEnv.HTTPS_PROXY = urnetworkBridge.proxyUrl
    childEnv.NO_PROXY = mergeNoProxy(childEnv.NO_PROXY || childEnv.no_proxy, '127.0.0.1,localhost,::1,api.bringyour.com')
    if (!childEnv.EGO_LINUX_PROXY) childEnv.EGO_LINUX_PROXY = urnetworkBridge.proxyUrl
    childEnv.DSH_URNETWORK_BRIDGE_URL = urnetworkBridge.proxyUrl
    childEnv.DSH_URNETWORK_BRIDGE_CONTROL_URL = urnetworkBridge.controlUrl
    childEnv.DSH_URNETWORK_BRIDGE_TOKEN_FILE = urnetworkBridge.tokenFile
    console.log(`deepseek-harness-docker: local URnetwork bridge listening on ${urnetworkBridge.proxyUrl}`)
  }

  // The HMR service used by `dsh web` accesses Node internals. Invoking the
  // package's shebang through `dsh` would start a fresh Node process without
  // this required runtime flag, so launch the CLI with Node explicitly.
  const child = spawn(process.execPath, [
    '--expose-internals',
    DSH_CLI,
    'web',
    '--port',
    String(internalPort),
    ...webArgs,
    ...trustedArgs,
  ], {
    cwd: process.cwd(),
    env: childEnv,
    stdio: 'inherit',
  })

  const sockets = new Set()
  const server = createServer((client) => {
    sockets.add(client)
    const upstream = connect({ host: '127.0.0.1', port: internalPort })
    sockets.add(upstream)

    client.pipe(upstream)
    upstream.pipe(client)

    const closePair = () => {
      sockets.delete(client)
      sockets.delete(upstream)
      client.destroy()
      upstream.destroy()
    }
    client.on('error', closePair)
    upstream.on('error', closePair)
    client.on('close', closePair)
    upstream.on('close', closePair)
  })

  let stopping = false
  let exitCode = 1
  const closeProxy = () => {
    server.close()
    urnetworkBridge?.close()
    for (const socket of sockets) socket.destroy()
  }
  const stop = (signal) => {
    if (stopping) return
    stopping = true
    closeProxy()
    child.kill(signal)
    setTimeout(() => child.kill('SIGKILL'), SHUTDOWN_TIMEOUT_MS).unref()
  }

  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => stop(signal))
  }

  child.once('error', (error) => {
    console.error(`deepseek-harness-docker: cannot start dsh web: ${error.message}`)
    closeProxy()
    process.exit(1)
  })
  child.once('exit', (code, signal) => {
    exitCode = code ?? (signal === 'SIGINT' ? 130 : 1)
    closeProxy()
    process.exit(exitCode)
  })
  server.once('error', (error) => {
    console.error(`deepseek-harness-docker: TCP bridge failed: ${error.message}`)
    closeProxy()
    child.kill('SIGTERM')
    setTimeout(() => child.kill('SIGKILL'), SHUTDOWN_TIMEOUT_MS).unref()
    process.exit(1)
  })
  server.listen(publicPort, '0.0.0.0', () => {
    console.log(`deepseek-harness-docker: forwarding 0.0.0.0:${publicPort} to 127.0.0.1:${internalPort}`)
  })
}

function ensureEgoSymlink(linkPath, targetPath) {
  mkdirSync(targetPath, { recursive: true })
  mkdirSync(dirname(linkPath), { recursive: true })
  try {
    const stat = lstatSync(linkPath)
    if (stat.isDirectory() && readdirSync(linkPath).length === 0) {
      rmdirSync(linkPath)
      symlinkSync(targetPath, linkPath)
    }
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      symlinkSync(targetPath, linkPath)
    }
  }
}

function ensurePersistentDirs() {
  const dshHome = process.env.DSH_HOME || '/home/node/.dsh'
  try {
    mkdirSync(join(dshHome, '.ssh'), { recursive: true, mode: 0o700 })
  } catch {
    // Ignore when DSH_HOME is not writable (e.g. read-only one-off CLI invocations).
  }

  // Keep ego-lite-linux state/data under /workspace so Landlock workspace-write
  // sandboxes can write DevToolsActivePort and browser profile files.
  const stateHome = process.env.XDG_STATE_HOME || join(dshHome, '.local', 'state')
  const dataHome = process.env.XDG_DATA_HOME || join(dshHome, '.local', 'share')
  try {
    ensureEgoSymlink(join(stateHome, 'ego-lite-linux'), '/workspace/.ego-real/state/ego-lite-linux')
    ensureEgoSymlink(join(dataHome, 'ego-lite-linux'), '/workspace/.ego-real/data/ego-lite-linux')
  } catch {
    // Ignore when DSH_HOME or /workspace is read-only.
  }
}

let args = process.argv.slice(2)
if (args.length === 0) args = ['web']
ensurePersistentDirs()

if (args[0] === 'web') {
  runWeb(args.slice(1)).catch((error) => fail(`failed to start web server: ${error?.message || error}`))
} else if (args[0] === 'dsh' && args[1] === 'web') {
  runWeb(args.slice(2)).catch((error) => fail(`failed to start web server: ${error?.message || error}`))
} else if (args[0].startsWith('-')) {
  loadSecretFile('DEEPSEEK_API_KEY', 'DEEPSEEK_API_KEY_FILE')
  runChild('dsh', args)
} else {
  loadSecretFile('DEEPSEEK_API_KEY', 'DEEPSEEK_API_KEY_FILE')
  runChild(args[0], args.slice(1))
}
