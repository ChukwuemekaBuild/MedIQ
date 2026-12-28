import * as XLSX from "xlsx";
import { QuestionDifficulty } from "../types";

export interface ParsedImportRow {
  rowNumber: number;
  question: string;
  passage?: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  correct_answer: string;
  explanation: string;
  topic: string;
  subject: string;
  courseCode?: string;
  academicLevel: string;
  difficulty: QuestionDifficulty;
  examCategory: string;
  learningObjective?: string;
  diagramUrl?: string;
  status: "valid" | "duplicate" | "error";
  errorMessage?: string;
}

export interface ImportParseSummary {
  format: string;
  totalRows: number;
  rows: ParsedImportRow[];
  validCount: number;
  duplicateCount: number;
  errorCount: number;
}

const VALID_DIFFICULTIES: QuestionDifficulty[] = ["Easy", "Medium", "Intermediate", "Hard", "Advanced"];

function normalizeKey(k: string): string {
  return String(k || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function pickField(obj: Record<string, any>, aliases: string[]): string {
  for (const [k, v] of Object.entries(obj)) {
    const nk = normalizeKey(k);
    if (aliases.includes(nk) && v !== undefined && v !== null) {
      return String(v).trim();
    }
  }
  return "";
}

function normalizeDifficulty(raw: string): QuestionDifficulty {
  const lower = (raw || "").toLowerCase();
  if (lower.startsWith("eas")) return "Easy";
  if (lower.startsWith("int")) return "Intermediate";
  if (lower.startsWith("har")) return "Hard";
  if (lower.startsWith("adv")) return "Advanced";
  if (lower.startsWith("med")) return "Medium";
  return VALID_DIFFICULTIES.includes(raw as QuestionDifficulty)
    ? (raw as QuestionDifficulty)
    : "Medium";
}

function normalizeAnswer(raw: string): string {
  const trimmed = (raw || "").trim().toUpperCase();
  if (["A", "B", "C", "D"].includes(trimmed)) return trimmed;
  const optMatch = trimmed.match(/^OPTION\s*([ABCD])$/);
  if (optMatch) return optMatch[1];
  return trimmed;
}

export function normalizeQuestionText(q: string): string {
  return String(q || "")
    .replace(/^\s*(?:#\d+|(?:question|item|q)\s*#?\d+|\d+)\s*[\.\)\:\-–—]+\s*/i, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[^a-z0-9 ]/g, "")
    .trim();
}

export function validateRawObjects(
  rawObjects: Record<string, any>[],
  options: {
    format: string;
    existingQuestionTexts: Set<string>;
    defaultSubject: string;
    defaultCourseCode?: string;
    defaultAcademicLevel?: string;
    defaultExamCategory?: string;
    isEnglish?: boolean;
  }
): ImportParseSummary {
  const seenInFile = new Set<string>();
  const rows: ParsedImportRow[] = [];

  rawObjects.forEach((raw, idx) => {
    const rowNumber = idx + 2; // 1-indexed header assumed
    const question = pickField(raw, ["question", "questiontext", "prompt", "stem"]);
    const passage = pickField(raw, ["passage", "comprehensionpassage", "readingpassage"]);
    const option_a = pickField(raw, ["optiona", "opta", "a", "choicea"]);
    const option_b = pickField(raw, ["optionb", "optb", "b", "choiceb"]);
    const option_c = pickField(raw, ["optionc", "optc", "c", "choicec"]);
    const option_d = pickField(raw, ["optiond", "optd", "d", "choiced"]);
    const correctRaw = pickField(raw, ["correctanswer", "answer", "correct", "correctoption", "key"]);
    const correct_answer = normalizeAnswer(correctRaw);
    const explanation = pickField(raw, ["explanation", "rationale", "solution", "reason"]);
    const topic = pickField(raw, ["topic", "subtopic", "chapter", "unit"]) || (options.isEnglish ? "Grammar" : "General");
    const subject =
      pickField(raw, ["subject", "coursetitle", "course"]) || options.defaultSubject;
    const courseCode =
      (pickField(raw, ["coursecode", "code"]) || options.defaultCourseCode || "").toUpperCase();
    const academicLevel =
      pickField(raw, ["academiclevel", "level", "year"]) || options.defaultAcademicLevel || "100 Level";
    const difficulty = normalizeDifficulty(pickField(raw, ["difficulty", "hardness"]));
    const examCategory =
      pickField(raw, ["examinationcategory", "examcategory", "category", "exam"]) ||
      options.defaultExamCategory ||
      "University";
    const learningObjective = pickField(raw, ["learningobjective", "objective", "learningoutcome", "competency"]);
    const diagramUrl = pickField(raw, ["diagramurl", "imageurl", "image", "diagram"]);

    const errs: string[] = [];
    if (!question || question.length < 5) errs.push("Missing or too-short question text");
    if (!option_a || !option_b) errs.push("At least Options A and B are required");
    if (!["A", "B", "C", "D"].includes(correct_answer)) {
      errs.push(`Invalid correct answer "${correctRaw || "(blank)"}" (use A, B, C, or D)`);
    }
    if (correct_answer === "C" && !option_c) errs.push("Answer is C but Option C is empty");
    if (correct_answer === "D" && !option_d) errs.push("Answer is D but Option D is empty");
    if (diagramUrl && !/^(\/|https?:\/\/)/i.test(diagramUrl)) {
      errs.push("Image/diagram URL must start with http(s):// or /api/");
    }

    const fingerprint = normalizeQuestionText(question);
    let status: ParsedImportRow["status"] = "valid";
    let errorMessage = "";

    if (errs.length > 0) {
      status = "error";
      errorMessage = errs.join("; ");
    } else if (options.existingQuestionTexts.has(fingerprint)) {
      status = "duplicate";
      errorMessage = "Duplicate of an existing question in the database";
    } else if (seenInFile.has(fingerprint)) {
      status = "duplicate";
      errorMessage = "Duplicate within this uploaded file";
    } else {
      seenInFile.add(fingerprint);
    }

    rows.push({
      rowNumber,
      question,
      passage: passage || undefined,
      option_a,
      option_b,
      option_c,
      option_d,
      correct_answer,
      explanation,
      topic,
      subject,
      courseCode: courseCode || undefined,
      academicLevel,
      difficulty,
      examCategory,
      learningObjective: learningObjective || undefined,
      diagramUrl: diagramUrl || undefined,
      status,
      errorMessage: errorMessage || undefined,
    });
  });

  return {
    format: options.format,
    totalRows: rows.length,
    rows,
    validCount: rows.filter((r) => r.status === "valid").length,
    duplicateCount: rows.filter((r) => r.status === "duplicate").length,
    errorCount: rows.filter((r) => r.status === "error").length,
  };
}

export async function parseQuestionFile(
  file: File,
  options: {
    existingQuestionTexts: Set<string>;
    defaultSubject: string;
    defaultCourseCode?: string;
    defaultAcademicLevel?: string;
    defaultExamCategory?: string;
    isEnglish?: boolean;
  }
): Promise<ImportParseSummary> {
  const ext = (file.name.split(".").pop() || "").toLowerCase();

  if (ext === "json") {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const arr = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.questions)
      ? parsed.questions
      : [];
    if (!Array.isArray(arr) || arr.length === 0) {
      throw new Error("JSON must be an array of question objects (or { questions: [...] }).");
    }
    return validateRawObjects(arr, { ...options, format: "JSON" });
  }

  if (ext === "xlsx" || ext === "xls" || ext === "csv") {
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: "array" });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      throw new Error("The uploaded spreadsheet has no worksheets.");
    }
    const sheet = workbook.Sheets[firstSheetName];
    const records = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, { defval: "" });
    if (records.length === 0) {
      throw new Error("No question rows found in the uploaded file.");
    }
    return validateRawObjects(records, { ...options, format: ext.toUpperCase() });
  }

  throw new Error("Unsupported file format. Please upload a .csv, .xlsx, or .json file.");
}

