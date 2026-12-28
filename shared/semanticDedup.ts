/**
 * MEDIQ Intelligent Semantic Question Deduplication Engine (Shared Node + Browser Module)
 *
 * Implements five-level hybrid duplicate detection without requiring paid APIs:
 *  - A. Exact duplicates (normalized stem equality)
 *  - B. Near duplicates (minor phrasing/reordering changes, high sequence + lexical overlap)
 *  - C. Semantic duplicates (different wording testing the same fact/concept/answer)
 *  - D. Template duplicates (shared structural skeleton with swapped values/entities)
 *  - E. Legitimate variations (related topic/wording testing distinct facts, opposite polarities, or different concepts)
 */

export type DuplicateCategory =
  | "exact"
  | "near"
  | "semantic"
  | "template"
  | "needs_review"
  | "legitimate_variation";

export type DedupActionStatus =
  | "pending_review"
  | "confirmed_duplicate"
  | "not_duplicate"
  | "kept_both"
  | "retained_preferred"
  | "merged_metadata"
  | "excluded";

export interface DedupQuestionInput {
  id: string;
  question: string;
  passage?: string;
  questionType?: string;
  option_a?: string;
  option_b?: string;
  option_c?: string;
  option_d?: string;
  correct_answer?: string;
  subject?: string;
  topic?: string;
  courseId?: string;
  courseCode?: string;
  courseTitle?: string;
  difficulty?: string;
  explanation?: string;
  reasoning?: string;
  learningObjective?: string;
  chapter?: string;
  sectionRef?: string;
  diagramUrl?: string;
  sourceClassification?: string;
  reviewStatus?: string;
  examCategory?: string;
  academicLevel?: string;
  examYear?: number;
  source?: {
    title?: string;
    author?: string;
    reference?: string;
    year?: number;
    url?: string;
  };
  dedupClusterId?: string;
  dedupStatus?: string;
  duplicateOfId?: string;
  createdAt?: string;
  bankScope?: "course" | "english";
}

export interface DedupThresholds {
  nearMinScore: number; // default 0.78
  semanticMinScore: number; // default 0.62
  templateMinScore: number; // default 0.82
  reviewBandLow: number; // default 0.50
  aiVerifyBorderline: boolean; // default true
  crossCourseCheck: boolean; // default true
}

export const DEFAULT_DEDUP_THRESHOLDS: DedupThresholds = {
  nearMinScore: 0.78,
  semanticMinScore: 0.62,
  templateMinScore: 0.82,
  reviewBandLow: 0.5,
  aiVerifyBorderline: true,
  crossCourseCheck: true,
};

export interface SimilarityMetrics {
  overallScore: number;
  exactMatch: boolean;
  lexicalJaccard: number;
  bigramDice: number;
  semanticConceptScore: number;
  templateSimilarity: number;
  optionOverlap: number;
  correctAnswerScore: number;
  explanationOverlap: number;
  learningObjectiveOverlap: number;
  sameSubjectOrCourse: boolean;
  sameTopic: boolean;
  polarityConflict: boolean;
  antonymConflict: boolean;
  answerConflict: boolean;
}

export interface DuplicatePairFinding {
  pairKey: string;
  primaryId: string;
  secondaryId: string;
  primaryQuestion: DedupQuestionInput;
  secondaryQuestion: DedupQuestionInput;
  category: DuplicateCategory;
  confidence: number; // 0..100
  metrics: SimilarityMetrics;
  reasons: string[];
  needsAiVerification: boolean;
  aiVerified?: boolean;
  aiVerdict?: DuplicateCategory | null;
  aiExplanation?: string;
  recommendedAction: "archive_secondary" | "merge_and_archive" | "manual_review" | "keep_both";
}

export interface DuplicateCluster {
  clusterId: string;
  canonicalId: string;
  category: DuplicateCategory;
  memberIds: string[];
  maxScore: number;
  reasons: string[];
}

export interface DedupAuditReport {
  auditedAt: string;
  durationMs: number;
  totalExamined: number;
  courseBankCount: number;
  englishBankCount: number;
  exactCount: number;
  nearCount: number;
  semanticCount: number;
  templateCount: number;
  needsReviewCount: number;
  legitimateVariationCount: number;
  aiVerifiedCount: number;
  clusterCount: number;
  thresholdsUsed: DedupThresholds;
  pairs: DuplicatePairFinding[];
  legitimateSamplePairs: DuplicatePairFinding[];
  clusters: DuplicateCluster[];
  clusterByQuestionId: Record<string, string>;
}

const STOPWORDS = new Set([
  "a",
  "an",
  "the",
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "being",
  "do",
  "does",
  "did",
  "of",
  "in",
  "on",
  "at",
  "to",
  "for",
  "from",
  "by",
  "with",
  "as",
  "into",
  "that",
  "this",
  "these",
  "those",
  "it",
  "its",
  "or",
  "and",
  "but",
  "if",
  "then",
  "than",
  "so",
  "such",
  "there",
  "their",
  "they",
  "them",
  "he",
  "she",
  "his",
  "her",
  "can",
  "could",
  "may",
  "might",
  "must",
  "should",
  "would",
  "will",
  "shall",
  "about",
  "above",
  "below",
  "between",
  "among",
  "during",
  "following",
  "statement",
  "statements",
  "correct",
  "best",
  "option",
  "options",
  "answer",
  "question",
  "choose",
  "select",
  "identify",
  "state",
  "name",
  "give",
  "explain",
  "describe",
  "defined",
  "refers",
  "refer",
  "known",
  "called",
  "termed",
  "considered",
  "regarded",
  "credited",
  "attributed",
  "one",
  "true",
  "primarily",
  "mainly",
  "usually",
  "typically",
  "mostly",
  "mostly",
  "how",
  "many",
  "much",
]);

const INTERROGATIVE_AGENT_WORDS = new Set([
  "who",
  "whom",
  "whose",
  "scientist",
  "biologist",
  "chemist",
  "physicist",
  "researcher",
  "physician",
  "doctor",
  "scholar",
  "author",
  "person",
  "individual",
  "inventor",
  "discoverer",
  "pioneer",
]);

const NEGATION_MARKERS = new Set([
  "not",
  "except",
  "incorrect",
  "false",
  "least",
  "unlikely",
  "never",
  "neither",
  "nor",
  "without",
  "absent",
  "lacks",
  "lacking",
  "contraindicated",
  "contraindication",
  "wrong",
  "untrue",
  "invalid",
  "non",
]);

const ANTONYM_PAIRS: [string, string][] = [
  ["increase", "decrease"],
  ["elevate", "reduce"],
  ["high", "low"],
  ["hyper", "hypo"],
  ["acidosis", "alkalosis"],
  ["systolic", "diastolic"],
  ["mitosis", "meiosis"],
  ["artery", "vein"],
  ["anode", "cathode"],
  ["oxidation", "reduction"],
  ["exothermic", "endothermic"],
  ["synonym", "antonym"],
  ["agonist", "antagonist"],
  ["dominant", "recessive"],
  ["aerobic", "anaerobic"],
  ["prokaryote", "eukaryote"],
  ["prokaryotic", "eukaryotic"],
  ["positive", "negative"],
  ["anterior", "posterior"],
  ["proximal", "distal"],
  ["superior", "inferior"],
  ["medial", "lateral"],
  ["flexion", "extension"],
  ["sympathetic", "parasympathetic"],
  ["hyperglycemia", "hypoglycemia"],
  ["hypertension", "hypotension"],
  ["hyponatremia", "hypernatremia"],
  ["hyperkalemia", "hypokalemia"],
  ["tachycardia", "bradycardia"],
  ["congenital", "acquired"],
  ["benign", "malignant"],
  ["acute", "chronic"],
  ["gram_positive", "gram_negative"],
  ["nearest", "opposite"],
];

