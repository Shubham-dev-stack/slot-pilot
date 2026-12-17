import { addMinutes, format } from "date-fns";
import { fromZonedTime, toZonedTime } from "date-fns-tz";
import type {
  BusyBlock,
  EvaluatedSlotDto,
  HostLocalWindow,
  HostSchedule,
  SlotConflictReason,
} from "../dto/scheduling.dto";

type IntervalMs = {
  startMs: number;
  endMs: number;
  source: BusyBlock["source"];
  title: string;
  isBuffered: boolean;
  bufferMinutes: number;
};

type PreparedHostSchedule = {
  host: HostSchedule;
  sortedIntervals: IntervalMs[];
  dailyBookingCounts: Map<string, number>;
};

export type SlotEvaluationParams = {
  hosts: HostSchedule[];
  rangeStartIso: string;
  rangeEndIso: string;
  durationMinutes: number;
  stepMinutes?: number;
  beforeBufferMinutes?: number;
  afterBufferMinutes?: number;
  minimumNoticeMinutes?: number;
  nowMs?: number;
  schedulingMode?: "collective" | "round_robin";
};

function mergeSortedIntervals(intervals: IntervalMs[]): IntervalMs[] {
  if (intervals.length === 0) return [];
  const sorted = [...intervals].sort((a, b) => a.startMs - b.startMs);
  const first = sorted[0];
  if (!first) return [];

  const merged: IntervalMs[] = [{ ...first }];
  for (let i = 1; i < sorted.length; i++) {
    const current = sorted[i];
    const last = merged[merged.length - 1];
    if (!current || !last) continue;
    // Keep non-buffered events distinct when they collide, merge only identical overlapping envelopes
    if (current.startMs < last.endMs && current.isBuffered === last.isBuffered) {
      last.endMs = Math.max(last.endMs, current.endMs);
      continue;
    }
    merged.push({ ...current });
  }
  return merged;
}

/**
 * Prepares O(n log n) sorted busy intervals and per-day booking counters per host.
 * Avoids O(slots * busyBlocks) quadratic scans during evaluation.
 */
function prepareHostSchedules(
  hosts: HostSchedule[],
  beforeBufferMinutes: number,
  afterBufferMinutes: number,
): PreparedHostSchedule[] {
  return hosts.map((host) => {
    const rawIntervals: IntervalMs[] = [];
    const dailyBookingCounts = new Map<string, number>();

    for (const block of host.busyBlocks) {
      const rawStart = Date.parse(block.startIso);
      const rawEnd = Date.parse(block.endIso);
      if (Number.isNaN(rawStart) || Number.isNaN(rawEnd) || rawEnd <= rawStart) {
        continue;
      }

      if (block.source === "booking") {
        const zonedDate = toZonedTime(new Date(rawStart), host.timeZone);
        const dayKey = format(zonedDate, "yyyy-MM-dd");
        dailyBookingCounts.set(dayKey, (dailyBookingCounts.get(dayKey) ?? 0) + 1);
      }

      rawIntervals.push({
        startMs: rawStart,
        endMs: rawEnd,
        source: block.source,
        title: block.title,
        isBuffered: false,
        bufferMinutes: 0,
      });

      if (beforeBufferMinutes > 0 || afterBufferMinutes > 0) {
        rawIntervals.push({
          startMs: rawStart - beforeBufferMinutes * 60_000,
          endMs: rawEnd + afterBufferMinutes * 60_000,
          source: block.source,
          title: block.title,
          isBuffered: true,
          bufferMinutes: Math.max(beforeBufferMinutes, afterBufferMinutes),
        });
      }
    }

    return {
      host,
      sortedIntervals: mergeSortedIntervals(rawIntervals),
      dailyBookingCounts,
    };
  });
}

function findOverlappingInterval(
  sortedIntervals: IntervalMs[],
  slotStartMs: number,
  slotEndMs: number,
): IntervalMs | null {
  // Binary search for the first interval whose endMs > slotStartMs
  let low = 0;
  let high = sortedIntervals.length - 1;
  let candidateIdx = -1;

  while (low <= high) {
    const mid = (low + high) >> 1;
    const item = sortedIntervals[mid];
    if (!item) break;
    if (item.endMs > slotStartMs) {
      candidateIdx = mid;
      high = mid - 1;
    } else {
      low = mid + 1;
    }
  }

  if (candidateIdx === -1) return null;

  // Prefer direct busy event over buffer-only overlap when explaining conflict
  let bufferHit: IntervalMs | null = null;
  for (let i = candidateIdx; i < sortedIntervals.length; i++) {
    const item = sortedIntervals[i];
    if (!item || item.startMs >= slotEndMs) break;
    if (item.endMs > slotStartMs && item.startMs < slotEndMs) {
      if (!item.isBuffered) return item;
      bufferHit = item;
    }
  }

  return bufferHit;
}

