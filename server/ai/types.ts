/**
 * Immutable global business requirement: MedIQ operates strictly in FREE-ONLY MODE.
 * This constant cannot be disabled via API, config file, or administrator settings.
 */
export const FREE_ONLY_MODE = true as const;
export const MONTHLY_EXPENDITURE_NAIRA = 0 as const;

export type BuiltInProviderId =
  | "gemini"
  | "groq"
  | "openrouter"
  | "cloudflare"
  | "sambanova"
  | "cohere"
  | "nvidia"
  | "zai"
  | "ollama";

export const ALLOWED_BUILTIN_PROVIDER_IDS: readonly BuiltInProviderId[] = [
  "gemini",
  "groq",
  "openrouter",
  "cloudflare",
  "sambanova",
  "cohere",
  "nvidia",
  "zai",
  "ollama",
] as const;

export const APPROVED_PROVIDER_IDS: readonly BuiltInProviderId[] = [
  "gemini",
  "groq",
  "openrouter",
  "cloudflare",
  "cohere",
  "nvidia",
] as const;

export const DEFERRED_PROVIDER_IDS: readonly BuiltInProviderId[] = [
  "sambanova",
  "zai",
  "ollama",
] as const;

export type AiRoutingStrategy = "priority" | "availability" | "round_robin";

/** Explicitly banned paid-first providers */
export const BLOCKED_PROVIDER_PATTERN = /\b(openai|anthropic|claude|gpt-4|gpt-3\.5|o1-preview|o3-mini)\b/i;

export type ProviderAdapterKind =
  | "gemini"
  | "openai_compatible"
  | "cloudflare_workers_ai"
  | "cohere_v2"
  | "ollama";

export type AiCapability =
  | "text"
  | "json"
  | "vision"
  | "document"
  | "search_grounding";

export type AiTaskKey =
  | "generate_questions"
  | "quiz_generator"
  | "flashcards"
  | "explain"
  | "summary"
  | "study_plan"
  | "weakness_analysis"
  | "predictive_exam"
  | "tutor"
  | "explore"
  | "ask_textbook"
  | "external_research"
  | "textbook_process"
  | "image_to_learning"
  | "student_upload_analyze";

export const ALL_AI_TASKS: {
  key: AiTaskKey;
  label: string;
  tier: "routine" | "reasoning" | "multimodal";
  requiredCapabilities: AiCapability[];
  cacheable: boolean;
  description: string;
}[] = [
  {
    key: "generate_questions",
    label: "Question Generation",
    tier: "routine",
    requiredCapabilities: ["text", "json"],
    cacheable: true,
    description: "Batch synthesis of course-isolated questions",
  },
  {
    key: "quiz_generator",
    label: "CBT & Quiz Generation",
    tier: "routine",
    requiredCapabilities: ["text", "json"],
    cacheable: true,
    description: "Quick CBT MCQ generation",
  },
  {
    key: "flashcards",
    label: "Flashcard Generation",
    tier: "routine",
    requiredCapabilities: ["text", "json"],
    cacheable: true,
    description: "High-yield spaced-repetition decks",
  },
  {
    key: "explain",
    label: "Answer Explanations",
    tier: "routine",
    requiredCapabilities: ["text"],
    cacheable: true,
    description: "Structured concept & clinical explanations",
  },
  {
    key: "summary",
    label: "Summarization",
    tier: "routine",
    requiredCapabilities: ["text"],
    cacheable: true,
    description: "High-yield revision study sheets",
  },
  {
    key: "study_plan",
    label: "Study Planning",
    tier: "routine",
    requiredCapabilities: ["text", "json"],
    cacheable: false,
    description: "Personalized student revision timetables",
  },
  {
    key: "weakness_analysis",
    label: "Weakness Analysis",
    tier: "reasoning",
    requiredCapabilities: ["text", "json"],
    cacheable: false,
    description: "Private attempt history diagnosis",
  },
  {
    key: "predictive_exam",
    label: "Predictive Examinations",
    tier: "reasoning",
    requiredCapabilities: ["text", "json"],
    cacheable: true,
    description: "High-yield study focus recommendations",
  },
  {
    key: "tutor",
    label: "AI Tutor",
    tier: "reasoning",
    requiredCapabilities: ["text"],
    cacheable: false,
    description: "Interactive conversational academic tutor",
  },
  {
    key: "explore",
    label: "MedIQ Explore",
    tier: "reasoning",
    requiredCapabilities: ["text"],
    cacheable: true,
    description: "Academic search synthesis & grounding",
  },
  {
    key: "ask_textbook",
    label: "Textbook Analysis (Q&A)",
    tier: "reasoning",
    requiredCapabilities: ["text"],
    cacheable: true,
    description: "Grounded Q&A against textbook chapters",
  },
  {
    key: "external_research",
    label: "External Research",
    tier: "reasoning",
    requiredCapabilities: ["text"],
    cacheable: true,
    description: "Cross-check textbook topics with live sources",
  },
  {
    key: "textbook_process",
    label: "Textbook Analysis (Processing)",
    tier: "multimodal",
    requiredCapabilities: ["text", "json"],
    cacheable: true,
    description: "Chapter structuring + draft questions",
  },
  {
    key: "image_to_learning",
    label: "Image-to-Learning",
    tier: "multimodal",
    requiredCapabilities: ["text", "vision"],
    cacheable: false,
    description: "Educational diagram & slide analysis",
  },
  {
    key: "student_upload_analyze",
    label: "Student-Upload Analysis",
    tier: "multimodal",
    requiredCapabilities: ["text"],
    cacheable: false,
    description: "Private student PDF/DOCX/image analysis",
  },
];

