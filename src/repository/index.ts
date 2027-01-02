/** A porta do módulo `repository`: só o que os outros módulos usam. */
export { type Changed, pathWords, readAttention } from './attention.ts';
export {
  branchBehind, branchName, CANNOT_MERGE, contains, type Contents, createBranch, createCommit, dropBranch, findMove, gitVersion, isSame, isTaken,
  missingIdentity, type Move, shortName, startBranch, tipOf, tryMerge,
} from './branch.ts';
export { changedText, currentCopy, dropCopies, dropLeftovers, endRun, isHalfAbandoned, keepDelivery, prepareCopy, retireCopies, saveWork, workVersion } from './ending.ts';
export { deliveryLanguage, type Habits, LANGUAGE_NAMES, languageOf, listRules, MAX_RULES, pickRules, type TreeFile, untyped, writtenRules } from './habits.ts';
export { findNames } from './names.ts';
export { checkQuotes, readBlobs, readChanged, readHabits, readPlanned, readPrefixes, readTree } from './repository.ts';
export { newRules, planRuleLines, reportRules, returnable, returnedLines, type RuleReport, ruleReportLines } from './rules.ts';
export { scan, type TemplateLine, visible } from './template.ts';
export {
  baseTree, blobAt, BrokenCopy, changedAlong, changedNames, clean, type Copy, diffSummary, discard, exportDeliverable, exportTree, filteredChanges,
  filtersIn, findCommonDir, freeze, git, gitList, hasEntry, ignoredFiles, isRoot, isWhole, listCopies, lockedPaths, lostIn, NO_NETWORK, onCopy,
  openObjects, openStore, oneWaveAtATime, patchedBlob, readDiff, resolveBase, saveTree, snapshot, type Store, toText, treeOf, undoProtected,
} from './worktree.ts';
