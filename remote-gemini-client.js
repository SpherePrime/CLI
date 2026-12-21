import { setTimeout as delay } from 'node:timers/promises';
import { mediaLocation, readVeoResponse, veoError } from './veo.js';
import { inspectSession, rememberCookies } from './session.js';
import https from 'node:https';
import http from 'node:http';
import dns from 'node:dns';
import { formatCookieHeader, sessionPath } from './auth.js';

try { dns.setDefaultResultOrder('ipv4first'); } catch {}

const GEMINI_HOST = 'https://gemini.google.com';
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36';

const MEDIA_COOKIE_WHITELIST = new Set([
  'HSID', 'SSID', 'APISID', 'SAPISID',
  '__Secure-1PAPISID', '__Secure-3PAPISID',
  'SID', '__Secure-1PSID', '__Secure-3PSID',
  'GOOGLE_ABUSE_EXEMPTION', 'NID',
  '__Secure-1PSIDTS', '__Secure-1PSIDRTS',
  '__Secure-3PSIDTS', '__Secure-3PSIDRTS',
  'SIDCC', '__Secure-1PSIDCC', '__Secure-3PSIDCC'
]);

export function safeRequest(url, options = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const mod = u.protocol === 'http:' ? http : https;
    const req = mod.request({
      protocol: u.protocol,
      hostname: u.hostname,
      port: u.port || (u.protocol === 'http:' ? 80 : 443),
      path: u.pathname + u.search,
      method: options.method || 'GET',
      headers: options.headers || {},
      maxHeaderSize: 131072,
      timeout: options.timeout || 30000,
      signal: options.signal,
    }, res => {
      res.on('error', reject);
      if (options.stream) return resolve(res);
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const rawBuffer = Buffer.concat(chunks);
        const rawCookies = res.headers['set-cookie'] || [];
        const setCookies = Array.isArray(rawCookies) ? rawCookies : [rawCookies].filter(Boolean);
        resolve({
          status: res.statusCode,
          headers: res.headers,
          setCookies,
          rawBuffer,
          text: async () => rawBuffer.toString(),
          json: async () => JSON.parse(rawBuffer.toString()),
        });
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(new Error('Request timeout')); });
    if (options.body) req.write(options.body);
    req.end();
  });
}

export async function openVideo(url, sessionCookies, authuser, signal) {
  const cleanCookies = Object.entries(sessionCookies || {})
    .filter(([k]) => MEDIA_COOKIE_WHITELIST.has(k))
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
  let current = mediaLocation(url);
  if (current?.hostname === 'contribution.usercontent.google.com' && !current.searchParams.has('authuser')) {
    current.searchParams.set('authuser', authuser);
  }
  for (let hop = 0; hop < 5 && current; hop++) {
    const res = await safeRequest(current, {
      headers: {
        ...(current.hostname === 'contribution.usercontent.google.com' ? { Cookie: cleanCookies } : {}),
        'User-Agent': USER_AGENT,
        'Referer': GEMINI_HOST + '/'
      },
      signal,
      stream: true,
      timeout: 45000
    });
    if (res.statusCode !== 200) res.destroy();
    if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
      current = mediaLocation(new URL(res.headers.location, current).href);
      continue;
    }
    if (res.statusCode !== 200) {
      throw veoError('Ошибка загрузки видео Veo: HTTP ' + res.statusCode, [403, 404, 410].includes(res.statusCode) ? 410 : 502);
    }
    const iterator = res.iterator({ destroyOnReturn: false });
    const chunks = [];
    let size = 0;
    while (size <= 500) {
      const part = await iterator.next();
      if (part.done) return null;
      chunks.push(part.value);
      size += part.value.length;
    }
    const buf = Buffer.concat(chunks);
    const mp4 = buf.toString('ascii', 4, 8) === 'ftyp' && !/avif|heic|mif1/.test(buf.toString('ascii', 8, 12));
    const webm = buf.readUInt32BE() === 0x1a45dfa3;
    if (!mp4 && !webm) {
      res.destroy();
      return null;
    }
    async function* content() {
      try {
        yield buf;
        yield* iterator;
      } finally {
        res.destroy();
      }
    }
    return {
      mime: mp4 ? 'video/mp4' : 'video/webm',
      length: res.headers['content-length'],
      content: content(),
      close: () => res.destroy()
    };
  }
  throw veoError('Veo: не удалось перейти по ссылке на видео');
}

export function checkSession(session, accountPath, preferredAuthUser = null) {
  return inspectSession(session, accountPath, preferredAuthUser, safeRequest, USER_AGENT, false);
}

export function pingAndKeepalive(session, accountPath) {
  return inspectSession(session, accountPath, null, safeRequest, USER_AGENT, true);
}