export type ModelFreeStatus =
  | "verified_free"
  | "free_unverified"
  | "paid"
  | "promotional_only"
  | "testing_only";

export interface ModelPricing {
  /** USD per 1M input tokens — MUST be 0 for cloud models in FREE-ONLY MODE */
  inputPer1M: number | null;
  /** USD per 1M output tokens — MUST be 0 for cloud models in FREE-ONLY MODE */
  outputPer1M: number | null;
  freeTierEligible: boolean;
  verifiedAt?: string;
  note?: string;
}

export interface ProviderModelEntry {
  id: string;
  label: string;
  tier: "routine" | "reasoning" | "multimodal";
  capabilities: AiCapability[];
  freeStatus: ModelFreeStatus;
  pricing: ModelPricing;
  contextWindow?: number;
}

export interface EncryptedSecret {
  iv: string;
  tag: string;
  ciphertext: string;
  mask: string;
  updatedAt: string;
}

/** Exact provider status vocabulary required for Free-Only AI Management */
export type ProviderConnectionStatus =
  | "not_configured"
  | "configured"
  | "connection_tested"
  | "free_verified"
  | "temporarily_unavailable"
  | "quota_exhausted"
  | "restricted_to_testing"
  | "disabled"
  | "free_unverified";

export interface FreeQuotaSpec {
  requestsPerMinute: number | null;
  requestsPerDay: number | null;
  requestsPerMonth: number | null;
  tokensPerDay: number | null;
  neuronsPerDay?: number | null;
  resetSchedule: string;
  note: string;
}

export interface FreeEligibilityInfo {
  /** Whether verified free for real student production traffic (false blocks live routing) */
  productionAllowed: boolean;
  /** True for evaluation/non-commercial/dev-only tiers (Cohere Trial, NVIDIA NIM, SambaNova Preview) */
  restrictedToTesting: boolean;
  /** True once free terms/pricing have been explicitly verified */
  verifiedFreeTerms: boolean;
  termsUrl: string;
  privacyNote: string;
  lastVerifiedAt: string;
  policySummary: string;
  /** Optional non-blocking notice describing provider-specific trial/dev terms or rate limits */
  termsNotice?: string;
  /** True when a pricing/terms change tripped the safety lock */
  suspendedForPricingRisk?: boolean;
  suspensionReason?: string;
}

export type ProviderGroupTier = "primary" | "dev_testing" | "deferred";
export type AiExecutionEnvironment = "production" | "development" | "testing";

