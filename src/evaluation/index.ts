/** A porta do módulo `evaluation`: só o que os outros módulos usam. */
export { compareDelivery } from './adjusted.ts';
export { casesIfThere, money, promiseIfThere, runtimeIfThere, type RunUsage, toTimes, toUsage, type UsageInfo } from './figures.ts';
export { type Candidate, type PendingItem, pendingItems, type PendingKind, releasesOf } from './pending.ts';
export { findItem, fits, isAdjusted, itemText, missingCase, newest, parseReview, type ReviewRequest } from './review.ts';
export { type Facts, type Overall, projectStats, sharedStreak, type Stats, TARGET, type Unreadable } from './stats.ts';