export function buildSampleRows(courseCode: string, subjectName: string, isEnglish = false) {
  if (isEnglish) {
    return [
      {
        Question: "Choose the word that is nearest in meaning to the underlined word: The committee was commended for its *pragmatic* approach.",
        Passage: "",
        "Option A": "Practical",
        "Option B": "Reckless",
        "Option C": "Abstract",
        "Option D": "Hesitant",
        "Correct Answer": "A",
        Explanation: "'Pragmatic' means dealing with things sensibly and realistically, which matches 'practical'.",
        Topic: "Synonyms and Antonyms",
        Subject: "Use of English",
        "Academic Level": "100 Level",
        Difficulty: "Medium",
        "Examination Category": "JAMB Preparation",
        "Diagram URL": "",
      },
      {
        Question: "Neither the lecturer nor the students ____ aware of the rescheduled seminar.",
        Passage: "",
        "Option A": "was",
        "Option B": "were",
        "Option C": "is",
        "Option D": "has been",
        "Correct Answer": "B",
        Explanation: "With 'neither...nor', the verb agrees with the nearer subject ('students' is plural, so 'were').",
        Topic: "Lexis and Structure",
        Subject: "Use of English",
        "Academic Level": "100 Level",
        Difficulty: "Easy",
        "Examination Category": "University",
        "Diagram URL": "",
      },
    ];
  }

  return [
    {
      Question: `Sample ${courseCode || subjectName} question: Which organelle is primarily responsible for ATP synthesis in eukaryotic cells?`,
      "Option A": "Golgi apparatus",
      "Option B": "Mitochondrion",
      "Option C": "Ribosome",
      "Option D": "Lysosome",
      "Correct Answer": "B",
      Explanation: "Mitochondria carry out oxidative phosphorylation across the inner membrane to generate most cellular ATP.",
      Topic: "Sample Topic",
      Subject: subjectName || "Biology",
      "Course Code": courseCode || "BIO101",
      "Academic Level": "100 Level",
      Difficulty: "Easy",
      "Examination Category": "University",
      "Diagram URL": "",
    },
  ];
}

