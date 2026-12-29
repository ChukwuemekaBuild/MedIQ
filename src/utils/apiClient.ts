/**
 * Centralized API URL resolver and safe JSON guard for MedIQ.
 *
 * When hosted on a static origin such as GitHub Pages, relative `/api/*` requests
 * do not reach the Express backend unless `VITE_API_BASE_URL` is configured.
 * This module routes `/api/*` requests to `VITE_API_BASE_URL` when provided and
 * ensures HTML error pages never surface cryptic JSON parse exceptions.
 */

export const DEFAULT_PRODUCTION_RENDER_URL = "https://mediq-1-zg7g.onrender.com";

export function isGitHubPagesOrigin(): boolean {
  if (typeof window === "undefined" || !window.location) return false;
  return /\.github\.io$/i.test(window.location.hostname || "");
}

const rawBase =
  typeof import.meta !== "undefined" && import.meta.env?.VITE_API_BASE_URL
    ? String(import.meta.env.VITE_API_BASE_URL).trim()
    : "";

export function computeApiBaseUrl(): string {
  if (rawBase) {
    return rawBase.replace(/\/+$/, "");
  }
  // Automatic fallback when hosted on GitHub Pages:
  if (typeof window !== "undefined" && isGitHubPagesOrigin()) {
    return DEFAULT_PRODUCTION_RENDER_URL;
  }
  return "";
}

export const API_BASE_URL = computeApiBaseUrl();

export function hasConfiguredBackend(): boolean {
  if (API_BASE_URL) return true;
  return !isGitHubPagesOrigin();
}

export function resolveApiUrl(inputPath: string): string {
  if (!inputPath.startsWith("/api/")) return inputPath;
  if (!API_BASE_URL) return inputPath;
  return `${API_BASE_URL}${inputPath}`;
}

function buildHtmlResponseError(url: string, status: number): string {
  if (isGitHubPagesOrigin() && !API_BASE_URL) {
    return (
      "MedIQ is currently running on GitHub Pages (static hosting), which cannot execute the backend API. " +
      "Deploy the Express backend and configure VITE_API_BASE_URL in GitHub Actions variables to enable AI, server-side CBT, and file uploads."
    );
  }
  return `The server returned an HTML page instead of JSON (HTTP ${status}) for ${url}. Please check that the MedIQ backend API is running and reachable.`;
}

let bridgeInstalled = false;

/**
 * Installs a lightweight global fetch bridge once at app startup:
 *  - Rewrites same-origin `/api/*` requests to `${VITE_API_BASE_URL}/api/*` when configured.
 *  - Replaces raw HTML `response.json()` syntax errors with a clear, actionable message.
 */
export function installGlobalApiFetchBridge(): void {
  if (bridgeInstalled || typeof window === "undefined" || typeof window.fetch !== "function") {
    return;
  }
  bridgeInstalled = true;

  const nativeFetch = window.fetch.bind(window);

  const wrappedFetch: typeof window.fetch = async (
    input: RequestInfo | URL,
    init?: RequestInit
  ): Promise<Response> => {
    let targetUrl = "";
    let rewrittenInput: RequestInfo | URL = input;

    if (typeof input === "string") {
      if (input.startsWith("/api/")) {
        targetUrl = resolveApiUrl(input);
        rewrittenInput = targetUrl;
      } else {
        targetUrl = input;
      }
    } else if (input instanceof URL) {
      targetUrl = input.toString();
    } else if (input instanceof Request) {
      targetUrl = input.url;
      try {
        const parsed = new URL(input.url, window.location.origin);
        if (parsed.origin === window.location.origin && parsed.pathname.startsWith("/api/") && API_BASE_URL) {
          targetUrl = `${API_BASE_URL}${parsed.pathname}${parsed.search}`;
          rewrittenInput = new Request(targetUrl, input);
        }
      } catch {
        // leave request untouched
      }
    }

    const isApiCall = (() => {
      if (typeof targetUrl !== "string") return false;
      if (targetUrl.startsWith("/api/")) return true;
      if (API_BASE_URL && targetUrl.startsWith(`${API_BASE_URL}/api/`)) return true;
      try {
        const parsed = new URL(targetUrl, window.location.origin);
        return parsed.pathname.startsWith("/api/");
      } catch {
        return false;
      }
    })();

    let response: Response;
    try {
      response = await nativeFetch(rewrittenInput, init);
    } catch (netErr: any) {
      if (isApiCall) {
        const errorMsg = String(netErr?.message || netErr);
        if (/failed to fetch|network\s*error|load\s*failed/i.test(errorMsg)) {
          if (isGitHubPagesOrigin() && !API_BASE_URL) {
            throw new Error(
              "MedIQ backend API is not configured on this GitHub Pages deployment. Please configure VITE_API_BASE_URL in your build environment variables to point to your backend."
            );
          }
          const destination = targetUrl || (API_BASE_URL ? `${API_BASE_URL}/api/...` : "backend server");
          throw new Error(
            `Unable to connect to backend server at ${destination}. If the backend is running on Render free tier, it may be waking up from a cold start (30–50s). Please wait a moment and try again.`
          );
        }
      }
      throw netErr;
    }

    if (isApiCall) {
      const originalJson = response.json.bind(response);
      Object.defineProperty(response, "json", {
        configurable: true,
        value: async () => {
          const contentType = (response.headers.get("content-type") || "").toLowerCase();
          if (contentType.includes("text/html")) {
            throw new Error(buildHtmlResponseError(targetUrl, response.status));
          }
          const rawText = await response.clone().text();
          const trimmed = rawText.trimStart();
          if (trimmed.startsWith("<")) {
            throw new Error(buildHtmlResponseError(targetUrl, response.status));
          }
          if (!trimmed) {
            return originalJson();
          }
          try {
            return JSON.parse(rawText);
          } catch {
            throw new Error(`Invalid JSON response received from ${targetUrl} (HTTP ${response.status}).`);
          }
        },
      });
    }

    return response;
  };

  try {
    const descriptor = Object.getOwnPropertyDescriptor(window, "fetch");
    if (!descriptor || descriptor.configurable) {
      Object.defineProperty(window, "fetch", {
        value: wrappedFetch,
        writable: true,
        configurable: true,
        enumerable: descriptor?.enumerable ?? true,
      });
    } else if (descriptor.writable || typeof descriptor.set === "function") {
      window.fetch = wrappedFetch;
    }
  } catch {
    // Host environment locks window.fetch (e.g. non-configurable getter-only property); skip cleanly so app startup never crashes.
  }
}
