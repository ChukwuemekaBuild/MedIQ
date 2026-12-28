import React, { useEffect, useState } from "react";
import {
  BookOpen,
  Send,
  Globe,
  ExternalLink,
  Loader2,
  Bookmark,
  AlertCircle,
  FileText,
} from "lucide-react";
import { TextbookRecord, TextbookChunk } from "../types";
import { useFirebase } from "../contexts/FirebaseContext";
import { fetchTextbookChunks, saveNote, logAiUsage } from "../services/firestoreService";
import { MarkdownView } from "./MarkdownView";

interface TextbookHubProps {
  textbooks: TextbookRecord[];
}

export const TextbookHub: React.FC<TextbookHubProps> = ({ textbooks }) => {
  const { firebaseUser } = useFirebase();
  const [selected, setSelected] = useState<TextbookRecord | null>(textbooks[0] || null);
  const [chunks, setChunks] = useState<TextbookChunk[]>([]);
  const [question, setQuestion] = useState("");
  const [allowExternal, setAllowExternal] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [answer, setAnswer] = useState<{
    text: string;
    classification: string;
    sources: { title: string; url: string; accessedAt?: string }[];
  } | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!selected && textbooks.length > 0) {
      setSelected(textbooks[0]);
    }
  }, [textbooks, selected]);

  useEffect(() => {
    if (!selected) return;
    setAnswer(null);
    if (selected.chapters && selected.chapters.length > 0) {
      setChunks(selected.chapters);
    } else if (firebaseUser) {
      fetchTextbookChunks(selected.id)
        .then(setChunks)
        .catch(() => setChunks([]));
    }
  }, [selected, firebaseUser]);

  const askTextbook = async (promptText?: string) => {
    const q = (promptText ?? question).trim();
    if (!selected || !q) return;
    setQuestion(q);
    setLoading(true);
    setError("");
    setAnswer(null);

    try {
      const res = await fetch("/api/ai/ask-textbook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          textbookTitle: selected.title,
          chapters: chunks,
          question: q,
          allowExternalSupplement: allowExternal,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Failed to query textbook.");

      setAnswer({
        text: data.answer,
        classification: data.sourceClassification,
        sources: data.externalSources || [],
      });
      if (firebaseUser) logAiUsage(firebaseUser.uid, "ask_textbook", data.model || "gemini-helium", "success");
    } catch (err: any) {
      setError(err?.message || "Could not answer from textbook.");
    } finally {
      setLoading(false);
    }
  };

  const handleExternalCompare = async () => {
    if (!selected) return;
    setLoading(true);
    setError("");
    setAnswer(null);
    try {
      const res = await fetch("/api/ai/external-research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topic: `${selected.title} (${selected.subject})`,
          textbookSummary: selected.summary,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "External research failed.");
      setAnswer({
        text: data.research,
        classification: "EXTERNALLY SUPPLEMENTED",
        sources: data.sources || [],
      });
    } catch (err: any) {
      setError(err?.message || "External research unavailable.");
    } finally {
      setLoading(false);
    }
  };

  const saveAnswer = async () => {
    if (!answer || !selected || !firebaseUser) return;
    await saveNote(firebaseUser.uid, {
      title: `${selected.title}: ${question.slice(0, 60)}`,
      subject: selected.subject,
      noteType: "ai_explanation",
      content: answer.text,
      sourceRef: `${selected.title} (${answer.classification})`,
    });
    setNotice("Saved to your Notes library.");
    setTimeout(() => setNotice(""), 2500);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="border-b border-slate-200 dark:border-slate-800 pb-5">
        <p className="text-xs font-medium text-teal-600 dark:text-teal-400">
          Learn · Ask Your Textbook & External Source Verification
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
          Textbook Library
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-2xl">
          Open any approved textbook to summarize chapters, extract examination points, clarify definitions, and compare content against credible external research.
        </p>
      </div>

      {notice && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs">
          {notice}
        </div>
      )}

      {textbooks.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-2">
          <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">No textbooks published yet</h2>
          <p className="text-xs text-slate-500">
            Administrators can upload PDF, DOCX, PPTX, or TXT textbooks inside the Admin Portal under Textbook Intelligence.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Textbook list */}
          <aside className="lg:col-span-4 space-y-3">
            {textbooks.map((tb) => {
              const active = selected?.id === tb.id;
              return (
                <button
                  key={tb.id}
                  onClick={() => setSelected(tb)}
                  className={`w-full text-left p-4 rounded-xl border transition-colors ${
                    active
                      ? "bg-teal-50/70 dark:bg-teal-950/40 border-teal-500"
                      : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
                  }`}
                >
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {tb.subject} · {tb.fileType.toUpperCase()} · {tb.chapterCount} chapters
                  </div>
                  <div className="font-semibold text-sm text-slate-900 dark:text-white mt-1">
                    {tb.title}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">{tb.author}</div>
                </button>
              );
            })}
          </aside>

          {/* Active textbook + Ask Q&A */}
          <section className="lg:col-span-8 space-y-5">
            {selected && (
              <>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div>
                      <p className="text-xs text-teal-600 dark:text-teal-400 font-medium">
                        {selected.subject} · {selected.author}
                      </p>
                      <h2 className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                        {selected.title}
                      </h2>
                    </div>
                    <button
                      onClick={handleExternalCompare}
                      disabled={loading}
                      className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5 shrink-0"
                    >
                      <Globe className="w-3.5 h-3.5 text-sky-600" />
                      Compare External Sources
                    </button>
                  </div>

                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {selected.summary}
                  </p>

                  {chunks.length > 0 && (
                    <div className="border-t border-slate-100 dark:border-slate-800 pt-3">
                      <h3 className="text-xs font-semibold text-slate-900 dark:text-white mb-2 flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-slate-400" />
                        Chapters & Sections ({chunks.length})
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {chunks.map((c, idx) => (
                          <button
                            key={c.id || idx}
                            onClick={() => askTextbook(`Summarize and list key exam points from "${c.chapterTitle}"`)}
                            className="text-left p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 hover:bg-teal-50 dark:hover:bg-teal-950/30 transition-colors text-xs"
                          >
                            <div className="font-medium text-slate-800 dark:text-slate-100 truncate">
                              {c.chapterTitle}
                            </div>
                            {c.pageRef && (
                              <div className="text-[11px] text-slate-500">{c.pageRef}</div>
                            )}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Ask Your Textbook prompt box */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Ask Your Textbook
                    </h3>
                    <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={allowExternal}
                        onChange={(e) => setAllowExternal(e.target.checked)}
                        className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                      />
                      Allow clearly labelled external supplementation
                    </label>
                  </div>

                  <div className="flex flex-wrap gap-2 text-xs">
                    {[
                      "What are the key examination points?",
                      "Give me 5 practice questions from this textbook",
                      "Compare the main mechanisms covered",
                    ].map((quick) => (
                      <button
                        key={quick}
                        onClick={() => askTextbook(quick)}
                        className="px-3 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:text-teal-600 dark:hover:text-teal-400"
                      >
                        {quick}
                      </button>
                    ))}
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      askTextbook();
                    }}
                    className="flex gap-2"
                  >
                    <input
                      type="text"
                      value={question}
                      onChange={(e) => setQuestion(e.target.value)}
                      placeholder="Ask about a chapter, concept, diagram, or definition..."
                      className="flex-1 px-3.5 py-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                    <button
                      type="submit"
                      disabled={loading || !question.trim()}
                      className="px-5 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
                    >
                      {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                      Ask
                    </button>
                  </form>

                  {error && (
                    <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{error}</span>
                    </div>
                  )}

                  {answer && (
                    <div className="space-y-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-teal-700 dark:text-teal-400">
                          Source classification: {answer.classification}
                        </span>
                        {firebaseUser && (
                          <button
                            onClick={saveAnswer}
                            className="text-slate-600 dark:text-slate-300 hover:text-teal-600 flex items-center gap-1"
                          >
                            <Bookmark className="w-3.5 h-3.5" /> Save to Notes
                          </button>
                        )}
                      </div>

                      <MarkdownView content={answer.text} />

                      {answer.sources.length > 0 && (
                        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5 text-xs">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            External Citations
                          </div>
                          {answer.sources.map((s, idx) => (
                            <a
                              key={idx}
                              href={s.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center gap-1.5 text-teal-600 dark:text-teal-400 hover:underline"
                            >
                              <ExternalLink className="w-3 h-3 shrink-0" />
                              <span>{s.title}</span>
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
