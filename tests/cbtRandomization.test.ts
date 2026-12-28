import assert from "node:assert/strict";
import {
  CbtCandidateQuestion,
  checkSingleSessionQuestion,
  createCbtSession,
  getStoredCbtSession,
  gradeStoredCbtSession,
  hasPositionalOptionReference,
  verifySessionToken,
} from "../server/cbtEngine";

function buildTestBank(count = 30): CbtCandidateQuestion[] {
  const out: CbtCandidateQuestion[] = [];
  for (let i = 1; i <= count; i++) {
    const isJambBio = i <= 15;
    const isChem = i > 15 && i <= 25;
    const year = isJambBio ? 2022 + (i % 3) : isChem ? 2021 + (i % 2) : 2020;
    out.push({
      id: `q-${i}`,
      question: `Historical Question #${i}: Identify the verified concept ${i}?`,
      option_a: `Alpha Choice ${i}`,
      option_b: `Beta Choice ${i}`,
      option_c: `Gamma Choice ${i}`,
      option_d: `Delta Choice ${i}`,
      correct_answer: (["A", "B", "C", "D"] as const)[i % 4],
      subject: isJambBio ? "Biology" : isChem ? "Chemistry" : "Pharmacology",
      courseCode: isJambBio ? undefined : isChem ? "CHM101" : "PHM201",
      topic: i % 2 === 0 ? "Genetics" : "Cell Biology",
      difficulty: i % 3 === 0 ? "Hard" : "Medium",
      examCategory: isJambBio ? "JAMB/UTME" : "University",
      examYear: year,
      explanation: `Official rationale for question #${i}.`,
      source: {
        title: "Official Past Question Archive",
        author: "Examination Board",
        reference: `Paper-${year}`,
        year,
      },
    });
  }
  return out;
}

