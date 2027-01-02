/** A porta do módulo `delivery`: só o que os outros módulos usam. */
export { blockedMove, MAX_TRIES, runDelivery } from './delivering.ts';
export { type DeliveryInfo, deliveryLines, summaryLines, toDeliveryInfo } from './delivery-report.ts';
export { conflictText, count } from './delivery.ts';
export { describeShape, type HabitsInfo, habitsLines, habitWarnings, templateWarning, toHabitsInfo } from './habits-report.ts';
export { checkDelivered, destinations, originSlug, personal, publish, targetOf, toSlug } from './publishing.ts';
