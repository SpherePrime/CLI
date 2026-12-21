import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, writeFile, rename } from 'node:fs/promises';
import { readdirSync } from 'node:fs';
import { join, dirname, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { timingSafeEqual, createHmac, createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { ProviderStore, problem } from './store.js';
import { SettingsStore } from './settings.js';
import { Providers, quotaError, accountDisabledError } from './providers.js';
import { prepareCompletion } from './completion.js';
import { goRequest, isGo } from './opencode.js';
import { codexCacheKey, claudeSessionKey } from './cache.js';
import { AccessKeys, passwordMatches } from './keys.js';
import { startLogin } from './antigravity/auth.js';
import { checkProxy } from './antigravity/proxy.js';
import { startClaudeLogin } from './claude-auth.js';
import { chat as antigravityChat, image as antigravityImage, isOfficialAntigravityBackend, webSearch as antigravityWebSearch } from './antigravity/client.js';
import { modelInfo as antigravityModelInfo, quotaGroup } from './antigravity/models.js';
import { conversationKey } from './antigravity/balancer.js';
import { inputImages, multipartImagePayload } from './images.js';
import { readWebSession } from './gemini-web/auth.js';
import { startKeepalive } from './gemini-web/session.js';
import { generateVeoVideo } from './gemini-web/client.js';
import { createVideosApi } from './videos/api.js';
import { codexDirectRequest } from './codex/bridge.js';

const root = join(dirname(fileURLToPath(import.meta.url)), 'public');
const assetTypes = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const assetFiles = readdirSync(root, { recursive: true }).map(name => String(name).split(sep).join('/')).filter(name => assetTypes[extname(name)]);
const assets = new Map([['/', ['index.html', assetTypes['.html']]], ...assetFiles.map(name => ['/' + name, [name, assetTypes[extname(name)]]])]);

function equal(a, b) {
  const left = Buffer.from(String(a || '')), right = Buffer.from(String(b || ''));
  return left.length === right.length && timingSafeEqual(left, right);
}

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

async function raw(req, limit = null) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (limit && size > limit) throw problem('Слишком большой запрос', 413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function body(req, limit = null) {
  const data = await raw(req, limit);
  try { return JSON.parse(data.toString() || '{}'); }
  catch { throw problem('Некорректный JSON'); }
}

const ANTIGRAVITY_FIRST_BYTE_MS = Number(process.env.ROUTER_ANTIGRAVITY_FIRST_BYTE_MS || 90000);
const CAPACITY_COOLDOWN_SECONDS = 300;
const MODEL_UNAVAILABLE_COOLDOWN_SECONDS = 300;
const STALL_COOLDOWN_SECONDS = 15;

function antigravityModelUnavailableError(status, document, raw = '') {
  if (![400, 404].includes(status)) return false;
  const code = String(document?.error?.code || document?.error?.status || '').toUpperCase();
  if (['NOT_FOUND', 'PERMISSION_DENIED', 'UNAVAILABLE'].includes(code)) return true;
  if (status === 404) return true;
  const message = String(document?.error?.message || raw || '');
  return /(?:model.*(?:not found|not available|unavailable|not supported|unsupported|does not exist)|entity was not found|requested entity was not found|permission denied.*model|not enabled for this account)/i.test(message);
}
const EARLY_STREAM_MS = Number(process.env.ROUTER_EARLY_STREAM_MS || 10000);

export async function createRouter(options) {
  if (!options.apiKey || options.apiKey.length < 8) throw new Error('Router API key must have at least eight characters');
  const store = await ProviderStore.open(options.dataDir, options.primary, options.checkProxy);
  const settings = await SettingsStore.open(options.dataDir);
  const providers = new Providers(store, options, settings);
  const keys = await AccessKeys.open(options.dataDir, options.apiKey);
  if (!options.adminPasswordHash) throw new Error('Dashboard password hash is required');
  const signingKey = createHmac('sha256', options.adminPasswordHash).update(options.apiKey + 'relay-admin-session-v2').digest();
  const sign = value => createHmac('sha256', signingKey).update(value).digest('base64url');
  const logPath = join(options.dataDir, 'requests.json');
  let requests = [];
  try { requests = JSON.parse(await readFile(logPath, 'utf8')).slice(0, 1000); } catch {}
  const activeRequests = new Map();
  const requestStreams = new Set();
  const frame = (type, data) => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  const MAX_SSE_BUFFER = 4 * 1024 * 1024;
  const writeStream = (stream, chunk) => {
    if (stream.destroyed || stream.writableEnded) {
      requestStreams.delete(stream);
      return;
    }
    if (stream.writableLength > MAX_SSE_BUFFER) {
      requestStreams.delete(stream);
      stream.destroy();
      return;
    }
    stream.write(chunk);
  };
  const publish = (event, active) => {
    if (!requestStreams.size) return;
    const data = frame('request', { ...event, active });
    for (const stream of requestStreams) writeStream(stream, data);
  };
  let logWrite = Promise.resolve();
  const record = event => {
    activeRequests.delete(event.id);
    requests.unshift(event);
    publish(event, false);
    requests.length = Math.min(requests.length, 1000);
    const data = JSON.stringify(requests);
    logWrite = logWrite.catch(() => {}).then(async () => {
      await writeFile(logPath + '.tmp', data, { mode: 0o600 });
      await rename(logPath + '.tmp', logPath);
    });
  };
  const responseOwners = new Map();
  const loginAttempts = new Map();
  const cookieOptions = `; Path=/; HttpOnly; SameSite=Strict${options.secureCookies === false ? '' : '; Secure'}`;
  function session(req) {
    const cookie = req.headers.cookie?.split(';').map(s => s.trim()).find(s => s.startsWith('relay_session='))?.slice(14);
    if (!cookie) return false;
    const parts = cookie.split('.');
    return parts.length === 3 && Number(parts[0]) > Date.now() && equal(parts[2], sign(parts[0] + '.' + parts[1]));
  }
  function sameOrigin(req) {
    if (!req.headers.origin) return true;
    try { return new URL(req.headers.origin).host === req.headers.host; } catch { return false; }
  }
  async function admin(req, res, url) {
    if (!['GET', 'HEAD'].includes(req.method) && !sameOrigin(req)) throw problem('Запрос с другого сайта запрещён', 403);
    if (url.pathname === '/admin/login' && req.method === 'POST') {
      const address = req.socket.remoteAddress;
      const current = loginAttempts.get(address) || { count: 0, until: Date.now() + 900000 };
      if (current.until < Date.now()) { current.count = 0; current.until = Date.now() + 900000; }
      if (current.count >= 15) throw problem('Слишком много попыток. Попробуй через 15 минут.', 429);
      const input = await body(req, 4096);
      if (!passwordMatches(input.password, options.adminPasswordHash)) { current.count++; loginAttempts.set(address, current); throw problem('Неверный пароль', 401); }
      loginAttempts.delete(address);
      const value = (Date.now() + 43200000) + '.' + randomBytes(20).toString('base64url');
      res.setHeader('Set-Cookie', 'relay_session=' + value + '.' + sign(value) + cookieOptions + '; Max-Age=43200');
      return json(res, 200, { ok: true });
    }
    if (!session(req)) throw problem('Нужно войти в панель', 401);
    if (url.pathname === '/admin/logout' && req.method === 'POST') {
      res.setHeader('Set-Cookie', 'relay_session=' + cookieOptions + '; Max-Age=0');
      return json(res, 200, { ok: true });
    }
    if (url.pathname === '/admin/request-events' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
      requestStreams.add(res);
      const heartbeat = setInterval(() => {
        if (!session(req)) return res.end();
        writeStream(res, ': keepalive\n\n');
      }, 15000);
      res.once('close', () => {
        clearInterval(heartbeat);
        requestStreams.delete(res);
      });
      res.write(frame('snapshot', { active: [...activeRequests.values()].map(event => ({ ...event, active: true })), requests }));
      return;
    }
    if (url.pathname === '/admin/state' && req.method === 'GET') {
      const list = await providers.snapshot(false);
      return json(res, 200, { providers: list, keys: keys.list(requests, list), requests, settings: settings.get(), updatedAt: Date.now(), version: '1.1.0', poolMode: 'ordered', baseUrl: (options.publicOrigin || 'https://' + req.headers.host) + '/v1' });
    }
    if (url.pathname === '/admin/settings' && req.method === 'GET') {
      return json(res, 200, settings.get());
    }
    if (url.pathname === '/admin/settings' && req.method === 'PATCH') {
      return json(res, 200, await settings.update(await body(req, 8192)));
    }
    if (url.pathname === '/admin/logs' && req.method === 'GET') {
      const lines = Math.min(Math.max(Number(url.searchParams.get('lines') || 120), 10), 500);
      try {
        const execFileAsync = promisify(execFile);
        const { stdout } = await execFileAsync('journalctl', ['-u', 'relay-router', '-n', String(lines), '--no-pager', '-o', 'short-iso'], { timeout: 5000, maxBuffer: 512 * 1024 });
        return json(res, 200, { source: 'journalctl', lines: stdout.split(/\r?\n/).filter(Boolean) });
      } catch {
        const fallback = requests.slice(0, lines).map(r => `${new Date(r.at || Date.now()).toISOString()} [${r.status}] ${r.model || '-'} (${r.provider || '-'}) ${r.durationMs || 0}ms${r.errorMessage ? ' — ' + r.errorMessage : ''}`);
        return json(res, 200, { source: 'requests', lines: fallback });
      }
    }
    if (url.pathname === '/admin/keys' && req.method === 'POST') return json(res, 201, await keys.create(await body(req, 65536)));
    const secretMatch = url.pathname.match(/^\/admin\/keys\/([a-f0-9-]+)\/secret$/);
    if (secretMatch && req.method === 'GET') { res.setHeader('Cache-Control', 'no-store'); return json(res, 200, { secret: keys.reveal(secretMatch[1]) }); }
    const keyMatch = url.pathname.match(/^\/admin\/keys\/([a-f0-9-]+)$/);
    if (keyMatch && req.method === 'DELETE') { await keys.remove(keyMatch[1]); return json(res, 200, { ok: true }); }
    if (keyMatch && req.method === 'PATCH') {
      const input = await body(req, 65536);
      if (Object.keys(input).length === 1 && 'enabled' in input) { await keys.toggle(keyMatch[1], input.enabled); return json(res, 200, { ok: true }); }
      return json(res, 200, await keys.update(keyMatch[1], input));
    }
    if (url.pathname === '/admin/proxies') {
      if (req.method === 'GET') return json(res, 200, { proxies: store.proxyList() });
      if (req.method === 'POST') return json(res, 200, await store.proxyAction(await body(req, 1048576)));
      throw problem('Метод не поддерживается', 405);
    }
    if (url.pathname === '/admin/proxy/check' && req.method === 'POST') {
      const input = await body(req, 4096);
      return json(res, 200, await checkProxy(input?.proxyUrl));
    }
    if (url.pathname === '/admin/antigravity/login' && req.method === 'POST') return json(res, 200, startLogin());
    if (url.pathname === '/admin/claude/login' && req.method === 'POST') return json(res, 200, startClaudeLogin());
    const useMatch = url.pathname.match(/^\/admin\/providers\/([a-z0-9-]+)\/use$/);
    if (useMatch && req.method === 'POST') {
      const provider = store.get(useMatch[1]);
      if (!provider) throw problem('Провайдер не найден', 404);
      providers.use(provider);
      return json(res, 200, { ok: true });
    }
    const quotaMatch = url.pathname.match(/^\/admin\/providers\/([a-z0-9-]+)\/quota$/);
    if (quotaMatch && req.method === 'POST') {
      res.setHeader('Cache-Control', 'no-store');
      return json(res, 200, await providers.manualQuota(quotaMatch[1]));
    }
    const usageMatch = url.pathname.match(/^\/admin\/providers\/([a-z0-9-]+)\/usage$/);
    if (usageMatch && req.method === 'POST') {
      res.setHeader('Cache-Control', 'no-store');
      return json(res, 200, await providers.manualUsage(usageMatch[1]));
    }
    const testMatch = url.pathname.match(/^\/admin\/providers\/([a-z0-9-]+)\/test$/);
    if (testMatch && req.method === 'POST') {
      let input = {};
      try { input = await body(req, 8192); } catch {}
      const result = await providers.testProvider(testMatch[1], input?.model || null);
      return json(res, 200, result);
    }
    if (url.pathname === '/admin/refresh' && req.method === 'POST') {
      await providers.snapshot(true);
      return json(res, 200, { ok: true });
    }
    if (url.pathname === '/admin/order' && req.method === 'POST') {
      const input = await body(req, 4096);
      if (!Array.isArray(input.ids) || input.ids.length !== store.items.length || new Set(input.ids).size !== input.ids.length || input.ids.some(id => !store.get(id))) throw problem('Неверный порядок провайдеров');
      store.items = input.ids.map(id => store.get(id));
      await store.save();
      return json(res, 200, { ok: true });
    }
    const match = url.pathname.match(/^\/admin\/providers(?:\/([a-z0-9-]+))?$/);
    if (!match) throw problem('Не найдено', 404);
    const id = match[1];
    if (req.method === 'DELETE' && id) {
      await providers.stop(id);
      await store.remove(id);
      return json(res, 200, { ok: true });
    }
    if ((req.method === 'POST' && !id) || (req.method === 'PATCH' && id)) {
      const input = await body(req, 1048576);
      if (input.auth) {
        let auth;
        try { auth = typeof input.auth === 'string' ? JSON.parse(input.auth) : input.auth; } catch { throw problem('Файл auth.json содержит некорректный JSON'); }
        const account = auth?.tokens?.account_id;
        if (account) {
          for (const existing of store.items.filter(p => p.type === 'codex' && p.id !== id)) {
            try {
              const other = JSON.parse(await readFile(existing.authPath, 'utf8'));
              if (other.tokens?.account_id === account) throw problem('Этот аккаунт Codex уже добавлен');
            } catch (error) { if (error.status) throw error; }
          }
        }
      }
      const value = await store.upsert(input, id);
      if (id) await providers.stop(id);
      if (value.type === 'gemini-web' && value.enabled) await providers.refreshGemini(value);
      return json(res, id ? 200 : 201, store.public(value));
    }
    throw problem('Метод не поддерживается', 405);
  }

  const videos = createVideosApi({ keys, providers, json, raw, record });

  async function proxy(req, res, url) {
    let access;
    const bearer = String(req.headers.authorization || '').startsWith('Bearer ') ? req.headers.authorization.slice(7) : null;
    const messagesPath = url.pathname === '/v1/messages';
    const token = bearer || (messagesPath && req.headers['x-api-key']);
    if (token) {
      access = keys.authenticate(token);
    } else if (session(req)) {
      access = { id: 'admin-dashboard', name: 'Панель управления', models: null, antigravityAccounts: null, requestLimit: null, tokenLimit: null, usedRequests: 0, usedTokens: 0 };
    } else {
      access = keys.authenticate(null);
    }
    if (url.pathname === '/v1/models' && req.method === 'GET') return json(res, 200, { object: 'list', data: (await providers.catalog(false, access.antigravityAccounts)).filter(model => keys.allowed(access, model.id, model.aliases)) });
    if (url.pathname === '/v1/videos' || url.pathname.startsWith('/v1/videos/')) {
      return videos.handle(req, res, url, access);
    }
    const imagePath = ['/v1/images/generations', '/v1/images/edits'].includes(url.pathname);
    const searchPath = url.pathname === '/v1/web_search';
    const generation = messagesPath || imagePath || searchPath || ['/v1/chat/completions', '/v1/responses'].includes(url.pathname);
    if (!generation && !/^\/v1\/responses\/[^/]+$/.test(url.pathname)) throw problem('Неизвестный API-маршрут', 404);
    if (generation && req.method !== 'POST') throw problem('Требуется POST', 405);
    if (url.pathname.startsWith('/v1/responses/') && !['GET', 'DELETE'].includes(req.method)) throw problem('Требуется GET или DELETE', 405);
    let payload = null;
    if (!['GET', 'DELETE'].includes(req.method)) {
      const multipart = imagePath && String(req.headers['content-type'] || '').startsWith('multipart/form-data');
      if (!multipart && !String(req.headers['content-type'] || '').startsWith('application/json')) throw problem('Для этого маршрута требуется application/json', 415);
      payload = multipart ? await multipartImagePayload(req, await raw(req)) : await body(req);
      if (imagePath && !payload.model) payload.model = 'antigravity/gemini-3.1-flash-image';
      if (searchPath && !payload.model) payload.model = 'antigravity/gemini-3-flash';
      if (imagePath) {
        payload.images = inputImages(payload);
        delete payload.image;
        if (url.pathname === '/v1/images/edits' && !payload.images.length) throw problem('Передай исходное изображение в image');
        if (!String(payload.prompt || '').trim()) throw problem('Укажи prompt');
      }
      if (searchPath && !String(payload.query || '').trim()) throw problem('Укажи query');
      if (typeof payload.model !== 'string' || !payload.model) throw problem('Укажи model');
      if (access.tokenLimit !== null && payload.n !== undefined && payload.n !== 1) throw problem('Ключ с лимитом токенов поддерживает только n=1');
    }
    const started = Date.now();
    const event = { id: randomUUID(), at: started, apiKeyId: access.id, apiKeyName: access.name, model: payload?.model || null, reasoning: payload?.reasoning?.effort || payload?.reasoning_effort || null, requestedMaxTokens: payload?.max_completion_tokens ?? payload?.max_tokens ?? payload?.max_output_tokens ?? null, finishReason: null, status: null, provider: null, accountName: null, attempts: [], inputTokens: null, outputTokens: null, switches: 0 };
    activeRequests.set(event.id, event);
    publish(event, true);
    let began = false;
    const controller = new AbortController();
    let closedBy = null;
    const stop = reason => { closedBy ||= reason; controller.abort(); };
    req.once('aborted', () => stop('client'));
    res.once('close', () => { if (!res.writableEnded) stop('client'); });
    const timeout = setTimeout(() => stop('timeout'), 900000);
    let pendingError;
    let release = () => {};
    const streamClient = Boolean(payload?.stream) && !imagePath && !searchPath;
    let earlyKeepalive = null;
    const openEarly = () => {
      if (res.headersSent || closedBy) return;
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
      res.flushHeaders();
      res.write(': waiting for upstream\n\n');
      earlyKeepalive = setInterval(() => res.write(': keepalive\n\n'), 15000);
    };
    const failStream = (status, error) => {
      clearInterval(earlyKeepalive);
      event.status = status;
      if (error && typeof error === 'object') {
        event.errorCode = error.code || error.status || event.errorCode || null;
        event.errorType = error.type || event.errorType || null;
        event.streamCompleted = true;
      }
      res.write('data: ' + JSON.stringify({ error }) + '\n\ndata: [DONE]\n\n');
      return res.end();
    };
    try {
      let candidates;
      let previousCacheKey;
      if (payload) {
        if (!keys.allowed(access, payload.model, providers.modelAliases(payload.model))) throw Object.assign(problem('Модель недоступна этому API-ключу', 403), { code: 'model_not_allowed' });
        if (payload.model.startsWith('antigravity/')) await providers.ensureAntigravityModels(access.antigravityAccounts);
        try {
          candidates = providers.candidates(payload.model, access.antigravityAccounts, { requireHttp: imagePath || searchPath, access, allowCapacityFallback: true });
        } catch (error) {
          if (payload.model.startsWith('antigravity/') && error.status === 400 && /недоступна/i.test(error.message)) {
            await providers.ensureAntigravityModels(access.antigravityAccounts, true);
            candidates = providers.candidates(payload.model, access.antigravityAccounts, { requireHttp: imagePath || searchPath, access, allowCapacityFallback: true });
          } else {
            throw error;
          }
        }
        if (messagesPath) {
          candidates = candidates.filter(c => isGo(c.provider));
          if (!candidates.length) throw problem('/v1/messages доступен для OpenCode Go');
        }
        if (payload.previous_response_id) {
          const owner = responseOwners.get(payload.previous_response_id);
          if (!owner || owner.key !== access.id) throw problem('Предыдущий ответ не принадлежит этому ключу или сервер был перезапущен. Отправь полную историю.', 404);
          const owned = candidates.find(candidate => candidate.provider.id === owner.provider);
          if (!owned) throw Object.assign(problem('Аккаунт предыдущего ответа достиг лимита или отключён. Отправь полную историю без previous_response_id для переключения аккаунта.', 429), { code: 'response_account_exhausted' });
          candidates = [owned];
          previousCacheKey = owner.cacheKey;
        }
        await keys.begin(access, payload.model);
        began = true;
      } else {
        const responseId = url.pathname.split('/')[3];
        const owner = responseOwners.get(responseId);
        if (!owner || owner.key !== access.id) throw problem('Ответ не найден для этого API-ключа', 404);
        const provider = store.get(owner.provider);
        if (!provider?.enabled) throw problem('Провайдер ответа недоступен', 503);
        candidates = [{ provider }];
      }
      const rawAffinity = payload && candidates[0]?.provider.type === 'antigravity' ? conversationKey(payload) : null;
      const affinity = rawAffinity ? `${access.id}:${rawAffinity}` : null;
      if (candidates[0]?.provider.type === 'antigravity') candidates = providers.balancer.arrange(candidates, affinity);
      const retryDelays = Array.isArray(options.antigravityRetryDelaysMs) ? options.antigravityRetryDelaysMs : [500, 1000];
      const attemptQueue = candidates.map(candidate => ({ candidate, delayMs: 0 }));
      const transientPool = [];
      let transientRetries = 0;
      const enqueueTransient = (candidate, retryable) => {
        if (!retryable || res.headersSent || closedBy) return;
        if (!transientPool.some(item => item.provider.id === candidate.provider.id && item.model === candidate.model)) {
          transientPool.push(candidate);
        }
      };
      const nextStep = index => {
        if (index + 1 < attemptQueue.length) return true;
        if (transientRetries < retryDelays.length && transientPool.length && !res.headersSent && !closedBy) {
          const target = transientPool[transientRetries % transientPool.length];
          attemptQueue.push({ candidate: target, delayMs: retryDelays[transientRetries] });
          transientRetries++;
          return true;
        }
        return false;
      };
      for (let index = 0; index < attemptQueue.length; index++) {
        const { candidate, delayMs } = attemptQueue[index];
        const provider = candidate.provider;
        release();
        release = () => {};
        if (delayMs > 0) await delay(delayMs, undefined, { signal: controller.signal });
        if (provider.type === 'antigravity') release = providers.balancer.acquire(provider.id);
        if (provider.type === 'codex' && payload) release = await providers.acquireCodex(provider.id, controller.signal);
        event.provider = provider.id;
        event.providerType = provider.type;
        event.providerName = provider.type === 'codex' ? 'Codex' : provider.type === 'antigravity' ? 'Antigravity' : provider.name;
        event.accountName = ['codex', 'antigravity', 'openai'].includes(provider.type) ? provider.name : null;
        publish(event, true);
        const upstream = await providers.ensure(provider);
        const headers = { ...providers.headers(provider), Accept: req.headers.accept || '*/*' };
        for (const name of ['openai-beta', 'idempotency-key', 'x-client-request-id', 'x-session-id', 'x-session-affinity']) if (req.headers[name]) headers[name] = req.headers[name];
        if (payload) headers['Content-Type'] = 'application/json';
        const forwarded = payload ? prepareCompletion(provider, payload, candidate.model, url.pathname) : null;
        if (provider.type === 'codex' && forwarded) {
          const cacheKey = codexCacheKey(forwarded, req.headers, options.apiKey + access.id) ?? previousCacheKey;
          delete forwarded.session_id;
          delete forwarded.conversation_id;
          event.reasoning = forwarded.reasoning?.effort ?? null;
          if (cacheKey) {
            forwarded.prompt_cache_key = cacheKey;
            event.cacheKeyId = createHash('sha256').update(cacheKey).digest('hex').slice(0, 16);
          }
        }
        if (forwarded?.stream && url.pathname === '/v1/chat/completions' && forwarded.stream_options?.include_usage === undefined) forwarded.stream_options = { ...forwarded.stream_options, include_usage: true };
        if (provider.type === 'claude' && forwarded) forwarded.relay_session_key = claudeSessionKey(forwarded, req.headers, options.apiKey, access.id);
        if (forwarded && access.tokenLimit !== null) {
          const remaining = Math.max(1, access.tokenLimit - access.usedTokens);
          const field = url.pathname === '/v1/responses' ? 'max_output_tokens' : forwarded.max_completion_tokens != null ? 'max_completion_tokens' : 'max_tokens';
          forwarded[field] = Math.min(forwarded[field] ?? remaining, remaining);
        }
        event.forwardedMaxTokens = forwarded?.max_completion_tokens ?? forwarded?.max_tokens ?? forwarded?.max_output_tokens ?? null;
        if (provider.type === 'claude' && url.pathname !== '/v1/chat/completions') throw problem('Claude Code поддерживает /v1/chat/completions', 400);
        if (provider.type === 'antigravity' && !['/v1/chat/completions', '/v1/images/generations', '/v1/images/edits', '/v1/web_search'].includes(url.pathname)) throw problem('Antigravity поддерживает /v1/chat/completions, /v1/images/generations, /v1/images/edits и /v1/web_search', 400);
        if (provider.type !== 'antigravity' && imagePath) throw problem('Генерация изображений доступна для моделей antigravity/', 400);
        if (provider.type !== 'antigravity' && searchPath) throw problem('Поиск в интернете доступен для моделей antigravity/', 400);
        if (searchPath && !antigravityModelInfo(candidate.model).search) throw problem(`Модель ${candidate.model} не поддерживает поиск в интернете`, 400);
        if (provider.type === 'gemini-web') {
          const session = await readWebSession(provider.authPath);
          const latest = payload.messages?.findLast(m => m.role === 'user');
          const prompt = payload.prompt || (Array.isArray(latest?.content)
            ? latest.content.map(part => part.text).filter(Boolean).join('\n')
            : latest?.content);
          if (!prompt?.trim()) throw problem('Добавьте описание видео для Veo', 400);
          const refs = Array.isArray(latest?.content) ? latest.content.filter(part => part.type === 'image_url') : [];
          if (refs.length > 1 || (refs.length && payload.input_reference != null)) throw problem('Veo принимает один референс', 400);
          if (refs.length) {
            const image = refs[0].image_url;
            payload.input_reference = typeof image === 'string' ? image : image?.url;
            if (!payload.input_reference) throw problem('Укажите image_url', 400);
          }
          const authuser = session?.authuser ?? provider.authuser ?? 1;

          if (forwarded?.stream) {
            openEarly();
            const sendDelta = (text, deltaObj = {}) => {
              const chunk = {
                id: 'chatcmpl-stream-' + Date.now(), object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000), model: payload.model,
                choices: [{ index: 0, delta: { role: 'assistant', content: text, ...deltaObj } }]
              };
              res.write('data: ' + JSON.stringify(chunk) + '\n\n');
            };

            let result;
            try {
              result = await generateVeoVideo(session, prompt, payload, authuser, statusText => {
                sendDelta('', { reasoning_content: `\n[${new Date().toLocaleTimeString('ru-RU')}] ${statusText}\n` });
              }, controller.signal);
            } catch (error) {
              if (closedBy) throw error;
              event.errorMessage = error.message;
              return failStream(error.status || 502, { message: error.message, code: 'veo_failed' });
            }

            event.status = 200;
            event.actualModel = 'veo-video';

            sendDelta(result.content, { video: result.video, images: result.images });
            const stopChunk = {
              id: 'chatcmpl-stop', object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000), model: payload.model,
              choices: [{ index: 0, delta: {}, finish_reason: 'stop' }]
            };
            res.write('data: ' + JSON.stringify(stopChunk) + '\n\ndata: [DONE]\n\n');
            res.end();
            return;
          }

          const result = await generateVeoVideo(session, prompt, payload, authuser, null, controller.signal);
          event.status = 200;
          event.actualModel = 'veo-video';
          const responseText = result.content;
          const videoData = result.video || null;
          const imagesData = result.images || [];
          return json(res, 200, {
            id: 'chatcmpl-' + result.id,
            object: 'chat.completion',
            created: Math.floor(result.createdAt / 1000),
            model: payload.model,
            choices: [{
              index: 0,
              message: {
                role: 'assistant',
                content: responseText,
                video: videoData,
                images: imagesData
              },
              finish_reason: 'stop'
            }],
            data: videoData ? [{ url: videoData.url, id: result.id, status: result.status, prompt: result.prompt }] : []
          });
        }
        let response;
        if (provider.type === 'antigravity') {
          const attempt = new AbortController();
          controller.signal.addEventListener('abort', () => attempt.abort(), { once: true });
          let stalled = false;
          const isImageModel = antigravityModelInfo(candidate.model).image;
          const waitForOutput = !isOfficialAntigravityBackend(provider, options) && !imagePath && !searchPath && (candidate.model === 'gemini-4-hydrogen' || isImageModel) && (candidates.length > 1 || isImageModel);
          const firstOutputMs = waitForOutput ? Math.min(45000, ANTIGRAVITY_FIRST_BYTE_MS) : ANTIGRAVITY_FIRST_BYTE_MS;
          const deadline = streamClient || waitForOutput ? setTimeout(() => { stalled = true; attempt.abort(); }, firstOutputMs) : null;
          const early = streamClient ? setTimeout(openEarly, EARLY_STREAM_MS) : null;
          try {
            response = await (imagePath ? antigravityImage : searchPath ? antigravityWebSearch : antigravityChat)(provider, forwarded, attempt.signal, waitForOutput, options);
          } catch (error) {
            if (closedBy) throw error;
            const retryableError = !res.headersSent && !(error.status && error.status < 500 && ![403, 408, 429].includes(error.status));
            if (stalled) {
              response = new Response(JSON.stringify({ error: { message: `Google не начал отвечать за ${firstOutputMs / 1000} с на аккаунте ${provider.name}`, type: 'server_error', code: 'upstream_stalled' } }), { status: 503, headers: { 'Content-Type': 'application/json' } });
            } else if (retryableError && (index + 1 < attemptQueue.length || transientRetries < retryDelays.length)) {
              const errStatus = error.status || 502;
              const errMessage = String(error.status ? (error.message || '') : `${error.message || error}${error.cause ? ': ' + (error.cause.message || error.cause) : ''}`).slice(0, 2000);
              response = new Response(JSON.stringify({ error: { message: errMessage, type: 'server_error', code: error.code || 'upstream_error' } }), { status: errStatus, headers: { 'Content-Type': 'application/json' } });
            } else {
              throw error;
            }
          } finally {
            clearTimeout(deadline);
            clearTimeout(early);
          }
        } else if (isGo(provider)) {
          const info = forwarded && (await providers.models(provider)).find(m => m.upstream_model === candidate.model);
          if (messagesPath) {
            for (const name of ['anthropic-version', 'anthropic-beta']) if (req.headers[name]) headers[name] = req.headers[name];
          }
          const sessionId = req.headers['x-opencode-session'] || previousCacheKey || (forwarded && (
            codexCacheKey(forwarded, req.headers, options.apiKey + access.id) || conversationKey(forwarded)
          ));
          response = await goRequest(provider, info, url.pathname, forwarded, headers, controller.signal, sessionId, req.method);
        } else if (provider.type === 'codex' && provider.authPath) {
          if (!forwarded) throw problem('Получение сохранённого ответа по ID не поддерживается в прямом режиме Codex', 404);
          response = await codexDirectRequest(provider, url.pathname, forwarded, {
            sessionId: forwarded.prompt_cache_key || null,
            signal: controller.signal,
            options,
          });
        } else {
          response = await fetch(upstream + url.pathname.slice(3) + url.search, { method: req.method, headers, body: forwarded ? JSON.stringify(forwarded) : undefined, signal: controller.signal, redirect: 'error' });
        }
        const agRetryable = provider.type === 'antigravity' && [400, 403, 404, 429, 500, 502, 503, 504].includes(response.status);
        if ((provider.type === 'codex' && response.status === 429) || (provider.type === 'openai' && response.status === 429) || agRetryable) {
          const raw = await response.text();
          let document;
          try { document = JSON.parse(raw); } catch {}
          if (provider.type === 'antigravity' && [400, 404].includes(response.status) && !antigravityModelUnavailableError(response.status, document, raw)) {
            event.status = response.status;
            event.errorMessage = String(document?.error?.message || raw || '').slice(0, 2000);
            if (document?.error?.code) event.errorCode = document.error.code;
            if (document?.error?.type) event.errorType = document.error.type;
            if (res.headersSent) return failStream(response.status, document?.error || { message: raw.slice(0, 2000) });
            res.writeHead(response.status, { 'Content-Type': 'application/json' });
            return res.end(raw);
          }
          const modelUnavailable = provider.type === 'antigravity' && antigravityModelUnavailableError(response.status, document, raw);
          const upstreamMessage = String(document?.error?.message || raw || '').slice(0, 2000);
          const suspended = provider.type === 'antigravity' && accountDisabledError(response.status, document);
          const nonTos403 = provider.type === 'antigravity' && response.status === 403 && !suspended;
          const transient5xx = provider.type === 'antigravity' && [500, 502, 504].includes(response.status);
          const ineligible = provider.type === 'antigravity' && response.status === 503 && document?.error?.code === 'location_ineligible';
          const isTransientCapacity = provider.type === 'antigravity' && response.status === 503 && !ineligible;
          enqueueTransient(candidate, transient5xx || isTransientCapacity);
          if (nonTos403 || transient5xx) {
            if (transient5xx) providers.markCapacity(provider, candidate.model, STALL_COOLDOWN_SECONDS);
            event.errorMessage = upstreamMessage;
            if (document?.error?.code) event.errorCode = document.error.code;
            if (document?.error?.type) event.errorType = document.error.type;
            const willContinue = nextStep(index);
            if (willContinue || pendingError) {
              (event.attempts ||= []).push({ provider: provider.id, account: provider.name, status: response.status, code: document?.error?.code || null, message: upstreamMessage });
            }
            if (willContinue) {
              event.switches++;
              continue;
            }
            if (!pendingError) {
              event.status = response.status;
              if (document?.usage) {
                event.inputTokens = document.usage.input_tokens ?? document.usage.prompt_tokens ?? event.inputTokens;
                event.outputTokens = document.usage.output_tokens ?? document.usage.completion_tokens ?? event.outputTokens;
                event.cachedInputTokens = document.usage.input_tokens_details?.cached_tokens ?? document.usage.prompt_tokens_details?.cached_tokens ?? document.usage.cache_read_input_tokens ?? event.cachedInputTokens ?? null;
              }
              event.streamCompleted = true;
              if (res.headersSent) return failStream(response.status, document?.error || { message: raw.slice(0, 2000) });
              res.writeHead(response.status, { 'Content-Type': 'application/json' });
              return res.end(raw);
            }
          } else {
            (event.attempts ||= []).push({ provider: provider.id, account: provider.name, status: response.status, code: document?.error?.code || null, message: upstreamMessage });
            event.errorMessage = upstreamMessage;
            if (document?.error?.code) event.errorCode = document.error.code;
            if (document?.error?.type) event.errorType = document.error.type;
          }
          if (!nonTos403 && !transient5xx && (suspended || modelUnavailable || quotaError(response.status, document) || provider.type === 'antigravity' || provider.type === 'openai')) {
            const capacity = provider.type === 'antigravity' && response.status === 503;
            const stalled = document?.error?.code === 'upstream_stalled';
            if (suspended) providers.markSuspended(provider, document);
            else if (ineligible) providers.markIneligible(provider, document);
            else if (modelUnavailable) {
              if (!searchPath) providers.markModelUnavailable(provider, candidate.model, MODEL_UNAVAILABLE_COOLDOWN_SECONDS);
            }
            else if (capacity) providers.markCapacity(provider, candidate.model, stalled ? STALL_COOLDOWN_SECONDS : CAPACITY_COOLDOWN_SECONDS);
            else if (provider.type === 'openai') providers.markOpenAiLimited(provider, document, response.headers.get('retry-after'), candidate.model, url.pathname);
            else providers.markLimited(provider, document, response.headers.get('retry-after'), candidate.model);
            const nextError = {
              status: response.status,
              raw,
              retry: response.headers.get('retry-after'),
              suspended,
              ineligible,
              modelUnavailable,
              code: document?.error?.code || null,
              appealUrl: document?.error?.appeal_url || null,
              errorMessage: document?.error?.message || null,
            };
            if (!pendingError || !(pendingError.status === 503 && !pendingError.ineligible && response.status === 429)) {
              pendingError = nextError;
            }
            if (nextStep(index)) { event.switches++; continue; }
          }
          if (pendingError) {
            const finalStatus = pendingError.status;
            event.status = finalStatus;
            if (pendingError.retry && !res.headersSent) res.setHeader('Retry-After', pendingError.retry);
            const msg = pendingError.suspended
              ? (Array.isArray(access.antigravityAccounts)
                ? 'Привязанные к этому ключу аккаунты Antigravity заблокированы Google (TOS_VIOLATION).'
                : 'Все доступные аккаунты Antigravity заблокированы Google (TOS_VIOLATION).')
              : pendingError.modelUnavailable
                ? (pendingError.errorMessage || `Модель ${candidate.model} недоступна на выбранных аккаунтах Antigravity.`)
              : finalStatus === 503
                ? (pendingError.code === 'upstream_stalled'
                  ? 'Не удалось получить ответ Antigravity до таймаута. Подробности по аккаунтам — в журнале запросов.'
                  : pendingError.code === 'location_ineligible'
                    ? (pendingError.errorMessage || 'Аккаунт Antigravity недоступен в текущем регионе (Eligibility check failed).')
                    : `Модель ${candidate.model} временно недоступна на серверах Google. Повтори позже.`)
                : (provider.type === 'antigravity'
                  ? (Array.isArray(access.antigravityAccounts) ? 'Лимиты привязанных к этому ключу аккаунтов Antigravity исчерпаны.' : 'Лимиты всех доступных аккаунтов Antigravity исчерпаны.')
                  : provider.type === 'openai'
                    ? 'Лимиты всех доступных аккаунтов внешнего API исчерпаны. Ожидаем восстановления.'
                    : 'Лимиты всех доступных аккаунтов Codex исчерпаны.');
            event.errorMessage = msg;
            const poolError = {
              message: 'Сервис временно недоступен. Повторите попытку позже.',
              type: (pendingError.suspended || pendingError.modelUnavailable) ? 'invalid_request_error' : finalStatus === 503 ? 'server_error' : 'rate_limit_error',
              code: pendingError.suspended
                ? 'antigravity_pool_suspended'
                : pendingError.modelUnavailable
                  ? 'antigravity_model_unavailable'
                : finalStatus === 503
                  ? (pendingError.code === 'location_ineligible' ? 'antigravity_location_ineligible' : 'antigravity_model_capacity')
                  : provider.type + '_pool_exhausted',
              ...(pendingError.appealUrl ? { appeal_url: pendingError.appealUrl } : {}),
            };
            event.errorCode = poolError.code;
            event.errorType = poolError.type;
            if (res.headersSent) return failStream(finalStatus, poolError);
            return json(res, finalStatus, { error: poolError });
          }
          event.status = response.status;
          if (res.headersSent) return failStream(response.status, document?.error || { message: raw.slice(0, 2000) });
          res.writeHead(response.status, { 'Content-Type': 'application/json' });
          return res.end(raw);
        }
        event.status = response.status;
        if (response.ok) {
          event.errorMessage = null;
          event.errorCode = null;
          event.errorType = null;
          if (!Array.isArray(access.antigravityAccounts)) providers.stick(provider, candidate.model);
          if (provider.type === 'antigravity') {
            providers.clearCapacity(provider.id, candidate.model);
            providers.clearModelLimited(provider.id, candidate.model);
            const stickyId = !Array.isArray(access.antigravityAccounts) ? providers.sticky.get(quotaGroup(candidate.model)) : null;
            const keepSticky = stickyId && stickyId !== provider.id && providers.isStickyHealthy(stickyId, candidate.model);
            if (!keepSticky) providers.balancer.bind(affinity, provider.id);
          }
        }
        const responseHeaders = { 'Content-Type': response.headers.get('content-type') || 'application/json', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no', 'X-Relay-Provider': provider.id };
        if (provider.type === 'codex' && typeof event.reasoning === 'string' && /^[a-z0-9_-]{1,32}$/i.test(event.reasoning)) {
          responseHeaders['X-Relay-Reasoning-Effort'] = event.reasoning;
        }
        for (const [name, value] of response.headers) if (name === 'retry-after' || name === 'x-request-id' || name.startsWith('x-ratelimit-')) responseHeaders[name] = value;
        clearInterval(earlyKeepalive);
        if (!res.headersSent) {
          res.writeHead(response.status, responseHeaders);
          res.flushHeaders();
        } else if (!response.ok) {
          const text = await response.text();
          let document;
          try { document = JSON.parse(text); } catch {}
          if (document?.usage) {
            event.inputTokens = document.usage.input_tokens ?? document.usage.prompt_tokens ?? event.inputTokens;
            event.outputTokens = document.usage.output_tokens ?? document.usage.completion_tokens ?? event.outputTokens;
            event.cachedInputTokens = document.usage.input_tokens_details?.cached_tokens ?? document.usage.prompt_tokens_details?.cached_tokens ?? document.usage.cache_read_input_tokens ?? event.cachedInputTokens ?? null;
          }
          event.errorMessage = String(document?.error?.message || text).slice(0, 2000);
          return failStream(response.status, document?.error || { message: event.errorMessage });
        }
        const isStream = responseHeaders['Content-Type'].includes('text/event-stream');
        const decoder = new TextDecoder();
        let pending = '';
        const observe = value => {
          if (value.error) {
            event.errorCode = value.error.code || value.error.status || 'stream_error';
            event.errorType = value.error.type || null;
            event.errorMessage = String(typeof value.error === 'string' ? value.error : value.error.message || JSON.stringify(value.error)).slice(0, 2000);
            if (response.ok) event.status = value.error.type === 'rate_limit_error' ? 429 : accountDisabledError(403, value) ? 403 : 502;
            if (provider.type === 'antigravity' && value.error.code === 'usage_limit_reached') providers.markLimited(provider, value, null, candidate.model);
            if (provider.type === 'antigravity' && accountDisabledError(403, value)) providers.markSuspended(provider, value);
            if (provider.type === 'openai' && (value.error.status === 429 || value.error.code === 429 || value.error.type === 'rate_limit_error')) {
              providers.markOpenAiLimited(provider, value, null, candidate.model, url.pathname);
            }
          }
          const finish = value.choices?.find(choice => choice.finish_reason)?.finish_reason || value.response?.incomplete_details?.reason;
          if (finish) event.finishReason = finish;
          if (typeof (value.model || value.response?.model) === 'string') event.actualModel = value.model || value.response.model;
          // Retrieving a stored response returns its original usage, not a second generation.
          if (!payload) return;
          const usage = value.usage || value.response?.usage || value.message?.usage;
          if (messagesPath && value.type === 'message_stop') event.streamCompleted = true;
          if (messagesPath && (value.stop_reason || value.delta?.stop_reason)) event.finishReason = value.stop_reason || value.delta.stop_reason;
          if (usage) {
            event.inputTokens = messagesPath && usage.input_tokens != null
              ? usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0)
              : usage.input_tokens ?? usage.prompt_tokens ?? event.inputTokens;
            event.outputTokens = usage.output_tokens ?? usage.completion_tokens ?? event.outputTokens;
            event.cachedInputTokens = usage.input_tokens_details?.cached_tokens ?? usage.prompt_tokens_details?.cached_tokens ?? usage.cache_read_input_tokens ?? event.cachedInputTokens ?? null;
            event.reasoningTokens = usage.output_tokens_details?.reasoning_tokens ?? usage.completion_tokens_details?.reasoning_tokens ?? event.reasoningTokens ?? null;
          }
          const responseId = value.response?.id || (value.object === 'response' ? value.id : null);
          if (responseId) {
            responseOwners.set(responseId, { provider: provider.id, key: access.id, cacheKey: provider.type === 'codex' ? forwarded.prompt_cache_key : headers['x-opencode-session'] });
            if (responseOwners.size > 1000) responseOwners.delete(responseOwners.keys().next().value);
          }
        };
        if (response.body) for await (const chunk of response.body) {
          const text = decoder.decode(chunk, { stream: true });
          if (isStream) {
            pending += text;
            let newline;
            while ((newline = pending.indexOf('\n')) >= 0) {
              const line = pending.slice(0, newline).trim();
              pending = pending.slice(newline + 1);
              const data = line.startsWith('data:') ? line.slice(5).trimStart() : '';
              if (data === '[DONE]' || line.startsWith('event: response.completed')) event.streamCompleted = true;
              else if (data) try { observe(JSON.parse(data)); } catch {}
            }
            if (pending.length > 4194304) pending = '';
          } else if (pending.length < 1048576) pending += text;
          if (!res.write(chunk)) await once(res, 'drain', { signal: controller.signal });
        }
        if (!isStream) try {
          const parsed = JSON.parse(pending);
          observe(parsed);
          if (!response.ok && parsed?.error) event.streamCompleted = true;
        } catch {}
        return res.end();
      }
    } catch (error) {
      if (closedBy) {
        event.status = closedBy === 'client' ? 499 : 504;
        event.errorCode = closedBy === 'client' ? 'client_closed' : 'router_timeout';
        event.errorMessage = closedBy === 'client' ? 'Клиент закрыл соединение раньше, чем пришёл ответ.' : 'Ответ не уложился в 15 минут, роутер прервал запрос.';
        if (closedBy === 'timeout' && !res.headersSent) throw Object.assign(problem(event.errorMessage, 504), { code: event.errorCode });
        res.destroy();
        return;
      }
      event.status = res.headersSent ? event.status : error.status || 502;
      event.errorMessage = String(error.status ? (error.message || '') : `${error.message || error}${error.cause ? ': ' + (error.cause.message || error.cause) : ''}`).slice(0, 2000);
      event.errorCode = error.code || event.errorCode || null;
      if (!error.status) {
        event.errorStack = String(error.stack || '').split('\n').slice(0, 6).join('\n');
        console.error(`request ${event.id} ${event.model} via ${event.provider}: ${error.stack || error}${error.cause ? ' cause: ' + (error.cause.stack || error.cause) : ''}`);
      }
      if (res.headersSent) res.destroy();
      else throw Object.assign(problem(error.status ? error.message : 'Провайдер недоступен или соединение прервано', event.status), { code: error.code });
    } finally {
      release();
      clearInterval(earlyKeepalive);
      clearTimeout(timeout);
      event.durationMs = Date.now() - started;
      record(event);
      if (began) await keys.finish(access, event);
    }
  }

  const inflight = new Set();
  const server = createServer(async (req, res) => {
    let finish;
    const pending = new Promise(resolve => { finish = resolve; });
    inflight.add(pending);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === '/healthz') return json(res, 200, { status: 'ok' });
      if (url.pathname.startsWith('/admin/')) return await admin(req, res, url);
      if (url.pathname.startsWith('/v1/')) return await proxy(req, res, url);
      if (req.method === 'GET' && assets.has(url.pathname)) {
        const [name, type] = assets.get(url.pathname);
        res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
        res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
        return res.end(await readFile(join(root, name)));
      }
      throw problem('Не найдено', 404);
    } catch (error) {
      if (res.headersSent) return res.destroy();
      const status = error.status || 500;
      json(res, status, { error: { message: error.status && status !== 429 && status < 500 ? error.message : 'Сервис временно недоступен. Повторите попытку позже.', type: status === 429 ? 'rate_limit_error' : status < 500 ? 'invalid_request_error' : 'server_error', code: error.code || (status === 401 ? 'invalid_api_key' : 'request_failed') } });
    } finally {
      inflight.delete(pending);
      finish();
    }
  });
  let checking;
  const stopKeepalive = startKeepalive(store, provider => providers.refreshGemini(provider, true));
  server.once('close', stopKeepalive);
  const timer = setInterval(() => {
    if (checking || !store.pool.rows.length) return;
    checking = store.proxyAction({ action: 'check' })
      .catch(() => console.error('Ошибка фоновой проверки пула прокси'))
      .finally(() => { checking = null; });
  }, 300000);
  timer.unref();
  server.once('close', () => clearInterval(timer));
  server.requestTimeout = 600000;
  server.headersTimeout = 15000;
  return { server, store, providers, close: async () => { clearInterval(timer); await videos.close(); await providers.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await Promise.allSettled([...inflight]); await keys.queue; await logWrite.catch(() => {}); } };
}
