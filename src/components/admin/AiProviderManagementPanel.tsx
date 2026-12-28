import React, { useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  FlaskConical,
  KeyRound,
  Lock,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Zap,
} from "lucide-react";
import { useFirebase } from "../../contexts/FirebaseContext";

type AiCapability = "text" | "json" | "vision" | "document" | "search_grounding";

type ProviderStatus =
  | "not_configured"
  | "configured"
  | "connection_tested"
  | "free_verified"
  | "temporarily_unavailable"
  | "quota_exhausted"
  | "restricted_to_testing"
  | "disabled"
  | "free_unverified";

interface ProviderModel {
  id: string;
  label: string;
  tier: "routine" | "reasoning" | "multimodal";
  capabilities: AiCapability[];
  freeStatus: "verified_free" | "free_unverified" | "paid" | "promotional_only" | "testing_only";
  pricing: {
    inputPer1M: number | null;
    outputPer1M: number | null;
    freeTierEligible: boolean;
    verifiedAt?: string;
    note?: string;
  };
}

type ProviderGroupTier = "primary" | "dev_testing" | "deferred";
type AiExecutionEnvironment = "production" | "development" | "testing";

interface ProviderView {
  id: string;
  displayName: string;
  builtIn: boolean;
  providerTier: ProviderGroupTier;
  deferred: boolean;
  paidOnly: false;
  allowedEnvironments: AiExecutionEnvironment[];
  adapter: string;
  enabled: boolean;
  allowPrivateTasks: boolean;
  requiresApiKey: boolean;
  requiresAccountId?: boolean;
  accountId?: string;
  hasAccountId: boolean;
  baseUrl?: string;
  hasKey: boolean;
  keySource: "stored" | "env" | "none" | "local";
  keyMask: string | null;
  models: ProviderModel[];
  defaultModel: string;
  capabilities: AiCapability[];
  requestSettings: {
    timeoutMs: number;
    maxTokens?: number;
    temperature?: number;
    requestsPerMinute?: number;
  };
  freeLimits: {
    dailyRequests: number | null;
    monthlyRequests: number | null;
    dailyNeurons?: number | null;
  };
  freeQuota: {
    requestsPerMinute: number | null;
    requestsPerDay: number | null;
    requestsPerMonth: number | null;
    tokensPerDay: number | null;
    neuronsPerDay?: number | null;
    resetSchedule: string;
    note: string;
  };
  freeEligibility: {
    productionAllowed: boolean;
    restrictedToTesting: boolean;
    verifiedFreeTerms: boolean;
    termsUrl: string;
    privacyNote: string;
    lastVerifiedAt: string;
    policySummary: string;
    suspendedForPricingRisk?: boolean;
    suspensionReason?: string;
  };
  connectionStatus: ProviderStatus;
  coolingDown: boolean;
  quotaExhaustedToday: boolean;
  quotaResetAt: string;
  lastPricingCheckAt?: string;
  lastTest?: {
    status: ProviderStatus;
    checkedAt: string;
    latencyMs?: number;
    message?: string;
    testedModel?: string;
    availableModelsCount?: number;
  };
}

interface TaskMeta {
  key: string;
  label: string;
  tier: "routine" | "reasoning" | "multimodal";
  requiredCapabilities: AiCapability[];
  cacheable: boolean;
  description: string;
}

interface TaskRoute {
  providerId: string;
  model: string;
}

interface EngineSettings {
  freeOnlyMode: true;
  defaultRoute: TaskRoute;
  fallbackOrder: TaskRoute[];
  taskRoutes: Record<string, TaskRoute>;
  globalLimits: {
    dailyRequestsPerUser: number;
    alertThresholdPct: number;
  };
  enableExternalSearch: boolean;
}

interface AiProviderManagementPanelProps {
  onNotify: (type: "ok" | "err", msg: string) => void;
  onStatusChanged?: () => void;
}

const STATUS_META: Record<ProviderStatus, { label: string; cls: string }> = {
  free_verified: {
    label: "Free access verified",
    cls: "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800",
  },
  connection_tested: {
    label: "Connection tested",
    cls: "bg-teal-100 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-800",
  },
  configured: {
    label: "Configured",
    cls: "bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800",
  },
  restricted_to_testing: {
    label: "Restricted to testing",
    cls: "bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800",
  },
  quota_exhausted: {
    label: "Quota exhausted",
    cls: "bg-orange-100 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300 border-orange-200 dark:border-orange-800",
  },
  temporarily_unavailable: {
    label: "Temporarily unavailable",
    cls: "bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800",
  },
  free_unverified: {
    label: "Free eligibility unverified",
    cls: "bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800",
  },
  disabled: {
    label: "Disabled",
    cls: "bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700",
  },
  not_configured: {
    label: "Not configured",
    cls: "bg-slate-100 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700",
  },
};

function encodeRoute(r?: TaskRoute): string {
  return r ? `${r.providerId}::${r.model}` : "";
}
function decodeRoute(val: string): TaskRoute | null {
  const idx = val.indexOf("::");
  if (idx <= 0) return null;
  return { providerId: val.slice(0, idx), model: val.slice(idx + 2) };
}