const SYNONYM_CANONICAL: Record<string, string> = {
  // Discovery / attribution
  discover: "discover",
  discovered: "discover",
  discovery: "discover",
  discovers: "discover",
  discovering: "discover",
  observe: "discover",
  observed: "discover",
  observation: "discover",
  invent: "invent",
  invented: "invent",
  invention: "invent",
  propose: "propose",
  proposed: "propose",
  formulate: "propose",
  formulated: "propose",
  pioneered: "discover",
  // Synthesis / production / function
  synthesize: "produce",
  synthesizes: "produce",
  synthesized: "produce",
  synthesis: "produce",
  synthesizing: "produce",
  produce: "produce",
  produces: "produce",
  produced: "produce",
  production: "produce",
  generate: "produce",
  generates: "produce",
  generated: "produce",
  manufacture: "produce",
  manufactures: "produce",
  powerhouse: "energy_produce",
  function: "role",
  functions: "role",
  role: "role",
  purpose: "role",
  duty: "role",
  responsibility: "role",
  responsible: "role",
  // Quantity / change
  increase: "increase",
  increases: "increase",
  increased: "increase",
  increasing: "increase",
  elevate: "increase",
  elevates: "increase",
  elevated: "increase",
  rise: "increase",
  rises: "increase",
  decrease: "decrease",
  decreases: "decrease",
  decreased: "decrease",
  reduce: "decrease",
  reduces: "decrease",
  reduced: "decrease",
  lower: "decrease",
  lowers: "decrease",
  drop: "decrease",
  // Biological & clinical equivalents
  cell: "cell",
  cells: "cell",
  cellular: "cell",
  organelle: "organelle",
  organelles: "organelle",
  mitochondria: "mitochondrion",
  mitochondrion: "mitochondrion",
  mitochondrial: "mitochondrion",
  atp: "atp",
  erythrocyte: "rbc",
  erythrocytes: "rbc",
  leukocyte: "wbc",
  leukocytes: "wbc",
  thrombocyte: "platelet",
  thrombocytes: "platelet",
  platelet: "platelet",
  platelets: "platelet",
  sugar: "glucose",
  dextrose: "glucose",
  glucose: "glucose",
  renal: "kidney",
  nephron: "kidney",
  kidney: "kidney",
  kidneys: "kidney",
  hepatic: "liver",
  liver: "liver",
  cardiac: "heart",
  myocardial: "heart",
  heart: "heart",
  pulmonary: "lung",
  lung: "lung",
  lungs: "lung",
  respiration: "respiration",
  breathing: "respiration",
  osmosis: "osmosis",
  diffusion: "diffusion",
  prokaryotic: "prokaryote",
  prokaryotes: "prokaryote",
  eukaryotic: "eukaryote",
  eukaryotes: "eukaryote",
  // Chemistry / Physics / Math
  velocity: "velocity",
  speed: "velocity",
  acceleration: "acceleration",
  force: "force",
  molarity: "molarity",
  concentration: "concentration",
  temperature: "temperature",
  pressure: "pressure",
  mass: "mass",
  weight: "weight",
  volume: "volume",
  wavelength: "wavelength",
  frequency: "frequency",
  resistance: "resistance",
  voltage: "voltage",
  potential: "voltage",
  current: "current",
  // English / Grammar
  nearest: "synonym",
  closest: "synonym",
  synonymous: "synonym",
  synonym: "synonym",
  opposite: "antonym",
  antonym: "antonym",
  antonymous: "antonym",
  // Actions / causation
  cause: "cause",
  causes: "cause",
  caused: "cause",
  causing: "cause",
  etiology: "cause",
  lead: "cause",
  leads: "cause",
  result: "cause",
  treat: "treatment",
  treats: "treatment",
  treatment: "treatment",
  therapy: "treatment",
  drug: "medication",
  medication: "medication",
  antibiotic: "antibiotic",
  diagnose: "diagnosis",
  diagnosis: "diagnosis",
  diagnostic: "diagnosis",
  test: "assay",
  assay: "assay",
  detect: "detect",
  detects: "detect",
  measure: "measure",
  measures: "measure",
  calculate: "compute",
  compute: "compute",
  find: "compute",
  determine: "compute",
  evaluate: "compute",
  solve: "compute",
  // Evolution / Natural selection / Taxonomy
  beak: "beak",
  beaks: "beak",
  finch: "finch",
  finches: "finch",
  adaptation: "adapt",
  adaptations: "adapt",
  adapted: "adapt",
  adaptive: "adapt",
  adapt: "adapt",
  selection: "selection",
  evolve: "evolve",
  evolved: "evolve",
  evolution: "evolve",
  evolutionary: "evolve",
  reproduce: "reproduce",
  reproduced: "reproduce",
  reproducing: "reproduce",
  reproduction: "reproduce",
  reproductive: "reproduce",
  survive: "survive",
  survived: "survive",
  surviving: "survive",
  survival: "survive",
  trait: "trait",
  traits: "trait",
  characteristic: "trait",
  characteristics: "trait",
  morphology: "trait",
  morphological: "trait",
  availability: "available",
  available: "available",
  seed: "food",
  seeds: "food",
  food: "food",
  diet: "food",
  diets: "food",
  taxonomic: "taxonomy",
  taxonomy: "taxonomy",
  classification: "classify",
  classify: "classify",
  classified: "classify",
  classifies: "classify",
  organism: "organism",
  organisms: "organism",
  species: "species",
  taxon: "taxon",
  taxa: "taxon",
  hierarchy: "hierarchy",
  hierarchical: "hierarchy",
};

const MULTIWORD_NORMALIZATIONS: [RegExp, string][] = [
  [/\bred blood cells?\b/gi, "rbc"],
  [/\bwhite blood cells?\b/gi, "wbc"],
  [/\badenine triphosphate\b/gi, "atp"],
  [/\badenosine triphosphate\b/gi, "atp"],
  [/\bgram[\s-]+positive\b/gi, "gram_positive"],
  [/\bgram[\s-]+negative\b/gi, "gram_negative"],
  [/\bnearest in meaning\b/gi, "synonym"],
  [/\bclosest in meaning\b/gi, "synonym"],
  [/\bmost nearly opposite\b/gi, "antonym"],
  [/\bopposite in meaning\b/gi, "antonym"],
  [/\bcredited to\b/gi, "discover"],
  [/\battributed to\b/gi, "discover"],
  [/\bfirst observed\b/gi, "discover"],
  [/\bfirst discovered\b/gi, "discover"],
  [/\bfirst identified\b/gi, "discover"],
  [/\bdiscovered by\b/gi, "discover"],
  [/\bpowerhouse of\b/gi, "energy_produce"],
  [/\bresponsible for\b/gi, "role"],
  [/\bis defined as\b/gi, "definition"],
  [/\brefers to\b/gi, "definition"],
  [/\bis known as\b/gi, "definition"],
  [/\bis called\b/gi, "definition"],
];

export function canonicalPairKey(idA: string, idB: string): string {
  return idA < idB ? `${idA}::${idB}` : `${idB}::${idA}`;
}

