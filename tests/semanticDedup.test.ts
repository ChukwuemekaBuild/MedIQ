import assert from "node:assert/strict";
import {
  DedupQuestionInput,
  analyzeImportBatch,
  auditQuestionBank,
  canonicalPairKey,
  choosePreferredOrder,
  evaluateQuestionPair,
  extractQuestionFeatures,
  selectDiverseQuestionsForSession,
} from "../shared/semanticDedup";
import { createCbtSession, CbtCandidateQuestion } from "../server/cbtEngine";
import {
  getDedupSettings,
  removeDedupExclusion,
  runServerAudit,
  runServerImportAnalysis,
  saveDedupSettings,
  upsertDedupExclusion,
  filterGeneratedQuestionsSemantically,
} from "../server/dedupEngine";

function buildIdfStub(items: DedupQuestionInput[]) {
  const feats = items.map(extractQuestionFeatures);
  const df = new Map<string, number>();
  for (const f of feats) {
    for (const tok of new Set(f.contentTokens)) {
      df.set(tok, (df.get(tok) || 0) + 1);
    }
  }
  const n = Math.max(1, items.length);
  const idf = new Map<string, number>();
  for (const [t, c] of df.entries()) {
    idf.set(t, Math.log((n + 1) / (c + 1)) + 1);
  }
  return { feats, idf };
}