export const AiProviderManagementPanel: React.FC<AiProviderManagementPanelProps> = ({
  onNotify,
  onStatusChanged,
}) => {
  const { firebaseUser, isAdmin } = useFirebase();
  const [subTab, setSubTab] = useState<"providers" | "routing" | "usage">("providers");
  const [loading, setLoading] = useState(false);
  const [providers, setProviders] = useState<ProviderView[]>([]);
  const [settings, setSettings] = useState<EngineSettings | null>(null);
  const [tasks, setTasks] = useState<TaskMeta[]>([]);
  const [usage, setUsage] = useState<any>(null);

  const [savingId, setSavingId] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [savingRouting, setSavingRouting] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);
  const [confirmClearCache, setConfirmClearCache] = useState(false);

  const [keyDrafts, setKeyDrafts] = useState<Record<string, string>>({});
  const [accountIdDrafts, setAccountIdDrafts] = useState<Record<string, string>>({});
  const [ollamaUrlDraft, setOllamaUrlDraft] = useState("");
  const [newModelDrafts, setNewModelDrafts] = useState<
    Record<string, { id: string; tier: "routine" | "reasoning" | "multimodal" }>
  >({});
  const [limitDrafts, setLimitDrafts] = useState<
    Record<string, { dailyRequests: string; monthlyRequests: string; dailyNeurons: string; rpm: string }>
  >({});
  const [showDeferred, setShowDeferred] = useState(false);
  const [sandboxPrompts, setSandboxPrompts] = useState<Record<string, string>>({});
  const [sandboxRunningId, setSandboxRunningId] = useState<string | null>(null);
  const [sandboxResults, setSandboxResults] = useState<
    Record<
      string,
      {
        ok: boolean;
        model: string;
        text?: string;
        message: string;
        latencyMs: number;
        inputTokens?: number;
        outputTokens?: number;
        status: string;
      }
    >
  >({});

  const authHeaders = async () => {
    if (!firebaseUser) throw new Error("Administrator sign-in required.");
    const token = await firebaseUser.getIdToken();
    return {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    };
  };

  const loadAll = async () => {
    if (!firebaseUser || !isAdmin) return;
    setLoading(true);
    try {
      const headers = await authHeaders();
      const [pRes, uRes] = await Promise.all([
        fetch("/api/admin/ai-providers", { headers }),
        fetch("/api/admin/ai-usage", { headers }),
      ]);
      const pJson = await pRes.json();
      const uJson = await uRes.json();
      if (pRes.ok && pJson?.success) {
        const list: ProviderView[] = pJson.providers || [];
        setProviders(list);
        setSettings(pJson.settings || null);
        setTasks(pJson.tasks || []);
        const ol = list.find((p) => p.id === "ollama");
        if (ol?.baseUrl) setOllamaUrlDraft(ol.baseUrl);
      } else {
        onNotify("err", pJson?.error || "Could not load AI providers.");
      }
      if (uRes.ok && uJson?.success) {
        setUsage(uJson.usage || null);
      }
    } catch (err: any) {
      onNotify("err", err?.message || "Failed to contact AI management API.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [firebaseUser, isAdmin]);

  // Only primary, verified-free, production-eligible models may be routed to live student tasks
  const productionRouteOptions: { value: string; label: string; providerId: string }[] = providers
    .filter(
      (p) =>
        p.providerTier === "primary" &&
        !p.deferred &&
        !p.freeEligibility.restrictedToTesting &&
        p.freeEligibility.productionAllowed
    )
    .flatMap((p) =>
      p.models
        .filter((m) => m.freeStatus === "verified_free")
        .map((m) => ({
          value: `${p.id}::${m.id}`,
          label: `${p.displayName} — ${m.id}${p.enabled ? "" : " (disabled)"}${p.hasKey ? "" : " (no key)"}`,
          providerId: p.id,
        }))
    );

  const primaryProviders = providers.filter((p) => p.providerTier === "primary");
  const devTestingProviders = providers.filter((p) => p.providerTier === "dev_testing");
  const deferredProviders = providers.filter((p) => p.providerTier === "deferred" || p.deferred);

  const updateProvider = async (providerId: string, patch: Record<string, any>, successMsg?: string) => {
    setSavingId(providerId);
    try {
      const headers = await authHeaders();
      const resp = await fetch(`/api/admin/ai-providers/${encodeURIComponent(providerId)}`, {
        method: "PUT",
        headers,
        body: JSON.stringify(patch),
      });
      const json = await resp.json();
      if (resp.ok && json?.success) {
        setProviders(json.providers || []);
        if (successMsg) onNotify("ok", successMsg);
        onStatusChanged?.();
      } else {
        onNotify("err", json?.error || "Failed to update provider.");
      }
    } catch (err: any) {
      onNotify("err", err?.message || "Update request failed.");
    } finally {
      setSavingId(null);
    }
  };

  const testProvider = async (providerId: string, model?: string) => {
    setTestingId(providerId);
    try {
      const headers = await authHeaders();
      const resp = await fetch(`/api/admin/ai-providers/${encodeURIComponent(providerId)}/test`, {
        method: "POST",
        headers,
        body: JSON.stringify({ model }),
      });
      const json = await resp.json();
      if (resp.ok && json?.result) {
        if (json.providers) setProviders(json.providers);
        onNotify(json.result.ok ? "ok" : "err", json.result.message);
        onStatusChanged?.();
      } else {
        onNotify("err", json?.error || "Connectivity test failed.");
      }
    } catch (err: any) {
      onNotify("err", err?.message || "Connectivity test failed.");
    } finally {
      setTestingId(null);
    }
  };

  const runSandboxPrompt = async (providerId: string, model?: string) => {
    const prompt = (sandboxPrompts[providerId] || "").trim();
    if (!prompt) {
      onNotify("err", "Enter a short test prompt first.");
      return;
    }
    setSandboxRunningId(providerId);
    try {
      const headers = await authHeaders();
      const resp = await fetch(`/api/admin/ai-providers/${encodeURIComponent(providerId)}/dev-test`, {
        method: "POST",
        headers,
        body: JSON.stringify({ prompt, model }),
      });
      const json = await resp.json();
      if (json?.result) {
        setSandboxResults((prev) => ({ ...prev, [providerId]: json.result }));
        onNotify(json.result.ok ? "ok" : "err", json.result.message);
        loadAll();
      } else {
        onNotify("err", json?.error || "Sandbox request failed.");
      }
    } catch (err: any) {
      onNotify("err", err?.message || "Sandbox request failed.");
    } finally {
      setSandboxRunningId(null);
    }
  };

  const refreshProvider = async (providerId: string) => {
    setRefreshingId(providerId);
    try {
      const headers = await authHeaders();
      const resp = await fetch(`/api/admin/ai-providers/${encodeURIComponent(providerId)}/refresh`, {
        method: "POST",
        headers,
      });
      const json = await resp.json();
      if (json.providers) setProviders(json.providers);
      if (json.result?.pricingAlert) {
        onNotify("err", json.result.pricingAlert);
      } else if (json.result?.message) {
        onNotify(json.result.ok ? "ok" : "err", json.result.message);
      } else {
        onNotify("err", json?.error || "Refresh failed.");
      }
      await loadAll();
    } catch (err: any) {
      onNotify("err", err?.message || "Refresh request failed.");
    } finally {
      setRefreshingId(null);
    }
  };

  const saveRouting = async () => {
    if (!settings) return;
    setSavingRouting(true);
    try {
      const headers = await authHeaders();
      const resp = await fetch("/api/admin/ai-routing", {
        method: "POST",
        headers,
        body: JSON.stringify({
          defaultRoute: settings.defaultRoute,
          fallbackOrder: settings.fallbackOrder,
          taskRoutes: settings.taskRoutes,
          globalLimits: settings.globalLimits,
          enableExternalSearch: settings.enableExternalSearch,
        }),
      });
      const json = await resp.json();
      if (resp.ok && json?.success) {
        setSettings(json.settings);
        onNotify("ok", "Free-only routing and fallback order saved.");
        onStatusChanged?.();
      } else {
        onNotify("err", json?.error || "Could not save routing.");
      }
    } catch (err: any) {
      onNotify("err", err?.message || "Failed to save routing.");
    } finally {
      setSavingRouting(false);
    }
  };

  const clearCache = async () => {
    setClearingCache(true);
    try {
      const headers = await authHeaders();
      const resp = await fetch("/api/admin/ai-cache/invalidate", {
        method: "POST",
        headers,
        body: JSON.stringify({}),
      });
      const json = await resp.json();
      if (resp.ok && json?.success) {
        onNotify("ok", `Cleared ${json.removed ?? 0} cached AI responses.`);
        setConfirmClearCache(false);
        loadAll();
      } else {
        onNotify("err", json?.error || "Failed to clear AI cache.");
      }
    } catch (err: any) {
      onNotify("err", err?.message || "Failed to clear cache.");
    } finally {
      setClearingCache(false);
    }
  };

  const clearAlerts = async () => {
    try {
      const headers = await authHeaders();
      const resp = await fetch("/api/admin/ai-alerts/clear", { method: "POST", headers });
      if (resp.ok) {
        onNotify("ok", "Safety alerts cleared.");
        loadAll();
      }
    } catch {
      onNotify("err", "Could not clear alerts.");
    }
  };

  const moveFallback = (idx: number, dir: -1 | 1) => {
    if (!settings) return;
    const next = [...settings.fallbackOrder];
    const target = idx + dir;
    if (target < 0 || target >= next.length) return;
    [next[idx], next[target]] = [next[target], next[idx]];
    setSettings({ ...settings, fallbackOrder: next });
  };

  const byProviderUsage = new Map<string, any>(
    (usage?.byProvider || []).map((row: any) => [row.providerId, row])
  );

  return (
    <div className="space-y-6">
      {/* Immutable FREE-ONLY MODE banner */}
      <div className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/90 dark:bg-emerald-950/40 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-lg bg-emerald-600 text-white shrink-0">
            <Lock className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                FREE-ONLY MODE — Permanently Locked
              </h2>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-emerald-700 text-white">
                ₦0 Spend
              </span>
            </div>
            <p className="text-xs text-emerald-800/90 dark:text-emerald-300/90 mt-1 max-w-3xl">
              Paid providers (OpenAI &amp; Anthropic), nonzero-price models, promotional credits, and paid fallbacks are strictly blocked on the server. When all free quotas are exhausted, question banks, CBT, flashcards, saved notes, and courses continue working normally.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadAll}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh All
          </button>
        </div>
      </div>

      {/* Header + Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div>
          <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Cpu className="w-5 h-5 text-teal-600 dark:text-teal-400" />
            Nine-Provider Free AI Management
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Primary: Gemini • Groq • OpenRouter (:free) • Cloudflare &nbsp;|&nbsp; Free Dev/Test: Cohere • NVIDIA NIM &nbsp;|&nbsp; Deferred: SambaNova • Z.AI • Ollama
          </p>
        </div>
        <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-lg">
          {(
            [
              { id: "providers", label: "Providers & Keys", icon: KeyRound },
              { id: "routing", label: "Task Routing & Fallback", icon: Zap },
              { id: "usage", label: "Usage, Quotas & ₦0 Ledger", icon: Activity },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? "bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-300 shadow-sm"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Safety / Pricing Alerts */}
      {usage?.alerts?.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 text-rose-500" />
              Free-Only Safety &amp; Quota Alerts ({usage.alerts.length})
            </span>
            <button
              type="button"
              onClick={clearAlerts}
              className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline cursor-pointer"
            >
              Dismiss stored alerts
            </button>
          </div>
          {usage.alerts.slice(0, 5).map((a: any, i: number) => (
            <div
              key={i}
              className={`rounded-lg border px-3 py-2 text-xs flex items-start gap-2 ${
                a.level === "critical"
                  ? "bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200"
                  : "bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200"
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              <span>{a.message}</span>
            </div>
          ))}
        </div>
      )}

      {/* TAB 1: PROVIDERS & KEYS (GROUPED BY TIER) */}
      {subTab === "providers" && (() => {
        const renderProviderCard = (p: ProviderView) => {
            const st = STATUS_META[p.connectionStatus] || STATUS_META.not_configured;
            const pUsage = byProviderUsage.get(p.id);
            const limitDraft = limitDrafts[p.id] || {
              dailyRequests: p.freeLimits.dailyRequests === null ? "" : String(p.freeLimits.dailyRequests),
              monthlyRequests: p.freeLimits.monthlyRequests === null ? "" : String(p.freeLimits.monthlyRequests),
              dailyNeurons:
                p.freeLimits.dailyNeurons === null || p.freeLimits.dailyNeurons === undefined
                  ? ""
                  : String(p.freeLimits.dailyNeurons),
              rpm: p.requestSettings.requestsPerMinute ? String(p.requestSettings.requestsPerMinute) : "",
            };
            const modelDraft = newModelDrafts[p.id] || { id: "", tier: "routine" as const };
            const isTesting = testingId === p.id;
            const isRefreshing = refreshingId === p.id;
            const isSaving = savingId === p.id;
            const isSandbox = p.providerTier === "dev_testing";
            const sandboxResult = sandboxResults[p.id];

            return (
              <div
                key={p.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4"
              >
                {/* Provider header */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-base font-bold text-slate-900 dark:text-white">{p.displayName}</h4>
                      <span className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${st.cls}`}>
                        {st.label}
                      </span>
                      {p.providerTier === "primary" && (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
                          Production + Dev/Test
                        </span>
                      )}
                      {p.providerTier === "dev_testing" && (
                        <>
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                            Free Dev/Testing (Not paid-only)
                          </span>
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-400/40">
                            Blocked from student production
                          </span>
                        </>
                      )}
                      {p.deferred && (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-slate-700">
                          Deferred — No API key required
                        </span>
                      )}
                      {p.freeEligibility.suspendedForPricingRisk && (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-rose-600 text-white">
                          Suspended: pricing risk
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{p.freeEligibility.policySummary}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => refreshProvider(p.id)}
                      disabled={isRefreshing}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
                      Refresh Models
                    </button>
                    <button
                      type="button"
                      onClick={() => testProvider(p.id, p.defaultModel)}
                      disabled={isTesting}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-teal-600 text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
                    >
                      <CheckCircle2 className={`w-3.5 h-3.5 ${isTesting ? "animate-pulse" : ""}`} />
                      {isTesting ? "Testing..." : "Test Connection"}
                    </button>
                    <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 pl-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={p.enabled}
                        disabled={isSaving || p.freeEligibility.suspendedForPricingRisk}
                        onChange={(e) =>
                          updateProvider(
                            p.id,
                            { enabled: e.target.checked },
                            `${p.displayName} ${e.target.checked ? "enabled" : "disabled"}.`
                          )
                        }
                        className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                      />
                      Enabled
                    </label>
                  </div>
                </div>

                {/* Free Quota & Privacy Info Strip */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs bg-slate-50 dark:bg-slate-800/50 rounded-lg p-3 border border-slate-200/70 dark:border-slate-700/60">
                  <div>
                    <span className="font-semibold text-slate-700 dark:text-slate-300 block">Free Quota Usage</span>
                    <span className="text-slate-600 dark:text-slate-400">
                      Today: <strong>{pUsage?.requestsToday ?? 0}</strong>
                      {p.freeLimits.dailyRequests !== null ? ` / ${p.freeLimits.dailyRequests}` : " (local)"}
                      {" • "}Month: <strong>{pUsage?.requestsMonth ?? 0}</strong>
                      {p.freeLimits.monthlyRequests !== null ? ` / ${p.freeLimits.monthlyRequests}` : ""}
                      {p.id === "cloudflare" && (
                        <>
                          {" • "}Neurons: <strong>{pUsage?.neuronsUsedToday ?? 0}</strong> / {p.freeLimits.dailyNeurons ?? 9500}
                        </>
                      )}
                    </span>
                  </div>
                  <div>
                    <span className="font-semibold text-slate-700 dark:text-slate-300 block">Quota Reset</span>
                    <span className="text-slate-600 dark:text-slate-400">{p.freeQuota.resetSchedule}</span>
                  </div>
                  <div>
                    <span className="font-semibold text-slate-700 dark:text-slate-300 block">Privacy &amp; Terms</span>
                    <span className="text-slate-600 dark:text-slate-400">{p.freeEligibility.privacyNote}</span>
                  </div>
                </div>

                {/* Credentials */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {p.requiresApiKey ? (
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                        API Key{" "}
                        {p.hasKey ? (
                          <span className="text-emerald-600 dark:text-emerald-400">
                            ({p.keySource === "env" ? "server secret" : "encrypted"} {p.keyMask})
                          </span>
                        ) : (
                          <span className="text-slate-400">(not configured)</span>
                        )}
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="password"
                          value={keyDrafts[p.id] || ""}
                          onChange={(e) => setKeyDrafts({ ...keyDrafts, [p.id]: e.target.value })}
                          placeholder={p.hasKey ? "Enter new key to replace..." : `Paste ${p.displayName} API key`}
                          className="flex-1 px-3 py-1.5 rounded-lg text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                          autoComplete="off"
                        />
                        <button
                          type="button"
                          disabled={isSaving || !keyDrafts[p.id]?.trim()}
                          onClick={async () => {
                            const val = keyDrafts[p.id]?.trim();
                            if (!val) return;
                            await updateProvider(p.id, { apiKey: val }, `${p.displayName} key saved securely.`);
                            setKeyDrafts((prev) => ({ ...prev, [p.id]: "" }));
                          }}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 disabled:opacity-40 cursor-pointer"
                        >
                          Save Key
                        </button>
                        {p.keySource === "stored" && (
                          <button
                            type="button"
                            onClick={() => updateProvider(p.id, { clearApiKey: true }, `${p.displayName} stored key cleared.`)}
                            className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-800 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                            title="Clear stored key"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                        Local / Self-Hosted Ollama Server URL (no API key needed)
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={ollamaUrlDraft}
                          onChange={(e) => setOllamaUrlDraft(e.target.value)}
                          placeholder="http://127.0.0.1:11434"
                          className="flex-1 px-3 py-1.5 rounded-lg text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateProvider(p.id, { baseUrl: ollamaUrlDraft.trim() }, "Ollama server URL saved.")
                          }
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 cursor-pointer"
                        >
                          Save URL
                        </button>
                      </div>
                    </div>
                  )}

                  {p.requiresAccountId ? (
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                        Cloudflare Account ID{" "}
                        {p.hasAccountId && p.accountId ? (
                          <span className="text-emerald-600 dark:text-emerald-400">({p.accountId})</span>
                        ) : (
                          <span className="text-amber-600">(required)</span>
                        )}
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={accountIdDrafts[p.id] || ""}
                          onChange={(e) => setAccountIdDrafts({ ...accountIdDrafts, [p.id]: e.target.value })}
                          placeholder="32-char hex Cloudflare Account ID"
                          className="flex-1 px-3 py-1.5 rounded-lg text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                        />
                        <button
                          type="button"
                          disabled={isSaving || !accountIdDrafts[p.id]?.trim()}
                          onClick={async () => {
                            await updateProvider(
                              p.id,
                              { accountId: accountIdDrafts[p.id].trim() },
                              "Cloudflare Account ID saved."
                            );
                            setAccountIdDrafts((prev) => ({ ...prev, [p.id]: "" }));
                          }}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 disabled:opacity-40 cursor-pointer"
                        >
                          Save ID
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col justify-end gap-2">
                      <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={p.allowPrivateTasks}
                          disabled={p.freeEligibility.restrictedToTesting || isSaving}
                          onChange={(e) =>
                            updateProvider(
                              p.id,
                              { allowPrivateTasks: e.target.checked },
                              `${p.displayName} private-task permission updated.`
                            )
                          }
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                        />
                        Allow private student tasks (AI Tutor, Study Planner, Weakness Analysis)
                      </label>
                    </div>
                  )}
                </div>

                {/* Default model & Free-tier request caps */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-end">
                  <div className="lg:col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Default Free Model
                    </label>
                    <select
                      value={p.defaultModel}
                      onChange={(e) =>
                        updateProvider(p.id, { defaultModel: e.target.value }, `Default model updated for ${p.displayName}.`)
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                    >
                      {p.models.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.id} [{m.freeStatus.replace(/_/g, " ")}]
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Daily Req Cap
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={limitDraft.dailyRequests}
                      onChange={(e) =>
                        setLimitDrafts({ ...limitDrafts, [p.id]: { ...limitDraft, dailyRequests: e.target.value } })
                      }
                      placeholder="Unlimited"
                      className="w-full px-2.5 py-1.5 rounded-lg text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      {p.id === "cloudflare" ? "Daily Neurons Cap" : "Monthly Req Cap"}
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={p.id === "cloudflare" ? limitDraft.dailyNeurons : limitDraft.monthlyRequests}
                      onChange={(e) =>
                        setLimitDrafts({
                          ...limitDrafts,
                          [p.id]: {
                            ...limitDraft,
                            ...(p.id === "cloudflare"
                              ? { dailyNeurons: e.target.value }
                              : { monthlyRequests: e.target.value }),
                          },
                        })
                      }
                      placeholder={p.id === "cloudflare" ? "9500" : "Unlimited"}
                      className="w-full px-2.5 py-1.5 rounded-lg text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      updateProvider(
                        p.id,
                        {
                          freeLimits: {
                            dailyRequests: limitDraft.dailyRequests ? Number(limitDraft.dailyRequests) : null,
                            monthlyRequests: limitDraft.monthlyRequests ? Number(limitDraft.monthlyRequests) : null,
                            ...(p.id === "cloudflare"
                              ? { dailyNeurons: limitDraft.dailyNeurons ? Number(limitDraft.dailyNeurons) : 9500 }
                              : {}),
                          },
                          requestSettings: {
                            requestsPerMinute: limitDraft.rpm ? Number(limitDraft.rpm) : p.requestSettings.requestsPerMinute,
                          },
                        },
                        `Saved free quota caps for ${p.displayName}.`
                      )
                    }
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Save Caps
                  </button>
                </div>

                {/* Add free model ID row */}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Models ({p.models.length}):
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {p.models.map((m) => (
                      <span
                        key={m.id}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] border ${
                          m.freeStatus === "verified_free"
                            ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300"
                            : m.freeStatus === "testing_only"
                            ? "bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300"
                            : "bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                        }`}
                        title={m.pricing.note || m.freeStatus}
                      >
                        {m.id}
                      </span>
                    ))}
                  </div>
                  <div className="flex items-center gap-1.5 ml-auto">
                    <input
                      type="text"
                      value={modelDraft.id}
                      onChange={(e) =>
                        setNewModelDrafts({ ...newModelDrafts, [p.id]: { ...modelDraft, id: e.target.value } })
                      }
                      placeholder={p.id === "openrouter" ? "vendor/model:free" : "Add model ID..."}
                      className="w-44 px-2 py-1 rounded text-[11px] border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                    />
                    <select
                      value={modelDraft.tier}
                      onChange={(e) =>
                        setNewModelDrafts({
                          ...newModelDrafts,
                          [p.id]: { ...modelDraft, tier: e.target.value as any },
                        })
                      }
                      className="px-2 py-1 rounded text-[11px] border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                    >
                      <option value="routine">Routine</option>
                      <option value="reasoning">Reasoning</option>
                      <option value="multimodal">Multimodal</option>
                    </select>
                    <button
                      type="button"
                      disabled={!modelDraft.id.trim()}
                      onClick={async () => {
                        const cleanId = modelDraft.id.trim();
                        if (!cleanId) return;
                        const nextModels = [
                          ...p.models,
                          {
                            id: cleanId,
                            label: cleanId,
                            tier: modelDraft.tier,
                            capabilities: modelDraft.tier === "multimodal" ? ["text", "vision"] : ["text", "json"],
                            freeStatus: "free_unverified",
                            pricing: { inputPer1M: 0, outputPer1M: 0, freeTierEligible: true },
                          },
                        ];
                        await updateProvider(p.id, { models: nextModels }, `Added ${cleanId} (awaiting verification).`);
                        setNewModelDrafts((prev) => ({ ...prev, [p.id]: { id: "", tier: "routine" } }));
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900 disabled:opacity-40 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" /> Add
                    </button>
                  </div>
                </div>

                {/* Isolated Dev/Test Prompt Sandbox for Cohere & NVIDIA NIM */}
                {isSandbox && (
                  <div className="rounded-lg border border-sky-200 dark:border-sky-800/80 bg-sky-50/70 dark:bg-sky-950/30 p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-sky-900 dark:text-sky-200 flex items-center gap-1.5">
                        <FlaskConical className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                        Isolated Dev/Test Prompt Sandbox ({p.defaultModel})
                      </span>
                      <span className="text-[11px] text-sky-700 dark:text-sky-300">
                        Runs in testing mode only — never serves student production traffic
                      </span>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={sandboxPrompts[p.id] || ""}
                        onChange={(e) => setSandboxPrompts((prev) => ({ ...prev, [p.id]: e.target.value }))}
                        placeholder={`Test ${p.displayName} with a short prompt (e.g., "Explain mitosis in 1 sentence")`}
                        maxLength={1000}
                        className="flex-1 px-3 py-1.5 rounded-lg text-xs border border-sky-200 dark:border-sky-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => runSandboxPrompt(p.id, p.defaultModel)}
                        disabled={sandboxRunningId === p.id}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-sky-600 text-white hover:bg-sky-700 disabled:opacity-50 cursor-pointer shrink-0"
                      >
                        <Play className="w-3.5 h-3.5" />
                        {sandboxRunningId === p.id ? "Running..." : "Run Dev/Test Prompt"}
                      </button>
                    </div>
                    {sandboxResult && (
                      <div
                        className={`rounded-md border px-3 py-2 text-xs space-y-1 ${
                          sandboxResult.ok
                            ? "bg-white dark:bg-slate-900 border-emerald-200 dark:border-emerald-800 text-slate-800 dark:text-slate-200"
                            : "bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200"
                        }`}
                      >
                        <div className="font-semibold flex flex-wrap items-center gap-2">
                          <span>{sandboxResult.ok ? "Succeeded" : "Did not run"}</span>
                          <span className="text-[11px] font-normal text-slate-500">
                            {sandboxResult.model} • {sandboxResult.latencyMs}ms • ₦0 spend
                            {typeof sandboxResult.inputTokens === "number"
                              ? ` • ${sandboxResult.inputTokens}/${sandboxResult.outputTokens ?? 0} tok`
                              : ""}
                          </span>
                        </div>
                        <p className="text-[11px] whitespace-pre-wrap">
                          {sandboxResult.ok ? sandboxResult.text : sandboxResult.message}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {/* Last test status note */}
                {p.lastTest?.message && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Last check ({new Date(p.lastTest.checkedAt).toLocaleString()}
                    {p.lastTest.latencyMs ? `, ${p.lastTest.latencyMs}ms` : ""}): {p.lastTest.message}
                  </p>
                )}
              </div>
            );
        };

        return (
          <div className="space-y-6">
            {/* Section 1: Primary Provider Candidates */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Primary Provider Candidates ({primaryProviders.length})
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Eligible for live student production traffic and automated free-only fallback once configured and verified.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4">{primaryProviders.map(renderProviderCard)}</div>
            </section>

            {/* Section 2: Free Development / Testing Providers */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <FlaskConical className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                    Free Development / Testing Providers ({devTestingProviders.length})
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Cohere and NVIDIA NIM provide free developer access for prototyping and testing. They are <strong>not</strong> paid-only, and are strictly blocked from live student production traffic where provider terms prohibit it.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4">{devTestingProviders.map(renderProviderCard)}</div>
            </section>

            {/* Section 3: Deferred Providers (Collapsible) */}
            <section className="space-y-3">
              <button
                type="button"
                onClick={() => setShowDeferred((v) => !v)}
                className="w-full flex items-center justify-between gap-2 px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors cursor-pointer text-left"
              >
                <div>
                  <div className="text-sm font-bold text-slate-800 dark:text-slate-200 flex items-center gap-2">
                    {showDeferred ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                    Deferred Providers ({deferredProviders.length})
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 pl-6">
                    SambaNova Cloud, Z.AI, and Ollama require no API keys and never block deployment. Adapters stay ready for future activation.
                  </p>
                </div>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                  {showDeferred ? "Hide" : "Show"}
                </span>
              </button>
              {showDeferred && (
                <div className="grid grid-cols-1 gap-4">{deferredProviders.map(renderProviderCard)}</div>
              )}
            </section>
          </div>
        );
      })()}

      {/* TAB 2: TASK ROUTING & FALLBACK */}
      {subTab === "routing" && settings && (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  Default Route &amp; Per-Task Free Model Assignment
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Only primary, verified-free models appear here. Free dev/testing providers (Cohere, NVIDIA NIM) and deferred providers (SambaNova, Z.AI, Ollama) are strictly kept out of live student traffic.
                </p>
              </div>
              <button
                type="button"
                onClick={saveRouting}
                disabled={savingRouting}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-teal-600 text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                {savingRouting ? "Saving..." : "Save Routing"}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Default Free Model
                </label>
                <select
                  value={encodeRoute(settings.defaultRoute)}
                  onChange={(e) => {
                    const r = decodeRoute(e.target.value);
                    if (r) setSettings({ ...settings, defaultRoute: r });
                  }}
                  className="w-full px-3 py-2 rounded-lg text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                >
                  {productionRouteOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Daily Requests / Student
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={settings.globalLimits.dailyRequestsPerUser}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        globalLimits: {
                          ...settings.globalLimits,
                          dailyRequestsPerUser: Math.max(1, Number(e.target.value) || 60),
                        },
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Quota Alert (%)
                  </label>
                  <input
                    type="number"
                    min="10"
                    max="100"
                    value={settings.globalLimits.alertThresholdPct}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        globalLimits: {
                          ...settings.globalLimits,
                          alertThresholdPct: Math.min(100, Math.max(10, Number(e.target.value) || 80)),
                        },
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>
              </div>
            </div>

            <div className="overflow-x-auto pt-2">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-400">
                  <tr>
                    <th className="py-2 px-3 font-semibold">MedIQ Task</th>
                    <th className="py-2 px-3 font-semibold">Tier</th>
                    <th className="py-2 px-3 font-semibold">Cacheable</th>
                    <th className="py-2 px-3 font-semibold">Assigned Verified Free Model</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {tasks.map((t) => (
                    <tr key={t.key}>
                      <td className="py-2 px-3">
                        <div className="font-semibold text-slate-900 dark:text-white">{t.label}</div>
                        <div className="text-[11px] text-slate-500">{t.description}</div>
                      </td>
                      <td className="py-2 px-3 capitalize text-slate-600 dark:text-slate-400">{t.tier}</td>
                      <td className="py-2 px-3">{t.cacheable ? "Yes" : "No (private)"}</td>
                      <td className="py-2 px-3">
                        <select
                          value={encodeRoute(settings.taskRoutes[t.key] || settings.defaultRoute)}
                          onChange={(e) => {
                            const r = decodeRoute(e.target.value);
                            if (r) {
                              setSettings({
                                ...settings,
                                taskRoutes: { ...settings.taskRoutes, [t.key]: r },
                              });
                            }
                          }}
                          className="w-full min-w-[220px] px-2.5 py-1.5 rounded-lg text-xs border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                        >
                          {productionRouteOptions.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Fallback sequence */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">
              Free-Only Automatic Fallback Sequence
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              When the primary model hits a free quota limit or is unavailable, MedIQ moves strictly down this list of verified free models. No paid fallback is ever permitted.
            </p>
            <div className="space-y-2">
              {settings.fallbackOrder.map((r, idx) => (
                <div
                  key={`${r.providerId}-${r.model}-${idx}`}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60"
                >
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    {idx + 1}. {r.providerId} / {r.model}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => moveFallback(idx, -1)}
                      disabled={idx === 0}
                      className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveFallback(idx, 1)}
                      disabled={idx === settings.fallbackOrder.length - 1}
                      className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: USAGE, QUOTAS & ₦0 LEDGER */}
      {subTab === "usage" && usage && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-4">
              <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">Financial Spend</div>
              <div className="text-2xl font-extrabold text-emerald-800 dark:text-emerald-200 mt-1">₦0</div>
              <div className="text-[11px] text-emerald-700/80 dark:text-emerald-400">FREE-ONLY MODE</div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-[11px] font-semibold text-slate-500">Requests Today</div>
              <div className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1">
                {usage.today.totalRequests}
              </div>
              <div className="text-[11px] text-slate-500">
                {usage.today.successfulRequests} OK / {usage.today.failedRequests} failed
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-[11px] font-semibold text-slate-500">Month Requests</div>
              <div className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1">
                {usage.month.requests}
              </div>
              <div className="text-[11px] text-slate-500">{usage.month.month}</div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-[11px] font-semibold text-slate-500">Cache Hits Today</div>
              <div className="text-2xl font-extrabold text-teal-600 dark:text-teal-400 mt-1">
                {usage.today.cacheHits}
              </div>
              <div className="text-[11px] text-slate-500">{usage.cache.entries} cached items</div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-[11px] font-semibold text-slate-500">Avg Latency</div>
              <div className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1">
                {usage.today.avgLatencyMs ? `${usage.today.avgLatencyMs}ms` : "—"}
              </div>
              <div className="text-[11px] text-slate-500">
                429s: {usage.today.rateLimit429Count} • Fallbacks: {usage.today.fallbackCount}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                Provider Free Quotas &amp; Availability
              </h4>
              {!confirmClearCache ? (
                <button
                  type="button"
                  onClick={() => setConfirmClearCache(true)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-rose-200 dark:border-rose-800 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                >
                  Clear AI Cache
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={clearCache}
                    disabled={clearingCache}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 text-white cursor-pointer"
                  >
                    {clearingCache ? "Clearing..." : "Confirm Clear"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearCache(false)}
                    className="px-2 py-1.5 text-xs text-slate-500 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-400">
                  <tr>
                    <th className="py-2 px-3">Provider</th>
                    <th className="py-2 px-3">Tier</th>
                    <th className="py-2 px-3">Eligibility</th>
                    <th className="py-2 px-3">Status</th>
                    <th className="py-2 px-3">Today / Limit (Rem.)</th>
                    <th className="py-2 px-3">Failures / 429s</th>
                    <th className="py-2 px-3">Latency</th>
                    <th className="py-2 px-3">Spend</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(usage.byProvider || []).map((row: any) => {
                    const sm = STATUS_META[row.status as ProviderStatus] || STATUS_META.not_configured;
                    const tierLabel =
                      row.providerTier === "primary"
                        ? "Primary"
                        : row.providerTier === "dev_testing"
                        ? "Free Dev/Test"
                        : "Deferred";
                    const eligLabel =
                      row.providerTier === "primary"
                        ? "Prod + Dev"
                        : row.providerTier === "dev_testing"
                        ? "Dev/Test only"
                        : "Deferred";
                    return (
                      <tr key={row.providerId}>
                        <td className="py-2 px-3 font-semibold text-slate-900 dark:text-white">{row.displayName}</td>
                        <td className="py-2 px-3 text-slate-600 dark:text-slate-400">{tierLabel}</td>
                        <td className="py-2 px-3">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[11px] font-semibold ${
                              row.providerTier === "primary"
                                ? "bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300"
                                : row.providerTier === "dev_testing"
                                ? "bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300"
                                : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
                            }`}
                          >
                            {eligLabel}
                          </span>
                        </td>
                        <td className="py-2 px-3">
                          <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${sm.cls}`}>
                            {sm.label}
                          </span>
                        </td>
                        <td className="py-2 px-3">
                          {row.requestsToday} / {row.dailyLimit ?? "local"}
                          {typeof row.dailyRemaining === "number" ? ` (${row.dailyRemaining} left)` : ""}
                          {row.providerId === "cloudflare" ? ` • ${row.neuronsUsedToday} neurons` : ""}
                        </td>
                        <td className="py-2 px-3">
                          {row.failuresToday ?? 0} / {row.rateLimited429Today ?? 0}
                        </td>
                        <td className="py-2 px-3">{row.avgLatencyMs ? `${row.avgLatencyMs}ms` : "—"}</td>
                        <td className="py-2 px-3 font-bold text-emerald-700 dark:text-emerald-400">₦0</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