export function normalizeExactStem(raw: string): string {
  const s = String(raw || "")
    .replace(/\*\*/g, "")
    .replace(/__|~~|`/g, "")
    .replace(/<[^>]*>/g, " ")
    // Strip leading numbering like "1.", "Q1:", "(12)", "#71.", "Item 71:"
    .replace(/^\s*(?:(?:q(?:uestion)?|item)\s*)?#?\(?\d{1,4}\)?(?:\s*[.):\-]\s+|\s+(?=[a-zA-Z]))/i, "")
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return s;
}

function lightStem(word: string): string {
  if (SYNONYM_CANONICAL[word]) return SYNONYM_CANONICAL[word];
  if (word.length <= 3) return word;
  let w = word;
  if (w.endsWith("ies") && w.length > 4) w = w.slice(0, -3) + "y";
  else if (w.endsWith("sses")) w = w.slice(0, -2);
  else if (w.endsWith("ches") || w.endsWith("shes") || w.endsWith("xes")) w = w.slice(0, -2);
  else if (w.endsWith("s") && !w.endsWith("ss") && !w.endsWith("is") && !w.endsWith("us") && w.length > 4) {
    w = w.slice(0, -1);
  }
  if (SYNONYM_CANONICAL[w]) return SYNONYM_CANONICAL[w];
  if (w.endsWith("ing") && w.length > 5) w = w.slice(0, -3);
  else if (w.endsWith("ed") && w.length > 4) w = w.slice(0, -2);
  else if (w.endsWith("ly") && w.length > 4) w = w.slice(0, -2);
  return SYNONYM_CANONICAL[w] || w;
}

export interface QuestionFeatures {
  id: string;
  exactStem: string;
  contentTokens: string[];
  tokenFreq: Map<string, number>;
  bigrams: Set<string>;
  char3Grams: Set<string>;
  templateSkeleton: string;
  templateTokens: string[];
  slotValues: string[];
  hasNegation: boolean;
  antonymFlags: Set<string>;
  optionTextsNormalized: string[];
  resolvedAnswerNormalized: string;
  resolvedAnswerTokens: Set<string>;
  resolvedAnswerNums: string;
  explanationTokens: Set<string>;
  learningObjectiveTokens: Set<string>;
  hasExplicitObjective: boolean;
  passageNormalized: string;
  subjectNormalized: string;
  courseNormalized: string;
  topicNormalized: string;
  fingerprintHash: string;
}

function resolveCorrectAnswerText(q: DedupQuestionInput): string {
  const raw = String(q.correct_answer || "").trim();
  const upper = raw.toUpperCase();
  if (upper === "A" && q.option_a) return q.option_a;
  if (upper === "B" && q.option_b) return q.option_b;
  if (upper === "C" && q.option_c) return q.option_c;
  if (upper === "D" && q.option_d) return q.option_d;
  return raw;
}

const TAXONOMIC_RANKS = new Set([
  "domain",
  "kingdom",
  "phylum",
  "subphylum",
  "division",
  "class",
  "subclass",
  "order",
  "suborder",
  "family",
  "subfamily",
  "genus",
  "species",
  "subspecies",
]);

function extractTemplateSkeleton(rawQuestion: string): {
  skeleton: string;
  tokens: string[];
  slots: string[];
} {
  let text = String(rawQuestion || "")
    .replace(/^\s*(?:(?:q(?:uestion)?|item)\s*)?#?\(?\d{1,4}\)?(?:\s*[.):\-]\s+|\s+(?=[a-zA-Z]))/i, "")
    .trim();

  const slots: string[] = [];

  // Binomial scientific names like "Homo sapiens", "Panthera leo", "*Mangifera indica*"
  text = text.replace(/[*_]?([A-Z][a-z]{2,}\s+[a-z]{3,})[*_]?/g, (_m, binom) => {
    slots.push(binom.toLowerCase());
    return " <TAXON> ";
  });

  // Quoted literals
  text = text.replace(/"([^"]{2,40})"|'([^']{2,40})'/g, (_m, a, b) => {
    slots.push((a || b).toLowerCase());
    return " <ENT> ";
  });

  // Chemical formulas like H2SO4, NaOH, CaCO3, CO2, NH3
  text = text.replace(/\b(?:[A-Z][a-z]?\d*){2,}\b/g, (m) => {
    slots.push(m.toLowerCase());
    return " <CHEM> ";
  });

  // Years 1500..2099
  text = text.replace(/\b(1[5-9]\d{2}|20\d{2})\b/g, (m) => {
    slots.push(m);
    return " <YEAR> ";
  });

  // Numbers with optional units
  text = text.replace(
    /\b\d+(?:[.,]\d+)?(?:\s*(?:mg|g|kg|ml|l|cm|mm|m|km|hz|khz|mhz|v|mv|a|ma|j|kj|w|kw|n|mol|moles?|years?|days?|hrs?|hours?|mins?|minutes?|secs?|seconds?|s|%|°c|k|atm|mmhg|pa|kpa))?\b/gi,
    (m) => {
      slots.push(m.toLowerCase().replace(/\s+/g, ""));
      return " <NUM> ";
    }
  );

  const isTaxonomyStem = /\b(taxonom|classif|rank|hierarch|binomial|nomenclature|belong(?:s|ing)?\s+to\s+(?:the|which)|phylum|kingdom|genus|family|order|species)\b/i.test(
    text
  );

  // Mid-sentence capitalized proper nouns/entities + taxonomic rank/target organism slots
  const rawWords = text.split(/\s+/);
  const skeletonWords = rawWords.map((w, idx) => {
    const clean = w.replace(/^[^a-zA-Z0-9<]+|[^a-zA-Z0-9>]+$/g, "");
    if (!clean) return "";
    if (clean.startsWith("<") && clean.endsWith(">")) return clean;
    const lower = clean.toLowerCase();
    if (isTaxonomyStem && TAXONOMIC_RANKS.has(lower)) {
      slots.push(lower);
      return "<RANK>";
    }
    if (
      isTaxonomyStem &&
      idx >= 2 &&
      /^(of|for|in)$/i.test(rawWords[idx - 1]?.replace(/[^a-zA-Z]/g, "") || "") &&
      !STOPWORDS.has(lower) &&
      lower.length >= 3 &&
      !TAXONOMIC_RANKS.has(lower) &&
      !/^(living|organisms|classification|taxonomy|biology|animals|plants)$/i.test(lower)
    ) {
      slots.push(lower);
      return "<ORGANISM>";
    }
    if (
      idx > 0 &&
      /^[A-Z][a-z]{2,}$/.test(clean) &&
      !STOPWORDS.has(lower) &&
      !INTERROGATIVE_AGENT_WORDS.has(lower)
    ) {
      slots.push(lower);
      return "<ENT>";
    }
    return lower.replace(/[^a-z0-9_<>]/g, "");
  });

  const cleanTokens = skeletonWords.filter(Boolean);
  return {
    skeleton: cleanTokens.join(" "),
    tokens: cleanTokens,
    slots,
  };
}

function fastStringHash(str: string): string {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function extractQuestionFeatures(q: DedupQuestionInput): QuestionFeatures {
  const exactStem = normalizeExactStem(q.question);

  let preprocessed = String(q.question || "")
    .replace(/\*\*/g, "")
    .replace(/__|~~|`/g, "")
    .replace(/^\s*(?:(?:q(?:uestion)?|item)\s*)?#?\(?\d{1,4}\)?(?:\s*[.):\-]\s+|\s+(?=[a-zA-Z]))/i, "")
    .toLowerCase();

  for (const [pattern, replacement] of MULTIWORD_NORMALIZATIONS) {
    preprocessed = preprocessed.replace(pattern, ` ${replacement} `);
  }

  const rawTokens = preprocessed
    .replace(/[^a-z0-9_\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

  let hasNegation = false;
  const antonymFlags = new Set<string>();
  const contentTokens: string[] = [];
  const tokenFreq = new Map<string, number>();

  for (const rawTok of rawTokens) {
    if (NEGATION_MARKERS.has(rawTok)) {
      hasNegation = true;
      continue;
    }
    if (INTERROGATIVE_AGENT_WORDS.has(rawTok)) {
      const tok = "<WHO>";
      contentTokens.push(tok);
      tokenFreq.set(tok, (tokenFreq.get(tok) || 0) + 1);
      continue;
    }
    if (rawTok === "what" || rawTok === "which") {
      continue;
    }
    if (STOPWORDS.has(rawTok)) continue;
    const stemmed = lightStem(rawTok);
    if (!stemmed || stemmed.length < 2) continue;
    contentTokens.push(stemmed);
    tokenFreq.set(stemmed, (tokenFreq.get(stemmed) || 0) + 1);
  }

  // Deduplicate adjacent identical tokens such as <WHO> <WHO> ("scientist who")
  const compactTokens: string[] = [];
  for (const t of contentTokens) {
    if (compactTokens.length === 0 || compactTokens[compactTokens.length - 1] !== t) {
      compactTokens.push(t);
    }
  }
  const uniqueFreq = new Map<string, number>();
  for (const t of compactTokens) {
    uniqueFreq.set(t, (uniqueFreq.get(t) || 0) + 1);
  }

  // Check antonym concept markers
  const allTokenSet = new Set([...rawTokens, ...compactTokens]);
  for (const [a, b] of ANTONYM_PAIRS) {
    if (allTokenSet.has(a)) antonymFlags.add(a);
    if (allTokenSet.has(b)) antonymFlags.add(b);
  }

  // Word bigrams over compact canonical tokens (sort-safe adjacency + order)
  const bigrams = new Set<string>();
  for (let i = 0; i < compactTokens.length - 1; i++) {
    bigrams.add(`${compactTokens[i]}_${compactTokens[i + 1]}`);
  }
  if (bigrams.size === 0 && compactTokens.length === 1) {
    bigrams.add(compactTokens[0]);
  }

  // Character 3-grams over exact normalized stem (without spaces collapsed too aggressively)
  const char3Grams = buildChar3Grams(exactStem.replace(/\s+/g, " "));

  const { skeleton, tokens: templateTokens, slots } = extractTemplateSkeleton(q.question);

  const optionTextsNormalized = [q.option_a, q.option_b, q.option_c, q.option_d]
    .map((o) => normalizeExactStem(o || ""))
    .filter(Boolean);

  const resolvedAnswerNormalized = normalizeExactStem(resolveCorrectAnswerText(q));
  const resolvedAnswerNums = (resolvedAnswerNormalized.match(/\d+(?:\.\d+)?/g) || []).join(",");
  const resolvedAnswerTokens = new Set(
    resolvedAnswerNormalized
      ? resolvedAnswerNormalized
          .split(/\s+/)
          .filter((w) => (w.length > 1 || /\d/.test(w)) && !STOPWORDS.has(w))
          .map(lightStem)
      : []
  );

  const expWords = normalizeExactStem(q.explanation || "")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w))
    .map(lightStem);
  const explanationTokens = new Set(expWords);

  const explicitObjRaw = (q.learningObjective || "").trim();
  const objectiveText = explicitObjRaw || [q.chapter, q.sectionRef, q.source?.reference].filter(Boolean).join(" ");
  const objWords = normalizeExactStem(objectiveText)
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w))
    .map(lightStem);
  const learningObjectiveTokens = new Set(objWords);
  const hasExplicitObjective = explicitObjRaw.length > 4;

  const passageNormalized = normalizeExactStem(q.passage || "");
  const subjectNormalized = normalizeExactStem(q.subject || "");
  const courseNormalized = String(q.courseCode || "").trim().toUpperCase();
  const topicNormalized = normalizeExactStem(q.topic || "");

  const fingerprintHash = fastStringHash(
    `${exactStem}|${resolvedAnswerNormalized}|${optionTextsNormalized.join(",")}|${passageNormalized.slice(0, 80)}`
  );

  return {
    id: q.id,
    exactStem,
    contentTokens: compactTokens,
    tokenFreq: uniqueFreq,
    bigrams,
    char3Grams,
    templateSkeleton: skeleton,
    templateTokens,
    slotValues: slots,
    hasNegation,
    antonymFlags,
    optionTextsNormalized,
    resolvedAnswerNormalized,
    resolvedAnswerTokens,
    resolvedAnswerNums,
    explanationTokens,
    learningObjectiveTokens,
    hasExplicitObjective,
    passageNormalized,
    subjectNormalized,
    courseNormalized,
    topicNormalized,
    fingerprintHash,
  };
}