function evaluateHostForSlot(
  prepared: PreparedHostSchedule,
  slotStartMs: number,
  slotEndMs: number,
  minimumNoticeCutoffMs: number,
): { conflict: SlotConflictReason | null; localWindow: HostLocalWindow } {
  const { host, sortedIntervals, dailyBookingCounts } = prepared;
  const zonedStart = toZonedTime(new Date(slotStartMs), host.timeZone);
  const zonedEnd = toZonedTime(new Date(slotEndMs), host.timeZone);
  const dateKey = format(zonedStart, "yyyy-MM-dd");
  const endDateKey = format(zonedEnd, "yyyy-MM-dd");

  const startMinute = zonedStart.getHours() * 60 + zonedStart.getMinutes();
  const endMinute = zonedEnd.getHours() * 60 + zonedEnd.getMinutes();
  const localHour = zonedStart.getHours() + zonedStart.getMinutes() / 60;
  const localLabel = `${format(zonedStart, "EEE HH:mm")}–${format(zonedEnd, "HH:mm")}`;

  const comfort: HostLocalWindow["comfort"] =
    localHour >= 9 && localHour <= 17.5
      ? "ideal"
      : localHour >= 7.5 && localHour <= 21
        ? "stretch"
        : "off_hours";

  const localWindow: HostLocalWindow = {
    hostId: host.id,
    hostName: host.name,
    timeZone: host.timeZone,
    localLabel,
    localHour,
    comfort,
  };

  if (slotStartMs < minimumNoticeCutoffMs) {
    return {
      localWindow,
      conflict: {
        hostId: host.id,
        hostName: host.name,
        timeZone: host.timeZone,
        code: "MINIMUM_NOTICE",
        summary: "Violates minimum booking notice window",
      },
    };
  }

  const override = host.dateOverrides.find((item) => item.date === dateKey);
  if (override?.isOutOfOffice) {
    return {
      localWindow,
      conflict: {
        hostId: host.id,
        hostName: host.name,
        timeZone: host.timeZone,
        code: "OUT_OF_OFFICE",
        summary: override.reason
          ? `Out of office (${override.reason})`
          : `Marked out of office on ${dateKey}`,
      },
    };
  }

  const dayOfWeek = zonedStart.getDay();
  const spansMidnight = endDateKey !== dateKey;
  const matchingWindows =
    override &&
    !override.isOutOfOffice &&
    override.startMinute !== undefined &&
    override.endMinute !== undefined
      ? [{ dayOfWeek, startMinute: override.startMinute, endMinute: override.endMinute }]
      : host.workingWindows.filter((w) => w.dayOfWeek === dayOfWeek);

  const fitsWorkingWindow =
    !spansMidnight &&
    matchingWindows.some((w) => startMinute >= w.startMinute && endMinute <= w.endMinute);

  if (!fitsWorkingWindow) {
    const windowSummary =
      matchingWindows.length > 0
        ? matchingWindows
            .map((w) => `${formatMinutes(w.startMinute)}–${formatMinutes(w.endMinute)}`)
            .join(", ")
        : "No shifts scheduled";
    return {
      localWindow,
      conflict: {
        hostId: host.id,
        hostName: host.name,
        timeZone: host.timeZone,
        code: "OUTSIDE_WORKING_HOURS",
        summary: `Outside ${host.timeZone} hours (${windowSummary})`,
      },
    };
  }

  if (host.dailyLimit !== undefined) {
    const bookingsToday = dailyBookingCounts.get(dateKey) ?? 0;
    if (bookingsToday >= host.dailyLimit) {
      return {
        localWindow,
        conflict: {
          hostId: host.id,
          hostName: host.name,
          timeZone: host.timeZone,
          code: "DAILY_LIMIT_REACHED",
          summary: `Daily cap reached (${bookingsToday}/${host.dailyLimit} bookings on ${dateKey})`,
        },
      };
    }
  }

  const overlap = findOverlappingInterval(sortedIntervals, slotStartMs, slotEndMs);
  if (overlap) {
    if (overlap.source === "hold") {
      return {
        localWindow,
        conflict: {
          hostId: host.id,
          hostName: host.name,
          timeZone: host.timeZone,
          code: "ACTIVE_HOLD",
          summary: `Temporarily reserved (${overlap.title})`,
        },
      };
    }
    if (overlap.isBuffered) {
      return {
        localWindow,
        conflict: {
          hostId: host.id,
          hostName: host.name,
          timeZone: host.timeZone,
          code: "BUFFER_CONFLICT",
          summary: `Violates ${overlap.bufferMinutes}m buffer around "${overlap.title}"`,
        },
      };
    }
    return {
      localWindow,
      conflict: {
        hostId: host.id,
        hostName: host.name,
        timeZone: host.timeZone,
        code: "BUSY_EVENT",
        summary: `Conflicts with "${overlap.title}"`,
      },
    };
  }

  return { localWindow, conflict: null };
}

