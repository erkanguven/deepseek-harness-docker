import { randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import { dirname, join } from 'node:path'
import tls from 'node:tls'

const BYPASS_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', 'api.bringyour.com'])

function normalizeHost(host) {
  return String(host || '').trim().toLowerCase().replace(/^\[|\]$/g, '')
}

function shouldBypass(host) {
  const h = normalizeHost(host)
  return !h || BYPASS_HOSTS.has(h) || h.endsWith('.localhost')
}

function parseAuthority(authority, defaultPort = 443) {
  const raw = String(authority || '').trim()
  if (!raw) return null
  if (raw.startsWith('[')) {
    const end = raw.indexOf(']')
    if (end === -1) return null
    const host = raw.slice(1, end)
    const rest = raw.slice(end + 1)
    const port = rest.startsWith(':') ? Number(rest.slice(1)) : defaultPort
    return host && port > 0 && port <= 65535 ? { host, port } : null
  }
  const idx = raw.lastIndexOf(':')
  if (idx === -1) return { host: raw, port: defaultPort }
  const host = raw.slice(0, idx)
  const port = Number(raw.slice(idx + 1))
  return host && port > 0 && port <= 65535 ? { host, port } : null
}

function loadInitialState(dshHome) {
  try {
    const statePath = join(dshHome, 'data', 'dsh-urnetwork-proxy', 'state.json')
    const parsed = JSON.parse(readFileSync(statePath, 'utf8'))
    const enabled = Boolean(parsed?.enabled)
    const c = parsed?.activeClient
    const upstream = enabled && c && c.host && c.port
      ? { scheme: c.scheme === 'http' ? 'http' : 'https', host: String(c.host), port: Number(c.port) }
      : null
    return { enabled, upstream }
  } catch {
    return { enabled: false, upstream: null }
  }
}

function sanitizeUpstream(input) {
  if (!input || typeof input !== 'object') return null
  const host = String(input.host || '').trim()
  const port = Number(input.port)
  const scheme = input.scheme === 'http' ? 'http' : 'https'
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) return null
  return { scheme, host, port }
}

function safeTokenEquals(a, b) {
  const ba = Buffer.from(String(a || ''), 'utf8')
  const bb = Buffer.from(String(b || ''), 'utf8')
  if (ba.length === 0 || ba.length !== bb.length) return false
  return timingSafeEqual(ba, bb)
}

function sendControlJson(res, status, data) {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  })
  res.end(body)
}

function writeSocketError(socket, statusLine = 'HTTP/1.1 502 Bad Gateway') {
  if (!socket.destroyed && socket.writable) {
    socket.end(`${statusLine}\r\nConnection: close\r\n\r\n`)
  } else {
    socket.destroy()
  }
}

function utcDayKey() {
  return new Date().toISOString().slice(0, 10)
}

