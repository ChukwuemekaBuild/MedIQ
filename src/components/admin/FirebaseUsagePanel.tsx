import React, { useMemo, useState } from "react";
import firebaseConfig from "../../../firebase-applet-config.json";
import {
  FREE_TIER_LIMITS,
  getActiveRealtimeListenerCount,
  getRecentDailyUsage,
  getTodayUsageSnapshot,
  resetLocalUsageCounters,
} from "../../utils/firebaseUsageTracker";
import { clearAllFirebaseCache, getCacheStats } from "../../utils/firebaseCache";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  ExternalLink,
  HardDrive,
  Info,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Zap,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

interface StorageStats {
  totalFiles: number;
  totalMB: number | string;
  materials: { fileCount: number; totalBytes: number };
  studentUploads: { fileCount: number; totalBytes: number };
  aiCacheEntries: number;
  activeInFlightAI: number;
}

interface FirebaseUsagePanelProps {
  storageStats: StorageStats | null;
  onRefreshStorage?: () => void;
}

export const FirebaseUsagePanel: React.FC<FirebaseUsagePanelProps> = ({
  storageStats,
  onRefreshStorage,
}) => {
  const [tick, setTick] = useState(0);
  const [notice, setNotice] = useState("");

  const today = useMemo(() => getTodayUsageSnapshot(), [tick]);
  const trend = useMemo(() => getRecentDailyUsage(7), [tick]);
  const cacheStats = useMemo(() => getCacheStats(), [tick]);
  const activeListeners = useMemo(() => getActiveRealtimeListenerCount(), [tick]);

  const readPct = Math.min(100, Math.round((today.reads / FREE_TIER_LIMITS.dailyReads) * 100));
  const writePct = Math.min(100, Math.round((today.writes / FREE_TIER_LIMITS.dailyWrites) * 100));
  const deletePct = Math.min(100, Math.round((today.deletes / FREE_TIER_LIMITS.dailyDeletes) * 100));

  const collectionRows = useMemo(() => {
    return Object.entries(today.perCollection)
      .map(([name, bucket]) => ({
        name,
        ...bucket,
        totalOps: bucket.reads + bucket.writes + bucket.deletes,
      }))
      .sort((a, b) => b.totalOps - a.totalOps || b.readsSaved - a.readsSaved);
  }, [today]);

  const chartData = trend.map((d) => ({
    day: d.dateKey.slice(5), // MM-DD
    Reads: d.reads,
    "Saved by Cache": d.readsSaved,
    Writes: d.writes,
  }));

  const projectId = firebaseConfig.projectId || "compelling-air-8tvkm";
  const databaseId = firebaseConfig.firestoreDatabaseId || "(default)";
  const consoleUsageUrl = `https://console.firebase.google.com/project/${projectId}/firestore/databases/${databaseId}/usage`;
  const consoleAuthUrl = `https://console.firebase.google.com/project/${projectId}/authentication/usage`;

  const flash = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(""), 3000);
  };

  const quotaTone = (pct: number) =>
    pct >= 85
      ? "bg-rose-500"
      : pct >= 60
      ? "bg-amber-500"
      : "bg-emerald-500";

  const warningText =
    readPct >= 85 || writePct >= 85
      ? "High estimated usage detected in this browser relative to free-tier daily caps. Verify authoritative totals in Firebase Console."
      : readPct >= 60 || writePct >= 60
      ? "Moderate estimated usage in this browser today. Caching and lazy loading are actively reducing repeat reads."
      : null;

  return (
    <div className="space-y-6 text-xs">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Database className="w-5 h-5 text-teal-600" /> Firebase Usage &amp; Cost Monitor
          </h2>
          <p className="text-slate-500 mt-0.5">
            Track estimated application-side Firestore, cache efficiency, Auth, and file storage metrics.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => {
              setTick((v) => v + 1);
              onRefreshStorage?.();
            }}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
          <button
            onClick={() => {
              clearAllFirebaseCache();
              setTick((v) => v + 1);
              flash("Client-side cache cleared.");
            }}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 font-semibold flex items-center gap-1.5"
          >
            <Zap className="w-3.5 h-3.5 text-amber-500" />
            <span>Clear Cache</span>
          </button>
          <button
            onClick={() => {
              resetLocalUsageCounters();
              setTick((v) => v + 1);
              flash("Local usage estimate counters reset.");
            }}
            className="px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-semibold flex items-center gap-1.5"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Reset Local Counters</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          <span>{notice}</span>
        </div>
      )}

      {/* Transparency Banner: Estimates vs Authoritative Billing */}
      <div className="rounded-2xl border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 text-sky-900 dark:text-sky-200">
          <Info className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold">Source Notice: Application-Side Estimates (Zero Extra Firestore Cost)</p>
            <p className="text-[11px] leading-relaxed opacity-90">
              Counts below are recorded locally in this browser (`localStorage`) so monitoring itself never triggers extra Firestore reads or writes.
              They do <strong>not</strong> represent Google Cloud&apos;s authoritative project-wide billing totals across all students.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <a
            href={consoleUsageUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold flex items-center gap-1.5 whitespace-nowrap"
          >
            <span>Firestore Console Usage</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
          <a
            href={consoleAuthUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-1.5 rounded-lg border border-sky-300 dark:border-sky-700 text-sky-800 dark:text-sky-200 hover:bg-sky-100 dark:hover:bg-sky-900/40 font-semibold flex items-center gap-1.5 whitespace-nowrap"
          >
            <span>Auth Usage</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {warningText && (
        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 flex items-start gap-2 font-semibold">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <span>{warningText}</span>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-1">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Est. Reads Today</p>
          <p className="text-xl font-extrabold text-slate-900 dark:text-white tabular-nums">{today.reads.toLocaleString()}</p>
          <p className="text-[10px] text-slate-500">{readPct}% of 50k cap</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-1">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Est. Writes Today</p>
          <p className="text-xl font-extrabold text-slate-900 dark:text-white tabular-nums">{today.writes.toLocaleString()}</p>
          <p className="text-[10px] text-slate-500">{writePct}% of 40k cap</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-1">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Est. Deletes Today</p>
          <p className="text-xl font-extrabold text-slate-900 dark:text-white tabular-nums">{today.deletes.toLocaleString()}</p>
          <p className="text-[10px] text-slate-500">{deletePct}% of 20k cap</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900 rounded-2xl p-4 space-y-1">
          <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">Reads Saved (Cache)</p>
          <p className="text-xl font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">{today.readsSaved.toLocaleString()}</p>
          <p className="text-[10px] text-slate-500">{today.cacheHits} hits · {cacheStats.entries} cached keys</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-1">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Live Listeners</p>
          <p className="text-xl font-extrabold text-teal-600 dark:text-teal-400 tabular-nums">{activeListeners}</p>
          <p className="text-[10px] text-slate-500">Auth checks today: {today.authChecks}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-1">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">File Storage</p>
          <p className="text-xl font-extrabold text-slate-900 dark:text-white tabular-nums">
            {storageStats ? `${storageStats.totalMB} MB` : "—"}
          </p>
          <p className="text-[10px] text-slate-500">
            {storageStats ? `${storageStats.totalFiles} disk files` : "Click Refresh"}
          </p>
        </div>
      </div>

      {/* Daily Free-Tier Quota Progress */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
            <Activity className="w-4 h-4 text-teal-600" /> Estimated Daily Quota Utilisation (Pacific Day: {today.dateKey})
          </h3>
          <span className="text-[10px] text-slate-400 uppercase font-semibold">This browser only</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            { label: "Firestore Reads", val: today.reads, cap: FREE_TIER_LIMITS.dailyReads, pct: readPct },
            { label: "Firestore Writes", val: today.writes, cap: FREE_TIER_LIMITS.dailyWrites, pct: writePct },
            { label: "Firestore Deletes", val: today.deletes, cap: FREE_TIER_LIMITS.dailyDeletes, pct: deletePct },
          ].map((item) => (
            <div key={item.label} className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-700 dark:text-slate-200">{item.label}</span>
                <span className="tabular-nums text-slate-500">
                  {item.val.toLocaleString()} / {item.cap.toLocaleString()} ({item.pct}%)
                </span>
              </div>
              <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                <div className={`h-full rounded-full transition-all ${quotaTone(item.pct)}`} style={{ width: `${Math.max(item.pct, item.val > 0 ? 2 : 0)}%` }} />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 7-Day Trend Chart */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">7-Day Estimated Usage vs Cache Savings</h3>
          <p className="text-[11px] text-slate-500">
            Compares estimated Firestore reads executed against reads avoided by TTL caching.
          </p>
        </div>
        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
              <XAxis dataKey="day" stroke="#94a3b8" fontSize={11} />
              <YAxis stroke="#94a3b8" fontSize={11} />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#0f172a",
                  borderColor: "#334155",
                  borderRadius: "8px",
                  color: "#fff",
                  fontSize: "12px",
                }}
              />
              <Legend wrapperStyle={{ fontSize: "11px" }} />
              <Bar dataKey="Reads" fill="#0d9488" radius={[4, 4, 0, 0]} />
              <Bar dataKey="Saved by Cache" fill="#10b981" radius={[4, 4, 0, 0]} />
              <Bar dataKey="Writes" fill="#f59e0b" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Per-Collection Breakdown + Active Optimisations */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Per-Collection Breakdown (Today)</h3>
          {collectionRows.length === 0 ? (
            <p className="py-6 text-center text-slate-500">No Firestore operations recorded in this browser today.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 uppercase text-[10px] font-bold">
                  <tr>
                    <th className="p-2.5 rounded-l-lg">Collection</th>
                    <th className="p-2.5 text-right">Reads</th>
                    <th className="p-2.5 text-right">Writes</th>
                    <th className="p-2.5 text-right">Deletes</th>
                    <th className="p-2.5 text-right">Cache Hits</th>
                    <th className="p-2.5 rounded-r-lg text-right">Saved</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                  {collectionRows.map((row) => (
                    <tr key={row.name} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="p-2.5 font-mono font-semibold text-slate-800 dark:text-slate-200">{row.name}</td>
                      <td className="p-2.5 text-right">{row.reads.toLocaleString()}</td>
                      <td className="p-2.5 text-right">{row.writes.toLocaleString()}</td>
                      <td className="p-2.5 text-right">{row.deletes.toLocaleString()}</td>
                      <td className="p-2.5 text-right text-emerald-600 dark:text-emerald-400">{row.cacheHits}</td>
                      <td className="p-2.5 text-right font-semibold text-emerald-600 dark:text-emerald-400">{row.readsSaved.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600" /> Active Cost Safeguards
          </h3>
          <ul className="space-y-2 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
              <span><strong>Zero persistent listeners at rest:</strong> Community listeners and notification `onSnapshot` subscriptions removed.</span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
              <span><strong>Lazy question bank loading:</strong> Dashboard &amp; non-CBT tabs no longer download question banks on startup.</span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
              <span><strong>User-isolated TTL caching:</strong> In-memory + session cache with in-flight deduplication cleared on sign-out.</span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
              <span><strong>On-demand Admin sections:</strong> Admin Portal fetches each dataset only when its tab is opened.</span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
              <span><strong>No-op write skipping:</strong> Profile updates skip Firestore writes when field values have not changed.</span>
            </li>
          </ul>
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2 text-[11px] text-slate-500">
            <HardDrive className="w-3.5 h-3.5 shrink-0" />
            <span>
              Project: <strong className="font-mono">{projectId}</strong> · DB: <strong className="font-mono">{databaseId}</strong>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