function jaccardSets(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  for (const item of small) {
    if (large.has(item)) inter++;
  }
  const union = a.size + b.size - inter;
  return union > 0 ? inter / union : 0;
}

function diceSets(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  for (const item of small) {
    if (large.has(item)) inter++;
  }
  return (2 * inter) / (a.size + b.size);
}

function tokenSetFromList(list: string[]): Set<string> {
  return new Set(list);
}

function tfIdfCosine(
  freqA: Map<string, number>,
  freqB: Map<string, number>,
  idfMap: Map<string, number>
): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (const [tok, count] of freqA.entries()) {
    const w = count * (idfMap.get(tok) || 1);
    normA += w * w;
    const countB = freqB.get(tok);
    if (countB) {
      const wB = countB * (idfMap.get(tok) || 1);
      dot += w * wB;
    }
  }
  for (const [tok, count] of freqB.entries()) {
    const w = count * (idfMap.get(tok) || 1);
    normB += w * w;
  }

  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function buildChar3Grams(text: string): Set<string> {
  const grams = new Set<string>();
  if (text.length >= 3) {
    for (let i = 0; i <= text.length - 3; i++) {
      grams.add(text.slice(i, i + 3));
    }
  }
  return grams;
}

function computeAnswerSimilarity(
  ansA: string,
  ansB: string,
  toksA?: Set<string>,
  toksB?: Set<string>,
  numsA?: string,
  numsB?: string
): number {
  if (!ansA || !ansB) return 0.5; // Neutral if options/answer unavailable
  if (ansA === ansB) return 1.0;

  if (numsA && numsB && numsA !== numsB) {
    return 0;
  }

  const setA =
    toksA ||
    new Set(
      ansA
        .split(/\s+/)
        .filter((w) => (w.length > 1 || /\d/.test(w)) && !STOPWORDS.has(w))
        .map(lightStem)
    );
  const setB =
    toksB ||
    new Set(
      ansB
        .split(/\s+/)
        .filter((w) => (w.length > 1 || /\d/.test(w)) && !STOPWORDS.has(w))
        .map(lightStem)
    );
  if (setA.size === 0 || setB.size === 0) return 0;

  // Check substring / initial+surname equivalence like "robert hooke" vs "hooke" or "r hooke"
  if ((ansA.includes(ansB) || ansB.includes(ansA)) && Math.min(ansA.length, ansB.length) >= 4) {
    return 0.88;
  }
  const jac = jaccardSets(setA, setB);
  // For longer prose option answers (paraphrased sentences), blend stemmed overlap with char-3-gram similarity
  if (jac >= 0.15 && setA.size >= 4 && setB.size >= 4) {
    const c3A = buildChar3Grams(Array.from(setA).join(" "));
    const c3B = buildChar3Grams(Array.from(setB).join(" "));
    return Math.max(jac, jac * 0.65 + diceSets(c3A, c3B) * 0.35);
  }
  return jac;
}

function hasAntonymConflict(flagsA: Set<string>, flagsB: Set<string>): boolean {
  for (const [a, b] of ANTONYM_PAIRS) {
    if ((flagsA.has(a) && flagsB.has(b)) || (flagsA.has(b) && flagsB.has(a))) {
      return true;
    }
  }
  return false;
}

function scorePreferenceForRetention(q: DedupQuestionInput): number {
  let score = 0;
  const status = String(q.reviewStatus || "published").toLowerCase();
  if (status === "published") score += 40;
  else if (status === "approved") score += 28;
  else if (status === "pending") score += 12;
  else if (status === "draft") score += 6;
  else if (status === "archived" || status === "rejected") score -= 60;

  const srcClass = String(q.sourceClassification || "").toUpperCase();
  if (srcClass === "VERIFIED") score += 25;
  else if (srcClass === "TEXTBOOK-BASED") score += 18;
  else if (srcClass === "EXTERNALLY SUPPLEMENTED") score += 12;
  else if (srcClass === "AI-GENERATED") score += 4;

  if (q.explanation && q.explanation.trim().length > 25) score += 12;
  if (q.explanation && q.explanation.trim().length > 90) score += 6;
  if (q.diagramUrl) score += 8;
  if (q.courseCode) score += 5;
  if (q.examYear || q.source?.year) score += 5;
  if (q.dedupStatus === "merged_target") score += 15;
  if (q.dedupStatus === "archived_duplicate") score -= 100;
  return score;
}

export function choosePreferredOrder(
  a: DedupQuestionInput,
  b: DedupQuestionInput
): [DedupQuestionInput, DedupQuestionInput] {
  const sa = scorePreferenceForRetention(a);
  const sb = scorePreferenceForRetention(b);
  if (sa > sb) return [a, b];
  if (sb > sa) return [b, a];
  // Prefer older creation timestamp or deterministic id
  const ta = a.createdAt || "9999";
  const tb = b.createdAt || "9999";
  if (ta !== tb) return ta < tb ? [a, b] : [b, a];
  return a.id <= b.id ? [a, b] : [b, a];
}