export async function startUrnetworkBridge({
  proxyPort = 3089,
  dshHome = process.env.DSH_HOME || '/home/node/.dsh',
  tokenFile = join(dshHome, '.urnetwork-bridge-token'),
} = {}) {
  const controlToken = randomBytes(32).toString('hex')
  let state = loadInitialState(dshHome)

  const stats = {
    activeProxied: 0,
    activeDirect: 0,
    requestsProxied: 0,
    requestsDirect: 0,
    errors502: 0,
    bytesDown: 0,
    bytesUp: 0,
    dayKey: utcDayKey(),
    todayBytesDown: 0,
    todayBytesUp: 0,
    connectedSince: state.enabled && state.upstream ? Date.now() : null,
  }

  function rollDayIfNeeded() {
    const key = utcDayKey()
    if (stats.dayKey !== key) {
      stats.dayKey = key
      stats.todayBytesDown = 0
      stats.todayBytesUp = 0
    }
  }

  function addBytes(up, down) {
    if (!up && !down) return
    rollDayIfNeeded()
    if (up > 0) {
      stats.bytesUp += up
      stats.todayBytesUp += up
    }
    if (down > 0) {
      stats.bytesDown += down
      stats.todayBytesDown += down
    }
  }

  function snapshotStats() {
    rollDayIfNeeded()
    return {
      activeConnections: stats.activeProxied + stats.activeDirect,
      activeProxied: stats.activeProxied,
      activeDirect: stats.activeDirect,
      requestsProxied: stats.requestsProxied,
      requestsDirect: stats.requestsDirect,
      errors502: stats.errors502,
      bytesDown: stats.bytesDown,
      bytesUp: stats.bytesUp,
      todayBytesDown: stats.todayBytesDown,
      todayBytesUp: stats.todayBytesUp,
      connectedSince: stats.connectedSince,
    }
  }

  try {
    mkdirSync(dirname(tokenFile), { recursive: true })
    writeFileSync(tokenFile, `${controlToken}\n`, { encoding: 'utf8', mode: 0o600 })
  } catch {
    // Read-only DSH_HOME fallback; caller can still use env if provided.
  }

  const activeSockets = new Set()
  const proxiedSockets = new Set()
  const directExternalSockets = new Set()
  const track = (sock, bucket = null) => {
    activeSockets.add(sock)
    if (bucket) bucket.add(sock)
    sock.once('close', () => {
      activeSockets.delete(sock)
      if (bucket) bucket.delete(sock)
    })
    return sock
  }
  const destroyBucket = (bucket) => {
    for (const s of [...bucket]) {
      try { s.destroy() } catch {}
    }
    bucket.clear()
  }

  const proxyServer = http.createServer((req, res) => {
    let targetUrl
    try {
      targetUrl = new URL(req.url)
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain' })
      res.end('Bad proxy request URL')
      return
    }

    const bypass = shouldBypass(targetUrl.hostname)
    const useUpstream = state.enabled && !bypass

    if (useUpstream && !state.upstream) {
      // Fail-closed: never fall back to direct when enabled without an upstream.
      stats.errors502 += 1
      res.writeHead(502, { 'Content-Type': 'text/plain' })
      res.end('URnetwork proxy enabled but no upstream configured (fail-closed)')
      return
    }

    if (useUpstream) stats.requestsProxied += 1
    else stats.requestsDirect += 1

    const headers = { ...req.headers }
    delete headers['proxy-connection']
    delete headers['proxy-authorization']

    let upstreamReq
    if (useUpstream) {
      const up = state.upstream
      const transport = up.scheme === 'https' ? https : http
      upstreamReq = transport.request({
        hostname: up.host,
        port: up.port,
        servername: up.scheme === 'https' ? up.host : undefined,
        method: req.method,
        path: targetUrl.href,
        headers: {
          ...headers,
          host: targetUrl.host,
        },
        timeout: 30_000,
      }, (upRes) => {
        res.writeHead(upRes.statusCode || 502, upRes.headers)
        upRes.on('data', (chunk) => addBytes(0, chunk.length))
        upRes.pipe(res)
      })
      req.on('data', (chunk) => addBytes(chunk.length, 0))
    } else {
      const transport = targetUrl.protocol === 'https:' ? https : http
      upstreamReq = transport.request({
        hostname: targetUrl.hostname,
        port: targetUrl.port || (targetUrl.protocol === 'https:' ? 443 : 80),
        method: req.method,
        path: `${targetUrl.pathname}${targetUrl.search}`,
        headers: {
          ...headers,
          host: targetUrl.host,
        },
        timeout: 30_000,
      }, (upRes) => {
        res.writeHead(upRes.statusCode || 502, upRes.headers)
        upRes.pipe(res)
      })
    }

    upstreamReq.on('timeout', () => upstreamReq.destroy(new Error('Upstream timeout')))
    upstreamReq.on('error', () => {
      if (useUpstream) stats.errors502 += 1
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'text/plain' })
      }
      res.end('Bad Gateway')
    })
    req.on('aborted', () => upstreamReq.destroy())
    req.pipe(upstreamReq)
  })

  proxyServer.on('connect', (req, clientSocket, head) => {
    const target = parseAuthority(req.url, 443)
    if (!target) {
      track(clientSocket)
      writeSocketError(clientSocket, 'HTTP/1.1 400 Bad Request')
      return
    }

    const bypass = shouldBypass(target.host)
    const useUpstream = state.enabled && !bypass

    if (!useUpstream) {
      const bucket = bypass ? null : directExternalSockets
      track(clientSocket, bucket)
      stats.requestsDirect += 1
      const remote = track(net.connect({ host: target.host, port: target.port }), bucket)
      stats.activeDirect += 1
      let countedDown = false
      const decActive = () => {
        if (countedDown) return
        countedDown = true
        stats.activeDirect = Math.max(0, stats.activeDirect - 1)
      }
      clientSocket.once('close', decActive)
      remote.once('close', decActive)

      const cleanup = () => {
        clientSocket.destroy()
        remote.destroy()
      }
      remote.once('connect', () => {
        clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        if (head && head.length) remote.write(head)
        remote.pipe(clientSocket)
        clientSocket.pipe(remote)
      })
      remote.on('error', () => writeSocketError(clientSocket))
      clientSocket.on('error', cleanup)
      return
    }

    // Fail-closed: enabled without upstream must reject with 502.
    const up = state.upstream
    if (!up) {
      track(clientSocket)
      stats.errors502 += 1
      writeSocketError(clientSocket)
      return
    }

    track(clientSocket, proxiedSockets)
    stats.requestsProxied += 1
    stats.activeProxied += 1
    let countedDown = false
    const decActive = () => {
      if (countedDown) return
      countedDown = true
      stats.activeProxied = Math.max(0, stats.activeProxied - 1)
    }

    const connectOpts = up.scheme === 'https'
      ? { host: up.host, port: up.port, servername: up.host }
      : { host: up.host, port: up.port }

    const remote = track(
      up.scheme === 'https' ? tls.connect(connectOpts) : net.connect(connectOpts),
      proxiedSockets,
    )

    clientSocket.once('close', decActive)
    remote.once('close', decActive)

    let established = false
    let respBuf = Buffer.alloc(0)
    const authority = target.host.includes(':') ? `[${target.host}]:${target.port}` : `${target.host}:${target.port}`

    const onError = () => {
      if (!established) {
        stats.errors502 += 1
        writeSocketError(clientSocket)
      } else {
        clientSocket.destroy()
      }
      remote.destroy()
    }

    remote.setTimeout(30_000, onError)
    remote.on('error', onError)
    clientSocket.on('error', () => remote.destroy())

    const onConnected = () => {
      remote.write(`CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\nProxy-Connection: Keep-Alive\r\n\r\n`)
    }
    remote.once(up.scheme === 'https' ? 'secureConnect' : 'connect', onConnected)

    const onUpstreamData = (chunk) => {
      respBuf = Buffer.concat([respBuf, chunk])
      const idx = respBuf.indexOf('\r\n\r\n')
      if (idx === -1) {
        if (respBuf.length > 16384) onError()
        return
      }
      remote.off('data', onUpstreamData)
      remote.setTimeout(0)
      const statusLine = respBuf.subarray(0, idx).toString('latin1').split('\r\n')[0] || ''
      const match = /^HTTP\/\d+\.\d+\s+(\d+)/.exec(statusLine)
      const code = match ? Number(match[1]) : 0
      if (code !== 200) {
        onError()
        return
      }
      established = true
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      const extra = respBuf.subarray(idx + 4)
      if (extra.length) {
        addBytes(0, extra.length)
        clientSocket.write(extra)
      }
      if (head && head.length) {
        addBytes(head.length, 0)
        remote.write(head)
      }
      remote.on('data', (c) => addBytes(0, c.length))
      clientSocket.on('data', (c) => addBytes(c.length, 0))
      remote.pipe(clientSocket)
      clientSocket.pipe(remote)
    }

    remote.on('data', onUpstreamData)
  })

  const controlServer = http.createServer((req, res) => {
    if (req.url === '/healthz' && req.method === 'GET') {
      return sendControlJson(res, 200, { ok: true })
    }
    const provided = req.headers['x-bridge-token']
    if (!safeTokenEquals(provided, controlToken)) {
      return sendControlJson(res, 401, { ok: false, error: 'unauthorized' })
    }
    if (req.url === '/status' && req.method === 'GET') {
      return sendControlJson(res, 200, {
        ok: true,
        enabled: state.enabled,
        hasUpstream: Boolean(state.upstream),
        stats: snapshotStats(),
      })
    }
    if (req.url === '/stats/reset' && req.method === 'POST') {
      stats.requestsProxied = 0
      stats.requestsDirect = 0
      stats.errors502 = 0
      stats.bytesDown = 0
      stats.bytesUp = 0
      return sendControlJson(res, 200, { ok: true, stats: snapshotStats() })
    }
    if (req.url === '/config' && req.method === 'POST') {
      const chunks = []
      let total = 0
      req.on('data', (c) => {
        total += c.length
        if (total <= 16384) chunks.push(c)
      })
      req.on('end', () => {
        try {
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
          const enabled = Boolean(body.enabled)
          const upstream = sanitizeUpstream(body.upstream)
          const upstreamKey = (u) => (u ? `${u.scheme}:${u.host}:${u.port}` : '')
          const prevKey = upstreamKey(state.upstream)
          const nextKey = upstreamKey(upstream)
          const prevEnabled = state.enabled
          state = { enabled, upstream }

          // Cut stale tunnels immediately so Turn Off stops quota usage,
          // country/IP/port switches take effect on keep-alive clients, and
          // Turn On moves existing external connections into URnetwork.
          if (!enabled || (prevEnabled && prevKey !== nextKey)) {
            destroyBucket(proxiedSockets)
          }
          if (enabled && !prevEnabled) {
            destroyBucket(directExternalSockets)
          }

          if (!enabled || !upstream) {
            stats.connectedSince = null
          } else if (!prevEnabled || prevKey !== nextKey) {
            stats.connectedSince = Date.now()
          }
          return sendControlJson(res, 200, {
            ok: true,
            enabled: state.enabled,
            hasUpstream: Boolean(state.upstream),
            stats: snapshotStats(),
          })
        } catch {
          return sendControlJson(res, 400, { ok: false, error: 'invalid json' })
        }
      })
      return
    }
    sendControlJson(res, 404, { ok: false, error: 'not found' })
  })

  await new Promise((resolve, reject) => {
    proxyServer.once('error', reject)
    proxyServer.listen(proxyPort, '127.0.0.1', () => {
      proxyServer.off('error', reject)
      resolve()
    })
  })

  await new Promise((resolve, reject) => {
    controlServer.once('error', reject)
    controlServer.listen(0, '127.0.0.1', () => {
      controlServer.off('error', reject)
      resolve()
    })
  })

  const boundProxyPort = proxyServer.address().port
  const boundControlPort = controlServer.address().port

  return {
    proxyUrl: `http://127.0.0.1:${boundProxyPort}`,
    controlUrl: `http://127.0.0.1:${boundControlPort}`,
    tokenFile,
    controlToken,
    close() {
      proxyServer.close()
      controlServer.close()
      for (const s of activeSockets) s.destroy()
    },
  }
}
