import { Question, QuestionDifficulty, QuestionType } from "../types";

export interface BatchGenerateQuestionsInput {
  subject: string;
  courseCode?: string;
  courseId?: string;
  topic: string;
  /** Desired number of usable questions; defaults to 12–15 batch size to maximize reuse. */
  count?: number;
  questionType?: QuestionType;
  difficulty?: QuestionDifficulty | string;
  academicLevel?: string;
  sourceMaterial?: string;
  textbookTitle?: string;
  existingQuestions?: string[];
  bypassCache?: boolean;
}

export interface BatchGenerateQuestionsResult {
  questions: Question[];
  model: string;
  cached: boolean;
  duplicatesFiltered: number;
  fallbackUsed: boolean;
  warning?: string;
}

export function normalizeQuestionStem(text: string): string {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Validates and filters questions returned by the backend before displaying or saving to Firestore.
 */
export function validateQuestionBatch(items: Question[], expectedType: QuestionType): Question[] {
  const seen = new Set<string>();
  const valid: Question[] = [];

  for (const q of items) {
    if (!q || typeof q.question !== "string") continue;
    const stem = q.question.trim();
    if (stem.length < 8) continue;
    const norm = normalizeQuestionStem(stem);
    if (!norm || seen.has(norm)) continue;

    const ans = String(q.correct_answer || "").trim();
    if (!ans) continue;

    if (expectedType === "mcq") {
      const opts = [q.option_a, q.option_b, q.option_c, q.option_d].map((o) => String(o || "").trim());
      const distinctOpts = new Set(opts.map((o) => o.toLowerCase()).filter(Boolean));
      if (opts.some((o) => !o) || distinctOpts.size < 4) continue;
      if (!["A", "B", "C", "D"].includes(ans.toUpperCase())) continue;
    }

    if (!String(q.explanation || "").trim()) continue;

    seen.add(norm);
    valid.push({
      ...q,
      question: stem,
      correct_answer: expectedType === "mcq" || expectedType === "true_false" ? ans.toUpperCase() : ans,
      explanation: String(q.explanation || "").trim(),
    });
  }

  return valid;
}

/**
 * Centralized question-generation service shared by QuestionGenerator and QuizEngine.
 * Always prefers reusable batches (12–15 items) so Firestore fills up quickly with minimal API calls.
 */
export async function generateQuestionBatch(
  input: BatchGenerateQuestionsInput
): Promise<BatchGenerateQuestionsResult> {
  const requestedType = (input.questionType || "mcq") as QuestionType;
  const effectiveCount = Math.min(15, Math.max(1, Math.round(input.count ?? 15)));

  const res = await fetch("/api/ai/generate-questions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      subject: input.subject,
      courseCode: input.courseCode || "",
      courseId: input.courseId || "",
      topic: input.topic || "Core Concepts",
      count: effectiveCount,
      questionType: requestedType,
      difficulty: input.difficulty || "Intermediate",
      academicLevel: input.academicLevel || "100 Level University",
      sourceMaterial: input.sourceMaterial || "",
      textbookTitle: input.textbookTitle || "",
      existingQuestions: (input.existingQuestions || []).slice(0, 40),
      bypassCache: Boolean(input.bypassCache),
    }),
  });

  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.error || "Question generation failed.");
  }

  const rawItems: Question[] = Array.isArray(data.questions) ? data.questions : [];
  const validated = validateQuestionBatch(rawItems, requestedType);

  return {
    questions: validated,
    model: data.model || "gemini-3.5-flash-lite",
    cached: Boolean(data.cached),
    duplicatesFiltered: Number(data.duplicatesFiltered || 0),
    fallbackUsed: Boolean(data.fallbackUsed),
    warning: data.warning,
  };
}