function formatMinutes(totalMinutes: number): string {
  const hrs = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

function computeFairnessScore(localWindows: HostLocalWindow[], available: boolean): number {
  if (!available || localWindows.length === 0) return 0;

  let total = 0;
  for (const w of localWindows) {
    // Peak collaboration sweet spot around 10:00-16:00 local time
    const distanceFromMidday = Math.abs(w.localHour - 13);
    const base = Math.max(0, 100 - distanceFromMidday * 11);
    const penalty = w.comfort === "off_hours" ? 35 : w.comfort === "stretch" ? 10 : 0;
    total += Math.max(5, base - penalty);
  }
  return Math.round(total / localWindows.length);
}

/**
 * Evaluates candidate slots in O(slots * log(busyBlocks)) and produces both
 * ranked open slots and exact per-host rejection reasons for blocked slots.
 */
export function evaluateTeamSlots(params: SlotEvaluationParams): EvaluatedSlotDto[] {
  const stepMinutes = params.stepMinutes ?? 30;
  const beforeBuffer = params.beforeBufferMinutes ?? 0;
  const afterBuffer = params.afterBufferMinutes ?? 0;
  const minimumNotice = params.minimumNoticeMinutes ?? 30;
  const schedulingMode = params.schedulingMode ?? "collective";
  const nowMs = params.nowMs ?? Date.now();
  const cutoffMs = nowMs + minimumNotice * 60_000;

  const rangeStartMs = Date.parse(params.rangeStartIso);
  const rangeEndMs = Date.parse(params.rangeEndIso);
  if (Number.isNaN(rangeStartMs) || Number.isNaN(rangeEndMs) || rangeEndMs <= rangeStartMs) {
    return [];
  }

  const preparedHosts = prepareHostSchedules(params.hosts, beforeBuffer, afterBuffer);
  if (preparedHosts.length === 0) return [];

  const durationMs = params.durationMinutes * 60_000;
  const stepMs = stepMinutes * 60_000;
  const results: EvaluatedSlotDto[] = [];

  for (let cursor = rangeStartMs; cursor + durationMs <= rangeEndMs; cursor += stepMs) {
    const slotEndMs = cursor + durationMs;
    const hostLocalTimes: HostLocalWindow[] = [];
    const conflicts: SlotConflictReason[] = [];
    const availableHostIds: number[] = [];

    for (const prepared of preparedHosts) {
      const { conflict, localWindow } = evaluateHostForSlot(prepared, cursor, slotEndMs, cutoffMs);
      hostLocalTimes.push(localWindow);
      if (conflict) {
        conflicts.push(conflict);
      } else {
        availableHostIds.push(prepared.host.id);
      }
    }

    const available =
      schedulingMode === "collective" ? conflicts.length === 0 : availableHostIds.length > 0;

    const activeLocalTimes =
      schedulingMode === "round_robin" && available
        ? hostLocalTimes.filter((w) => availableHostIds.includes(w.hostId))
        : hostLocalTimes;

    results.push({
      startIso: new Date(cursor).toISOString(),
      endIso: new Date(slotEndMs).toISOString(),
      available,
      fairnessScore: computeFairnessScore(activeLocalTimes, available),
      assignedHostIds: availableHostIds,
      hostLocalTimes,
      conflicts,
    });
  }

  return results;
}

export function buildDateRangeUtc(
  startDateIso: string,
  days: number,
  timeZone: string,
): { rangeStartIso: string; rangeEndIso: string } {
  const startLocal = new Date(`${startDateIso}T00:00:00`);
  const rangeStartUtc = fromZonedTime(startLocal, timeZone);
  const rangeEndUtc = addMinutes(rangeStartUtc, days * 24 * 60);
  return {
    rangeStartIso: rangeStartUtc.toISOString(),
    rangeEndIso: rangeEndUtc.toISOString(),
  };
}
