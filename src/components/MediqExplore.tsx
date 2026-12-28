import React, { useEffect, useState } from "react";
import {
  Search,
  Globe,
  Database,
  Bookmark,
  BookmarkCheck,
  ExternalLink,
  History,
  ArrowRight,
  Loader2,
  AlertCircle,
  MessageSquare,
} from "lucide-react";
import { ExploreResult, LearningMaterial, Question, TextbookRecord } from "../types";
import { useFirebase } from "../contexts/FirebaseContext";
import {
  fetchSearchHistory,
  saveSearchResult,
  toggleSearchSaved,
  saveNote,
  logAiUsage,
} from "../services/firestoreService";
import { MarkdownView } from "./MarkdownView";

interface MediqExploreProps {
  questions: Question[];
  textbooks?: TextbookRecord[];
  materials?: LearningMaterial[];
  onAskTutor?: (initialPrompt: string) => void;
}

const SUGGESTIONS = [
  "Westgard multi-rule quality control violations",
  "Pathophysiology of megaloblastic vs iron deficiency anemia",
  "Complement system classical vs alternative pathways",
  "Clinical significance of AST/ALT ratio in liver disease",
  "Difference between competitive and non-competitive enzyme inhibition",
];

export const MediqExplore: React.FC<MediqExploreProps> = ({
  questions,
  textbooks = [],
  materials = [],
  onAskTutor,
}) => {
  const { firebaseUser } = useFirebase();
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ExploreResult | null>(null);
  const [history, setHistory] = useState<ExploreResult[]>([]);
  const [followUp, setFollowUp] = useState("");
  const [savedNotice, setSavedNotice] = useState("");

  useEffect(() => {
    if (!firebaseUser) return;
    fetchSearchHistory(firebaseUser.uid)
      .then(setHistory)
      .catch(() => {});
  }, [firebaseUser]);

  const findInternalMatches = (q: string) => {
    const terms = q
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length > 2);
    if (terms.length === 0) return [];

    const matchedQs = questions
      .filter((item) => {
        const hay = `${item.question} ${item.topic} ${item.subject} ${item.explanation}`.toLowerCase();
        return terms.some((t) => hay.includes(t));
      })
      .slice(0, 4)
      .map((item) => ({
        title: `${item.subject} — ${item.topic}`,
        snippet: `${item.question} (Answer: ${item.correct_answer}) ${item.explanation}`.slice(0, 400),
        sourceType: item.sourceClassification || "Internal Bank",
      }));

    const matchedTbs = textbooks
      .filter((tb) => {
        const hay = `${tb.title} ${tb.subject} ${tb.summary}`.toLowerCase();
        return terms.some((t) => hay.includes(t));
      })
      .slice(0, 3)
      .map((tb) => ({
        title: `Textbook: ${tb.title}`,
        snippet: tb.summary.slice(0, 400),
        sourceType: "TEXTBOOK-BASED",
      }));

    const matchedMats = materials
      .filter((m) => {
        const hay = `${m.title} ${m.courseCode} ${m.courseTitle || ""} ${m.topic || ""} ${m.description || ""}`.toLowerCase();
        return terms.some((t) => hay.includes(t));
      })
      .slice(0, 3)
      .map((m) => ({
        title: `Library Material (${m.courseCode}): ${m.title}`,
        snippet: (m.description || `${m.materialType} — ${m.topic || m.courseTitle || m.fileName}`).slice(0, 400),
        sourceType: "COURSE MATERIAL",
      }));

    return [...matchedTbs, ...matchedMats, ...matchedQs];
  };

  const runSearch = async (searchQuery: string, forceExternal = false) => {
    const trimmed = searchQuery.trim();
    if (!trimmed) return;
    setQuery(trimmed);
    setLoading(true);
    setError("");

    const internalMatches = findInternalMatches(trimmed);

    try {
      const res = await fetch("/api/ai/explore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: trimmed,
          internalMatches,
          forceExternal,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Unable to complete academic search.");
      }

      const exploreRes: ExploreResult = data.result;
      setResult(exploreRes);

      if (firebaseUser) {
        const id = await saveSearchResult(firebaseUser.uid, exploreRes);
        const savedObj = { ...exploreRes, id };
        setResult(savedObj);
        setHistory((prev) => [savedObj, ...prev.filter((h) => h.id !== id)].slice(0, 30));
        logAiUsage(firebaseUser.uid, "explore", data.model || "gemini-helium", "success");
      }
    } catch (err: any) {
      setError(err?.message || "Search failed. Please verify your connection and try again.");
      if (firebaseUser) logAiUsage(firebaseUser.uid, "explore", "auto", "error");
    } finally {
      setLoading(false);
    }
  };

  const handleToggleSave = async () => {
    if (!result) return;
    const nextSaved = !result.saved;
    setResult({ ...result, saved: nextSaved });
    if (firebaseUser && result.id) {
      await toggleSearchSaved(result.id, nextSaved, firebaseUser.uid);
      setHistory((prev) =>
        prev.map((h) => (h.id === result.id ? { ...h, saved: nextSaved } : h))
      );
      if (nextSaved) {
        await saveNote(firebaseUser.uid, {
          title: `Explore: ${result.query.slice(0, 80)}`,
          subject: "Academic Search",
          noteType: "search_result",
          content: `${result.directAnswer}\n\n${result.detailedExplanation}`,
          sourceRef:
            result.externalSources.map((s) => s.url).join(", ") || "Internal MedIQ Database",
        });
        setSavedNotice("Saved to your Notes & Study Library.");
        setTimeout(() => setSavedNotice(""), 3000);
      }
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="border-b border-slate-200 dark:border-slate-800 pb-5">
        <p className="text-xs font-medium text-teal-600 dark:text-teal-400">
          Learn · Internal Database & Live Web Grounding
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
          MedIQ Explore
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-2xl">
          Searches MedIQ’s approved question bank and uploaded textbooks first, then automatically retrieves live academic web sources with real citations when needed.
        </p>
      </div>

      {/* Search Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          runSearch(query);
        }}
        className="flex flex-col sm:flex-row gap-3"
      >
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search medical concepts, pathways, lab tests, or exam questions..."
            className="w-full pl-10 pr-4 py-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="px-6 py-3 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white text-sm font-semibold whitespace-nowrap shrink-0 flex items-center justify-center gap-2"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
          <span>{loading ? "Searching..." : "Search"}</span>
        </button>
      </form>

      {/* Suggestions */}
      {!result && !loading && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Suggested academic queries</p>
          <div className="flex flex-wrap gap-2">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                onClick={() => runSearch(s)}
                className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 hover:border-teal-500 hover:text-teal-600 dark:hover:text-teal-400 transition-colors"
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {savedNotice && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-medium">
          {savedNotice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Main Answer Pane */}
        <div className="lg:col-span-8 space-y-5">
          {loading && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
              <Loader2 className="w-7 h-7 animate-spin text-teal-600 mx-auto" />
              <p className="text-sm font-medium text-slate-900 dark:text-white">
                Checking internal MedIQ bank and live academic sources...
              </p>
              <p className="text-xs text-slate-500">
                Verifying citations and organizing explanation.
              </p>
            </div>
          )}

          {result && !loading && (
            <article className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    {result.sourceScope === "internal" ? (
                      <Database className="w-3.5 h-3.5 text-teal-600" />
                    ) : (
                      <Globe className="w-3.5 h-3.5 text-sky-600" />
                    )}
                    <span className="font-medium capitalize">
                      {result.sourceScope === "hybrid"
                        ? "Internal database + External web search"
                        : result.sourceScope === "internal"
                        ? "Internal MedIQ database"
                        : "External web search (grounded)"}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      Accessed {new Date(result.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                    {result.query}
                  </h2>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={handleToggleSave}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5"
                  >
                    {result.saved ? (
                      <BookmarkCheck className="w-3.5 h-3.5 text-teal-600" />
                    ) : (
                      <Bookmark className="w-3.5 h-3.5" />
                    )}
                    <span>{result.saved ? "Saved" : "Save"}</span>
                  </button>
                  {onAskTutor && (
                    <button
                      onClick={() => onAskTutor(`Help me understand: ${result.query}`)}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium flex items-center gap-1.5"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>Ask Tutor</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Direct Answer */}
              <div className="space-y-1.5">
                <h3 className="text-xs font-semibold text-teal-700 dark:text-teal-400">Direct Answer</h3>
                <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/70">
                  <MarkdownView content={result.directAnswer} />
                </div>
              </div>

              {/* Detailed Explanation */}
              <div className="space-y-1.5">
                <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">Detailed Explanation</h3>
                <MarkdownView content={result.detailedExplanation} />
              </div>

              {/* Subtopics */}
              {result.subtopics?.length > 0 && (
                <div className="space-y-2 border-t border-slate-100 dark:border-slate-800 pt-4">
                  <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">Relevant Subtopics</h3>
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-700 dark:text-slate-300">
                    {result.subtopics.map((st, idx) => (
                      <li key={idx}>
                        <button
                          onClick={() => runSearch(st)}
                          className="text-left hover:text-teal-600 dark:hover:text-teal-400 flex items-center gap-1.5"
                        >
                          <ArrowRight className="w-3 h-3 shrink-0 text-slate-400" />
                          <span>{st}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Definitions */}
              {result.definitions?.length > 0 && (
                <div className="space-y-2 border-t border-slate-100 dark:border-slate-800 pt-4">
                  <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">Important Definitions</h3>
                  <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {result.definitions.map((d, i) => (
                      <div key={i} className="py-2 grid grid-cols-1 sm:grid-cols-3 gap-1">
                        <dt className="font-semibold text-slate-900 dark:text-white">{d.term}</dt>
                        <dd className="sm:col-span-2 text-slate-600 dark:text-slate-300">{d.definition}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}

              {/* Sources Split: Internal vs External */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-slate-100 dark:border-slate-800 pt-4 text-xs">
                <div className="space-y-2">
                  <h3 className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Database className="w-3.5 h-3.5 text-teal-600" />
                    Internal MedIQ Sources ({result.internalMatches?.length || 0})
                  </h3>
                  {result.internalMatches?.length > 0 ? (
                    <ul className="space-y-2">
                      {result.internalMatches.map((m, idx) => (
                        <li key={idx} className="text-slate-600 dark:text-slate-300">
                          <div className="font-medium text-slate-800 dark:text-slate-100">{m.title}</div>
                          {m.snippet && <p className="text-[11px] text-slate-500 line-clamp-2">{m.snippet}</p>}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-slate-500">No direct match found in internal library.</p>
                  )}
                </div>

                <div className="space-y-2">
                  <h3 className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-sky-600" />
                    External Verified Sources ({result.externalSources?.length || 0})
                  </h3>
                  {result.externalSources?.length > 0 ? (
                    <ul className="space-y-2">
                      {result.externalSources.map((s, idx) => (
                        <li key={idx}>
                          <a
                            href={s.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-teal-600 dark:text-teal-400 hover:underline flex items-start gap-1.5 font-medium"
                          >
                            <ExternalLink className="w-3 h-3 shrink-0 mt-0.5" />
                            <span>{s.title}</span>
                          </a>
                          {s.accessedAt && (
                            <span className="text-[11px] text-slate-400 pl-4 block tabular-nums">
                              Accessed {s.accessedAt}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-slate-500">
                      No external web URLs returned for this query.
                    </p>
                  )}
                </div>
              </div>

              {result.reliabilityNote && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800 pt-3">
                  {result.reliabilityNote}
                </p>
              )}

              {/* Follow-up Input */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!followUp.trim()) return;
                  const nextQ = `${result.query} — ${followUp.trim()}`;
                  setFollowUp("");
                  runSearch(nextQ, true);
                }}
                className="flex gap-2 pt-2 border-t border-slate-100 dark:border-slate-800"
              >
                <input
                  type="text"
                  value={followUp}
                  onChange={(e) => setFollowUp(e.target.value)}
                  placeholder="Ask a follow-up question..."
                  className="flex-1 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  Follow Up
                </button>
              </form>
            </article>
          )}
        </div>

        {/* Side Rail: Related & History */}
        <aside className="lg:col-span-4 space-y-5">
          {result?.relatedQuestions?.length ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-white">Related Questions</h3>
              <ul className="space-y-2 text-xs">
                {result.relatedQuestions.map((rq, i) => (
                  <li key={i}>
                    <button
                      onClick={() => runSearch(rq)}
                      className="text-left text-slate-600 dark:text-slate-300 hover:text-teal-600 dark:hover:text-teal-400"
                    >
                      {rq}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
              <History className="w-3.5 h-3.5 text-slate-400" />
              Search History
            </h3>
            {history.length === 0 ? (
              <p className="text-xs text-slate-500">
                {firebaseUser
                  ? "Your academic searches will be saved here."
                  : "Sign in to save your search history across sessions."}
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {history.slice(0, 12).map((h, i) => (
                  <li key={h.id || i} className="py-2 flex items-start justify-between gap-2">
                    <button
                      onClick={() => setResult(h)}
                      className="text-left text-slate-700 dark:text-slate-300 hover:text-teal-600 dark:hover:text-teal-400 line-clamp-2"
                    >
                      {h.query}
                    </button>
                    {h.saved && <BookmarkCheck className="w-3.5 h-3.5 text-teal-600 shrink-0 mt-0.5" />}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
