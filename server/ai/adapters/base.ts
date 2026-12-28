import type {
  AiUnifiedRequest,
  AiUnifiedResponse,
  ProviderConnectivityResult,
  StoredProviderConfig,
} from "../types";

export interface ProviderAdapter {
  readonly kind: StoredProviderConfig["adapter"];
  execute(
    provider: StoredProviderConfig,
    apiKey: string,
    request: AiUnifiedRequest
  ): Promise<AiUnifiedResponse>;
  testConnectivity(
    provider: StoredProviderConfig,
    apiKey: string,
    model?: string
  ): Promise<ProviderConnectivityResult>;
}

export class ProviderTimeoutError extends Error {
  readonly status = 504;
  readonly isTimeout = true;

  constructor(message: string) {
    super(message);
    this.name = "ProviderTimeoutError";
  }
}

export class ProviderRequestError extends Error {
  status: number;
  providerId: string;
  model: string;
  retryAfter?: string;
  isRateLimit: boolean;
  isAuthError: boolean;
  isTimeout: boolean;
  isMalformedResponse: boolean;
  isRetryable: boolean;

  constructor(params: {
    message: string;
    status: number;
    providerId: string;
    model: string;
    retryAfter?: string;
    isRateLimit?: boolean;
    isAuthError?: boolean;
    isTimeout?: boolean;
    isMalformedResponse?: boolean;
    isRetryable?: boolean;
  }) {
    super(params.message);
    this.name = "ProviderRequestError";
    this.status = params.status;
    this.providerId = params.providerId;
    this.model = params.model;
    this.retryAfter = params.retryAfter;
    this.isRateLimit = Boolean(params.isRateLimit);
    this.isAuthError = Boolean(params.isAuthError);
    this.isTimeout = Boolean(params.isTimeout);
    this.isMalformedResponse = Boolean(params.isMalformedResponse);
    this.isRetryable = Boolean(params.isRetryable);
  }
}

export function extractRetryAfterFromText(text: string): string | undefined {
  const m = text.match(/(?:retry\s*(?:in|after)\s*|try again in\s*|reset\s*in\s*)([0-9]+(?:\.[0-9]+)?\s*(?:ms|h|m|s|seconds?|minutes?|hours?)?(?:\s*[0-9]+(?:\.[0-9]+)?\s*(?:ms|h|m|s))?)/i);
  if (m && m[1]?.trim()) return m[1].trim();
  return undefined;
}

export function isRateLimitText(status: number, text: string): boolean {
  if (status === 429 || status === 413) return true;
  return /rate limit exceeded|too_many_requests|resource_exhausted|quota exceeded|rate_limit|tokens per minute|request too large|\botpm\b|\btpm\b|\brpm\b/i.test(text);
}

export function isTimeoutError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof ProviderTimeoutError) return true;
  if (err instanceof ProviderRequestError) return err.isTimeout || err.status === 504 || err.status === 408;
  const anyErr = err as any;
  if (anyErr?.isTimeout === true) return true;
  const name = String(anyErr?.name || "");
  const causeName = String(anyErr?.cause?.name || "");
  if (
    name === "AbortError" ||
    name === "TimeoutError" ||
    name === "RequestTimeoutError" ||
    name === "RequestAbortedError" ||
    causeName === "TimeoutError" ||
    causeName === "AbortError"
  ) {
    return true;
  }
  const code = String(anyErr?.code || anyErr?.cause?.code || "");
  if (/^(ETIMEDOUT|ESOCKETTIMEDOUT|UND_ERR_CONNECT_TIMEOUT|UND_ERR_HEADERS_TIMEOUT|UND_ERR_BODY_TIMEOUT)$/i.test(code)) {
    return true;
  }
  const status = Number(anyErr?.status || anyErr?.code || anyErr?.cause?.status || 0);
  if (status === 504 || status === 408) return true;
  const text = [anyErr?.message, anyErr?.cause?.message].filter(Boolean).join(" ");
  return /\b(timed out|timeout exceeded|request timeout|deadline exceeded|operation was aborted due to timeout)\b/i.test(text);
}

const NON_RETRYABLE_500_PATTERN =
  /invalid|unsupported|schema|context.?length|too long|token.?limit|malformed|safety|blocked|not found|unknown model|does not exist|bad request|unimplemented|permission|unauthorized/i;

export function isTransientHttpError(status: number, text: string): boolean {
  if (status === 408 || status === 504 || status === 429 || status === 401 || status === 403 || status === 404 || status === 410 || status === 400 || status === 422) {
    return false;
  }
  if (status === 502 || status === 503 || status === 507 || (status >= 520 && status <= 524)) {
    return true;
  }
  if (status === 500 || status > 504) {
    return !NON_RETRYABLE_500_PATTERN.test(text);
  }
  return false;
}

export function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new ProviderTimeoutError(`${label} timed out after ${Math.max(1, Math.round(timeoutMs / 1000))}s.`));
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}
