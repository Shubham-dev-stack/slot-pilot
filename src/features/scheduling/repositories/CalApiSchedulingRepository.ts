import { addDays, format } from "date-fns";
import type {
  BookingDto,
  EventTypeDto,
  HostSchedule,
  SlotReservationDto,
} from "../dto/scheduling.dto";
import type {
  CancelBookingInput,
  CreateBookingInput,
  ISchedulingRepository,
  RescheduleBookingInput,
  ReserveSlotInput,
} from "./ISchedulingRepository";

const EVENT_TYPES_API_VERSION = "2024-06-14";
const SLOTS_API_VERSION = "2024-09-04";
const BOOKINGS_API_VERSION = "2026-02-25";

type CalApiResponse<T> =
  | { status: "success"; data: T }
  | { status: "error"; error?: { code?: string; message?: string } };

type RawCalEventType = {
  id: number;
  slug: string;
  title: string;
  description?: string | null;
  lengthInMinutes: number;
  minimumBookingNotice?: number;
  beforeEventBuffer?: number;
  afterEventBuffer?: number;
  schedulingType?: "COLLECTIVE" | "ROUND_ROBIN" | null;
  users?: Array<{ id: number; username: string; name?: string | null; timeZone?: string }>;
  hosts?: Array<{ userId: number; name?: string | null; username?: string; timeZone?: string }>;
};

type RawCalBooking = {
  uid: string;
  id: number;
  title: string;
  status: BookingDto["status"];
  start: string;
  end: string;
  duration: number;
  eventTypeId: number;
  attendees: Array<{ name: string; email: string; timeZone: string }>;
  hosts: Array<{ id: number; name: string; username?: string }>;
  meetingUrl?: string | null;
  rescheduledFromUid?: string;
};

export class CalApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, code: string, status: number) {
    super(message);
    this.name = "CalApiError";
    this.code = code;
    this.status = status;
  }
}

export class CalApiSchedulingRepository implements ISchedulingRepository {
  readonly mode = "cal_api_v2" as const;

  constructor(
    private readonly apiKey: string,
    private readonly apiUrl = "https://api.cal.com/v2",
    private readonly username?: string,
  ) {}

