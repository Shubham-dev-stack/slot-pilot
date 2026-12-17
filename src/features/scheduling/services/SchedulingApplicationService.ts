import type {
  AnalyzeSlotsRequest,
  BookingDto,
  EvaluatedSlotDto,
  EventTypeDto,
  ParsedIntentDto,
  SlotReservationDto,
} from "../dto/scheduling.dto";
import type {
  CancelBookingInput,
  CreateBookingInput,
  ISchedulingRepository,
  RescheduleBookingInput,
  ReserveSlotInput,
} from "../repositories/ISchedulingRepository";
import { parseSchedulingIntent } from "./IntentParserService";
import { buildDateRangeUtc, evaluateTeamSlots } from "./SlotEngineService";

export type AnalysisResultDto = {
  mode: "sandbox" | "cal_api_v2";
  eventType: EventTypeDto;
  intent: ParsedIntentDto | null;
  evaluatedSlots: EvaluatedSlotDto[];
  topOpenSlots: EvaluatedSlotDto[];
  conflictHighlights: EvaluatedSlotDto[];
  bookings: BookingDto[];
  stats: {
    totalSlotsEvaluated: number;
    openCount: number;
    blockedCount: number;
    computeTimeMs: number;
  };
};

export class SchedulingApplicationService {
  constructor(private readonly repository: ISchedulingRepository) {}

  async listEventTypes(baseDateIso?: string): Promise<{
    mode: "sandbox" | "cal_api_v2";
    eventTypes: EventTypeDto[];
    bookings: BookingDto[];
  }> {
    const [eventTypes, bookings] = await Promise.all([
      this.repository.listEventTypes(baseDateIso),
      this.repository.listBookings(),
    ]);
    return { mode: this.repository.mode, eventTypes, bookings };
  }

  async analyzeSlots(input: AnalyzeSlotsRequest, nowMs = Date.now()): Promise<AnalysisResultDto> {
    const started = performance.now();
    const eventType = await this.repository.getEventTypeById(input.eventTypeId, input.startDateIso);
    if (!eventType) {
      throw new Error(`Event type ${input.eventTypeId} not found`);
    }

    const intent = input.query?.trim() ? parseSchedulingIntent(input.query, eventType.hosts) : null;

    const selectedHosts = (() => {
      if (input.hostIds && input.hostIds.length > 0) {
        return eventType.hosts.filter((h) => input.hostIds?.includes(h.id));
      }
      if (intent && intent.hostUsernames.length > 0) {
        return eventType.hosts.filter((h) => intent.hostUsernames.includes(h.username));
      }
      return eventType.hosts;
    })();

    const durationMinutes =
      input.durationMinutes ?? intent?.durationMinutes ?? eventType.lengthInMinutes;
    const bufferMinutes =
      input.bufferMinutes ?? intent?.bufferMinutes ?? eventType.afterBufferMinutes;
    const days = intent ? intent.dayCount : input.days;

    const { rangeStartIso, rangeEndIso } = buildDateRangeUtc(
      input.startDateIso,
      days,
      input.requesterTimeZone,
    );

    const evaluatedSlots = evaluateTeamSlots({
      hosts: selectedHosts.length > 0 ? selectedHosts : eventType.hosts,
      rangeStartIso,
      rangeEndIso,
      durationMinutes,
      beforeBufferMinutes: eventType.beforeBufferMinutes,
      afterBufferMinutes: bufferMinutes,
      minimumNoticeMinutes: eventType.minimumBookingNoticeMinutes,
      schedulingMode: eventType.schedulingMode,
      nowMs,
    });

    const openSlots = evaluatedSlots
      .filter((s) => s.available)
      .sort((a, b) => {
        if (intent && !intent.preferComfortableHours) {
          return Date.parse(a.startIso) - Date.parse(b.startIso);
        }
        const scoreDiff = b.fairnessScore - a.fairnessScore;
        if (scoreDiff !== 0) return scoreDiff;
        return Date.parse(a.startIso) - Date.parse(b.startIso);
      });

    const blockedSlots = evaluatedSlots.filter((s) => !s.available);
    const conflictHighlights = pickConflictHighlights(blockedSlots, intent);
    const bookings = await this.repository.listBookings();

    return {
      mode: this.repository.mode,
      eventType,
      intent,
      evaluatedSlots,
      topOpenSlots: openSlots.slice(0, 8),
      conflictHighlights,
      bookings,
      stats: {
        totalSlotsEvaluated: evaluatedSlots.length,
        openCount: openSlots.length,
        blockedCount: blockedSlots.length,
        computeTimeMs: Number((performance.now() - started).toFixed(2)),
      },
    };
  }

  async reserveSlot(input: ReserveSlotInput): Promise<SlotReservationDto> {
    return this.repository.reserveSlot(input);
  }

  async createBooking(input: CreateBookingInput): Promise<BookingDto> {
    return this.repository.createBooking(input);
  }

  async rescheduleBooking(input: RescheduleBookingInput): Promise<BookingDto> {
    return this.repository.rescheduleBooking(input);
  }

  async cancelBooking(input: CancelBookingInput): Promise<BookingDto> {
    return this.repository.cancelBooking(input);
  }
}

function pickConflictHighlights(
  blockedSlots: EvaluatedSlotDto[],
  intent: ParsedIntentDto | null,
): EvaluatedSlotDto[] {
  // Prioritize active calendar/buffer/OOO/cap conflicts over pure night-time off-hours
  const richConflicts = blockedSlots.filter((slot) =>
    slot.conflicts.some(
      (c) =>
        c.code === "BUSY_EVENT" ||
        c.code === "BUFFER_CONFLICT" ||
        c.code === "OUT_OF_OFFICE" ||
        c.code === "DAILY_LIMIT_REACHED" ||
        c.code === "ACTIVE_HOLD",
    ),
  );

  if (intent?.targetHourUtc !== undefined) {
    const targetHour = intent.targetHourUtc;
    const sorted = [...(richConflicts.length > 0 ? richConflicts : blockedSlots)].sort((a, b) => {
      const aDiff = Math.abs(new Date(a.startIso).getUTCHours() - targetHour);
      const bDiff = Math.abs(new Date(b.startIso).getUTCHours() - targetHour);
      return aDiff - bDiff;
    });
    return sorted.slice(0, 6);
  }

  return richConflicts.slice(0, 6);
}