export function evaluateQuestionPair(
  qA: DedupQuestionInput,
  qB: DedupQuestionInput,
  fA: QuestionFeatures,
  fB: QuestionFeatures,
  idfMap: Map<string, number>,
  thresholds: DedupThresholds = DEFAULT_DEDUP_THRESHOLDS
): DuplicatePairFinding | null {
  const [primary, secondary] = choosePreferredOrder(qA, qB);
  const pf = primary.id === fA.id ? fA : fB;
  const sf = secondary.id === fB.id ? fB : fA;
  const key = canonicalPairKey(primary.id, secondary.id);

  // Guard 0: Different comprehension passages in Use of English
  if (
    pf.passageNormalized.length > 40 &&
    sf.passageNormalized.length > 40 &&
    pf.passageNormalized !== sf.passageNormalized
  ) {
    const pToks = new Set(pf.passageNormalized.split(/\s+/).slice(0, 60));
    const sToks = new Set(sf.passageNormalized.split(/\s+/).slice(0, 60));
    if (jaccardSets(pToks, sToks) < 0.45) {
      return null;
    }
  }

  const sameCourse =
    Boolean(pf.courseNormalized && sf.courseNormalized && pf.courseNormalized === sf.courseNormalized);
  const sameSubject =
    Boolean(pf.subjectNormalized && sf.subjectNormalized && pf.subjectNormalized === sf.subjectNormalized);
  const sameSubjectOrCourse = sameCourse || sameSubject;
  const sameTopic = Boolean(pf.topicNormalized && sf.topicNormalized && pf.topicNormalized === sf.topicNormalized);

  if (!thresholds.crossCourseCheck && !sameSubjectOrCourse) {
    return null;
  }

  // Exact duplicate check
  const exactMatch = Boolean(pf.exactStem && pf.exactStem.length >= 6 && pf.exactStem === sf.exactStem);

  const tokensA = tokenSetFromList(pf.contentTokens);
  const tokensB = tokenSetFromList(sf.contentTokens);
  const lexicalJaccard = jaccardSets(tokensA, tokensB);
  const bigramDice = diceSets(pf.bigrams, sf.bigrams);
  const char3Dice = diceSets(pf.char3Grams, sf.char3Grams);
  const tfidfCos = tfIdfCosine(pf.tokenFreq, sf.tokenFreq, idfMap);

  const optSetA = new Set(pf.optionTextsNormalized);
  const optSetB = new Set(sf.optionTextsNormalized);
  const optionOverlap = optSetA.size > 0 && optSetB.size > 0 ? jaccardSets(optSetA, optSetB) : 0;

  const hasExplicitAnswers = Boolean(pf.resolvedAnswerNormalized && sf.resolvedAnswerNormalized);
  const correctAnswerScore = hasExplicitAnswers
    ? computeAnswerSimilarity(
        pf.resolvedAnswerNormalized,
        sf.resolvedAnswerNormalized,
        pf.resolvedAnswerTokens,
        sf.resolvedAnswerTokens,
        pf.resolvedAnswerNums,
        sf.resolvedAnswerNums
      )
    : 0.5;
  const answerConflict = hasExplicitAnswers && correctAnswerScore < 0.25;

  const explanationOverlap =
    pf.explanationTokens.size > 0 && sf.explanationTokens.size > 0
      ? jaccardSets(pf.explanationTokens, sf.explanationTokens)
      : 0;

  const learningObjectiveOverlap =
    pf.learningObjectiveTokens.size > 0 && sf.learningObjectiveTokens.size > 0
      ? jaccardSets(pf.learningObjectiveTokens, sf.learningObjectiveTokens)
      : 0;
  const bothExplicitObjectives = pf.hasExplicitObjective && sf.hasExplicitObjective;

  // Template skeleton similarity
  const skelSetA = new Set(pf.templateTokens);
  const skelSetB = new Set(sf.templateTokens);
  const skelJaccard = jaccardSets(skelSetA, skelSetB);
  const skelExact = Boolean(
    pf.templateSkeleton && pf.templateSkeleton === sf.templateSkeleton && (pf.slotValues.length > 0 || sf.slotValues.length > 0)
  );
  const slotChanged =
    pf.slotValues.join("|") !== sf.slotValues.join("|") &&
    (pf.slotValues.length > 0 || sf.slotValues.length > 0);
  const templateSimilarity = skelExact ? 1.0 : skelJaccard;

  const polarityConflict = pf.hasNegation !== sf.hasNegation;
  const antonymConflict = hasAntonymConflict(pf.antonymFlags, sf.antonymFlags);

  // Semantic concept score combines weighted canonical token cosine, Jaccard, answer equivalence, options, explanation & learning objective
  const stemConceptScore = Math.max(
    tfidfCos * 0.65 + lexicalJaccard * 0.35,
    lexicalJaccard * 0.55 + bigramDice * 0.45
  );

  let semanticConceptScore = stemConceptScore;
  const objectiveBonus = learningObjectiveOverlap >= 0.45 ? learningObjectiveOverlap * 0.14 : 0;
  if (hasExplicitAnswers) {
    if (correctAnswerScore >= 0.8) {
      semanticConceptScore = Math.min(
        1,
        stemConceptScore * 0.68 +
          correctAnswerScore * 0.2 +
          Math.max(optionOverlap, explanationOverlap) * 0.08 +
          objectiveBonus
      );
    } else if (
      correctAnswerScore >= 0.5 &&
      bothExplicitObjectives &&
      learningObjectiveOverlap >= 0.6 &&
      !polarityConflict &&
      !antonymConflict &&
      (sameSubjectOrCourse || stemConceptScore >= 0.15)
    ) {
      // Strong agreement across answer meaning + explicit learning objective catches heavy paraphrases
      semanticConceptScore = Math.min(
        1,
        Math.max(
          stemConceptScore * 0.4 + correctAnswerScore * 0.4 + learningObjectiveOverlap * 0.35,
          stemConceptScore * 0.62 + correctAnswerScore * 0.22 + objectiveBonus
        )
      );
    } else if (correctAnswerScore >= 0.35 && bothExplicitObjectives && learningObjectiveOverlap >= 0.55) {
      semanticConceptScore = Math.min(
        1,
        stemConceptScore * 0.62 + correctAnswerScore * 0.22 + objectiveBonus
      );
    } else if (answerConflict) {
      // Penalize semantic duplicate confidence when answers materially conflict (unless exact stem match)
      semanticConceptScore = stemConceptScore * (bothExplicitObjectives && learningObjectiveOverlap < 0.2 ? 0.5 : 0.62);
    }
  } else {
    semanticConceptScore = Math.min(1, stemConceptScore * 0.88 + explanationOverlap * 0.08 + objectiveBonus);
  }

  const nearScore = lexicalJaccard * 0.35 + bigramDice * 0.35 + char3Dice * 0.3;
  const overallScore = exactMatch
    ? 1.0
    : Math.max(nearScore, semanticConceptScore, templateSimilarity * (slotChanged ? 0.92 : 0.75));

  const metrics: SimilarityMetrics = {
    overallScore: Number(overallScore.toFixed(4)),
    exactMatch,
    lexicalJaccard: Number(lexicalJaccard.toFixed(4)),
    bigramDice: Number(bigramDice.toFixed(4)),
    semanticConceptScore: Number(semanticConceptScore.toFixed(4)),
    templateSimilarity: Number(templateSimilarity.toFixed(4)),
    optionOverlap: Number(optionOverlap.toFixed(4)),
    correctAnswerScore: Number(correctAnswerScore.toFixed(4)),
    explanationOverlap: Number(explanationOverlap.toFixed(4)),
    learningObjectiveOverlap: Number(learningObjectiveOverlap.toFixed(4)),
    sameSubjectOrCourse,
    sameTopic,
    polarityConflict,
    antonymConflict,
    answerConflict,
  };

  const reasons: string[] = [];

  // 1. Exact duplicate
  if (exactMatch) {
    reasons.push("Normalized question stems match identically after removing punctuation, casing, and formatting.");
    if (hasExplicitAnswers && correctAnswerScore >= 0.8) {
      reasons.push("Resolved correct answers match.");
    } else if (answerConflict) {
      reasons.push("Warning: Identical stems carry conflicting answer keys — verify preferred key before archiving.");
    }
    return {
      pairKey: key,
      primaryId: primary.id,
      secondaryId: secondary.id,
      primaryQuestion: primary,
      secondaryQuestion: secondary,
      category: "exact",
      confidence: 100,
      metrics,
      reasons,
      needsAiVerification: false,
      recommendedAction: answerConflict ? "manual_review" : "archive_secondary",
    };
  }

  // 2. Legitimate variation guards (Negation or Antonym flip)
  if (polarityConflict || antonymConflict) {
    // Only surface as legitimate variation if stems share substantial topic/word overlap
    if (lexicalJaccard >= 0.35 || char3Dice >= 0.45) {
      reasons.push(
        polarityConflict
          ? "Asymmetric negation/exclusion marker detected (e.g. NOT / EXCEPT) — distinct assessment polarity."
          : "Opposing academic/clinical terminology detected (e.g. acidosis vs alkalosis, antonym vs synonym) — valid contrast variation."
      );
      return {
        pairKey: key,
        primaryId: primary.id,
        secondaryId: secondary.id,
        primaryQuestion: primary,
        secondaryQuestion: secondary,
        category: "legitimate_variation",
        confidence: Math.round(overallScore * 100),
        metrics,
        reasons,
        needsAiVerification: false,
        recommendedAction: "keep_both",
      };
    }
    return null;
  }

  // 3. Template duplicate detection (skeleton matches closely & parameterized values differ)
  if (
    slotChanged &&
    (skelExact || templateSimilarity >= thresholds.templateMinScore) &&
    pf.templateTokens.length >= 4
  ) {
    reasons.push(
      `Shares ${(templateSimilarity * 100).toFixed(0)}% structural template skeleton with substituted values/entities (${pf.slotValues.slice(0, 3).join(", ")} vs ${sf.slotValues.slice(0, 3).join(", ")}).`
    );
    return {
      pairKey: key,
      primaryId: primary.id,
      secondaryId: secondary.id,
      primaryQuestion: primary,
      secondaryQuestion: secondary,
      category: "template",
      confidence: Math.min(98, Math.round(templateSimilarity * 100)),
      metrics,
      reasons,
      needsAiVerification: templateSimilarity < 0.9,
      recommendedAction: "manual_review",
    };
  }

  // 4. Near duplicate (high sequence + wording overlap, compatible answer)
  if (nearScore >= thresholds.nearMinScore && !answerConflict) {
    reasons.push(
      `High phrasing and wording similarity (${(nearScore * 100).toFixed(0)}% lexical/sequence match).`
    );
    if (hasExplicitAnswers && correctAnswerScore >= 0.8) {
      reasons.push("Tests the exact same target answer.");
    }
    return {
      pairKey: key,
      primaryId: primary.id,
      secondaryId: secondary.id,
      primaryQuestion: primary,
      secondaryQuestion: secondary,
      category: "near",
      confidence: Math.min(99, Math.round(nearScore * 100)),
      metrics,
      reasons,
      needsAiVerification: false,
      recommendedAction: "archive_secondary",
    };
  }

  // 5. Distinct fact guard: If answers clearly conflict and stem similarity is NOT high enough to suspect a key error
  if (answerConflict && stemConceptScore < 0.72) {
    if (lexicalJaccard >= 0.35 || sameTopic) {
      reasons.push(
        "Shares subject/topic vocabulary but targets a distinct correct answer and factual concept — preserved as legitimate variation."
      );
      return {
        pairKey: key,
        primaryId: primary.id,
        secondaryId: secondary.id,
        primaryQuestion: primary,
        secondaryQuestion: secondary,
        category: "legitimate_variation",
        confidence: Math.round(stemConceptScore * 100),
        metrics,
        reasons,
        needsAiVerification: false,
        recommendedAction: "keep_both",
      };
    }
    return null;
  }

  // 6. Semantic duplicate (paraphrased/reordered wording testing identical fact/answer)
  if (semanticConceptScore >= thresholds.semanticMinScore && !answerConflict) {
    reasons.push(
      `Substantially equivalent conceptual meaning (${(semanticConceptScore * 100).toFixed(0)}% semantic concept score).`
    );
    if (hasExplicitAnswers && correctAnswerScore >= 0.8) {
      reasons.push("Resolves to the same correct answer.");
    }
    if (optionOverlap >= 0.5) {
      reasons.push(`Shares ${(optionOverlap * 100).toFixed(0)}% answer options.`);
    }
    if (explanationOverlap >= 0.4) {
      reasons.push("Explanations cite overlapping core concepts.");
    }
    if (learningObjectiveOverlap >= 0.5) {
      reasons.push("Targets the same learning objective.");
    }
    const borderline = semanticConceptScore < thresholds.semanticMinScore + 0.1;
    return {
      pairKey: key,
      primaryId: primary.id,
      secondaryId: secondary.id,
      primaryQuestion: primary,
      secondaryQuestion: secondary,
      category: "semantic",
      confidence: Math.min(97, Math.round(semanticConceptScore * 100)),
      metrics,
      reasons,
      needsAiVerification: borderline,
      recommendedAction: borderline ? "manual_review" : "merge_and_archive",
    };
  }

  // 7. Conflicting-answer high-stem overlap OR borderline similarity -> Manual Review queue
  if (
    (answerConflict && stemConceptScore >= 0.72) ||
    semanticConceptScore >= thresholds.reviewBandLow ||
    nearScore >= thresholds.reviewBandLow + 0.08
  ) {
    if (answerConflict && stemConceptScore >= 0.72) {
      reasons.push(
        "Very similar question stems have conflicting correct answers — requires manual verification for potential duplicate or key error."
      );
    } else {
      reasons.push(
        `Moderate conceptual overlap (${(Math.max(semanticConceptScore, nearScore) * 100).toFixed(0)}%) — queued for human review.`
      );
    }
    return {
      pairKey: key,
      primaryId: primary.id,
      secondaryId: secondary.id,
      primaryQuestion: primary,
      secondaryQuestion: secondary,
      category: "needs_review",
      confidence: Math.round(Math.max(semanticConceptScore, nearScore, stemConceptScore) * 100),
      metrics,
      reasons,
      needsAiVerification: true,
      recommendedAction: "manual_review",
    };
  }

  return null;
}

