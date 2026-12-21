import { readFile, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { problem } from './store.js';
import { goModels, goRequest, isGo } from './opencode.js';
import { goUsage } from './opencode-usage.js';
import { claudeAccessToken } from './claude-auth.js';
import { antigravityBackend, isOfficialAntigravityBackend, availableModels, chat as antigravityChat, image as antigravityImage, quota as antigravityQuota } from './antigravity/client.js';
import { cliBinary, closeCliPool, stopCliProvider } from './antigravity/cli.js';
import { resolveAgentApiBinary, stopAgentApiProvider } from './antigravity/agentapi.js';
import { readCliQuota } from './antigravity/cli-quota.js';
import { readLocalCredential } from './antigravity/auth.js';
import { familyOf, modelInfo as antigravityModelInfo, quotaGroup } from './antigravity/models.js';
import { Balancer } from './antigravity/balancer.js';
import { readWebSession } from './gemini-web/auth.js';
import { checkSession, pingAndKeepalive } from './gemini-web/client.js';
import { prepareCompletion } from './completion.js';
import { relayConfigured } from './antigravity/relay-client.js';
import { fetchCodexModels, fetchCodexUsage } from './codex/client.js';
import { codexDirectRequest } from './codex/bridge.js';

const CODEX_CONCURRENCY = 4;
const OPENAI_RECOVERY_SCHEDULE_MS = [10 * 60 * 1000, 30 * 60 * 1000];

function normalizeBaseUrl(raw) {
  try {
    const parsed = new URL(String(raw || '').trim());
    return `${parsed.origin.toLowerCase()}${parsed.pathname.replace(/\/+$/, '')}`;
  } catch {
    return String(raw || '').trim().replace(/\/+$/, '').toLowerCase();
  }
}

function sameBaseUrl(a, b) {
  return Boolean(a && b) && normalizeBaseUrl(a) === normalizeBaseUrl(b);
}

function supportsOpenAiModel(state, upstream, allowUnloaded = false) {
  if (!state?.modelUpdatedAt) return allowUnloaded;
  return (state.models || []).some(m => m.upstream_model === upstream || m.id === upstream || m.id.endsWith('/' + upstream));
}

export function tokenPayload(token) {
  try { return JSON.parse(Buffer.from(token.split('.')[1], 'base64url')); } catch { return {}; }
}

async function claudeAccount(provider, path) {
  const token = await claudeAccessToken(provider.authPath);
  if (!token) throw problem('Добавь авторизацию Claude Code');
  const response = await fetch('https://api.anthropic.com' + path, {
    headers: { Authorization: 'Bearer ' + token, 'anthropic-beta': 'oauth-2025-04-20', 'anthropic-version': '2023-06-01' },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw problem(response.status === 401 ? 'Авторизация Claude истекла. Войди заново.' : response.status === 403 ? 'Токен без доступа к лимитам. Войди через аккаунт Claude.' : `Claude API: HTTP ${response.status}`);
  return response.json();
}

function claudeWindow(window) {
  if (!Number.isFinite(window?.utilization)) return null;
  const reset = Date.parse(window.resets_at);
  return { used_percent: window.utilization, reset_at: Number.isFinite(reset) ? reset / 1000 : null };
}

const CLAUDE_EXTRA_WINDOWS = [['seven_day_opus', 'Opus · неделя'], ['seven_day_sonnet', 'Sonnet · неделя'], ['seven_day_oauth_apps', 'Приложения · неделя']];

export function claudeExtraWindows(data) {
  return CLAUDE_EXTRA_WINDOWS.map(([key, label]) => { const window = claudeWindow(data?.[key]); return window && { label, ...window }; }).filter(Boolean);
}

export function claudeExtraUsage(extra) {
  if (!extra?.is_enabled) return { enabled: false };
  const scale = 10 ** (Number.isInteger(extra.decimal_places) ? extra.decimal_places : 2);
  const amount = value => Number.isFinite(value) ? value / scale : null;
  return { enabled: true, used: amount(extra.used_credits), limit: amount(extra.monthly_limit), currency: extra.currency || null, used_percent: Number.isFinite(extra.utilization) ? extra.utilization : null };
}

async function claudeProfile(provider) {
  const read = async path => { try { return JSON.parse(await readFile(path, 'utf8')); } catch { return {}; } };
  const [auth, settings] = await Promise.all([read(provider.authPath), read(dirname(provider.authPath) + '/.claude.json')]);
  return { plan: auth.claudeAiOauth?.subscriptionType || null, email: settings.oauthAccount?.emailAddress || null };
}

export function modelContext(model) {
  const fields = ['context_window', 'max_context_length', 'context_length', 'max_context_tokens', 'model_context_window', 'max_model_len', 'n_ctx', 'max_position_embeddings'];
  const sources = [model, model.top_provider, model.limits, model.limit, model.metadata, model.capabilities, model.architecture];
  for (const source of sources) {
    if (!source || typeof source !== 'object') continue;
    for (const field of [...fields, ...(source === model.limits || source === model.limit ? ['context'] : [])]) {
      const raw = source[field];
      if (typeof raw !== 'number' && typeof raw !== 'string') continue;
      const value = Number(raw);
      if (Number.isSafeInteger(value) && value > 0) return value;
    }
  }
  return null;
}

const codexVisionModel = /^(?:gpt-(?:reserve|[56](?:\.\d+)?(?:-astra|-sol|-luna|-terra|-codex(?:-mini|-max)?|-mini|-nano)?)|codex-auto-review)$/;

function imageMetadata(model, codexId) {
  const raw = [model.input_modalities, model.inputModalities, model.modalities?.input, model.architecture?.input_modalities]
    .find(value => Array.isArray(value) && value.length);
  const inputs = [...new Set(raw?.filter(value => typeof value === 'string').map(value => value.split('/')[0]))];
  const explicit = [model.supports_vision, model.supports_image_input, model.supportsVision]
    .find(value => typeof value === 'boolean');
  if (explicit === undefined && !inputs.length && !codexVisionModel.test(codexId)) return {};
  const vision = explicit ?? (!inputs.length || inputs.includes('image'));
  if (!inputs.length) inputs.push('text');
  if (vision && !inputs.includes('image')) inputs.push('image');
  const modalities = vision ? inputs : inputs.filter(value => value !== 'image');
  return {
    supports_vision: vision,
    supports_image_input: vision,
    input_modalities: modalities,
    architecture: { ...model.architecture, input_modalities: modalities },
  };
}

const WINDOW_LABELS = { '5h': '5 часов', week: 'неделя', day: 'день', month: 'месяц', quota: 'остаток' };

export function planLabel(plan) {
  if (!plan) return null;
  const text = String(plan);
  if (/ultra/i.test(text)) return 'AI Ultra';
  if (/pro/i.test(text)) return 'AI Pro';
  if (/standard/i.test(text)) return 'Standard';
  if (/free/i.test(text)) return 'Free';
  return text.replace(/-tier$/, '');
}

export function antigravityUsage(summary) {
  const pick = (group, name) => group?.windows.find(w => w.window === name) || null;
  const main = summary.groups.find(group => group.key === 'gemini') || summary.groups[0];
  const rate_limit = { primary_window: pick(main, '5h') || main?.windows[0] || null, secondary_window: pick(main, 'week') || null };
  const additional = summary.groups.flatMap(group => group.windows.filter(w => group !== main || (w !== rate_limit.primary_window && w !== rate_limit.secondary_window)).map(w => ({ label: `${group.label} · ${WINDOW_LABELS[w.window] || w.window}`, used_percent: w.used_percent, reset_at: w.reset_at })));
  return { plan_type: planLabel(summary.plan), onboard_tier: summary.onboardTier || null, rate_limit, additional, groups: summary.groups };
}

export function modelQuotaGroups(models = {}) {
  const groups = new Map();
  for (const [id, info] of Object.entries(models)) {
    const remaining = Number.isFinite(info?.remaining) ? info.remaining : (info?.reset_at ? 0 : null);
    if (!Number.isFinite(remaining)) continue;
    const key = quotaGroup(id);
    const used = Math.round((1 - remaining) * 1000) / 10;
    const current = groups.get(key);
    if (!current || used < current.windows[0].used_percent) groups.set(key, { key, label: { gemini: 'Gemini', argon: 'Gemini 4 Argon', image: 'Изображения' }[key] || 'Claude и GPT', windows: [{ window: 'quota', used_percent: used, reset_at: info.reset_at }] });
  }
  return [...groups.values()];
}

function imageCooldownInfo(state) {
  const now = Date.now();
  let maxUntil = 0;
  for (const [id, until] of state?.modelCooldown || []) {
    if (until > now && quotaGroup(id) === 'image' && until > maxUntil) maxUntil = until;
  }
  return maxUntil > now ? Math.ceil(maxUntil / 1000) : null;
}

function pickImageWindowSlot(resetAt, baseGroups = []) {
  const slots = new Set(baseGroups.flatMap(g => (g.windows || []).map(w => w.window)));
  const nowSec = Date.now() / 1000;
  if (resetAt && resetAt > nowSec + 24 * 3600) {
    return (slots.has('week') || slots.has('5h')) ? 'week' : 'quota';
  }
  if (slots.has('5h')) return '5h';
  if (slots.has('week')) return 'week';
  return 'quota';
}

function imageQuotaGroup(state, baseGroups = []) {
  const cooldownReset = imageCooldownInfo(state);
  const modelEntries = Object.entries(state?.modelQuota || {}).filter(([id]) => quotaGroup(id) === 'image');
  let best = null;
  for (const [, info] of modelEntries) {
    const remaining = Number.isFinite(info?.remaining) ? info.remaining : (info?.reset_at ? 0 : null);
    if (!Number.isFinite(remaining) && !info?.reset_at) continue;
    const used = Number.isFinite(remaining) ? Math.round((1 - remaining) * 1000) / 10 : 100;
    if (!best || used < best.used) best = { used, reset: info.reset_at || null };
  }
  if (cooldownReset) {
    return {
      key: 'image',
      label: 'Изображения',
      windows: [{ window: pickImageWindowSlot(cooldownReset, baseGroups), used_percent: 100, reset_at: cooldownReset }],
    };
  }
  if (!best) return null;
  return {
    key: 'image',
    label: 'Изображения',
    windows: [{ window: pickImageWindowSlot(best.reset, baseGroups), used_percent: best.used, reset_at: best.reset }],
  };
}

function mergeAntigravityImageUsage(provider, state) {
  if (provider?.type !== 'antigravity' || !state?.usage) return state?.usage || null;
  const baseGroups = (state.usage.groups || []).filter(g => g.key !== 'image');
  const imageGroup = imageQuotaGroup(state, baseGroups);
  if (!imageGroup) return state.usage;
  const groups = [...baseGroups, imageGroup];
  const main = groups.find(g => g.key === 'gemini') || groups[0];
  const rate_limit = state.usage.rate_limit || { primary_window: null, secondary_window: null };
  const additional = groups.flatMap(group => group.windows
    .filter(w => group !== main || (w !== rate_limit.primary_window && w !== rate_limit.secondary_window))
    .map(w => ({ label: `${group.label} · ${WINDOW_LABELS[w.window] || w.window}`, used_percent: w.used_percent, reset_at: w.reset_at })));
  return { ...state.usage, additional, groups };
}

export function groupExhausted(state, group) {
  if (state?.groupCooldown?.[group] > Date.now()) return true;
  const groups = state?.usage?.groups || [];
  const own = groups.find(item => item.key === group) || (group === 'argon' ? groups.find(item => item.key === 'gemini') : null);
  const windows = own?.windows || [];
  return windows.some(w => w.used_percent >= 100 && w.reset_at * 1000 > Date.now());
}

export function groupDepleted(state, group) {
  if (state?.groupCooldown?.[group] > Date.now() + 60000) return true;
  return groupExhausted({ ...state, groupCooldown: undefined }, group);
}

export function modelDepleted(state, model) {
  if (!model) return false;
  const threshold = Date.now() + 60000;
  const family = familyOf(model);
  return Boolean(
    (state?.modelCooldown?.get(model) > threshold)
    || (family && state?.modelCooldown?.get(family) > threshold)
  );
}

function supportsAntigravityModel(state, upstream) {
  if (!state.modelUpdatedAt) return true;
  const prefixed = 'antigravity/' + upstream;
  return state.models.some(m => m.upstream_model === upstream || m.id === prefixed || m.upstream === upstream || Object.values(m.variants || {}).includes(upstream));
}

export function exhausted(state) {
  if (state?.openAiBlocked || state?.cooldownUntil > Date.now()) return true;
  const rate = state?.usage?.rate_limit;
  const windows = [rate?.primary_window, rate?.secondary_window];
  if (state?.usage?.plan_type === 'OpenCode Go') windows.push(state.usage.additional_rate_limits?.[0]?.rate_limit?.primary_window);
  return windows.some(window => {
    return window?.used_percent >= 100 && window.reset_at * 1000 > Date.now();
  });
}

export function accountDisabledError(status, document) {
  if (status !== 403) return false;
  const error = document?.error || {};
  const code = String(error.code || error.reason || error.status || '').toUpperCase();
  if (code === 'TOS_VIOLATION') return true;
  const message = String(error.message || '');
  return /disabled in this account|violation of terms of service|submit an appeal/i.test(message);
}

export function accountSuspended(state) {
  return Boolean(state?.suspendedUntil && state.suspendedUntil > Date.now());
}

export function quotaError(status, document) {
  if (status !== 429) return false;
  const error = document?.error || {};
  const code = error.code || error.type;
  if (['usage_limit_reached', 'insufficient_quota', 'usage_not_included', 'organization_usage_limit_exceeded'].includes(code)) return true;
  return ['rate_limit_exceeded', 'rate_limit_error'].includes(code) && /(?:usage limit|weekly limit|5.hour limit|quota|credit balance)/i.test(String(error.message || ''));
}

async function withNetworkRetry(task, attempts = 3) {
  for (let attempt = 1; ; attempt++) {
    try { return await task(); }
    catch (error) {
      if (error.status || attempt >= attempts) throw error;
      await delay(1000 * attempt);
    }
  }
}

export class Providers {
  constructor(store, options, settings = null) {
    this.store = store;
    this.options = options;
    this.settings = settings;
    this.states = new Map();
    this.children = new Map();
    this.starts = new Map();
    this.recoveryTimers = new Map();
    this.recoveryControllers = new Map();
    this.closing = false;
    this.stickyPath = options.dataDir ? join(options.dataDir, 'sticky.json') : null;
    this.suspendedPath = options.dataDir ? join(options.dataDir, 'suspended.json') : null;
    this.sticky = new Map();
    this.suspended = new Map();
    this.suspendedWrite = Promise.resolve();
    this.balancer = new Balancer(options.antigravityConcurrency);
    try { this.sticky = new Map(Object.entries(JSON.parse(readFileSync(this.stickyPath, 'utf8')))); } catch {}
    try {
      const saved = JSON.parse(readFileSync(this.suspendedPath, 'utf8'));
      const now = Date.now();
      for (const [id, entry] of Object.entries(saved || {})) {
        if (entry?.until > now) {
          this.suspended.set(id, entry);
          Object.assign(this.state(id), {
            suspendedUntil: entry.until,
            suspendedReason: entry.reason || 'TOS_VIOLATION',
            suspendedMessage: entry.message || 'Аккаунт заблокирован Google (TOS_VIOLATION)',
            appealUrl: entry.appealUrl || null,
          });
        }
      }
    } catch {}
  }

  stick(provider, model) {
    if (provider.type !== 'antigravity') return;
    const group = quotaGroup(model || '');
    const current = this.store.items.find(p => p.id === this.sticky.get(group) && p.type === 'antigravity' && p.enabled);
    const currentState = current ? this.state(current.id) : null;
    const depleted = current && (
      accountSuspended(currentState)
      || groupDepleted(currentState, group)
      || (group === 'image' && modelDepleted(currentState, model))
    );
    if (current && (current.id === provider.id || !depleted)) return;
    this.sticky.set(group, provider.id);
    this.saveSticky();
  }

  codexPool() {
    const pool = this.store.items.filter(p => p.type === 'codex' && this.isProviderEnabled(p));
    const selected = this.sticky.get('codex');
    if (!selected) return pool;
    const start = pool.findIndex(p => p.id === selected);
    const ordered = start > 0 ? [...pool.slice(start), ...pool.slice(0, start)] : pool;
    const active = ordered.find(p => !exhausted(this.state(p.id)));
    if (active && active.id !== selected) {
      this.sticky.set('codex', active.id);
      this.saveSticky();
    }
    return ordered;
  }

  use(provider) {
    if (provider?.type === 'codex') {
      if (!this.store.items.some(p => p.type === 'codex' && p.id === provider.id)) throw problem('Аккаунт Codex не найден', 404);
      if (!this.isProviderEnabled(provider)) throw problem('Сначала включи аккаунт Codex');
      if (exhausted(this.state(provider.id))) throw problem('Лимит аккаунта Codex исчерпан');
      this.sticky.set('codex', provider.id);
      this.saveSticky();
      return;
    }
    if (provider?.type !== 'antigravity') throw problem('Выбрать вручную можно только аккаунт Codex или Antigravity');
    if (!provider.enabled) throw problem('Сначала включи аккаунт');
    this.clearSuspended(provider.id);
    for (const group of ['gemini', 'argon', 'claude-gpt', 'image']) this.sticky.set(group, provider.id);
    this.saveSticky();
    this.balancer.affinity.clear();
    const state = this.state(provider.id);
    if (state.groupCooldown) state.groupCooldown = {};
    if (state.modelCooldown) state.modelCooldown.clear();
    if (state.modelUnavailable) state.modelUnavailable.clear();
    if (state.capacityCooldown) state.capacityCooldown.clear();
  }

  isStickyHealthy(providerId, model) {
    const provider = this.store.items.find(p => p.id === providerId && p.type === 'antigravity' && this.isProviderEnabled(p));
    if (!provider) return false;
    const state = this.state(providerId);
    if (accountSuspended(state)) return false;
    const group = quotaGroup(model || '');
    if (groupDepleted(state, group)) return false;
    const family = familyOf(model || '');
    const now = Date.now();
    if ((state.modelCooldown?.get(model) > now + 60000) || (state.modelCooldown?.get(family) > now + 60000)) return false;
    return true;
  }

  saveSticky() {
    if (this.stickyPath) writeFile(this.stickyPath, JSON.stringify(Object.fromEntries(this.sticky)), { mode: 0o600 }).catch(() => {});
  }

  saveSuspended() {
    if (!this.suspendedPath) return;
    const now = Date.now();
    for (const [id, entry] of this.suspended) if (!(entry?.until > now)) this.suspended.delete(id);
    const data = JSON.stringify(Object.fromEntries(this.suspended));
    this.suspendedWrite = this.suspendedWrite.catch(() => {}).then(() => writeFile(this.suspendedPath, data, { mode: 0o600 }));
  }

  clearSuspended(id) {
    const state = this.states.get(id);
    if (state) {
      state.suspendedUntil = 0;
      state.suspendedReason = null;
      state.suspendedMessage = null;
      state.appealUrl = null;
    }
    if (this.suspended.delete(id)) this.saveSuspended();
  }

  markSuspended(provider, document, seconds = 86400) {
    const state = this.state(provider.id);
    const error = document?.error || {};
    const reason = error.reason || 'TOS_VIOLATION';
    const appealUrl = error.appeal_url || null;
    const until = Date.now() + Math.max(60, Number(seconds) || 86400) * 1000;
    const message = reason === 'LOCATION_INELIGIBLE'
      ? 'Аккаунт недоступен в текущем регионе (LOCATION_INELIGIBLE). Проверь регион Google-аккаунта или укажи персональный прокси.'
      : appealUrl
        ? `Аккаунт заблокирован Google (${reason}). Подай апелляцию: ${appealUrl}`
        : `Аккаунт заблокирован Google (${reason})`;
    state.suspendedUntil = until;
    state.suspendedReason = reason;
    state.suspendedMessage = message;
    state.appealUrl = appealUrl;
    this.suspended.set(provider.id, { until, reason, message, appealUrl, at: Date.now() });
    this.saveSuspended();
    let stickyChanged = false;
    for (const [group, id] of this.sticky) {
      if (id === provider.id) {
        this.sticky.delete(group);
        stickyChanged = true;
      }
    }
    if (stickyChanged) this.saveSticky();
    for (const [key, entry] of this.balancer.affinity) {
      if (entry.id === provider.id) this.balancer.affinity.delete(key);
    }
  }

  markIneligible(provider, document, seconds = 21600) {
    const error = document?.error || {};
    this.markSuspended(provider, {
      error: {
        ...error,
        reason: 'LOCATION_INELIGIBLE',
      },
    }, seconds);
  }

  state(id) {
    if (!this.states.has(id)) this.states.set(id, { models: [], modelUpdatedAt: null, error: null, usage: null, usageError: null, usageUpdatedAt: null, cooldownUntil: 0 });
    return this.states.get(id);
  }

  async acquireCodex(id, signal) {
    signal.throwIfAborted();
    const slots = this.state(id).codexSlots ??= { active: 0, waiting: new Set() };
    if (slots.active < CODEX_CONCURRENCY) {
      slots.active++;
    } else {
      const { promise, resolve, reject } = Promise.withResolvers();
      const abort = () => {
        if (slots.waiting.delete(resolve)) reject(signal.reason);
      };
      slots.waiting.add(resolve);
      signal.addEventListener('abort', abort, { once: true });
      try { await promise; } finally { signal.removeEventListener('abort', abort); }
    }
    return () => {
      // Transfer the occupied slot directly to the oldest non-cancelled waiter.
      const next = slots.waiting.values().next().value;
      if (next) {
        slots.waiting.delete(next);
        next();
      } else {
        slots.active--;
      }
    };
  }

  async ensure(provider) {
    if (['antigravity', 'gemini-web'].includes(provider.type)) return null;
    if (provider.type === 'codex' && provider.authPath) return null;
    if (provider.primary || provider.type === 'openai') return provider.baseUrl;
    if (this.starts.has(provider.id)) return this.starts.get(provider.id);
    if (this.children.has(provider.id)) return this.children.get(provider.id).url;
    const task = this.start(provider).finally(() => this.starts.delete(provider.id));
    this.starts.set(provider.id, task);
    return task;
  }

  async start(provider) {
    if (provider.type === 'claude') return this.startClaude(provider);
    if (!this.options.binaryPath || this.closing) throw problem('Codex backend недоступен', 503);
    const listener = createServer();
    await new Promise((resolve, reject) => { listener.once('error', reject); listener.listen(0, '127.0.0.1', resolve); });
    const port = listener.address().port;
    await new Promise(resolve => listener.close(resolve));
    const url = `http://127.0.0.1:${port}/v1`;
    const child = spawn(this.options.binaryPath, ['serve'], {
      env: { ...process.env, HOME: dirname(provider.authPath), OPENAI_VIA_CODEX_CONFIG: '/dev/null', OPENAI_VIA_CODEX_AUTH_JSON: provider.authPath, OPENAI_VIA_CODEX_HOST: '127.0.0.1', OPENAI_VIA_CODEX_PORT: String(port), OPENAI_VIA_CODEX_API_KEY: this.options.apiKey, OPENAI_VIA_CODEX_MAX_CONCURRENT_REQUESTS: String(CODEX_CONCURRENCY) },
      stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true,
    });
    const entry = { child, url, exited: false };
    this.children.set(provider.id, entry);
    child.stderr.on('data', () => {});
    const gone = () => { entry.exited = true; if (this.children.get(provider.id) === entry) this.children.delete(provider.id); };
    child.once('exit', gone);
    child.once('error', gone);
    for (let attempt = 0; attempt < 60; attempt++) {
      if (entry.exited || this.closing) break;
      try {
        const response = await fetch(url.replace('/v1', '/healthz'), { signal: AbortSignal.timeout(500) });
        if (response.ok) return url;
      } catch {}
      await delay(250);
    }
    child.kill();
    throw problem('Аккаунт Codex не запустился. Проверь или обнови auth.json.', 503);
  }

  headers(provider) {
    const key = provider.type !== 'openai' ? this.options.apiKey : provider.apiKey;
    return key ? { Authorization: 'Bearer ' + key } : {};
  }

  async models(provider, force = false) {
    if (provider.proxyRequired && !provider.proxyUrl) return [];
    const state = this.state(provider.id);
    if (!force && state.modelUpdatedAt && Date.now() - state.modelUpdatedAt < 60000) return state.models;
    if (state.loading) return state.loading;
    state.loading = (async () => {
      try {
        let json;
        if (provider.type === 'antigravity') {
          json = { data: await availableModels(provider, this.options) };
          state.modelQuota = Object.fromEntries(json.data.filter(m => m.quota).map(m => [m.id, m.quota]));
        } else if (provider.type === 'claude') {
          json = await claudeAccount(provider, '/v1/models?limit=100');
          json.data = json.data?.map(m => ({
            id: m.id, name: m.display_name, context_window: m.max_input_tokens,
            max_output_tokens: m.max_tokens, supports_vision: true,
            reasoning_efforts: ['low', 'medium', 'high', 'xhigh', 'max'].filter(level => m.capabilities?.effort?.[level]?.supported),
          }));
        } else if (provider.type === 'gemini-web') {
          json = {
            data: [
              { id: 'veo-video', name: 'Veo Video (Gemini Web)', supports_video_output: true, supports_vision: true }
            ]
          };
        } else if (provider.type === 'codex' && provider.authPath) {
          json = { data: await fetchCodexModels(provider, AbortSignal.timeout(20000), this.options) };
        } else {
          const base = await this.ensure(provider);
          const response = isGo(provider)
            ? await fetch(base + '/v1/models', { signal: AbortSignal.timeout(20000), redirect: 'error' })
            : await fetch(base + '/models', { headers: this.headers(provider), signal: AbortSignal.timeout(20000) });
          if (!response.ok) throw problem(`Список моделей: HTTP ${response.status}`, 502);
          json = await response.json();
        }
        if (!Array.isArray(json.data)) throw problem('Провайдер не вернул список моделей', 502);
        if (isGo(provider)) json.data = goModels(json.data);
        state.models = json.data.filter(m => typeof m.id === 'string').map(model => {
          const { quota, ...m } = model;
          const isCodex = provider.type === 'codex';
          const modelId = isCodex ? m.id.replace(/^codex\//, '') : m.id;
          const context = isCodex ? 256000 : modelContext(m);
          return {
            ...m,
            ...imageMetadata(m, isCodex ? modelId : ''),
            id: (['codex', 'claude', 'antigravity', 'gemini-web'].includes(provider.type) ? provider.type : provider.id) + '/' + modelId,
            upstream_model: m.id,
            object: 'model',
            owned_by: provider.id,
            provider: provider.id,
            context_window: context,
            max_context_length: context,
          };
        });
        state.error = null;
        state.modelUpdatedAt = Date.now();
      } catch (error) { state.error = error.status ? error.message : 'Не удалось подключиться к провайдеру'; }
      return state.models;
    })().finally(() => { state.loading = null; });
    return state.loading;
  }

  isProviderEnabled(provider) {
    if (!provider?.enabled || (provider.proxyRequired && !provider.proxyUrl)) return false;
    return this.settings ? this.settings.isTypeEnabled(provider.type) : true;
  }

  isModelDisabled(provider, modelId) {
    if (!Array.isArray(provider?.disabledModels) || !provider.disabledModels.length) return false;
    const raw = String(modelId || '');
    const stripped = raw.replace(/^(antigravity|codex|claude|gemini-web)\//, '');
    const withoutProvider = provider.id && raw.startsWith(provider.id + '/') ? raw.slice(provider.id.length + 1) : raw;
    return provider.disabledModels.includes(raw) || provider.disabledModels.includes(stripped) || provider.disabledModels.includes(withoutProvider);
  }

  async catalog(force = false, allowedAntigravity = null) {
    const enabled = this.store.items.filter(p => this.isProviderEnabled(p) && (p.type !== 'antigravity' || !Array.isArray(allowedAntigravity) || allowedAntigravity.includes(p.id)));
    const groups = await Promise.all(enabled.map(async p => {
      const list = await this.models(p, force);
      return list.filter(m => !this.isModelDisabled(p, m.id));
    }));
    const unique = new Map();
    for (const model of groups.flat()) {
      const provider = this.store.get(model.provider);
      const upstream = provider?.type === 'openai' && !isGo(provider) ? model.upstream_model : null;
      const id = upstream ? 'openai/' + upstream : model.id;
      const existing = unique.get(id);
      if (!existing) unique.set(id, upstream ? { ...model, id, aliases: [model.id], providers: [provider.id] } : model);
      else if (upstream) {
        if (!existing.aliases.includes(model.id)) existing.aliases.push(model.id);
        if (!existing.providers.includes(provider.id)) existing.providers.push(provider.id);
      }
    }
    return [...unique.values()];
  }

  modelAliases(model) {
    if (!model.startsWith('openai/')) return [];
    return this.store.items.filter(p => p.type === 'openai' && !isGo(p) && this.isProviderEnabled(p)).map(p => p.id + model.slice(6));
  }

  async manualQuota(id) {
    const provider = this.store.get(id);
    if (!provider) throw problem('Провайдер не найден', 404);
    if (provider.type !== 'antigravity' || antigravityBackend(provider, this.options) !== 'cli') return { ok: false, checkedAt: Date.now(), reason: 'unsupported' };
    if (!provider.authPath) return { ok: false, checkedAt: Date.now(), reason: 'auth_required' };
    const state = this.state(id);
    state.manualQuotaLoading ||= readCliQuota(provider, this.options)
      .then(result => {
        state.manualQuota = result;
        return result;
      })
      .finally(() => { state.manualQuotaLoading = null; });
    return state.manualQuotaLoading;
  }

  async manualUsage(id) {
    const provider = this.store.get(id);
    if (!provider) throw problem('Провайдер не найден', 404);
    if (provider.type === 'antigravity' && antigravityBackend(provider, this.options) === 'cli') {
      return this.manualQuota(id);
    }
    if (!isGo(provider) && !['codex', 'claude', 'antigravity', 'gemini-web'].includes(provider.type)) {
      throw problem('Обновление лимитов не поддерживается для этого провайдера', 400);
    }
    if (provider.type === 'antigravity' && isOfficialAntigravityBackend(provider, this.options)) {
      throw problem('Обновление лимитов недоступно в режиме AgentAPI', 400);
    }
    if (!isGo(provider) && !provider.authPath) {
      throw problem('У аккаунта отсутствует файл авторизации', 400);
    }
    await this.usage(provider, true);
    const state = this.state(id);
    const usage = mergeAntigravityImageUsage(provider, state);
    return {
      ok: !state.usageError,
      usage,
      usageError: state.usageError,
      usageUpdatedAt: state.usageUpdatedAt,
      account: state.account,
      planType: state.planType || usage?.plan_type || null,
      sessionHealth: state.sessionHealth || null,
      sessionError: state.sessionError || null,
      limited: provider.type === 'antigravity' ? ['gemini', 'argon', 'claude-gpt'].every(group => groupExhausted({ ...state, usage }, group)) : exhausted(state),
    };
  }

  async hydrateLocalMeta(provider) {
    const state = this.state(provider.id);
    if (state.localMetaLoaded || !provider.authPath) return;
    state.localMetaLoaded = true;
    try {
      if (provider.type === 'antigravity') {
        const local = await readLocalCredential(provider);
        if (!state.account && local?.email) state.account = local.email;
        if (!state.planType && (local?.plan_name || local?.tier)) state.planType = planLabel(local.plan_name || local.tier);
      } else if (provider.type === 'claude') {
        const profile = await claudeProfile(provider);
        if (!state.account && profile.email) state.account = profile.email;
        if (!state.planType && profile.plan) state.planType = profile.plan;
      } else if (provider.type === 'codex') {
        const auth = JSON.parse(await readFile(provider.authPath, 'utf8'));
        const payload = tokenPayload(auth?.tokens?.id_token || auth?.tokens?.access_token || '');
        if (!state.account && (payload.email || payload.name)) state.account = payload.email || payload.name;
      } else if (provider.type === 'gemini-web') {
        const session = await readWebSession(provider.authPath);
        if (!state.account && session?.email) state.account = session.email;
      }
    } catch {}
  }

  async refreshGemini(provider, rotate = false) {
    const state = this.state(provider.id);
    const session = await readWebSession(provider.authPath);
    const check = rotate
      ? await pingAndKeepalive(session, provider.authPath)
      : await checkSession(session, provider.authPath, session?.authuser ?? provider.authuser);
    state.account = check.email || session?.email || (check.valid ? `Google (${check.authuser})` : null);
    state.sessionHealth = check.status;
    state.sessionError = check.error || null;
    state.usage = {
      plan_type: 'web-session',
      status: check.status,
      lastRefreshedAt: check.lastRefreshedAt || null,
      error: check.error || null,
      rate_limit: { primary_window: { window: 'аккаунт', used_percent: 0 } }
    };
    state.usageUpdatedAt = Date.now();
    state.usageError = check.valid ? null : check.error;
    return check;
  }

  async usage(provider, force = false) {
    if (provider.proxyRequired && !provider.proxyUrl) return;
    const state = this.state(provider.id);
    const supportedTypes = ['codex', 'claude', 'antigravity', 'gemini-web'];
    if (!isGo(provider) && (!provider.authPath || !supportedTypes.includes(provider.type))) return;
    if (isGo(provider) && !force && Date.now() - (state.usageAttemptAt || 0) < 30000) return state.usageLoading;
    if (!force && ['claude', 'antigravity', 'gemini-web'].includes(provider.type) && Date.now() - (state.usageAttemptAt || 0) < 120000) return state.usageLoading;
    if (!force && state.usageUpdatedAt && Date.now() - state.usageUpdatedAt < 30000) return;
    if (state.usageLoading) return state.usageLoading;
    state.usageAttemptAt = Date.now();
    state.usageLoading = (async () => {
      try {
        if (isGo(provider)) {
          state.usage = await goUsage(provider.apiKey);
          state.usageUpdatedAt = Date.now();
          state.usageError = null;
          return;
        }
        if (provider.type === 'antigravity') {
          if (isOfficialAntigravityBackend(provider, this.options)) {
            const local = await readLocalCredential(provider).catch(() => ({}));
            const plan = local?.plan_name || local?.tier || null;
            const onboardTier = local?.onboard_tier || null;
            state.usage = {
              plan_type: planLabel(plan),
              onboard_tier: onboardTier,
              rate_limit: { primary_window: null, secondary_window: null },
              additional: [],
              groups: [],
            };
            state.account = local?.email || state.account || null;
            state.usageUpdatedAt = Date.now();
            state.usageError = null;
            return;
          }
          let summary;
          try {
            const [quotaSummary] = await Promise.all([
              antigravityQuota(provider, this.options),
              force || !state.modelUpdatedAt ? this.models(provider, force).catch(() => {}) : Promise.resolve(),
            ]);
            summary = quotaSummary;
          } catch (error) {
            await this.models(provider, force);
            const groups = modelQuotaGroups(state.modelQuota);
            if (!groups.length) throw error;
            summary = { groups, plan: null, email: state.account || null };
          }
          state.usage = antigravityUsage(summary);
          state.usage = mergeAntigravityImageUsage(provider, state);
          state.account = summary.email;
          state.usageUpdatedAt = Date.now();
          state.usageError = null;
          return;
        }
        if (provider.type === 'claude') {
          const data = await claudeAccount(provider, '/api/oauth/usage');
          const profile = await claudeProfile(provider);
          state.usage = { plan_type: profile.plan, rate_limit: { primary_window: claudeWindow(data.five_hour), secondary_window: claudeWindow(data.seven_day) }, additional: claudeExtraWindows(data), extra_usage: claudeExtraUsage(data.extra_usage) };
          state.account = profile.email;
          state.usageUpdatedAt = Date.now();
          state.usageError = null;
          return;
        }
        if (provider.type === 'gemini-web') {
          await this.refreshGemini(provider);
          return;
        }
        const result = await withNetworkRetry(() => fetchCodexUsage(provider, AbortSignal.timeout(15000), this.options));
        state.usage = result.usage;
        if (result.account) state.account = result.account;
        state.usageUpdatedAt = Date.now();
        state.usageError = null;
      } catch (error) {
        state.usageError = error.status ? error.message : 'Не удалось обновить лимиты';
        if (!error.status) console.error(`usage ${provider.id}: ${error.stack || error}${error.cause ? ' cause: ' + (error.cause.code || error.cause.message || error.cause) : ''}`);
      }
    })().finally(() => { state.usageLoading = null; });
    return state.usageLoading;
  }

  async ensureAntigravityModels(allowedAntigravity = null, force = false) {
    const targets = this.store.items.filter(p => p.type === 'antigravity' && p.enabled && (!Array.isArray(allowedAntigravity) || allowedAntigravity.includes(p.id)) && (force || !this.state(p.id).modelUpdatedAt));
    if (targets.length) await Promise.all(targets.map(p => this.models(p, force).catch(() => {})));
  }

  candidates(model, allowedAntigravity = null, { requireHttp = false, access = null, allowCapacityFallback = false } = {}) {
    if (model.startsWith('codex/')) model = model.slice(6);
    if (model.startsWith('claude/')) {
      const pool = this.store.items.filter(p => p.type === 'claude' && this.isProviderEnabled(p) && !this.isModelDisabled(p, model));
      if (!pool.length) throw problem('Нет подключённых аккаунтов Claude', 503);
      return [{ provider: pool[0], model: model.slice(7) }];
    }
    if (model.startsWith('antigravity/')) {
      const upstream = model.slice(12);
      const enabledPool = this.store.items.filter(p => p.type === 'antigravity' && this.isProviderEnabled(p));
      if (!enabledPool.length) throw problem('Нет подключённых аккаунтов Antigravity', 503);
      const boundPool = Array.isArray(allowedAntigravity)
        ? enabledPool.filter(p => allowedAntigravity.includes(p.id))
        : enabledPool;
      if (!boundPool.length) throw problem('Привязанные к этому ключу аккаунты Antigravity отключены или не найдены', 503);
      const transportPool = requireHttp
        ? boundPool.filter(p => !isOfficialAntigravityBackend(p, this.options))
        : boundPool;
      if (!transportPool.length) {
        throw problem('Этот маршрут требует прямой HTTP-режим Antigravity; в безопасном режиме ACP/CLI прямые HTTP-запросы к Google отключены.', 400);
      }
      const pool = transportPool.filter(p => supportsAntigravityModel(this.state(p.id), upstream) && !this.isModelDisabled(p, upstream));
      if (!pool.length) {
        throw problem(`Модель ${upstream} недоступна ${Array.isArray(allowedAntigravity) ? 'на привязанных к этому ключу аккаунтах' : 'ни на одном из включённых аккаунтов'} Antigravity`, 400);
      }
      const activePool = pool.filter(p => !accountSuspended(this.state(p.id)));
      if (!activePool.length) {
        const message = Array.isArray(allowedAntigravity)
          ? 'Привязанные к этому ключу аккаунты Antigravity заблокированы Google (TOS_VIOLATION).'
          : 'Все доступные аккаунты Antigravity заблокированы Google (TOS_VIOLATION).';
        throw Object.assign(problem(message, 403), { code: 'antigravity_pool_suspended' });
      }
      const group = quotaGroup(upstream);
      const family = familyOf(upstream);
      const now = Date.now();
      const modelExhausted = state => (state.modelCooldown?.get(upstream) > now) || (state.modelCooldown?.get(family) > now);
      const modelUnavailableOnly = state => (state.modelUnavailable?.get(upstream) > now) || (state.modelUnavailable?.get(family) > now);
      const start = activePool.findIndex(p => p.id === this.sticky.get(group));
      const rotated = start > 0 ? [...activePool.slice(start), ...activePool.slice(0, start)] : activePool;
      let available = rotated.filter(p => !groupExhausted(this.state(p.id), group) && !modelExhausted(this.state(p.id)));
      if (!available.length) {
        const unavailableFallback = rotated.filter(p => !groupExhausted(this.state(p.id), group) && modelUnavailableOnly(this.state(p.id)));
        if (unavailableFallback.length) {
          available = unavailableFallback;
        } else {
          const message = Array.isArray(allowedAntigravity)
            ? 'Лимиты привязанных к этому ключу аккаунтов Antigravity для этой модели исчерпаны. Дождись сброса.'
            : 'Лимиты всех аккаунтов Antigravity для этой модели исчерпаны. Дождись сброса или добавь аккаунт.';
          throw Object.assign(problem(message, 429), { code: 'antigravity_pool_exhausted' });
        }
      }
      const ready = [];
      const cooling = [];
      for (const provider of available) {
        const until = this.state(provider.id).capacityCooldown?.get(upstream) || 0;
        if (until > now) cooling.push({ provider, until });
        else ready.push(provider);
      }
      cooling.sort((a, b) => a.until - b.until);
      const ordered = allowCapacityFallback
        ? [
            ...ready.map(provider => ({ provider, model: upstream })),
            ...cooling.map(item => ({ provider: item.provider, model: upstream, capacityCooling: true })),
          ]
        : ready.map(provider => ({ provider, model: upstream }));
      if (!ordered.length) throw Object.assign(problem(`Модель ${upstream} временно перегружена на доступных аккаунтах Antigravity`, 503), { code: 'antigravity_model_capacity' });
      return ordered;
    }
    if (model.startsWith('gemini-web/') || model === 'veo-video') {
      const pool = this.store.items.filter(p => p.type === 'gemini-web' && this.isProviderEnabled(p));
      if (!pool.length) throw problem('Нет подключённых аккаунтов Gemini Web (Видео)', 503);
      return [{ provider: pool[0], model: 'veo-video' }];
    }
    const webByProvider = this.store.items.find(p => p.type === 'gemini-web' && (model.startsWith(p.id + '/') || model === p.id));
    if (webByProvider) {
      if (!this.isProviderEnabled(webByProvider)) throw problem('Провайдер отключён', 503);
      return [{ provider: webByProvider, model: 'veo-video' }];
    }
    const external = this.store.items.find(p => p.type === 'openai' && model.startsWith(p.id + '/'));
    if (external) {
      const upstream = model.slice(external.id.length + 1);
      const allowedModels = Array.isArray(access?.models) ? access.models : null;
      const peerAllowed = p => {
        if (!allowedModels) return true;
        return allowedModels.includes(p.id + '/' + upstream) || allowedModels.includes('openai/' + upstream) || sameBaseUrl(p.baseUrl, external.baseUrl);
      };
      const primaryOk = this.isProviderEnabled(external) && !this.isModelDisabled(external, upstream);
      const sameUrlPeers = this.store.items.filter(p =>
        p.id !== external.id
        && p.type === 'openai'
        && this.isProviderEnabled(p)
        && sameBaseUrl(p.baseUrl, external.baseUrl)
        && !this.isModelDisabled(p, upstream)
        && supportsOpenAiModel(this.state(p.id), upstream, true)
        && peerAllowed(p)
      );
      const crossUrlPeers = this.store.items.filter(p =>
        p.id !== external.id
        && p.type === 'openai'
        && this.isProviderEnabled(p)
        && !isGo(external) && !isGo(p)
        && !sameBaseUrl(p.baseUrl, external.baseUrl)
        && !this.isModelDisabled(p, upstream)
        && supportsOpenAiModel(this.state(p.id), upstream, false)
        && peerAllowed(p)
      );
      const pool = [...(primaryOk ? [external] : []), ...sameUrlPeers, ...crossUrlPeers];
      if (!pool.length) throw problem('Провайдер или модель отключены', 503);
      const available = pool.filter(p => !exhausted(this.state(p.id)));
      if (!available.length) throw Object.assign(problem('Лимиты всех доступных аккаунтов внешнего API исчерпаны. Ожидаем восстановления.', 429), { code: 'openai_pool_exhausted' });
      return available.map(provider => ({ provider, model: upstream }));
    }
    if (model.startsWith('openai/')) {
      const upstream = model.slice(7);
      const allOpenAi = this.store.items.filter(p => p.type === 'openai' && this.isProviderEnabled(p) && !this.isModelDisabled(p, upstream));
      const hasLoadedCatalog = allOpenAi.some(p => this.state(p.id).modelUpdatedAt);
      const pool = allOpenAi.filter(p => supportsOpenAiModel(this.state(p.id), upstream, !hasLoadedCatalog));
      if (!pool.length) throw problem('Нет подключённых аккаунтов внешнего API для этой модели', 503);
      const available = pool.filter(p => !exhausted(this.state(p.id)));
      if (!available.length) throw Object.assign(problem('Лимиты всех доступных аккаунтов внешнего API исчерпаны. Ожидаем восстановления.', 429), { code: 'openai_pool_exhausted' });
      return available.map(provider => ({ provider, model: upstream }));
    }
    const pool = this.codexPool().filter(p => !this.isModelDisabled(p, model));
    if (!pool.length) throw problem('Нет включённых аккаунтов Codex', 503);
    const available = pool.filter(p => !exhausted(this.state(p.id)));
    if (!available.length) throw Object.assign(problem('Лимиты всех аккаунтов Codex исчерпаны. Дождись сброса или добавь аккаунт.', 429), { code: 'codex_pool_exhausted' });
    return available.map(provider => ({ provider, model }));
  }

  markCapacity(provider, model, seconds) {
    const state = this.state(provider.id);
    const now = Date.now();
    const cooldowns = state.capacityCooldown ||= new Map();
    for (const [id, until] of cooldowns) if (until <= now) cooldowns.delete(id);
    cooldowns.set(model, Math.max(cooldowns.get(model) || 0, now + seconds * 1000));
  }

  clearCapacity(id, model) {
    const state = this.states.get(id);
    if (!state?.capacityCooldown || !model) return;
    state.capacityCooldown.delete(model);
    const family = familyOf(model);
    if (family) state.capacityCooldown.delete(family);
  }

  clearModelLimited(id, model) {
    const state = this.states.get(id);
    if (!state || !model) return;
    const family = familyOf(model);
    if (state.modelCooldown) {
      state.modelCooldown.delete(model);
      if (family) state.modelCooldown.delete(family);
    }
    if (state.modelUnavailable) {
      state.modelUnavailable.delete(model);
      if (family) state.modelUnavailable.delete(family);
    }
  }

  markModelUnavailable(provider, model, seconds = 300) {
    if (!provider?.id || !model) return;
    const state = this.state(provider.id);
    const now = Date.now();
    const until = now + Math.max(10, Number(seconds) || 300) * 1000;
    const cooldowns = state.modelCooldown ||= new Map();
    const unavailable = state.modelUnavailable ||= new Map();
    for (const [id, exp] of cooldowns) if (exp <= now) cooldowns.delete(id);
    for (const [id, exp] of unavailable) if (exp <= now) unavailable.delete(id);
    cooldowns.set(model, Math.max(cooldowns.get(model) || 0, until));
    unavailable.set(model, Math.max(unavailable.get(model) || 0, until));
    const family = familyOf(model);
    if (family) {
      cooldowns.set(family, Math.max(cooldowns.get(family) || 0, until));
      unavailable.set(family, Math.max(unavailable.get(family) || 0, until));
    }
  }

  openAiRecoverySchedule() {
    const custom = this.options.openAiRecoveryScheduleMs;
    return Array.isArray(custom) && custom.length ? custom : OPENAI_RECOVERY_SCHEDULE_MS;
  }

  clearRecoveryTimer(id) {
    const timer = this.recoveryTimers.get(id);
    if (timer) {
      clearTimeout(timer);
      this.recoveryTimers.delete(id);
    }
    const controller = this.recoveryControllers.get(id);
    if (controller) {
      controller.abort();
      this.recoveryControllers.delete(id);
    }
  }

  clearOpenAiLimited(id) {
    this.clearRecoveryTimer(id);
    const state = this.states.get(id);
    if (!state) return;
    state.openAiBlocked = false;
    state.cooldownUntil = 0;
    state.nextProbeAt = 0;
    state.recoveryAttempts = 0;
    state.recoveryProbing = false;
    state.lastQuotaError = null;
    state.lastProbeError = null;
  }

  scheduleOpenAiRecovery(provider, attemptIndex = 0) {
    this.clearRecoveryTimer(provider.id);
    if (this.closing || !this.isProviderEnabled(provider) || !this.store.get(provider.id)) return;
    const schedule = this.openAiRecoverySchedule();
    const delayMs = Math.max(10, Number(schedule[Math.min(attemptIndex, schedule.length - 1)]) || OPENAI_RECOVERY_SCHEDULE_MS[0]);
    const state = this.state(provider.id);
    const nextAt = Date.now() + delayMs;
    state.nextProbeAt = nextAt;
    state.cooldownUntil = nextAt;
    const timer = setTimeout(() => {
      this.recoveryTimers.delete(provider.id);
      this.probeOpenAiRecovery(provider.id);
    }, delayMs);
    timer.unref?.();
    this.recoveryTimers.set(provider.id, timer);
  }

  markOpenAiLimited(provider, document, retryAfter, model, path = '/v1/chat/completions') {
    const state = this.state(provider.id);
    if (isGo(provider)) {
      const seconds = Number(retryAfter) || (Date.parse(retryAfter) - Date.now()) / 1000;
      state.cooldownUntil = Date.now() + (seconds > 0 ? seconds : 30) * 1000;
      void this.usage(provider, true);
      return;
    }
    const alreadyBlocked = Boolean(state.openAiBlocked);
    state.openAiBlocked = true;
    state.lastRateLimitAt = Date.now();
    if (model) state.lastRateLimitModel = model;
    if (path) state.lastRateLimitPath = path;
    state.lastQuotaError = String(document?.error?.message || '').slice(0, 240) || 'Превышен лимит запросов (429)';
    if (!alreadyBlocked) {
      state.recoveryAttempts = 0;
      state.lastProbeError = null;
      this.scheduleOpenAiRecovery(provider, 0);
    } else if (!this.recoveryTimers.has(provider.id) && !state.recoveryProbing) {
      this.scheduleOpenAiRecovery(provider, state.recoveryAttempts || 0);
    }
  }

  async probeOpenAiRecovery(id) {
    if (this.closing) return;
    const provider = this.store.get(id);
    if (!provider || provider.type !== 'openai' || !this.isProviderEnabled(provider)) return;
    const state = this.state(id);
    if (!state.openAiBlocked || state.recoveryProbing) return;
    state.recoveryProbing = true;
    const started = Date.now();
    const controller = new AbortController();
    this.recoveryControllers.set(id, controller);
    const timeout = setTimeout(() => controller.abort(), 45000);
    timeout.unref?.();
    let model = state.lastRateLimitModel || this.pickProbeModel(provider);
    try {
      if (!model) {
        await this.models(provider, true);
        model = this.pickProbeModel(provider);
      }
      if (this.closing || !this.store.get(id) || !this.isProviderEnabled(provider) || !state.openAiBlocked) return;
      if (!model) {
        state.recoveryAttempts = (state.recoveryAttempts || 0) + 1;
        state.lastProbeAt = Date.now();
        state.lastProbeError = state.error || 'Не удалось определить модель для проверки';
        this.scheduleOpenAiRecovery(provider, state.recoveryAttempts);
        return;
      }
      const isResponses = state.lastRateLimitPath === '/v1/responses';
      const probePath = isResponses ? '/v1/responses' : '/v1/chat/completions';
      const basePayload = isResponses
        ? { model, input: 'Reply with OK.', max_output_tokens: 32, stream: false }
        : { model, stream: false, max_tokens: 32, messages: [{ role: 'user', content: 'Reply with exactly OK.' }] };
      const body = prepareCompletion(provider, basePayload, model, probePath);
      const upstream = await this.ensure(provider);
      const response = await fetch(upstream + probePath.slice(3), {
        method: 'POST',
        headers: { ...this.headers(provider), 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const raw = await response.text();
      if (this.closing || !this.store.get(id) || !this.isProviderEnabled(provider) || !state.openAiBlocked) return;
      let doc = null;
      try { doc = JSON.parse(raw); } catch {}
      if (response.ok) {
        const choice = doc?.choices?.[0]?.message || {};
        const content = typeof choice.content === 'string' ? choice.content.trim() : '';
        const reasoning = typeof choice.reasoning_content === 'string' ? choice.reasoning_content.trim() : '';
        const reply = (content || reasoning || doc?.output_text || 'OK').slice(0, 180);
        this.clearOpenAiLimited(id);
        state.lastProbeAt = Date.now();
        state.lastTest = {
          ok: true,
          status: response.status,
          model: doc?.model || model,
          reply,
          error: null,
          code: null,
          runtime: this.runtimeInfo(provider),
          durationMs: Date.now() - started,
          at: Date.now(),
        };
        return;
      }
      const message = doc?.error?.message || raw.trim().slice(0, 240) || `HTTP ${response.status}`;
      const code = doc?.error?.code || doc?.error?.type || null;
      state.recoveryAttempts = (state.recoveryAttempts || 0) + 1;
      state.lastProbeAt = Date.now();
      state.lastProbeError = message;
      state.lastTest = {
        ok: false,
        status: response.status,
        model,
        reply: null,
        error: message,
        code,
        runtime: this.runtimeInfo(provider),
        durationMs: Date.now() - started,
        at: Date.now(),
      };
      this.scheduleOpenAiRecovery(provider, state.recoveryAttempts);
    } catch (error) {
      if (this.closing || !this.store.get(id) || !this.isProviderEnabled(provider) || !state.openAiBlocked) return;
      const message = error?.name === 'AbortError'
        ? 'Превышено время ожидания ответа (45 с)'
        : (error?.message || 'Ошибка при проверке восстановления');
      state.recoveryAttempts = (state.recoveryAttempts || 0) + 1;
      state.lastProbeAt = Date.now();
      state.lastProbeError = message;
      state.lastTest = {
        ok: false,
        status: error?.status || 502,
        model: model || null,
        reply: null,
        error: message,
        code: error?.code || null,
        runtime: this.runtimeInfo(provider),
        durationMs: Date.now() - started,
        at: Date.now(),
      };
      this.scheduleOpenAiRecovery(provider, state.recoveryAttempts);
    } finally {
      clearTimeout(timeout);
      if (this.recoveryControllers.get(id) === controller) this.recoveryControllers.delete(id);
      state.recoveryProbing = false;
    }
  }

  markLimited(provider, document, retryAfter, model) {
    const state = this.state(provider.id);
    const error = document?.error || {};
    const reset = Number(error.resets_at || error.reset_at) * 1000;
    const defaultCooldownSec = Math.round((this.settings?.get().rateLimitCooldownMs ?? 60000) / 1000);
    const seconds = Number(error.resets_in_seconds || retryAfter || defaultCooldownSec);
    const until = reset > Date.now() ? reset : Date.now() + Math.min(Math.max(seconds, provider.type === 'antigravity' ? 1 : 15), 604800) * 1000;
    if (provider.type === 'antigravity') {
      const message = String(error.message || '');
      const modelScoped = Boolean(model) && /\bon this model\b|\bfor model\b|\bfor this model\b/i.test(message);
      if (modelScoped) {
        const cooldowns = state.modelCooldown ||= new Map();
        const now = Date.now();
        for (const [id, exp] of cooldowns) if (exp <= now) cooldowns.delete(id);
        cooldowns.set(model, until);
        state.modelUnavailable?.delete(model);
        const family = familyOf(model);
        if (family) {
          cooldowns.set(family, until);
          state.modelUnavailable?.delete(family);
        }
      } else {
        (state.groupCooldown ||= {})[quotaGroup(model || '')] = until;
      }
    }
    else state.cooldownUntil = until;
    state.lastQuotaError = 'Аккаунт достиг лимита';
  }

  currentGroups(id) {
    const pool = this.store.items.filter(p => p.type === 'antigravity' && p.enabled && !accountSuspended(this.state(p.id)));
    const hasImageModels = pool.some(p => this.state(p.id).models?.some(m => quotaGroup(m.upstream_model || m.id) === 'image'));
    const groups = hasImageModels ? ['gemini', 'argon', 'claude-gpt', 'image'] : ['gemini', 'argon', 'claude-gpt'];
    return groups.filter(group => {
      const start = pool.findIndex(p => p.id === this.sticky.get(group));
      const rotated = start > 0 ? [...pool.slice(start), ...pool.slice(0, start)] : pool;
      const current = rotated.find(p => {
        const s = this.state(p.id);
        if (group === 'image' && imageCooldownInfo(s)) return false;
        return !groupExhausted(s, group);
      });
      return current?.id === id;
    });
  }

  runtimeInfo(provider) {
    if (provider.type === 'antigravity') {
      const mode = antigravityBackend(provider, this.options);
      const proxySuffix = provider.proxyUrl ? ' · proxy' : '';
      if (mode === 'cli') {
        return { mode: 'cli', label: 'CLI · agy', detail: cliBinary(this.options) + proxySuffix };
      }
      if (mode === 'agentapi') {
        return { mode: 'agentapi', label: 'AgentAPI · IDE', detail: resolveAgentApiBinary(this.options) || 'agentapi (IDE)' };
      }
      return { mode: 'http', label: 'HTTP · API', detail: provider.apiBackend === 'aicode' ? 'aicode.googleapis.com' : 'cloudcode-pa.googleapis.com' };
    }
    if (provider.type === 'codex') {
      if (provider.authPath) {
        return { mode: 'codex-http', label: 'Codex · HTTP', detail: 'chatgpt.com' };
      }
      if (provider.primary) {
        return { mode: 'codex-service', label: 'Codex · сервис', detail: provider.baseUrl || 'primary' };
      }
      const running = this.children.get(provider.id);
      return { mode: 'codex-cli', label: 'Codex · процесс', detail: running ? running.url : 'локальный процесс' };
    }
    if (provider.type === 'claude') {
      const running = this.children.get(provider.id);
      return { mode: 'claude-cli', label: 'Claude · CLI', detail: running ? running.url : 'локальный процесс' };
    }
    if (provider.type === 'gemini-web') {
      return { mode: 'web-session', label: 'Web · cookies', detail: `authuser=${provider.authuser ?? 1}` };
    }
    return { mode: 'openai-http', label: 'HTTP · API', detail: provider.baseUrl || '' };
  }

  pickProbeModel(provider, requestedModel) {
    const strip = value => {
      const raw = String(value || '').trim();
      if (!raw) return '';
      const prefix = (['codex', 'claude', 'antigravity', 'gemini-web'].includes(provider.type) ? provider.type : provider.id) + '/';
      return raw.startsWith(prefix) ? raw.slice(prefix.length) : raw;
    };
    const explicit = strip(requestedModel);
    if (explicit) return explicit;
    const models = (this.state(provider.id).models || []).map(m => strip(m.upstream_model || m.id)).filter(Boolean);
    if (!models.length) return null;
    if (provider.type === 'antigravity') {
      const textModels = models.filter(id => !antigravityModelInfo(id).image);
      const pool = textModels.length ? textModels : models;
      const preferred = ['gemini-3-flash', 'gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-4-neon', 'gemini-4-hydrogen', 'gemini-4-carbon', 'claude-sonnet-5-5'];
      return preferred.find(id => pool.includes(id)) || pool[0];
    }
    if (provider.type === 'codex') {
      const preferred = ['gpt-5.4-mini', 'gpt-5.3-codex', 'gpt-5.2-codex', 'gpt-5.4'];
      return preferred.find(id => models.includes(id)) || models[0];
    }
    if (provider.type === 'claude') {
      return models.find(id => /haiku/i.test(id)) || models[0];
    }
    return models[0];
  }

  async testProvider(id, requestedModel = null) {
    const provider = this.store.get(id);
    if (!provider) throw problem('Провайдер не найден', 404);
    const state = this.state(provider.id);
    const runtime = this.runtimeInfo(provider);
    const started = Date.now();
    const finish = result => {
      const record = {
        ...result,
        runtime,
        durationMs: Date.now() - started,
        at: Date.now(),
        ...(provider.type === 'antigravity' && state.usage ? { usage: mergeAntigravityImageUsage(provider, state) } : {}),
        ...(provider.type === 'antigravity' ? { current: this.currentGroups(provider.id) } : {}),
      };
      state.lastTest = record;
      return record;
    };
    try {
      if (provider.type === 'gemini-web') {
        const check = await this.refreshGemini(provider);
        return finish({
          ok: Boolean(check.valid),
          status: check.valid ? 200 : check.status === 'expired' ? 401 : 503,
          model: 'veo-video',
          reply: check.valid ? `Веб-сессия активна${check.email ? ` (${check.email})` : ''}` : null,
          error: check.valid ? null : (check.error || 'Веб-сессия истекла'),
          code: check.valid ? null : check.status === 'expired' ? 'session_expired' : 'session_check_failed',
        });
      }

      if (!requestedModel && !state.models.length) {
        await this.models(provider, true);
      }
      const model = this.pickProbeModel(provider, requestedModel);
      if (!model) {
        return finish({
          ok: false,
          status: 503,
          model: null,
          reply: null,
          error: state.error || 'Не удалось загрузить список моделей для проверки',
          code: 'no_models',
        });
      }

      const probePayload = {
        model,
        stream: false,
        max_tokens: 32,
        messages: [{ role: 'user', content: 'Reply with exactly OK.' }],
      };

      const isImageModel = provider.type === 'antigravity' && antigravityModelInfo(model).image;
      let response;
      if (provider.type === 'antigravity') {
        response = isImageModel
          ? await antigravityImage(
              provider,
              { model, prompt: 'a small solid blue circle on a plain white background', n: 1 },
              AbortSignal.timeout(45000),
              false,
              this.options
            )
          : await antigravityChat(
              provider,
              { ...probePayload, reasoning_effort: 'low' },
              AbortSignal.timeout(45000),
              false,
              this.options
            );
      } else if (isGo(provider)) {
        const info = (await this.models(provider)).find(m => m.upstream_model === model);
        response = await goRequest(provider, info, '/v1/chat/completions', { ...probePayload, model },
          { ...this.headers(provider), 'Content-Type': 'application/json' }, AbortSignal.timeout(45000));
      } else if (provider.type === 'codex' && provider.authPath) {
        response = await codexDirectRequest(provider, '/v1/chat/completions', { ...probePayload, model }, {
          signal: AbortSignal.timeout(45000),
          options: this.options,
        });
      } else {
        const upstream = await this.ensure(provider);
        const headers = { ...this.headers(provider), 'Content-Type': 'application/json' };
        const body = provider.type === 'openai' ? prepareCompletion(provider, probePayload, model, '/v1/chat/completions') : probePayload;
        response = await fetch(upstream + '/chat/completions', {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(45000),
        });
      }

      const raw = await response.text();
      let doc = null;
      try { doc = JSON.parse(raw); } catch {}

      if (!response.ok) {
        const message = doc?.error?.message || raw.trim().slice(0, 240) || `HTTP ${response.status}`;
        const code = doc?.error?.code || doc?.error?.type || null;
        if (provider.type === 'openai' && response.status === 429) {
          this.markOpenAiLimited(provider, doc, response.headers.get('retry-after'), model);
        } else if (provider.type === 'antigravity') {
          if (accountDisabledError(response.status, doc)) {
            this.markSuspended(provider, doc);
          } else if (response.status === 429) {
            this.markLimited(provider, doc, response.headers.get('retry-after'), model);
          } else if (response.status === 503) {
            if (doc?.error?.code === 'location_ineligible') this.markIneligible(provider, doc);
            else this.markCapacity(provider, model, 300);
          }
        }
        return finish({ ok: false, status: response.status, model, reply: null, error: message, code });
      }

      if (provider.type === 'openai') {
        this.clearOpenAiLimited(provider.id);
      } else if (provider.type === 'antigravity') {
        this.clearCapacity(provider.id, model);
        this.clearModelLimited(provider.id, model);
        if (isImageModel && state.modelQuota?.[model]?.remaining === 0) {
          delete state.modelQuota[model];
        }
        if (state.usage) {
          state.usage = mergeAntigravityImageUsage(provider, state);
        }
      }

      const choice = doc?.choices?.[0]?.message || {};
      const content = typeof choice.content === 'string' ? choice.content.trim() : '';
      const reasoning = typeof choice.reasoning_content === 'string' ? choice.reasoning_content.trim() : '';
      const reply = isImageModel
        ? (Array.isArray(doc?.data) && doc.data.length ? 'Изображение сгенерировано' : 'OK')
        : (content || reasoning || 'Пустой ответ').slice(0, 180);
      return finish({
        ok: true,
        status: response.status,
        model: doc?.model || model,
        reply,
        error: null,
        code: null,
      });
    } catch (error) {
      const status = error?.status || (error?.name === 'TimeoutError' ? 504 : 502);
      const message = error?.name === 'TimeoutError'
        ? 'Превышено время ожидания ответа (45 с)'
        : (error?.message || 'Ошибка при проверке провайдера');
      return finish({ ok: false, status, model: requestedModel || null, reply: null, error: message, code: error?.code || null });
    }
  }

  async snapshot(force = false) {
    await Promise.all(this.store.items.map(async p => {
      await this.hydrateLocalMeta(p);
      if (!p.enabled) return;
      const tasks = [this.models(p, force)];
      if (force || isGo(p)) tasks.push(this.usage(p, force));
      await Promise.all(tasks);
    }));
    const active = this.codexPool().find(p => !exhausted(this.state(p.id)));
    return this.store.items.map(p => {
      const state = this.state(p.id);
      const suspended = p.type === 'antigravity' && accountSuspended(state);
      const suspendedError = suspended ? (state.suspendedMessage || 'Аккаунт заблокирован Google (TOS_VIOLATION)') : null;
      const usage = mergeAntigravityImageUsage(p, state);
      const usageState = usage ? { ...state, usage } : state;
      return { ...this.store.public(p), agy_relay: p.type === 'antigravity' && antigravityBackend(p, this.options) === 'http' && relayConfigured(), runtime: this.runtimeInfo(p), lastTest: state.lastTest || null, manualQuota: state.manualQuota || null, models: state.models, error: p.proxyRequired && !p.proxyUrl ? 'Ожидает рабочий прокси' : suspendedError || state.error, modelUpdatedAt: state.modelUpdatedAt, usage, usageError: suspendedError || state.usageError, usageUpdatedAt: state.usageUpdatedAt, account: state.account, planType: state.planType || usage?.plan_type || null, sessionHealth: state.sessionHealth, sessionError: state.sessionError, suspended, suspendedUntil: suspended ? state.suspendedUntil : null, suspendedReason: suspended ? state.suspendedReason : null, appealUrl: suspended ? state.appealUrl : null, limited: p.type === 'antigravity' ? ['gemini', 'argon', 'claude-gpt'].every(group => groupExhausted(usageState, group)) : exhausted(state), cooldownUntil: state.cooldownUntil, nextProbeAt: state.nextProbeAt || null, recoveryAttempts: state.recoveryAttempts || 0, lastProbeError: state.lastProbeError || null, lastQuotaError: state.lastQuotaError || null, active: active?.id === p.id, current: p.type === 'antigravity' ? this.currentGroups(p.id) : undefined, inFlight: p.type === 'antigravity' ? this.balancer.active(p.id) : undefined, concurrency: p.type === 'antigravity' ? this.balancer.limit : undefined };
    });
  }

  async stop(id) {
    this.clearRecoveryTimer(id);
    const entry = this.children.get(id);
    if (entry) { entry.child.kill(); this.children.delete(id); }
    stopCliProvider(id);
    stopAgentApiProvider(id);
    this.clearSuspended(id);
    this.states.delete(id);
  }

  async startClaude(provider) {
    if (!this.options.claudePython || this.closing) throw problem('Claude backend не установлен', 503);
    const listener = createServer();
    await new Promise((resolve, reject) => { listener.once('error', reject); listener.listen(0, '127.0.0.1', resolve); });
    const port = listener.address().port;
    await new Promise(resolve => listener.close(resolve));
    const url = `http://127.0.0.1:${port}/v1`;
    const home = dirname(provider.authPath);
    const child = spawn(this.options.claudePython, ['-m', 'uvicorn', 'relay_claude:app', '--host', '127.0.0.1', '--port', String(port), '--log-level', 'warning'], {
      cwd: this.options.claudeGatewayRoot,
      env: { ...process.env, CLAUDE_CONFIG_DIR: home, RELAY_CLAUDE_AUTH_PATH: provider.authPath, RELAY_CLAUDE_STATE_DIR: home, RELAY_BACKEND_KEY: this.options.apiKey, REQUIRE_AUTH: 'true', API_KEYS: JSON.stringify([this.options.apiKey]), PROJECT_ROOT: home + '/workspace', SESSION_MAP_PATH: home + '/sessions.json', DATABASE_URL: 'sqlite:///' + home + '/gateway.db', LOG_FILE_PATH: home + '/gateway.log', LOG_LEVEL: 'WARNING', CLAUDE_CODE_API_ENV_FILE: '/dev/null' },
      stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true,
    });
    const entry = { child, url, exited: false };
    this.children.set(provider.id, entry);
    child.stderr.on('data', () => {});
    const gone = () => { entry.exited = true; if (this.children.get(provider.id) === entry) this.children.delete(provider.id); };
    child.once('exit', gone);
    child.once('error', gone);
    for (let attempt = 0; attempt < 120 && !entry.exited && !this.closing; attempt++) {
      try {
        const response = await fetch(url.replace('/v1', '/health'), { signal: AbortSignal.timeout(500) });
        if (response.ok) return url;
      } catch {}
      await delay(250);
    }
    child.kill();
    throw problem('Claude backend не запустился. Проверь установку и авторизацию.', 503);
  }

  async close() {
    this.closing = true;
    for (const id of [...this.recoveryTimers.keys(), ...this.recoveryControllers.keys()]) this.clearRecoveryTimer(id);
    for (const id of this.children.keys()) await this.stop(id);
    closeCliPool();
    await this.suspendedWrite.catch(() => {});
  }
}