export interface StoredProviderConfig {
  id: string;
  displayName: string;
  builtIn: boolean;
  providerTier: ProviderGroupTier;
  deferred?: boolean;
  adapter: ProviderAdapterKind;
  enabled: boolean;
  /** Allow this provider to be used for private/personalized student tasks */
  allowPrivateTasks: boolean;
  /** True for Ollama local/self-hosted server where no external API key is needed */
  requiresApiKey: boolean;
  /** True for Cloudflare Workers AI which needs an Account ID alongside the API token */
  requiresAccountId?: boolean;
  accountId?: string;
  envAccountIdName?: string;
  baseUrl?: string;
  envKeyName?: string;
  /** Optional alternate env var names (e.g. NVIDIA_API_KEY for NVIDIA_NIM_API_KEY) */
  envKeyAliases?: string[];
  encryptedApiKey?: EncryptedSecret | null;
  models: ProviderModelEntry[];
  defaultModel: string;
  capabilities: AiCapability[];
  requestSettings: {
    timeoutMs: number;
    maxTokens?: number;
    temperature?: number;
    requestsPerMinute?: number;
  };
  /** Enforced daily/monthly free request caps (never dollar billing) */
  freeLimits: {
    dailyRequests: number | null;
    monthlyRequests: number | null;
    dailyNeurons?: number | null;
  };
  freeQuota: FreeQuotaSpec;
  freeEligibility: FreeEligibilityInfo;
  lastTest?: {
    status: ProviderConnectionStatus;
    checkedAt: string;
    latencyMs?: number;
    message?: string;
    testedModel?: string;
    availableModelsCount?: number;
  };
  lastError?: string;
  lastErrorAt?: string;
  lastPricingCheckAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SafeProviderView {
  id: string;
  displayName: string;
  builtIn: boolean;
  providerTier: ProviderGroupTier;
  deferred: boolean;
  paidOnly: false;
  allowedEnvironments: AiExecutionEnvironment[];
  adapter: ProviderAdapterKind;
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
  models: ProviderModelEntry[];
  defaultModel: string;
  capabilities: AiCapability[];
  requestSettings: StoredProviderConfig["requestSettings"];
  freeLimits: StoredProviderConfig["freeLimits"];
  freeQuota: FreeQuotaSpec;
  freeEligibility: FreeEligibilityInfo;
  connectionStatus: ProviderConnectionStatus;
  coolingDown: boolean;
  quotaExhaustedToday: boolean;
  quotaResetAt: string;
  lastTest?: StoredProviderConfig["lastTest"];
  lastError?: string;
  lastErrorAt?: string;
  lastPricingCheckAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TaskRoute {
  providerId: string;
  model: string;
}

export interface AiSafetyAlert {
  id: string;
  level: "warning" | "critical";
  providerId?: string;
  model?: string;
  message: string;
  createdAt: string;
}

export interface AiEngineSettings {
  /** Always true — enforced immutably server-side */
  freeOnlyMode: true;
  /** How eligible configured providers are ordered: admin priority, availability/quota, or round-robin */
  routingStrategy: AiRoutingStrategy;
  defaultRoute: TaskRoute;
  fallbackOrder: TaskRoute[];
  taskRoutes: Partial<Record<AiTaskKey, TaskRoute>>;
  globalLimits: {
    dailyRequestsPerUser: number;
    alertThresholdPct: number;
  };
  enableExternalSearch: boolean;
  updatedAt: string;
  updatedBy?: string;
}

export interface AiInputPart {
  type: "text" | "image" | "document";
  text?: string;
  mimeType?: string;
  base64Data?: string;
}

export interface AiCitation {
  title: string;
  url: string;
  accessedAt: string;
}

export interface AiUnifiedRequest {
  model: string;
  systemInstruction?: string;
  input: string | AiInputPart[];
  jsonSchema?: {
    name?: string;
    schema: Record<string, any>;
  };
  enableSearch?: boolean;
  thinkingLevel?: "low" | "medium" | "high" | "xhigh";
  temperature?: number;
  maxTokens?: number;
  timeoutMs: number;
}

export interface AiUnifiedResponse {
  text: string;
  citations: AiCitation[];
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  latencyMs: number;
  rawSteps?: any[];
}

export interface ProviderConnectivityResult {
  ok: boolean;
  status: ProviderConnectionStatus;
  latencyMs: number;
  message: string;
  testedModel: string;
  availableModels?: string[];
  checkedAt: string;
}

export interface ProviderRefreshResult {
  ok: boolean;
  providerId: string;
  checkedAt: string;
  message: string;
  verifiedFreeModels: string[];
  blockedPaidModels: string[];
  unverifiedModels: string[];
  pricingAlert?: string;
}