  private async request<T>(
    path: string,
    options: {
      method?: "GET" | "POST";
      apiVersion: string;
      query?: Record<string, string | number | undefined>;
      body?: unknown;
    },
  ): Promise<T> {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(options.query ?? {})) {
      if (v !== undefined) params.set(k, String(v));
    }
    const qs = params.toString();
    const url = `${this.apiUrl}${path}${qs ? `?${qs}` : ""}`;

    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
      "cal-api-version": options.apiVersion,
      Accept: "application/json",
    };
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    const res = await fetch(url, {
      method: options.method ?? "GET",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      cache: "no-store",
    });

    const payload = (await res.json()) as CalApiResponse<T>;
    if (!res.ok || payload.status !== "success") {
      const err = payload.status === "error" ? payload.error : undefined;
      throw new CalApiError(
        err?.message ?? `Cal.com API ${res.status}`,
        err?.code ?? `HTTP_${res.status}`,
        res.status,
      );
    }
    return payload.data;
  }

  private mapHostSchedules(raw: RawCalEventType): HostSchedule[] {
    const weekdays = [1, 2, 3, 4, 5];
    const defaultWindows = weekdays.map((dayOfWeek) => ({
      dayOfWeek,
      startMinute: 9 * 60,
      endMinute: 17 * 60,
    }));

    const users = raw.users ?? [];
    if (users.length > 0) {
      return users.map((u) => ({
        id: u.id,
        username: u.username,
        name: u.name ?? u.username,
        role: "Cal.com Host",
        timeZone: u.timeZone ?? "UTC",
        workingWindows: defaultWindows,
        dateOverrides: [],
        busyBlocks: [],
      }));
    }

    return [
      {
        id: 1,
        username: this.username ?? "host",
        name: this.username ?? "Cal.com Host",
        role: "Cal.com Host",
        timeZone: "UTC",
        workingWindows: defaultWindows,
        dateOverrides: [],
        busyBlocks: [],
      },
    ];
  }

  async listEventTypes(): Promise<EventTypeDto[]> {
    const raw = await this.request<RawCalEventType[]>("/event-types", {
      apiVersion: EVENT_TYPES_API_VERSION,
      query: this.username ? { username: this.username } : undefined,
    });

    return raw.map((et) => ({
      id: et.id,
      slug: et.slug,
      title: et.title,
      description: et.description ?? null,
      lengthInMinutes: et.lengthInMinutes,
      beforeBufferMinutes: et.beforeEventBuffer ?? 0,
      afterBufferMinutes: et.afterEventBuffer ?? 0,
      minimumBookingNoticeMinutes: et.minimumBookingNotice ?? 30,
      schedulingMode: et.schedulingType === "ROUND_ROBIN" ? "round_robin" : "collective",
      hosts: this.mapHostSchedules(et),
    }));
  }

  async getEventTypeById(eventTypeId: number): Promise<EventTypeDto | null> {
    const et = await this.request<RawCalEventType>(`/event-types/${eventTypeId}`, {
      apiVersion: EVENT_TYPES_API_VERSION,
    });
    const bookings = await this.listBookings();
    const activeBusyBlocks = bookings
      .filter((b) => b.status === "accepted" || b.status === "pending")
      .map((b) => ({
        id: `booking-${b.uid}`,
        title: b.title,
        startIso: b.start,
        endIso: b.end,
        source: "booking" as const,
      }));

    const hosts = this.mapHostSchedules(et).map((h) => ({
      ...h,
      busyBlocks: activeBusyBlocks,
    }));

    return {
      id: et.id,
      slug: et.slug,
      title: et.title,
      description: et.description ?? null,
      lengthInMinutes: et.lengthInMinutes,
      beforeBufferMinutes: et.beforeEventBuffer ?? 0,
      afterBufferMinutes: et.afterEventBuffer ?? 0,
      minimumBookingNoticeMinutes: et.minimumBookingNotice ?? 30,
      schedulingMode: et.schedulingType === "ROUND_ROBIN" ? "round_robin" : "collective",
      hosts,
    };
  }

  async listLiveSlots(eventTypeId: number, startDateIso: string, days: number, timeZone: string) {
    const endDateIso = format(addDays(new Date(`${startDateIso}T00:00:00Z`), days), "yyyy-MM-dd");
    return this.request<Record<string, Array<{ start: string }>>>("/slots", {
      apiVersion: SLOTS_API_VERSION,
      query: {
        eventTypeId,
        start: `${startDateIso}T00:00:00Z`,
        end: `${endDateIso}T23:59:59Z`,
        timeZone,
        format: "time",
      },
    });
  }

  async listBookings(): Promise<BookingDto[]> {
    const raw = await this.request<RawCalBooking[]>("/bookings", {
      apiVersion: BOOKINGS_API_VERSION,
    });
    return raw;
  }

  async reserveSlot(input: ReserveSlotInput): Promise<SlotReservationDto> {
    const res = await this.request<{
      uid: string;
      eventTypeId: number;
      slotStart: string;
      slotEnd: string;
    }>("/slots/reservations", {
      method: "POST",
      apiVersion: SLOTS_API_VERSION,
      body: input,
    });
    const expiresAt = new Date(Date.now() + input.reservationDuration * 60_000).toISOString();
    return { ...res, expiresAt };
  }

  async createBooking(input: CreateBookingInput): Promise<BookingDto> {
    return this.request<RawCalBooking>("/bookings", {
      method: "POST",
      apiVersion: BOOKINGS_API_VERSION,
      body: {
        start: input.start,
        eventTypeId: input.eventTypeId,
        lengthInMinutes: input.lengthInMinutes,
        attendee: input.attendee,
        metadata: input.note ? { note: input.note } : undefined,
      },
    });
  }

  async rescheduleBooking(input: RescheduleBookingInput): Promise<BookingDto> {
    return this.request<RawCalBooking>(`/bookings/${input.uid}/reschedule`, {
      method: "POST",
      apiVersion: BOOKINGS_API_VERSION,
      body: {
        start: input.start,
        reschedulingReason: input.reason,
      },
    });
  }

  async cancelBooking(input: CancelBookingInput): Promise<BookingDto> {
    return this.request<RawCalBooking>(`/bookings/${input.uid}/cancel`, {
      method: "POST",
      apiVersion: BOOKINGS_API_VERSION,
      body: { cancellationReason: input.reason },
    });
  }
}
