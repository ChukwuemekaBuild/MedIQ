import React, { useEffect, useRef, useState } from "react";
import {
  Send,
  Plus,
  Copy,
  Check,
  Bookmark,
  Trash2,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Loader2,
  MessageSquare,
  AlertCircle,
} from "lucide-react";
import { TutorConversation, TutorMessage } from "../types";
import { useFirebase } from "../contexts/FirebaseContext";
import {
  fetchTutorConversations,
  saveTutorConversation,
  deleteTutorConversation,
  saveNote,
  logAiUsage,
  makeDocId,
} from "../services/firestoreService";
import { MarkdownView } from "./MarkdownView";

interface AiTutorProps {
  initialPrompt?: string;
}

const STARTER_PROMPTS = [
  "Explain cellular respiration step by step for an upcoming CBT exam",
  "Summarize the rules of subject-verb agreement with JAMB examples",
  "Compare Mitosis and Meiosis in a concise revision table",
  "Quiz me with 3 short questions on chemical equilibrium",
];

export const AiTutor: React.FC<AiTutorProps> = ({ initialPrompt = "" }) => {
  const { firebaseUser } = useFirebase();
  const [conversations, setConversations] = useState<TutorConversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<TutorMessage[]>([]);
  const [input, setInput] = useState(initialPrompt);
  const [discipline, setDiscipline] = useState("General Academics");
  const [subject, setSubject] = useState("Biology");
  const [academicLevel, setAcademicLevel] = useState("Introductory (JAMB / 100 Level)");
  const [explanationDepth, setExplanationDepth] = useState("Balanced with examples");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  // Voice Tutor state (Web Speech API - free browser-native, zero required paid API)
  const [listening, setListening] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const recognitionRef = useRef<any>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!firebaseUser) return;
    fetchTutorConversations(firebaseUser.uid)
      .then((list) => {
        setConversations(list);
      })
      .catch(() => {});
  }, [firebaseUser]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  useEffect(() => {
    if (initialPrompt) setInput(initialPrompt);
  }, [initialPrompt]);

  const startNewChat = () => {
    setActiveId(null);
    setMessages([]);
    setError("");
  };

  const openConversation = (conv: TutorConversation) => {
    setActiveId(conv.id);
    setMessages(conv.messages || []);
    setDiscipline(conv.discipline);
    setSubject(conv.subject);
    setAcademicLevel(conv.academicLevel);
    setExplanationDepth(conv.explanationDepth);
    setError("");
  };

  const handleSend = async (promptText?: string) => {
    const text = (promptText ?? input).trim();
    if (!text || loading) return;
    setError("");
    setInput("");

    const userMsg: TutorMessage = {
      id: makeDocId("msg"),
      role: "user",
      content: text,
      timestamp: new Date().toISOString(),
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setLoading(true);

    try {
      const res = await fetch("/api/ai/tutor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          history: messages.map((m) => ({ role: m.role, content: m.content })),
          discipline,
          subject,
          academicLevel,
          explanationDepth,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Tutor request failed.");

      const assistantMsg: TutorMessage = {
        id: makeDocId("msg"),
        role: "assistant",
        content: data.reply,
        timestamp: new Date().toISOString(),
      };
      const updatedMsgs = [...nextHistory, assistantMsg];
      setMessages(updatedMsgs);

      if (firebaseUser) {
        const convId = activeId || makeDocId("conv");
        const conv: TutorConversation = {
          id: convId,
          userId: firebaseUser.uid,
          title: activeId
            ? conversations.find((c) => c.id === convId)?.title || text.slice(0, 60)
            : text.slice(0, 60),
          discipline,
          subject,
          academicLevel,
          explanationDepth,
          messages: updatedMsgs,
          saved: true,
          createdAt:
            conversations.find((c) => c.id === convId)?.createdAt || new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        setActiveId(convId);
        await saveTutorConversation(conv);
        setConversations((prev) => [conv, ...prev.filter((c) => c.id !== convId)]);
        logAiUsage(firebaseUser.uid, "tutor", data.model || "gemini-helium", "success");
      }
    } catch (err: any) {
      setError(err?.message || "Could not reach AI Tutor.");
      if (firebaseUser) logAiUsage(firebaseUser.uid, "tutor", "auto", "error");
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteConv = async (id: string) => {
    try {
      if (firebaseUser) await deleteTutorConversation(id, firebaseUser.uid);
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (activeId === id) startNewChat();
    } catch (err: any) {
      setError(err?.message || "Could not delete conversation.");
    }
  };

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleSaveToNote = async (text: string) => {
    if (!firebaseUser) {
      setNotice("Sign in to save explanations to your Notes library.");
      setTimeout(() => setNotice(""), 3000);
      return;
    }
    try {
      await saveNote(firebaseUser.uid, {
        title: `Tutor Note: ${subject}`,
        subject,
        noteType: "ai_explanation",
        content: text,
        sourceRef: `MedIQ AI Tutor (${academicLevel})`,
      });
      setNotice("Saved to Notes & Study Library.");
      setTimeout(() => setNotice(""), 2500);
    } catch (err: any) {
      setError(err?.message || "Could not save note.");
    }
  };

  // Voice input (Browser SpeechRecognition)
  const toggleListening = () => {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setError("Voice input is not supported in this browser. Please type your question.");
      return;
    }
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = "en-US";
    recognition.interimResults = false;
    recognition.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript || "";
      if (transcript) setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      setListening(false);
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    recognition.start();
    setListening(true);
  };

  // Read aloud (Browser SpeechSynthesis)
  const toggleSpeak = (msg: TutorMessage) => {
    if (!("speechSynthesis" in window)) {
      setError("Audio playback is not supported in this browser.");
      return;
    }
    if (speakingId === msg.id) {
      window.speechSynthesis.cancel();
      setSpeakingId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(msg.content.replace(/[#*`_]/g, ""));
    utterance.rate = 0.98;
    utterance.onend = () => setSpeakingId(null);
    utterance.onerror = () => setSpeakingId(null);
    setSpeakingId(msg.id);
    window.speechSynthesis.speak(utterance);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <p className="text-xs font-medium text-teal-600 dark:text-teal-400">
            Learn · Adaptive Conversational & Voice Tutor
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            MedIQ AI Tutor
          </h1>
        </div>
        <button
          onClick={startNewChat}
          className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold flex items-center gap-1.5 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" /> New Conversation
        </button>
      </div>

      {/* Personalization bar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <label className="space-y-1">
          <span className="text-slate-500 dark:text-slate-400 font-medium">Discipline</span>
          <select
            value={discipline}
            onChange={(e) => setDiscipline(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
          >
            <option>General Academics</option>
            <option>JAMB / UTME Preparation</option>
            <option>University Sciences & Engineering</option>
            <option>Arts, Law & Social Sciences</option>
            <option>Medical & Health Sciences</option>
            <option>Medical Laboratory Science</option>
            <option>Medicine & Surgery</option>
            <option>Nursing & Allied Health</option>
            <option>Pharmacy & Pharmacology</option>
          </select>
        </label>

        <label className="space-y-1">
          <span className="text-slate-500 dark:text-slate-400 font-medium">Subject</span>
          <input
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
          />
        </label>

        <label className="space-y-1">
          <span className="text-slate-500 dark:text-slate-400 font-medium">Academic Level</span>
          <select
            value={academicLevel}
            onChange={(e) => setAcademicLevel(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
          >
            <option>Introductory (JAMB / 100 Level)</option>
            <option>Undergraduate (200-300 Level)</option>
            <option>Final Year / Clinical (400-600 Level)</option>
            <option>Postgraduate / Licensing Prep</option>
          </select>
        </label>

        <label className="space-y-1">
          <span className="text-slate-500 dark:text-slate-400 font-medium">Explanation Depth</span>
          <select
            value={explanationDepth}
            onChange={(e) => setExplanationDepth(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
          >
            <option>Plain-language overview</option>
            <option>Balanced with examples</option>
            <option>Deep mechanistic & exam-focused</option>
            <option>Rapid revision bullets</option>
          </select>
        </label>
      </div>

      {notice && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Sidebar: Conversation history */}
        <aside className="lg:col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3 h-fit max-h-[600px] overflow-y-auto">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
            <MessageSquare className="w-3.5 h-3.5 text-teal-600" />
            Saved Conversations
          </h3>
          {conversations.length === 0 ? (
            <p className="text-xs text-slate-500">
              {firebaseUser
                ? "Start a conversation to save your study thread."
                : "Sign in to save conversation history."}
            </p>
          ) : (
            <ul className="space-y-1.5 text-xs">
              {conversations.map((conv) => (
                <li
                  key={conv.id}
                  className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg ${
                    activeId === conv.id
                      ? "bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 font-medium"
                      : "hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
                  }`}
                >
                  <button
                    onClick={() => openConversation(conv)}
                    className="text-left truncate flex-1"
                  >
                    {conv.title}
                  </button>
                  <button
                    onClick={() => handleDeleteConv(conv.id)}
                    aria-label="Delete conversation"
                    className="text-slate-400 hover:text-rose-500 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        {/* Main Chat Window */}
        <section className="lg:col-span-9 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col min-h-[540px] max-h-[680px]">
          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            {messages.length === 0 && (
              <div className="h-full flex flex-col items-center justify-center text-center py-10 space-y-4">
                <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                  What would you like to understand today?
                </h2>
                <p className="text-xs text-slate-500 max-w-md">
                  Type or use the microphone button for voice questions. Explanations adapt to your selected level and depth. Educational use only.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-w-xl w-full pt-2">
                  {STARTER_PROMPTS.map((p) => (
                    <button
                      key={p}
                      onClick={() => handleSend(p)}
                      className="text-left p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-teal-500 text-xs text-slate-700 dark:text-slate-300 transition-colors"
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.role === "user" ? "items-end" : "items-start"
                }`}
              >
                <div
                  className={`max-w-3xl rounded-xl px-4 py-3 text-sm ${
                    msg.role === "user"
                      ? "bg-teal-600 text-white"
                      : "bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/70 w-full"
                  }`}
                >
                  {msg.role === "user" ? (
                    <p className="whitespace-pre-wrap">{msg.content}</p>
                  ) : (
                    <MarkdownView content={msg.content} />
                  )}
                </div>
                {msg.role === "assistant" && (
                  <div className="flex items-center gap-3 mt-1.5 px-1 text-[11px] text-slate-500">
                    <button
                      onClick={() => handleCopy(msg.id, msg.content)}
                      className="hover:text-teal-600 flex items-center gap-1"
                    >
                      {copiedId === msg.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      {copiedId === msg.id ? "Copied" : "Copy"}
                    </button>
                    <button
                      onClick={() => handleSaveToNote(msg.content)}
                      className="hover:text-teal-600 flex items-center gap-1"
                    >
                      <Bookmark className="w-3 h-3" /> Save to Notes
                    </button>
                    <button
                      onClick={() => toggleSpeak(msg)}
                      className="hover:text-teal-600 flex items-center gap-1"
                    >
                      {speakingId === msg.id ? (
                        <>
                          <VolumeX className="w-3 h-3 text-rose-500" /> Stop Audio
                        </>
                      ) : (
                        <>
                          <Volume2 className="w-3 h-3" /> Read Aloud
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            ))}

            {loading && (
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin text-teal-600" />
                <span>Thinking through your question...</span>
              </div>
            )}

            {error && (
              <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            <div ref={endRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="border-t border-slate-200 dark:border-slate-800 p-3 flex items-center gap-2"
          >
            <button
              type="button"
              onClick={toggleListening}
              title={listening ? "Stop voice input" : "Speak question"}
              className={`p-2.5 rounded-lg border transition-colors shrink-0 ${
                listening
                  ? "bg-rose-600 border-rose-600 text-white"
                  : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              }`}
            >
              {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask your tutor a question, request a comparison, or say 'quiz me'..."
              className="flex-1 px-3.5 py-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="px-4 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
            >
              <Send className="w-4 h-4" /> Send
            </button>
          </form>
        </section>
      </div>
    </div>
  );
};
