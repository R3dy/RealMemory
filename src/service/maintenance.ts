import type { MemoryStore } from "../store";
import { formRules, settleKnowledge } from "../knowledge";
import { listProjects } from "./projects";

/** What one maintenance run did. Stored in meta `service:maintenance:last`. */
export interface MaintenanceReport {
  startedAt: string;
  finishedAt: string;
  decayed: boolean;
  duplicatesMerged: number;
  rulesFormed: number;
  telemetryTrimmed: number;
  projects: number;
  errors: string[];
}

export const MAINTENANCE_META_KEY = "service:maintenance:last";

/**
 * The background work the OpenCode plugin used to do on `session.compacting`
 * and `session.created`: decay weights and archive what faded, merge near
 * duplicates, form rules from what several sessions went through (per project, so a
 * rule never mixes two projects; `useModel` lets it ask the processing model), bring rules in line with their evidence, and trim
 * the telemetry tape. Runs inside the
 * service on a timer, so it no longer depends on an agent session.
 */
export async function runMaintenance(root: MemoryStore, opts: { useModel?: boolean } = {}): Promise<MaintenanceReport> {
  const startedAt = new Date().toISOString();
  const errors: string[] = [];
  let decayed = false;
  let duplicatesMerged = 0;
  let rulesFormed = 0;
  let telemetryTrimmed = 0;
  try {
    await root.decay();
    decayed = true;
  } catch (e) {
    errors.push(`decay: ${e instanceof Error ? e.message : String(e)}`);
  }
  try {
    duplicatesMerged = await root.dedupPass();
  } catch (e) {
    errors.push(`dedup: ${e instanceof Error ? e.message : String(e)}`);
  }
  const projects = listProjects(root.connection());
  if (root.settings.brain?.schemaFormation !== false) {
    try {
      rulesFormed = await formRules(root, projects.map((p) => p.id), { useModel: opts.useModel === true });
    } catch (e) {
      errors.push(`forming rules: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  try {
    await settleKnowledge(root);
  } catch (e) {
    errors.push(`rules: ${e instanceof Error ? e.message : String(e)}`);
  }
  try {
    telemetryTrimmed = await root.capBrainEvents(root.settings.brain?.eventRetention ?? 50_000);
  } catch (e) {
    errors.push(`telemetry: ${e instanceof Error ? e.message : String(e)}`);
  }
  const report: MaintenanceReport = {
    startedAt,
    finishedAt: new Date().toISOString(),
    decayed,
    duplicatesMerged,
    rulesFormed,
    telemetryTrimmed,
    projects: projects.length,
    errors,
  };
  try {
    await root.setMeta(MAINTENANCE_META_KEY, JSON.stringify(report));
  } catch {
    // best effort
  }
  return report;
}

/**
 * One pass shortly after the service starts (the work `session.created` used to
 * do). `enabled` is asked when the pass is due, so switching the clean-up off
 * in Settings stops this one too, not only the ones on the timer.
 */
export function scheduleFirstMaintenance(root: MemoryStore, enabled: () => boolean, { useModel = () => false, delayMs = 30_000 }: { useModel?: () => boolean; delayMs?: number } = {}): NodeJS.Timeout {
  const timer = setTimeout(() => {
    if (enabled()) void runMaintenance(root, { useModel: useModel() }).catch(() => undefined);
  }, delayMs);
  timer.unref();
  return timer;
}

/** The last maintenance report, if any. */
export async function lastMaintenance(root: MemoryStore): Promise<MaintenanceReport | null> {
  const raw = await root.getMeta(MAINTENANCE_META_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as MaintenanceReport;
  } catch {
    return null;
  }
}