/**
 * Builds candidate pair indices (exact stem, discriminative content tokens, template skeleton, answer text)
 * to avoid naive O(N^2) comparisons across large question banks.
 */
function generateCandidatePairs(
  questions: DedupQuestionInput[],
  featuresById: Map<string, QuestionFeatures>
): [number, number][] {
  const bucketMap = new Map<string, number[]>();

  const addBucket = (key: string, idx: number) => {
    if (!key) return;
    const arr = bucketMap.get(key);
    if (arr) {
      arr.push(idx);
    } else {
      bucketMap.set(key, [idx]);
    }
  };

  for (let i = 0; i < questions.length; i++) {
    const f = featuresById.get(questions[i].id)!;
    if (f.exactStem) addBucket(`ex:${f.exactStem}`, i);
    if (f.templateSkeleton) addBucket(`sk:${f.templateSkeleton}`, i);
    if (f.resolvedAnswerNormalized && f.resolvedAnswerNormalized.length >= 3) {
      addBucket(`ans:${f.resolvedAnswerNormalized}`, i);
    }
    const uniqueToks = new Set(f.contentTokens);
    for (const tok of uniqueToks) {
      if (tok === "<WHO>") continue;
      addBucket(`tok:${tok}`, i);
    }
  }

  const pairSeen = new Set<string>();
  const candidates: [number, number][] = [];

  for (const [bKey, indices] of bucketMap.entries()) {
    if (indices.length < 2) continue;
    // Skip hyper-common single tokens (> 250 questions) unless exact or skeleton bucket
    if (bKey.startsWith("tok:") && indices.length > 250) continue;

    for (let a = 0; a < indices.length; a++) {
      for (let b = a + 1; b < indices.length; b++) {
        const i = indices[a];
        const j = indices[b];
        const lo = i < j ? i : j;
        const hi = i < j ? j : i;
        const pId = `${lo}:${hi}`;
        if (!pairSeen.has(pId)) {
          pairSeen.add(pId);
          candidates.push([lo, hi]);
        }
      }
    }
  }

  return candidates;
}