function runAllTests() {
  const bank = buildTestBank(30);

  // 1. Fresh random combinations & order across repeated CBT attempts + rotation
  const s1 = createCbtSession({
    userId: "student-1",
    sessionType: "cbt",
    mode: "Timed CBT",
    requestedCount: 8,
    durationMinutes: 30,
    shuffleOptions: true,
    filters: { pathway: "JAMB/UTME", subject: "Biology" },
    recentQuestionIds: [],
    candidateQuestions: bank,
  });
  assert.equal(s1.empty, false);
  assert.ok(s1.session && s1.sessionToken);
  assert.equal(s1.session.selectedCount, 8);
  assert.equal(s1.session.totalPoolCount, 15);

  const ids1 = s1.session.questions.map((q) => q.id);
  const s2 = createCbtSession({
    userId: "student-1",
    sessionType: "cbt",
    mode: "Timed CBT",
    requestedCount: 8,
    durationMinutes: 30,
    shuffleOptions: true,
    filters: { pathway: "JAMB/UTME", subject: "Biology" },
    recentQuestionIds: ids1,
    candidateQuestions: bank,
  });
  assert.ok(s2.session);
  const ids2 = s2.session.questions.map((q) => q.id);

  // Verify broad rotation: remaining 7 unseen items from 15-question pool MUST all be selected before any seen item repeats
  const overlap = ids2.filter((id) => ids1.includes(id));
  assert.equal(overlap.length, 1, `Expected 7 unseen + 1 seen (overlap=1), got overlap=${overlap.length}`);
  assert.notDeepEqual(ids1, ids2, "Consecutive CBT sessions should produce fresh question combinations");

  // 2. Zero duplicates (neither duplicate IDs nor duplicate stems) inside a session
  const dupBank: CbtCandidateQuestion[] = [
    ...bank,
    { ...bank[0], id: "q-dup-stem-clone" }, // Same stem, different ID
    { ...bank[1] }, // Exact duplicate ID
  ];
  const sDup = createCbtSession({
    userId: "student-2",
    sessionType: "cbt",
    mode: "Practice",
    requestedCount: 25,
    candidateQuestions: dupBank,
    filters: { subject: "Biology" },
  });
  assert.ok(sDup.session);
  const seenIds = new Set(sDup.session.questions.map((q) => q.id));
  assert.equal(seenIds.size, sDup.session.questions.length, "Session must never contain duplicate IDs");
  assert.equal(sDup.session.selectedCount, 15, "Duplicate stem clone should be filtered out");

  // 3. Answer keys stripped from sanitized client payload
  for (const sq of s1.session.questions as any[]) {
    assert.equal(sq.correct_answer, undefined, "Sanitized question must not leak correct_answer");
    assert.equal(sq.explanation, undefined, "Sanitized question must not leak explanation");
  }

  // 4. Shuffled options accuracy + positional option guard
  const positionalQ: CbtCandidateQuestion = {
    id: "q-positional",
    question: "Which of the following is true?",
    option_a: "Statement 1",
    option_b: "Statement 2",
    option_c: "Both A and B",
    option_d: "All of the above",
    correct_answer: "D",
    subject: "Biology",
    topic: "General",
    difficulty: "Medium",
  };
  assert.equal(hasPositionalOptionReference(positionalQ), true);
  const posSess = createCbtSession({
    userId: "student-3",
    sessionType: "cbt",
    mode: "Practice",
    requestedCount: 1,
    shuffleOptions: true,
    candidateQuestions: [positionalQ],
  });
  assert.ok(posSess.session);
  assert.equal(posSess.session.questions[0].optionsShuffled, false);
  assert.deepEqual(posSess.session.questions[0].optionOrder, ["A", "B", "C", "D"]);

  // Verify option shuffling accurately maps answers when shuffled
  const nonPosQ: CbtCandidateQuestion = {
    id: "q-shuffle-verify",
    question: "Which organelle produces ATP?",
    option_a: "Ribosome",
    option_b: "Mitochondrion",
    option_c: "Golgi body",
    option_d: "Lysosome",
    correct_answer: "B",
    subject: "Biology",
    topic: "Cell Biology",
    difficulty: "Easy",
    explanation: "Mitochondria are responsible for oxidative phosphorylation.",
  };
  const shufSess = createCbtSession({
    userId: "student-4",
    sessionType: "past_questions",
    mode: "Practice",
    requestedCount: 1,
    shuffleOptions: true,
    candidateQuestions: [nonPosQ],
  });
  assert.ok(shufSess.session && shufSess.sessionToken);
  const shufSanitized = shufSess.session.questions[0];
  const mitIdx = [shufSanitized.option_a, shufSanitized.option_b, shufSanitized.option_c, shufSanitized.option_d].indexOf(
    "Mitochondrion"
  );
  assert.ok(mitIdx >= 0);
  const mitLetter = (["A", "B", "C", "D"] as const)[mitIdx];
  const checkRes = checkSingleSessionQuestion(shufSess.session, "q-shuffle-verify", mitLetter);
  assert.ok(checkRes);
  assert.equal(checkRes.isCorrect, true, "Shuffled correct option text must still mark correct");
  assert.equal(checkRes.originalCorrectAnswer, "B");

  const gradeRes = gradeStoredCbtSession(shufSess.session, { "q-shuffle-verify": mitLetter }, 0, 50);
  assert.equal(gradeRes.correctCount, 1);
  assert.equal(gradeRes.scorePercentage, 100);
  assert.equal(gradeRes.results[0].originalCorrectAnswer, "B");

  // 5. Session stability & HMAC verification (simulating refresh reload + token security)
  const reloaded = getStoredCbtSession(s1.session.sessionId);
  assert.ok(reloaded);
  assert.equal(verifySessionToken(reloaded, s1.sessionToken, "student-1"), true);
  assert.equal(verifySessionToken(reloaded, "tampered-token", "student-1"), false);
  assert.equal(verifySessionToken(reloaded, s1.sessionToken, "other-student"), false);
  assert.deepEqual(
    reloaded.questions.map((q) => ({ id: q.id, optionOrder: q.optionOrder })),
    s1.session.questions.map((q) => ({ id: q.id, optionOrder: q.optionOrder })),
    "Reloading an active session must return identical questions and option order"
  );

  // 6 & 7. Past Questions filtering + preserved wording/year metadata
  const pqSess = createCbtSession({
    userId: "student-5",
    sessionType: "past_questions",
    mode: "Practice",
    requestedCount: 10,
    filters: {
      pathway: "JAMB/UTME",
      subject: "Biology",
      examYear: "2023",
    },
    candidateQuestions: bank,
  });
  assert.ok(pqSess.session);
  assert.ok(pqSess.session.selectedCount > 0);
  for (const q of pqSess.session.questions) {
    assert.equal(q.examYear, 2023, "Year filter must strictly return only 2023 past questions");
    assert.equal(q.subject, "Biology");
    assert.ok(q.question.startsWith("Historical Question #"), "Historical wording must be preserved verbatim");
  }

  // 8. Insufficient question bank handling (never duplicate questions to fill quota)
  const smallPoolSess = createCbtSession({
    userId: "student-6",
    sessionType: "cbt",
    mode: "Timed CBT",
    requestedCount: 25,
    filters: { courseCode: "PHM201" },
    candidateQuestions: bank,
  });
  assert.ok(smallPoolSess.session);
  assert.equal(smallPoolSess.totalPoolCount, 5);
  assert.equal(smallPoolSess.insufficientBank, true);
  assert.equal(smallPoolSess.session.selectedCount, 5, "Must never duplicate questions when bank is smaller than requestedCount");

  console.log("ALL CBT & PAST QUESTIONS RANDOMISATION TESTS PASSED (8/8 groups verified)");
}

runAllTests();