export function downloadTemplate(
  format: "csv" | "xlsx" | "json",
  courseCode: string,
  subjectName: string,
  isEnglish = false
) {
  const rows = buildSampleRows(courseCode, subjectName, isEnglish);
  const safeBase = isEnglish
    ? "MedIQ_Use_of_English_Template"
    : `MedIQ_${(courseCode || subjectName || "Course").replace(/[^a-zA-Z0-9_-]/g, "_")}_Template`;

  if (format === "json") {
    const blob = new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" });
    triggerDownload(blob, `${safeBase}.json`);
    return;
  }

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, isEnglish ? "English_Questions" : "Questions");

  if (format === "csv") {
    const csv = XLSX.utils.sheet_to_csv(ws);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    triggerDownload(blob, `${safeBase}.csv`);
    return;
  }

  XLSX.writeFile(wb, `${safeBase}.xlsx`);
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

import {
  AnalyzedImportItem,
  DedupQuestionInput,
  DedupThresholds,
  ImportClassification,
  analyzeImportBatch,
} from "../../shared/semanticDedup";

export interface SemanticImportRowState {
  tempId: string;
  row: ParsedImportRow;
  classification: ImportClassification | "error";
  analysis: AnalyzedImportItem | null;
  action: "import" | "skip";
  overridden: boolean;
}

export function toDedupInputFromImportRow(
  row: ParsedImportRow,
  tempId: string,
  bankScope: "course" | "english" = "course"
): DedupQuestionInput & { rowNumber: number } {
  return {
    id: tempId,
    rowNumber: row.rowNumber,
    question: row.question,
    passage: row.passage,
    option_a: row.option_a,
    option_b: row.option_b,
    option_c: row.option_c,
    option_d: row.option_d,
    correct_answer: row.correct_answer,
    subject: row.subject,
    topic: row.topic,
    courseCode: row.courseCode,
    difficulty: row.difficulty,
    explanation: row.explanation,
    learningObjective: row.learningObjective,
    diagramUrl: row.diagramUrl,
    examCategory: row.examCategory,
    academicLevel: row.academicLevel,
    bankScope,
  };
}