function buildIdfMap(featuresList: QuestionFeatures[]): Map<string, number> {
  const df = new Map<string, number>();
  const N = Math.max(1, featuresList.length);
  for (const f of featuresList) {
    const seen = new Set(f.contentTokens);
    for (const tok of seen) {
      df.set(tok, (df.get(tok) || 0) + 1);
    }
  }
  const idf = new Map<string, number>();
  for (const [tok, count] of df.entries()) {
    idf.set(tok, Math.log((N + 1) / (count + 0.5)) + 1);
  }
  return idf;
}

/**
 * Union-Find clustering over confirmed duplicate categories (exact, near, semantic).
 * Template & legitimate_variation pairs do NOT merge clusters automatically.
 */
export function buildDuplicateClusters(
  questions: DedupQuestionInput[],
  findings: DuplicatePairFinding[]
): { clusters: DuplicateCluster[]; clusterByQuestionId: Record<string, string> } {
  const parent = new Map<string, string>();
  const qById = new Map<string, DedupQuestionInput>();
  for (const q of questions) {
    parent.set(q.id, q.id);
    qById.set(q.id, q);
  }

  const find = (x: string): string => {
    let curr = x;
    while (parent.get(curr) && parent.get(curr) !== curr) {
      curr = parent.get(curr)!;
    }
    let root = curr;
    curr = x;
    while (parent.get(curr) && parent.get(curr) !== root) {
      const next = parent.get(curr)!;
      parent.set(curr, root);
      curr = next;
    }
    return root;
  };

  const clusterFindings = findings.filter(
    (f) => f.category === "exact" || f.category === "near" || f.category === "semantic"
  );

  for (const f of clusterFindings) {
    const ra = find(f.primaryId);
    const rb = find(f.secondaryId);
    if (ra !== rb) {
      const qa = qById.get(ra);
      const qb = qById.get(rb);
      if (qa && qb) {
        const [pref] = choosePreferredOrder(qa, qb);
        parent.set(ra, pref.id);
        parent.set(rb, pref.id);
      } else {
        parent.set(rb, ra);
      }
    }
  }

  const groups = new Map<string, string[]>();
  for (const q of questions) {
    const root = find(q.id);
    const arr = groups.get(root) || [];
    arr.push(q.id);
    groups.set(root, arr);
  }

  const clusters: DuplicateCluster[] = [];
  const clusterByQuestionId: Record<string, string> = {};

  for (const [rootId, members] of groups.entries()) {
    if (members.length < 2) continue;
    const memberSet = new Set(members);
    const relFindings = clusterFindings.filter(
      (f) => memberSet.has(f.primaryId) && memberSet.has(f.secondaryId)
    );
    const hasExact = relFindings.some((f) => f.category === "exact");
    const hasNear = relFindings.some((f) => f.category === "near");
    const category: DuplicateCategory = hasExact ? "exact" : hasNear ? "near" : "semantic";
    const maxScore = relFindings.reduce((mx, f) => Math.max(mx, f.metrics.overallScore), 0);
    const clusterId = `dup_${fastStringHash(rootId)}`;
    const reasons = Array.from(new Set(relFindings.flatMap((f) => f.reasons))).slice(0, 4);

    clusters.push({
      clusterId,
      canonicalId: rootId,
      category,
      memberIds: members,
      maxScore: Number(maxScore.toFixed(4)),
      reasons,
    });

    for (const mId of members) {
      clusterByQuestionId[mId] = clusterId;
    }
  }

  clusters.sort((a, b) => b.memberIds.length - a.memberIds.length || b.maxScore - a.maxScore);
  return { clusters, clusterByQuestionId };
}

export function auditQuestionBank(
  questions: DedupQuestionInput[],
  options?: {
    thresholds?: Partial<DedupThresholds>;
    excludedPairKeys?: Set<string>;
    pairCache?: Map<string, DuplicatePairFinding | null>;
  }
): DedupAuditReport {
  const start = Date.now();
  const thresholds: DedupThresholds = {
    ...DEFAULT_DEDUP_THRESHOLDS,
    ...(options?.thresholds || {}),
  };
  const excluded = options?.excludedPairKeys || new Set<string>();
  const cache = options?.pairCache;

  // Deduplicate by ID first while preserving order
  const uniqueById = new Map<string, DedupQuestionInput>();
  for (const q of questions) {
    if (q && q.id && q.question && !uniqueById.has(q.id)) {
      uniqueById.set(q.id, q);
    }
  }
  const items = Array.from(uniqueById.values());

  const featuresById = new Map<string, QuestionFeatures>();
  const featuresList: QuestionFeatures[] = [];
  for (const q of items) {
    const feat = extractQuestionFeatures(q);
    featuresById.set(q.id, feat);
    featuresList.push(feat);
  }

  const idfMap = buildIdfMap(featuresList);
  const candidates = generateCandidatePairs(items, featuresById);

  const duplicatePairs: DuplicatePairFinding[] = [];
  const legitimateVariations: DuplicatePairFinding[] = [];

  for (const [i, j] of candidates) {
    const qA = items[i];
    const qB = items[j];
    const pKey = canonicalPairKey(qA.id, qB.id);
    if (excluded.has(pKey)) continue;

    const fA = featuresById.get(qA.id)!;
    const fB = featuresById.get(qB.id)!;
    const cacheKey = `${pKey}|${fA.fingerprintHash}|${fB.fingerprintHash}|${thresholds.nearMinScore}|${thresholds.semanticMinScore}|${thresholds.templateMinScore}`;

    let finding: DuplicatePairFinding | null | undefined = cache?.get(cacheKey);
    if (finding === undefined) {
      finding = evaluateQuestionPair(qA, qB, fA, fB, idfMap, thresholds);
      if (cache) cache.set(cacheKey, finding);
    }
    if (!finding) continue;

    if (finding.category === "legitimate_variation") {
      legitimateVariations.push(finding);
    } else {
      duplicatePairs.push(finding);
    }
  }

  const catRank: Record<DuplicateCategory, number> = {
    exact: 5,
    near: 4,
    semantic: 3,
    template: 2,
    needs_review: 1,
    legitimate_variation: 0,
  };

  duplicatePairs.sort(
    (a, b) => catRank[b.category] - catRank[a.category] || b.metrics.overallScore - a.metrics.overallScore
  );

  const { clusters, clusterByQuestionId } = buildDuplicateClusters(items, duplicatePairs);

  const courseBankCount = items.filter((q) => q.bankScope !== "english" && q.subject !== "Use of English").length;
  const englishBankCount = items.length - courseBankCount;

  return {
    auditedAt: new Date().toISOString(),
    durationMs: Date.now() - start,
    totalExamined: items.length,
    courseBankCount,
    englishBankCount,
    exactCount: duplicatePairs.filter((p) => p.category === "exact").length,
    nearCount: duplicatePairs.filter((p) => p.category === "near").length,
    semanticCount: duplicatePairs.filter((p) => p.category === "semantic").length,
    templateCount: duplicatePairs.filter((p) => p.category === "template").length,
    needsReviewCount: duplicatePairs.filter((p) => p.category === "needs_review").length,
    legitimateVariationCount: legitimateVariations.length,
    aiVerifiedCount: 0,
    clusterCount: clusters.length,
    thresholdsUsed: thresholds,
    pairs: duplicatePairs,
    legitimateSamplePairs: legitimateVariations.slice(0, 60),
    clusters,
    clusterByQuestionId,
  };
}

export type ImportClassification =
  | "new"
  | "exact"
  | "near"
  | "semantic"
  | "template"
  | "needs_review"
  | "legitimate_variation";

export interface ImportRowMatch {
  matchedId: string;
  matchedSource: "database" | "uploaded_file";
  matchedRowNumber?: number;
  matchedQuestion: string;
  matchedCourseOrSubject?: string;
  matchedAnswer?: string;
  category: DuplicateCategory;
  confidence: number;
  reasons: string[];
  metrics: SimilarityMetrics;
}

export interface AnalyzedImportItem {
  tempId: string;
  rowNumber: number;
  classification: ImportClassification;
  bestMatch: ImportRowMatch | null;
  shouldBlockByDefault: boolean;
}

/**
 * Analyzes incoming import questions against existing DB questions AND earlier rows in the same file.
 */
