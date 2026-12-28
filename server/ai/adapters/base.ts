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

export class ProviderRequestError extends Error {
  status: number;
  providerId: string;
  model: string;
  retryAfter?: string;
  isRateLimit: boolean;
  isAuthError: boolean;
  isRetryable: boolean;

  constructor(params: {
    message: string;
    status: number;
    providerId: string;
    model: string;
    retryAfter?: string;
    isRateLimit?: boolean;
    isAuthError?: boolean;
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
    this.isRetryable = Boolean(params.isRetryable);
  }
}

export function extractRetryAfterFromText(text: string): string | undefined {
  const m = text.match(/retry in\s+([0-9hms.\s]+?)(?:\s+or\b|\.|"|,|$)/i);
  return m ? m[1].trim() : undefined;
}

export function isRateLimitText(status: number, text: string): boolean {
  if (status === 429) return true;
  return /rate limit exceeded|too_many_requests|resource_exhausted|quota exceeded|rate_limit/i.test(text);
}

export function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s.`));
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
