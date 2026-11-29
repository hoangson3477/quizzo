const endpoint = 'https://generativelanguage.googleapis.com/v1beta/';
const maxResponseBytes = 2 * 1024 * 1024;

export class AIError extends Error {
  constructor(code, status = null) {
    super('AI request failed (' + code + ').');
    this.name = 'AIError';
    this.code = code;
    this.status = status;
  }
}

export function modelName(value) {
  const id = typeof value === 'string' ? value.trim().replace(/^models\//, '') : '';
  if (!/^gemini-[a-z0-9][a-z0-9._-]{0,100}$/i.test(id)) throw new AIError('invalid_configuration');
  return id;
}

function classify(status, error) {
  const details = Array.isArray(error?.details) ? error.details : [];
  const reasons = details.map(detail => detail?.reason);
  const message = typeof error?.message === 'string' ? error.message : '';
  if (reasons.includes('API_KEY_INVALID') || /API key (?:not valid|is invalid)/i.test(message)) return 'invalid_api_key';
  if (status === 401 || status === 403) return 'authentication_failed';

  const quotaExhausted = reasons.some(reason => ['BILLING_DISABLED', 'PROJECT_BILLING_DISABLED', 'QUOTA_EXCEEDED'].includes(reason)) ||
    details.some(detail => Array.isArray(detail?.violations) && detail.violations.some(violation =>
      Number(violation?.quotaValue) === 0 || /per.?day|daily/i.test(String(violation?.quotaId ?? ''))
    )) || /billing (?:is not enabled|is disabled)|insufficient quota|daily (?:quota|limit)|\blimit:\s*0\b/i.test(message);
  if (status === 402 || quotaExhausted) return 'quota_exhausted';
  if (status === 429) return 'rate_limited';
  if (status === 408 || status === 504) return 'timeout';
  if (status === 400 || status === 404 || status === 422) return 'invalid_request';
  return 'provider_error';
}

function retryDelay(response, error) {
  const header = response.headers.get('retry-after');
  if (header !== null) {
    if (/^\d+$/.test(header)) return Number(header) * 1_000;
    const date = Date.parse(header);
    if (Number.isFinite(date)) return Math.max(0, date - Date.now());
  }
  const retry = Array.isArray(error?.details) && error.details.find(detail =>
    detail?.['@type'] === 'type.googleapis.com/google.rpc.RetryInfo'
  );
  const seconds = /^(\d+(?:\.\d+)?)s$/.exec(retry?.retryDelay ?? '');
  return seconds ? Number(seconds[1]) * 1_000 : 250;
}

// Keep the retry timer compatible with both Node and Supabase Edge.
function waitForRetry(ms, signal) {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) onAbort();
  });
}

async function readJSON(response) {
  const reader = response.body?.getReader();
  if (!reader) throw new AIError('invalid_response');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxResponseBytes) throw new AIError('invalid_response');
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch {
    void reader.cancel().catch(() => {});
    throw new AIError('invalid_response');
  } finally {
    reader.releaseLock();
  }
}

export function createGeminiRequest(apiKey, { fetcher = fetch, timeoutMs = 15_000, logger = console.warn } = {}) {
  return async (model, operation, input) => {
    if (typeof apiKey !== 'string' || !apiKey.trim() || /[\r\n]/.test(apiKey)) {
      throw new AIError('invalid_configuration');
    }
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60_000) throw new AIError('invalid_configuration');

    let body;
    try {
      body = JSON.stringify(input);
    } catch {
      throw new AIError('invalid_input');
    }
    const signal = AbortSignal.timeout(timeoutMs);
    const deadline = performance.now() + timeoutMs;
    const url = endpoint + 'models/' + model + ':' + operation;
    let failure;

    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const response = await fetcher(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey.trim() },
          redirect: 'error',
          body,
          signal
        });
        const data = await readJSON(response).catch(error => {
          if (response.ok) throw error;
          return null;
        });
        signal.throwIfAborted();
        if (response.ok) return data;

        const code = classify(response.status, data?.error);
        failure = new AIError(code, response.status);
        // Retry explicit temporary refusals. A timed-out request may have already run.
        const canRetry = code === 'rate_limited' || (code === 'provider_error' && [502, 503].includes(response.status));
        if (attempt === 2 || !canRetry) break;
        const waitMs = retryDelay(response, data?.error);
        if (waitMs >= deadline - performance.now()) break;
        await waitForRetry(waitMs, signal);
      } catch (error) {
        failure = signal.aborted ? new AIError('timeout') :
          error instanceof AIError ? error : new AIError('network_failure');
        break;
      }
    }

    logger('Quizzo Gemini request failed', { operation, code: failure.code, status: failure.status });
    throw failure;
  };
}