export function analyzeImportBatch(
  incomingItems: (DedupQuestionInput & { rowNumber: number })[],
  existingQuestions: DedupQuestionInput[],
  options?: {
    thresholds?: Partial<DedupThresholds>;
    excludedPairKeys?: Set<string>;
  }
): {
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
} {
  const thresholds: DedupThresholds = {
    ...DEFAULT_DEDUP_THRESHOLDS,
    ...(options?.thresholds || {}),
  };
  const excluded = options?.excludedPairKeys || new Set<string>();

  const existingFeats = existingQuestions.map((q) => ({
    q,
    f: extractQuestionFeatures(q),
  }));
  const incomingFeats = incomingItems.map((q) => ({
    q,
    f: extractQuestionFeatures(q),
  }));

  const idfMap = buildIdfMap([
    ...existingFeats.map((x) => x.f),
    ...incomingFeats.map((x) => x.f),
  ]);

  // Build inverted index over existing questions + dynamically added accepted incoming rows
  const tokenIndex = new Map<string, { q: DedupQuestionInput; f: QuestionFeatures; source: "database" | "uploaded_file"; rowNumber?: number }[]>();

  const indexRecord = (rec: { q: DedupQuestionInput; f: QuestionFeatures; source: "database" | "uploaded_file"; rowNumber?: number }) => {
    const keys: string[] = [];
    if (rec.f.exactStem) keys.push(`ex:${rec.f.exactStem}`);
    if (rec.f.templateSkeleton) keys.push(`sk:${rec.f.templateSkeleton}`);
    if (rec.f.resolvedAnswerNormalized && rec.f.resolvedAnswerNormalized.length >= 3) {
      keys.push(`ans:${rec.f.resolvedAnswerNormalized}`);
    }
    for (const tok of new Set(rec.f.contentTokens)) {
      if (tok === "<WHO>") continue;
      keys.push(`tok:${tok}`);
    }
    for (const k of keys) {
      const list = tokenIndex.get(k);
      if (list) list.push(rec);
      else tokenIndex.set(k, [rec]);
    }
  };

  for (const item of existingFeats) {
    indexRecord({ ...item, source: "database" });
  }

  const catPriority: Record<DuplicateCategory, number> = {
    exact: 5,
    near: 4,
    semantic: 3,
    template: 2,
    needs_review: 1,
    legitimate_variation: 0,
  };

  const results: AnalyzedImportItem[] = [];

  for (const inc of incomingFeats) {
    const lookupKeys: string[] = [];
    if (inc.f.exactStem) lookupKeys.push(`ex:${inc.f.exactStem}`);
    if (inc.f.templateSkeleton) lookupKeys.push(`sk:${inc.f.templateSkeleton}`);
    if (inc.f.resolvedAnswerNormalized && inc.f.resolvedAnswerNormalized.length >= 3) {
      lookupKeys.push(`ans:${inc.f.resolvedAnswerNormalized}`);
    }
    for (const tok of new Set(inc.f.contentTokens)) {
      if (tok === "<WHO>") continue;
      lookupKeys.push(`tok:${tok}`);
    }

    const candidateMap = new Map<string, { q: DedupQuestionInput; f: QuestionFeatures; source: "database" | "uploaded_file"; rowNumber?: number }>();
    for (const k of lookupKeys) {
      const list = tokenIndex.get(k);
      if (!list) continue;
      if (k.startsWith("tok:") && list.length > 250) continue;
      for (const entry of list) {
        if (!candidateMap.has(entry.q.id)) {
          candidateMap.set(entry.q.id, entry);
        }
      }
    }

    let bestFinding: DuplicatePairFinding | null = null;
    let bestTarget: { q: DedupQuestionInput; source: "database" | "uploaded_file"; rowNumber?: number } | null = null;

    for (const cand of candidateMap.values()) {
      const pKey = canonicalPairKey(inc.q.id, cand.q.id);
      if (excluded.has(pKey)) continue;
      const finding = evaluateQuestionPair(inc.q, cand.q, inc.f, cand.f, idfMap, thresholds);
      if (!finding) continue;
      if (
        !bestFinding ||
        catPriority[finding.category] > catPriority[bestFinding.category] ||
        (catPriority[finding.category] === catPriority[bestFinding.category] &&
          finding.metrics.overallScore > bestFinding.metrics.overallScore)
      ) {
        bestFinding = finding;
        bestTarget = cand;
      }
    }

    let classification: ImportClassification = "new";
    let bestMatch: ImportRowMatch | null = null;
    let shouldBlockByDefault = false;

    if (bestFinding && bestTarget) {
      classification = bestFinding.category;
      shouldBlockByDefault =
        bestFinding.category === "exact" ||
        bestFinding.category === "near" ||
        bestFinding.category === "semantic" ||
        bestFinding.category === "template" ||
        bestFinding.category === "needs_review";
      bestMatch = {
        matchedId: bestTarget.q.id,
        matchedSource: bestTarget.source,
        matchedRowNumber: bestTarget.rowNumber,
        matchedQuestion: bestTarget.q.question,
        matchedCourseOrSubject: bestTarget.q.courseCode || bestTarget.q.subject,
        matchedAnswer: resolveCorrectAnswerText(bestTarget.q),
        category: bestFinding.category,
        confidence: bestFinding.confidence,
        reasons: bestFinding.reasons,
        metrics: bestFinding.metrics,
      };
    }

    results.push({
      tempId: inc.q.id,
      rowNumber: inc.q.rowNumber,
      classification,
      bestMatch,
      shouldBlockByDefault,
    });

    // Also add incoming row to index so subsequent rows inside the same file catch intra-batch duplicates
    indexRecord({
      q: inc.q,
      f: inc.f,
      source: "uploaded_file",
      rowNumber: inc.q.rowNumber,
    });
  }

  return {
    results,
    counts: {
      total: results.length,
      newCount: results.filter((r) => r.classification === "new").length,
      exactCount: results.filter((r) => r.classification === "exact").length,
      nearCount: results.filter((r) => r.classification === "near").length,
      semanticCount: results.filter((r) => r.classification === "semantic").length,
      templateCount: results.filter((r) => r.classification === "template").length,
      needsReviewCount: results.filter((r) => r.classification === "needs_review").length,
      legitimateVariationCount: results.filter((r) => r.classification === "legitimate_variation").length,
    },
  };
}

/**
 * Runtime session-diversity filter used by CBT Examination Centre, Past Questions,
 * and Challenge Arena: ensures at most one question per duplicate cluster or
 * equivalent semantic/template concept appears inside a single session, while
 * preserving legitimate topic variations and never modifying stored question records.
 */
export function selectDiverseQuestionsForSession<T extends DedupQuestionInput>(
  pool: T[],
  thresholds: Partial<DedupThresholds> = {}
): T[] {
  if (pool.length <= 1) return [...pool];
  const mergedThresholds: DedupThresholds = {
    ...DEFAULT_DEDUP_THRESHOLDS,
    ...thresholds,
  };

  const kept: T[] = [];
  const keptFeats: QuestionFeatures[] = [];
  const usedClusterIds = new Set<string>();
  const usedExactStems = new Set<string>();
  const idfMap = buildIdfMap(pool.map(extractQuestionFeatures));

  for (const q of pool) {
    if (q.dedupStatus === "archived_duplicate" || q.reviewStatus === "archived") continue;
    if (q.dedupClusterId && usedClusterIds.has(q.dedupClusterId)) continue;

    const feat = extractQuestionFeatures(q);
    if (!feat.exactStem || usedExactStems.has(feat.exactStem)) continue;

    let conflictsWithSelected = false;
    for (let i = 0; i < kept.length; i++) {
      const finding = evaluateQuestionPair(kept[i], q, keptFeats[i], feat, idfMap, mergedThresholds);
      if (
        finding &&
        (finding.category === "exact" ||
          finding.category === "near" ||
          finding.category === "semantic" ||
          (finding.category === "template" &&
            (!finding.metrics.answerConflict || finding.metrics.optionOverlap >= 0.25)))
      ) {
        conflictsWithSelected = true;
        break;
      }
    }
    if (conflictsWithSelected) continue;

    if (q.dedupClusterId) usedClusterIds.add(q.dedupClusterId);
    usedExactStems.add(feat.exactStem);
    kept.push(q);
    keptFeats.push(feat);
  }

  return kept;
}