async function runAllTests() {
  // 1. Exact duplicate detection (ignoring case, punctuation, numbering)
  const exactA: DedupQuestionInput = {
    id: "ex-1",
    question: "1. Who discovered the cell?",
    option_a: "Robert Hooke",
    option_b: "Louis Pasteur",
    option_c: "Gregor Mendel",
    option_d: "Charles Darwin",
    correct_answer: "A",
    subject: "Biology",
    topic: "Cell Biology",
  };
  const exactB: DedupQuestionInput = {
    ...exactA,
    id: "ex-2",
    question: "  who   discovered the cell ",
  };
  {
    const { feats, idf } = buildIdfStub([exactA, exactB]);
    const res = evaluateQuestionPair(exactA, exactB, feats[0], feats[1], idf);
    assert.ok(res);
    assert.equal(res.category, "exact");
    assert.equal(res.confidence, 100);
  }

  // 2. Near duplicate detection (minor wording/reordering changes)
  const nearA: DedupQuestionInput = {
    id: "nr-1",
    question: "Which cellular organelle is responsible for ATP synthesis during aerobic respiration?",
    option_a: "Ribosome",
    option_b: "Mitochondrion",
    option_c: "Lysosome",
    option_d: "Golgi apparatus",
    correct_answer: "B",
    subject: "Biology",
    topic: "Cell Biology",
  };
  const nearB: DedupQuestionInput = {
    ...nearA,
    id: "nr-2",
    question: "During aerobic respiration, which cellular organelle is responsible for ATP synthesis?",
  };
  {
    const { feats, idf } = buildIdfStub([nearA, nearB]);
    const res = evaluateQuestionPair(nearA, nearB, feats[0], feats[1], idf);
    assert.ok(res);
    assert.ok(res.category === "near" || res.category === "semantic");
    assert.ok(res.confidence >= 75);
  }

  // 3. Semantic duplicates — exact 4 canonical cell-discovery prompt examples
  const cellQuestions: DedupQuestionInput[] = [
    {
      id: "cell-1",
      question: "Who discovered the cell?",
      option_a: "Robert Hooke",
      option_b: "Antonie van Leeuwenhoek",
      option_c: "Matthias Schleiden",
      option_d: "Theodor Schwann",
      correct_answer: "A",
      subject: "Biology",
      topic: "Cell Theory",
      explanation: "Robert Hooke coined the term cell in 1665 while examining cork tissue.",
    },
    {
      id: "cell-2",
      question: "Identify the scientist who discovered the cell.",
      option_a: "Robert Hooke",
      option_b: "Louis Pasteur",
      option_c: "Rudolf Virchow",
      option_d: "Robert Brown",
      correct_answer: "A",
      subject: "Biology",
      topic: "Cell Theory",
      explanation: "Hooke discovered cells in thin slices of cork.",
    },
    {
      id: "cell-3",
      question: "The discovery of the cell is credited to whom?",
      option_a: "Charles Darwin",
      option_b: "Robert Hooke",
      option_c: "Gregor Mendel",
      option_d: "Carl Linnaeus",
      correct_answer: "B",
      subject: "Biology",
      topic: "Cell Theory",
    },
    {
      id: "cell-4",
      question: "Which scientist first observed cells?",
      option_a: "Robert Hooke",
      option_b: "Alexander Fleming",
      option_c: "Edward Jenner",
      option_d: "Watson and Crick",
      correct_answer: "A",
      subject: "Biology",
      topic: "Cell Theory",
    },
  ];
  {
    const report = auditQuestionBank(cellQuestions);
    assert.equal(report.clusters.length, 1, `Expected all 4 cell questions in 1 cluster, got ${report.clusters.length}`);
    assert.equal(report.clusters[0].memberIds.length, 4);
    assert.ok(report.pairs.length >= 3, "Expected semantic/near duplicate pairs across all 4 phrasings");
    for (const p of report.pairs) {
      assert.ok(
        p.category === "semantic" || p.category === "near" || p.category === "exact",
        `Unexpected category ${p.category} for cell discovery pair`
      );
    }
  }

  // 4. Template duplicate detection (swapped numeric/entity slots)
  const tmplA: DedupQuestionInput = {
    id: "tmp-1",
    question: "Calculate the kinetic energy of a 4 kg mass moving at 6 m/s.",
    option_a: "72 J",
    option_b: "24 J",
    option_c: "12 J",
    option_d: "36 J",
    correct_answer: "A",
    subject: "Physics",
    topic: "Mechanics",
  };
  const tmplB: DedupQuestionInput = {
    id: "tmp-2",
    question: "Calculate the kinetic energy of a 8 kg mass moving at 10 m/s.",
    option_a: "400 J",
    option_b: "80 J",
    option_c: "160 J",
    option_d: "200 J",
    correct_answer: "A",
    subject: "Physics",
    topic: "Mechanics",
  };
  {
    const { feats, idf } = buildIdfStub([tmplA, tmplB]);
    const res = evaluateQuestionPair(tmplA, tmplB, feats[0], feats[1], idf);
    assert.ok(res);
    assert.equal(res.category, "template");
  }

  // 5. False-positive prevention: related topic questions testing distinct facts
  const distinctA: DedupQuestionInput = {
    id: "dist-1",
    question: "Which organelle synthesizes polypeptides on mRNA templates during translation?",
    option_a: "Ribosome",
    option_b: "Lysosome",
    option_c: "Peroxisome",
    option_d: "Centrosome",
    correct_answer: "A",
    subject: "Biology",
    topic: "Cell Biology",
  };
  const distinctB: DedupQuestionInput = {
    id: "dist-2",
    question: "Which organelle modifies, sorts, and packages proteins in vesicles for secretion?",
    option_a: "Ribosome",
    option_b: "Golgi apparatus",
    option_c: "Nucleolus",
    option_d: "Vacuole",
    correct_answer: "B",
    subject: "Biology",
    topic: "Cell Biology",
  };
  {
    const { feats, idf } = buildIdfStub([distinctA, distinctB]);
    const res = evaluateQuestionPair(distinctA, distinctB, feats[0], feats[1], idf);
    assert.ok(!res || res.category === "legitimate_variation", "Distinct organelle questions must never be flagged as duplicate");
  }

  // 6. Negation / polarity flips & opposing clinical/academic concepts
  const posQ: DedupQuestionInput = {
    id: "pol-1",
    question: "Which of the following is a primary metabolic function of the human liver?",
    option_a: "Gluconeogenesis",
    option_b: "Erythropoietin secretion",
    option_c: "Surfactant synthesis",
    option_d: "Insulin release",
    correct_answer: "A",
    subject: "Physiology",
    topic: "GI Physiology",
  };
  const negQ: DedupQuestionInput = {
    id: "pol-2",
    question: "Which of the following is NOT a primary metabolic function of the human liver?",
    option_a: "Gluconeogenesis",
    option_b: "Bile production",
    option_c: "Insulin release",
    option_d: "Urea cycle",
    correct_answer: "C",
    subject: "Physiology",
    topic: "GI Physiology",
  };
  const acidosisQ: DedupQuestionInput = {
    id: "ant-1",
    question: "Which arterial blood gas profile characterizes uncompensated metabolic acidosis?",
    option_a: "Low pH and low HCO3-",
    option_b: "High pH and high HCO3-",
    option_c: "Low pH and high PaCO2",
    option_d: "High pH and low PaCO2",
    correct_answer: "A",
    subject: "Pathology",
    topic: "Acid-Base",
  };
  const alkalosisQ: DedupQuestionInput = {
    id: "ant-2",
    question: "Which arterial blood gas profile characterizes uncompensated metabolic alkalosis?",
    option_a: "Low pH and low HCO3-",
    option_b: "High pH and high HCO3-",
    option_c: "Low pH and high PaCO2",
    option_d: "High pH and low PaCO2",
    correct_answer: "B",
    subject: "Pathology",
    topic: "Acid-Base",
  };
  {
    const { feats, idf } = buildIdfStub([posQ, negQ, acidosisQ, alkalosisQ]);
    const polFinding = evaluateQuestionPair(posQ, negQ, feats[0], feats[1], idf);
    assert.ok(polFinding);
    assert.equal(polFinding.category, "legitimate_variation");
    assert.equal(polFinding.metrics.polarityConflict, true);

    const antFinding = evaluateQuestionPair(acidosisQ, alkalosisQ, feats[2], feats[3], idf);
    assert.ok(antFinding);
    assert.equal(antFinding.category, "legitimate_variation");
    assert.equal(antFinding.metrics.antonymConflict, true);
  }

  // 7. Distinct answer numeric/entity variations allowed in runtime exam sessions
  const phAcid: DedupQuestionInput = {
    id: "num-1",
    question: "What is the pH of an aqueous solution containing 0.001 M HCl at 25 C?",
    option_a: "pH 3",
    option_b: "pH 5",
    option_c: "pH 7",
    option_d: "pH 11",
    correct_answer: "A",
    subject: "Chemistry",
    topic: "Acids and Bases",
  };
  const phAcid2: DedupQuestionInput = {
    id: "num-2",
    question: "What is the pH of an aqueous solution containing 0.00001 M HCl at 25 C?",
    option_a: "pH 1",
    option_b: "pH 2",
    option_c: "pH 5",
    option_d: "pH 9",
    correct_answer: "C",
    subject: "Chemistry",
    topic: "Acids and Bases",
  };
  {
    const diverseNums = selectDiverseQuestionsForSession([phAcid, phAcid2]);
    assert.equal(diverseNums.length, 2, "Distinct-answer numerical variations should coexist in runtime session");
  }

  // 8. Upload & batch import protection (DB match + intra-file match + exclusions)
  {
    const incoming = [
      { ...cellQuestions[1], id: "imp-1", rowNumber: 2 }, // Semantic match against cell-1 in DB
      {
        id: "imp-2",
        rowNumber: 3,
        question: "What enzyme unwinds the DNA double helix ahead of the replication fork?",
        option_a: "Helicase",
        option_b: "Ligase",
        option_c: "Primase",
        option_d: "Polymerase I",
        correct_answer: "A",
        subject: "Biology",
        topic: "Molecular Genetics",
      },
      {
        id: "imp-3",
        rowNumber: 4,
        question: "Identify the enzyme responsible for unwinding the DNA double helix during replication.",
        option_a: "DNA helicase",
        option_b: "RNA primase",
        option_c: "DNA ligase",
        option_d: "Topoisomerase",
        correct_answer: "A",
        subject: "Biology",
        topic: "Molecular Genetics",
      },
    ];
    const batchRes = analyzeImportBatch(incoming, [cellQuestions[0]]);
    assert.equal(batchRes.results[0].shouldBlockByDefault, true);
    assert.equal(batchRes.results[0].bestMatch?.matchedSource, "database");
    assert.equal(batchRes.results[1].classification, "new");
    assert.equal(batchRes.results[2].shouldBlockByDefault, true);
    assert.equal(batchRes.results[2].bestMatch?.matchedSource, "uploaded_file");

    const excludedSet = new Set([canonicalPairKey("imp-1", "cell-1")]);
    const overriddenRes = analyzeImportBatch([incoming[0]], [cellQuestions[0]], {
      excludedPairKeys: excludedSet,
    });
    assert.equal(overriddenRes.results[0].classification, "new");
  }

  // 9. Admin preference order, server dedupEngine exclusions & settings
  {
    const draftAi: DedupQuestionInput = {
      ...cellQuestions[1],
      reviewStatus: "draft",
      sourceClassification: "AI-GENERATED",
      explanation: "",
    };
    const publishedVerified: DedupQuestionInput = {
      ...cellQuestions[0],
      reviewStatus: "published",
      sourceClassification: "VERIFIED",
    };
    const [preferred] = choosePreferredOrder(draftAi, publishedVerified);
    assert.equal(preferred.id, publishedVerified.id);

    const prevSettings = getDedupSettings();
    const updated = saveDedupSettings({ semanticMinScore: 0.64 });
    assert.equal(updated.semanticMinScore, 0.64);
    saveDedupSettings(prevSettings);

    const excl = upsertDedupExclusion({
      primaryId: "cell-1",
      secondaryId: "cell-2",
      decision: "not_duplicate",
      reason: "Test exclusion",
      decidedBy: "test-runner",
    });
    const serverAudit = await runServerAudit({
      questions: [cellQuestions[0], cellQuestions[1]],
      runAiCheck: false,
      actorEmail: "test-runner",
    });
    assert.equal(serverAudit.pairs.length, 0, "Excluded pair should not appear in server audit");
    removeDedupExclusion(excl.pairKey);

    const serverImport = await runServerImportAnalysis({
      incomingItems: [{ ...cellQuestions[2], id: "srv-imp-1", rowNumber: 2 }],
      existingQuestions: [cellQuestions[0]],
      runAiCheck: false,
    });
    assert.equal(serverImport.results[0].shouldBlockByDefault, true);

    const genFiltered = filterGeneratedQuestionsSemantically([cellQuestions[0], cellQuestions[1]]);
    assert.equal(genFiltered.length, 1, "AI generator semantic filter should drop paraphrased duplicates");
  }

  // 10 & 11. Runtime CBT session diversity + archived duplicate exclusion (historical attempts preserved)
  {
    const cbtPool: CbtCandidateQuestion[] = [
      ...cellQuestions.map((c, idx) => ({
        id: c.id,
        question: c.question,
        option_a: c.option_a!,
        option_b: c.option_b!,
        option_c: c.option_c!,
        option_d: c.option_d!,
        correct_answer: c.correct_answer!,
        subject: "Biology",
        topic: "Cell Theory",
        difficulty: "Medium",
        reviewStatus: idx === 3 ? "archived" : "published",
        dedupStatus: idx === 3 ? "archived_duplicate" : "unique",
        dedupClusterId: "clu_cell_discovery",
      })),
      {
        id: "bio-unique-1",
        question: "Which organelle synthesizes ribosomal RNA (rRNA)?",
        option_a: "Nucleolus",
        option_b: "Golgi body",
        option_c: "Lysosome",
        option_d: "Centriole",
        correct_answer: "A",
        subject: "Biology",
        topic: "Cell Biology",
        difficulty: "Medium",
        reviewStatus: "published",
      },
      {
        id: "bio-unique-2",
        question: "What phase of mitosis involves separation of sister chromatids toward opposite poles?",
        option_a: "Prophase",
        option_b: "Metaphase",
        option_c: "Anaphase",
        option_d: "Telophase",
        correct_answer: "C",
        subject: "Biology",
        topic: "Cell Division",
        difficulty: "Medium",
        reviewStatus: "published",
      },
    ];

    const sess = createCbtSession({
      userId: "student-dedup-test",
      sessionType: "cbt",
      mode: "Timed CBT",
      requestedCount: 10,
      candidateQuestions: cbtPool,
    });
    assert.ok(sess.session);
    const chosenIds = sess.session.questions.map((q) => q.id);
    assert.ok(!chosenIds.includes("cell-4"), "Archived duplicate must never be served to students");
    const cellSelectedCount = chosenIds.filter((id) => id.startsWith("cell-")).length;
    assert.equal(cellSelectedCount, 1, "At most one representative from semantic cluster should appear in a CBT session");
    assert.equal(sess.session.selectedCount, 3, "Session should include 1 cell representative + 2 distinct Biology questions");
  }

  // 12. Performance benchmark on 600 questions (< 1000ms)
  {
    const topics = ["Cardiology", "Neuroanatomy", "Biochemistry", "Pharmacology", "Immunology", "Genetics"];
    const verbs = ["activates", "inhibits", "regulates", "catalyzes", "transports", "binds"];
    const nouns = ["receptor", "enzyme", "channel", "pathway", "hormone", "cofactor"];
    const largePool: DedupQuestionInput[] = [];
    for (let i = 0; i < 600; i++) {
      const t = topics[i % topics.length];
      const v = verbs[(i * 3) % verbs.length];
      const n = nouns[(i * 7) % nouns.length];
      largePool.push({
        id: `bench-${i}`,
        question: `Case ${i}: Which mechanism in ${t} specifically ${v} target molecule M${i} via ${n} complex C${i % 40}?`,
        option_a: `Mechanism Alpha-${i}`,
        option_b: `Mechanism Beta-${i}`,
        option_c: `Mechanism Gamma-${i}`,
        option_d: `Mechanism Delta-${i}`,
        correct_answer: "A",
        subject: t,
        topic: t,
      });
    }
    // Inject a known semantic duplicate pair at index 599
    largePool[598] = { ...cellQuestions[0], id: "bench-cell-a" };
    largePool[599] = { ...cellQuestions[2], id: "bench-cell-b" };

    const t0 = Date.now();
    const perfReport = auditQuestionBank(largePool);
    const elapsed = Date.now() - t0;
    assert.ok(elapsed < 1000, `Expected 600-question audit in < 1000ms, took ${elapsed}ms`);
    assert.ok(
      perfReport.pairs.some(
        (p) =>
          (p.primaryId === "bench-cell-a" && p.secondaryId === "bench-cell-b") ||
          (p.primaryId === "bench-cell-b" && p.secondaryId === "bench-cell-a")
      ),
      "Benchmark should still accurately detect semantic duplicate inside 600-question corpus"
    );
    console.log(`600-question semantic audit benchmark completed in ${elapsed}ms.`);
  }

  // 13. BIO101 20x Finch Natural Selection Regression (#71-90 clones -> 1 cluster, repeated import blocked, CBT emits max 1)
  {
    const finchCopies: DedupQuestionInput[] = Array.from({ length: 20 }, (_, i) => ({
      id: `bio101_finch_${71 + i}`,
      question:
        i % 3 === 0
          ? `#${71 + i}. How does natural selection explain the variation in beak sizes among Darwin's finches on the Galapagos Islands?`
          : i % 3 === 1
          ? `How does natural selection explain the variation in beak sizes among Darwin's finches on the Galapagos Islands?`
          : `Item ${71 + i}: How does natural selection explain the variation in beak sizes among Darwin's finches on the Galapagos Islands`,
      option_a: "Finches with beak shapes suited to available food sources survive and reproduce more successfully",
      option_b: "Finches intentionally stretch their beaks during their lifetime and pass acquired traits directly",
      option_c: "Random mutations stop occurring once islands are colonized",
      option_d: "All finches develop identical beaks regardless of diet",
      correct_answer: "A",
      subject: "Biology",
      courseCode: "BIO101",
      topic: "Evolution & Natural Selection",
      learningObjective: "Explain differential survival and beak adaptation in Darwin's finches",
      reviewStatus: "published",
      bankScope: "course",
    }));

    const audit = auditQuestionBank(finchCopies);
    assert.equal(audit.clusters.length, 1, `Expected 20 finch copies in 1 cluster, got ${audit.clusters.length}`);
    assert.equal(audit.clusters[0].memberIds.length, 20);

    // Repeated batch import of the same 20 finch copies must block 100% of them
    const reimportRes = analyzeImportBatch(
      finchCopies.map((q, idx) => ({ ...q, id: `reimp_${idx}`, rowNumber: idx + 1 })),
      [finchCopies[0]]
    );
    assert.equal(reimportRes.counts.newCount, 0);
    assert.equal(reimportRes.counts.exactCount, 20);
    assert.ok(reimportRes.results.every((r) => r.shouldBlockByDefault));

    // Runtime CBT & Past Questions must never repeat any of the 20 copies in one session
    const cbtFinchPool: CbtCandidateQuestion[] = finchCopies.map((q) => ({
      id: q.id,
      question: q.question,
      option_a: q.option_a!,
      option_b: q.option_b!,
      option_c: q.option_c!,
      option_d: q.option_d!,
      correct_answer: q.correct_answer!,
      subject: "Biology",
      courseCode: "BIO101",
      topic: q.topic!,
      difficulty: "Medium",
      reviewStatus: "published",
    }));
    const sess = createCbtSession({
      userId: "student-bio101-test",
      sessionType: "cbt",
      mode: "Timed CBT",
      requestedCount: 15,
      candidateQuestions: cbtFinchPool,
    });
    assert.ok(sess.session);
    assert.equal(sess.session.selectedCount, 1, "CBT session must emit at most 1 finch question even if 20 exist in DB");
    assert.equal(selectDiverseQuestionsForSession(finchCopies).length, 1);
  }

  // 14. Paraphrased Finch Natural Selection Repetition (semantic duplicate)
  {
    const finchOrig: DedupQuestionInput = {
      id: "finch-sem-1",
      question: "How does natural selection explain the variation in beak sizes among Darwin's finches on the Galapagos Islands?",
      option_a: "Finches whose beak morphology matches local seed availability have higher survival and reproductive success",
      option_b: "Finches consciously alter their beaks to eat larger seeds",
      option_c: "Galapagos islands have zero environmental variation",
      option_d: "Genetic drift removes all beak variation within one generation",
      correct_answer: "A",
      subject: "Biology",
      courseCode: "BIO101",
      topic: "Evolution",
      learningObjective: "Explain adaptive beak divergence in Darwin's finches via natural selection",
    };
    const finchParaphrase: DedupQuestionInput = {
      id: "finch-sem-2",
      question: "Which evolutionary mechanism accounts for why Galapagos finch populations evolved different beak depths suited to available seeds?",
      option_a: "Differential survival and reproduction of finches with beak traits matched to available food",
      option_b: "Inheritance of acquired beak stretching during a single bird's lifetime",
      option_c: "Complete absence of selective pressure on island birds",
      option_d: "Artificial breeding by early sailors",
      correct_answer: "A",
      subject: "Biology",
      courseCode: "BIO101",
      topic: "Evolution",
      learningObjective: "Explain adaptive beak divergence in Darwin's finches via natural selection",
    };
    const { feats, idf } = buildIdfStub([finchOrig, finchParaphrase]);
    const res = evaluateQuestionPair(finchOrig, finchParaphrase, feats[0], feats[1], idf);
    assert.ok(res);
    assert.ok(
      res.category === "semantic" || res.category === "near",
      `Expected paraphrased finch natural-selection pair to be semantic/near, got ${res.category}`
    );
  }

  // 15. Repeated Taxonomy Question Templates (rank swap + binomial/organism swap)
  {
    const taxRank1: DedupQuestionInput = {
      id: "tax-rank-1",
      question: "Which taxonomic rank lies directly below family in the Linnaean classification system?",
      option_a: "Genus",
      option_b: "Order",
      option_c: "Class",
      option_d: "Phylum",
      correct_answer: "A",
      subject: "Biology",
      courseCode: "BIO101",
      topic: "Taxonomy",
    };
    const taxRank2: DedupQuestionInput = {
      id: "tax-rank-2",
      question: "Which taxonomic rank lies directly below order in the Linnaean classification system?",
      option_a: "Family",
      option_b: "Genus",
      option_c: "Class",
      option_d: "Species",
      correct_answer: "A",
      subject: "Biology",
      courseCode: "BIO101",
      topic: "Taxonomy",
    };
    const taxOrg1: DedupQuestionInput = {
      id: "tax-org-1",
      question: "What is the phylum classification of earthworm in modern taxonomy?",
      option_a: "Annelida",
      option_b: "Arthropoda",
      option_c: "Mollusca",
      option_d: "Chordata",
      correct_answer: "A",
      subject: "Biology",
      courseCode: "BIO101",
      topic: "Taxonomy",
    };
    const taxOrg2: DedupQuestionInput = {
      id: "tax-org-2",
      question: "What is the phylum classification of cockroach in modern taxonomy?",
      option_a: "Arthropoda",
      option_b: "Annelida",
      option_c: "Mollusca",
      option_d: "Nematoda",
      correct_answer: "A",
      subject: "Biology",
      courseCode: "BIO101",
      topic: "Taxonomy",
    };
    const { feats, idf } = buildIdfStub([taxRank1, taxRank2, taxOrg1, taxOrg2]);
    const rankRes = evaluateQuestionPair(taxRank1, taxRank2, feats[0], feats[1], idf);
    assert.ok(rankRes);
    assert.equal(rankRes.category, "template", `Expected rank swap taxonomy pair to be template, got ${rankRes.category}`);

    const orgRes = evaluateQuestionPair(taxOrg1, taxOrg2, feats[2], feats[3], idf);
    assert.ok(orgRes);
    assert.equal(orgRes.category, "template", `Expected organism swap taxonomy pair to be template, got ${orgRes.category}`);
  }

  // 16. Legitimate distinct concepts preserved even within same Biology / Evolution / Taxonomy topic
  {
    const finchBeakConcept: DedupQuestionInput = {
      id: "bio-legit-1",
      question: "How does natural selection explain the variation in beak sizes among Darwin's finches?",
      option_a: "Differential survival based on seed-cracking efficiency",
      option_b: "Voluntary beak growth",
      option_c: "Identical diets across islands",
      option_d: "Lack of heritable traits",
      correct_answer: "A",
      subject: "Biology",
      courseCode: "BIO101",
      topic: "Evolution",
      learningObjective: "Explain differential survival and beak adaptation in Darwin's finches",
    };
    const finchIsolationConcept: DedupQuestionInput = {
      id: "bio-legit-2",
      question: "Which geographic process prevented gene flow between finch populations on separated Galapagos islands during allopatric speciation?",
      option_a: "Ocean barriers isolating island subpopulations",
      option_b: "Identical mating calls across all islands",
      option_c: "Continuous interbreeding across the archipelago",
      option_d: "Polyploidy induced by volcanic heat",
      correct_answer: "A",
      subject: "Biology",
      courseCode: "BIO101",
      topic: "Evolution",
      learningObjective: "Identify geographic barriers driving reproductive isolation in allopatric speciation",
    };
    const { feats, idf } = buildIdfStub([finchBeakConcept, finchIsolationConcept]);
    const res = evaluateQuestionPair(finchBeakConcept, finchIsolationConcept, feats[0], feats[1], idf);
    assert.ok(!res || res.category === "legitimate_variation");
    assert.equal(selectDiverseQuestionsForSession([finchBeakConcept, finchIsolationConcept]).length, 2);
  }

  console.log("ALL SEMANTIC DEDUPLICATION TESTS PASSED (16/16 requirement groups verified)");
}

runAllTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