export async function runSemanticImportCheck(params: {
  rows: ParsedImportRow[];
  existingQuestions: DedupQuestionInput[];
  bankScope: "course" | "english";
  authToken?: string;
  excludedPairKeys?: string[];
  thresholds?: Partial<DedupThresholds>;
  runAiCheck?: boolean;
}): Promise<{
  rowStates: SemanticImportRowState[];
  counts: {
    total: number;
    newCount: number;
    exactCount: number;
    nearCount: number;
    semanticCount: number;
    templateCount: number;
    needsReviewCount: number;
    legitimateVariationCount: number;
    errorCount: number;
  };
}> {
  const validCandidates = params.rows.filter((r) => r.status !== "error");
  const incomingInputs = validCandidates.map((r) =>
    toDedupInputFromImportRow(r, `imp_r${r.rowNumber}`, params.bankScope)
  );

  let analysis: {
    results: AnalyzedImportItem[];
    counts: {
      total: number;
      newCount: number;
      exactCount: number;
      nearCount: number;
      semanticCount: number;
      templateCount: number;
      needsReviewCount: number;
      legitimateVariationCount: number;
    };
  } | null = null;

  if (params.authToken && incomingInputs.length > 0) {
    try {
      const resp = await fetch("/api/dedup/analyze-import", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${params.authToken}`,
        },
        body: JSON.stringify({
          incomingItems: incomingInputs,
          existingQuestions: params.existingQuestions.slice(0, 4500),
          thresholds: params.thresholds,
          extraExcludedPairKeys: params.excludedPairKeys,
          runAiCheck: Boolean(params.runAiCheck),
        }),
      });
      if (resp.ok) {
        const json = await resp.json();
        if (json?.success && json.analysis) {
          analysis = json.analysis;
        }
      }
    } catch {
      // Fallback to isomorphic local engine seamlessly
    }
  }

  if (!analysis) {
    analysis = analyzeImportBatch(incomingInputs, params.existingQuestions, {
      thresholds: params.thresholds,
      excludedPairKeys: new Set(params.excludedPairKeys || []),
    });
  }

  const byRow = new Map<number, AnalyzedImportItem>();
  for (const item of analysis.results) {
    byRow.set(item.rowNumber, item);
  }

  const rowStates: SemanticImportRowState[] = params.rows.map((row) => {
    const tempId = `imp_r${row.rowNumber}`;
    if (row.status === "error") {
      return {
        tempId,
        row,
        classification: "error",
        analysis: null,
        action: "skip",
        overridden: false,
      };
    }
    const item = byRow.get(row.rowNumber) || null;
    const cls: ImportClassification = item?.classification || "new";
    const blocked = Boolean(item?.shouldBlockByDefault);
    return {
      tempId,
      row,
      classification: cls,
      analysis: item,
      action: blocked ? "skip" : "import",
      overridden: false,
    };
  });

  return {
    rowStates,
    counts: {
      total: params.rows.length,
      newCount: analysis.counts.newCount,
      exactCount: analysis.counts.exactCount,
      nearCount: analysis.counts.nearCount,
      semanticCount: analysis.counts.semanticCount,
      templateCount: analysis.counts.templateCount,
      needsReviewCount: analysis.counts.needsReviewCount,
      legitimateVariationCount: analysis.counts.legitimateVariationCount,
      errorCount: params.rows.filter((r) => r.status === "error").length,
    },
  };
}

export function exportDuplicateAuditReport(
  format: "csv" | "json",
  entries: Record<string, any>[],
  filenameBase: string
) {
  const safeBase = filenameBase.replace(/[^a-zA-Z0-9_-]/g, "_");
  if (format === "json") {
    const blob = new Blob([JSON.stringify(entries, null, 2)], { type: "application/json" });
    triggerDownload(blob, `${safeBase}.json`);
    return;
  }
  const ws = XLSX.utils.json_to_sheet(entries);
  const csv = XLSX.utils.sheet_to_csv(ws);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  triggerDownload(blob, `${safeBase}.csv`);
}

