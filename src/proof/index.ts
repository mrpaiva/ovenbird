/** A porta do módulo `proof`: só o que os outros módulos usam. */
export { findingProblem, judgeAgain, judgeFinding, judgeReview, namedFiles, seenText } from './findings.ts';
export {
  checkTexts, type Notice, type ProofInfo, proofLines, readNotices, type ReviewerInfo, reviewerLines, type ShownCheck, toProofInfo, toReviewerInfo,
  toRuleReport,
} from './proof-report.ts';
export { brokenText, caseLine, checkLines, failsWhole, proofProblems, REVIEW_DIR, silenceText, someNames, UNCHANGED, unproven, untestedText } from './proof.ts';
export { alteredFile, type Bench, Cancelled, evidenceName, keepFiles, layFiles, readBaseline, readTail, runAnswer } from './prover.ts';
export { needsBaseline, prepareBaseline, runProof } from './proving.ts';