export async function generateVeoVideo(session, prompt, options = {}, authuserOverride = null, onProgress = null, signal, delivery = 'chat') {
  const check = await checkSession(session, sessionPath(session), authuserOverride);
  if (!check.valid) {
    throw veoError('Проверка Gemini Web: ' + check.error);
  }

  const authuser = check.authuser;
  const baseUrl = `${GEMINI_HOST}/u/${authuser}`;
  const cookieStr = formatCookieHeader(session.cookies);
  const snlm0e = session.snlm0e || check.snlm0e;
  const bl = session.bl || 'boq_assistant-bard-web-server_20260521.02_p1';
  const reqid = Math.floor(Date.now() / 1000) % 1000000;

  const inner = new Array(80).fill(null);
  inner[0] = ['Сгенерируй новое видео с помощью Veo, без поиска готовых роликов. Описание: ' + prompt, 0, null, null, null, null, 0];
  if (options.input_reference != null) {
    const { uploadReference } = await import('./reference.js');
    inner[0][3] = await uploadReference(options.input_reference, session, signal);
  }
  inner[1] = ['ru'];
  inner[2] = ['', '', '', null, null, null, null, null, null, ''];
  inner[6] = [0];

  const outer = [null, JSON.stringify(inner)];
  const bodyParams = new URLSearchParams();
  bodyParams.set('f.req', JSON.stringify(outer));
  if (snlm0e) bodyParams.set('at', snlm0e);

  const url = `${baseUrl}/_/BardChatUi/data/assistant.lamda.BardFrontendService/StreamGenerate?bl=${encodeURIComponent(bl)}&hl=ru&_reqid=${reqid}&rt=c`;

  if (onProgress) onProgress('Запрос отправлен в Gemini Web...');

  const res = await safeRequest(url, {
    method: 'POST',
    headers: {
      'Cookie': cookieStr,
      'User-Agent': USER_AGENT,
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      'X-Same-Domain': '1',
      'Origin': GEMINI_HOST,
      'Referer': `${baseUrl}/app`
    },
    body: bodyParams.toString(),
    signal,
    timeout: 60000
  });

  await rememberCookies(session, res);
  const initial = readVeoResponse(res);
  const { cid } = initial;
  const seen = new Set();
  let response = initial;
  let downloadError;
  const started = Date.now();
  for (;;) {
    for (const mediaUrl of response.urls) {
      if (seen.has(mediaUrl)) continue;
      let videoUrl;
      try {
        const media = await openVideo(mediaUrl, session.cookies, authuser, signal);
        if (media && delivery === 'stream') return media;
        if (media && delivery === 'locator') {
          media.close();
          return { mediaUrl, authuser };
        }
        if (media) {
          const bytes = [];
          for await (const chunk of media.content) bytes.push(chunk);
          videoUrl = `data:${media.mime};base64,${Buffer.concat(bytes).toString('base64')}`;
        }
      } catch (error) {
        signal?.throwIfAborted();
        downloadError = error;
        continue;
      }
      if (!videoUrl) {
        seen.add(mediaUrl);
        continue;
      }
      const createdAt = Date.now();
      return {
        id: 'veo-' + createdAt,
        model: 'gemini-web/veo-video',
        status: 'completed',
        prompt,
        content: 'Ваше видео готово!',
        video: { url: videoUrl, id: 'veo-media-' + createdAt },
        images: [],
        videoUrl,
        createdAt
      };
    }
    if (!cid || !initial.pending) {
      throw downloadError || veoError('Gemini Web не вернул видео. ' + (initial.text || 'Нет данных о генерации.'));
    }
    const elapsed = Math.floor((Date.now() - started) / 1000);
    if (elapsed >= 300) {
      throw downloadError || veoError('Veo не вернул видео за 5 минут. Проверьте статус в Gemini.', 504);
    }
    onProgress?.('Ожидаем видео от Veo: ' + elapsed + ' с');
    await delay(5000, undefined, { signal });
    const pollReqid = Math.floor(Date.now() / 1000) % 1000000;
    const hInner = JSON.stringify([cid, 10, null, 1, [0], [4], null, 1]);
    const freq = JSON.stringify([[["hNvQHb", hInner, null, "generic"]]]);
    const hForm = new URLSearchParams();
    hForm.set("f.req", freq);
    if (snlm0e) hForm.set("at", snlm0e);

    const hEndpoint = `${baseUrl}/_/BardChatUi/data/batchexecute?rpcids=hNvQHb&bl=${encodeURIComponent(bl)}&hl=ru&_reqid=${pollReqid}&rt=c`;
    const hRes = await safeRequest(hEndpoint, {
      method: 'POST',
      headers: {
        'Cookie': formatCookieHeader(session.cookies),
        'User-Agent': USER_AGENT,
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'X-Same-Domain': '1',
        'Origin': GEMINI_HOST,
        'Referer': `${baseUrl}/app`
      },
      body: hForm.toString(),
      signal,
      timeout: 30000
    });
    await rememberCookies(session, hRes);
    response = readVeoResponse(hRes, true);
  }
}
