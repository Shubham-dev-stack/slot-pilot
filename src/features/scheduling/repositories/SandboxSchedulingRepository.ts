import { addDays, addMinutes, format } from "date-fns";
import { fromZonedTime } from "date-fns-tz";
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

function makeUtcIso(
  baseDateIso: string,
  dayOffset: number,
  timeZone: string,
  hhmm: string,
): string {
  const day = format(addDays(new Date(`${baseDateIso}T00:00:00Z`), dayOffset), "yyyy-MM-dd");
  return fromZonedTime(`${day}T${hhmm}:00`, timeZone).toISOString();
}

function buildInitialHosts(baseDateIso: string): HostSchedule[] {
  const weekdays = [1, 2, 3, 4, 5];
  const day1 = format(addDays(new Date(`${baseDateIso}T00:00:00Z`), 1), "yyyy-MM-dd");
  const day2 = format(addDays(new Date(`${baseDateIso}T00:00:00Z`), 2), "yyyy-MM-dd");

  return [
    {
      id: 101,
      username: "priya",
      name: "Priya Sharma",
      role: "Staff Backend Engineer",
      timeZone: "Asia/Kolkata",
      dailyLimit: 4,
      workingWindows: weekdays.map((dayOfWeek) => ({
        dayOfWeek,
        startMinute: 9 * 60 + 30,
        endMinute: 20 * 60,
      })),
      dateOverrides: [],
      busyBlocks: [
        {
          id: "priya-standup-0",
          title: "Platform Incident Review",
          startIso: makeUtcIso(baseDateIso, 0, "Asia/Kolkata", "15:00"),
          endIso: makeUtcIso(baseDateIso, 0, "Asia/Kolkata", "15:45"),
          source: "calendar",
        },
        {
          id: "priya-sync-1",
          title: "Prisma v6 Migration Triage",
          startIso: makeUtcIso(baseDateIso, 1, "Asia/Kolkata", "18:30"),
          endIso: makeUtcIso(baseDateIso, 1, "Asia/Kolkata", "19:30"),
          source: "booking",
        },
      ],
    },
    {
      id: 102,
      username: "oliver",
      name: "Oliver Wright",
      role: "Design Engineer",
      timeZone: "Europe/London",
      dailyLimit: 4,
      workingWindows: weekdays.map((dayOfWeek) => ({
        dayOfWeek,
        startMinute: 9 * 60,
        endMinute: 17 * 60 + 30,
      })),
      dateOverrides: [
        {
          date: day2,
          isOutOfOffice: true,
          reason: "London Design Systems Summit",
        },
      ],
      busyBlocks: [
        {
          id: "oliver-cr-0",
          title: "coss/ui Accessibility Audit",
          startIso: makeUtcIso(baseDateIso, 0, "Europe/London", "11:00"),
          endIso: makeUtcIso(baseDateIso, 0, "Europe/London", "12:00"),
          source: "calendar",
        },
        {
          id: "oliver-pair-1",
          title: "Embed Atoms Pairing",
          startIso: makeUtcIso(baseDateIso, 1, "Europe/London", "14:00"),
          endIso: makeUtcIso(baseDateIso, 1, "Europe/London", "14:45"),
          source: "booking",
        },
      ],
    },
    {
      id: 103,
      username: "marcus",
      name: "Marcus Chen",
      role: "Enterprise Solutions Lead",
      timeZone: "America/New_York",
      dailyLimit: 2,
      workingWindows: weekdays.map((dayOfWeek) => ({
        dayOfWeek,
        startMinute: 8 * 60 + 30,
        endMinute: 17 * 60,
      })),
      dateOverrides: [
        {
          date: day1,
          isOutOfOffice: false,
          startMinute: 9 * 60,
          endMinute: 15 * 60,
        },
      ],
      busyBlocks: [
        {
          id: "marcus-ent-0",
          title: "Enterprise SSO Onboarding",
          startIso: makeUtcIso(baseDateIso, 0, "America/New_York", "09:30"),
          endIso: makeUtcIso(baseDateIso, 0, "America/New_York", "10:15"),
          source: "booking",
        },
        {
          id: "marcus-ent-0b",
          title: "SOC2 Routing Trace Demo",
          startIso: makeUtcIso(baseDateIso, 0, "America/New_York", "10:30"),
          endIso: makeUtcIso(baseDateIso, 0, "America/New_York", "11:15"),
          source: "booking",
        },
        {
          id: "marcus-cal-1",
          title: "Customer Architecture Sync",
          startIso: makeUtcIso(baseDateIso, 1, "America/New_York", "09:00"),
          endIso: makeUtcIso(baseDateIso, 1, "America/New_York", "09:45"),
          source: "calendar",
        },
      ],
    },
    {
      id: 104,
      username: "elena",
      name: "Elena Weber",
      role: "Security & Infra Engineer",
      timeZone: "Europe/Berlin",
      dailyLimit: 5,
      workingWindows: weekdays.map((dayOfWeek) => ({
        dayOfWeek,
        startMinute: 9 * 60,
        endMinute: 18 * 60,
      })),
      dateOverrides: [],
      busyBlocks: [
        {
          id: "elena-sec-0",
          title: "Webhook Signature Hardening",
          startIso: makeUtcIso(baseDateIso, 0, "Europe/Berlin", "14:00"),
          endIso: makeUtcIso(baseDateIso, 0, "Europe/Berlin", "14:45"),
          source: "calendar",
        },
      ],
    },
  ];
}

function defaultBaseDateIso(): string {
  // Pick next weekday so initial sandbox render always shows active working hours
  const now = new Date();
  const day = now.getUTCDay();
  const offset = day === 6 ? 2 : day === 0 ? 1 : 0;
  return format(addDays(now, offset), "yyyy-MM-dd");
}

type SandboxStore = {
  baseDateIso: string;
  hosts: HostSchedule[];
  reservations: Map<string, SlotReservationDto>;
  bookings: Map<string, BookingDto>;
  nextBookingId: number;
};

const globalKey = "__slotPilotSandboxStore__";

function getOrCreateStore(requestedBaseDateIso?: string): SandboxStore {
  const g = globalThis as Record<string, unknown>;
  const existing = g[globalKey] as SandboxStore | undefined;
  if (existing && (!requestedBaseDateIso || existing.baseDateIso === requestedBaseDateIso)) {
    return existing;
  }

  const baseDateIso = requestedBaseDateIso ?? defaultBaseDateIso();
  const hosts = buildInitialHosts(baseDateIso);

  const initialBooking: BookingDto = {
    uid: "bk_sandbox_1001",
    id: 1001,
    title: "Enterprise SSO Onboarding",
    status: "accepted",
    start: makeUtcIso(baseDateIso, 0, "America/New_York", "09:30"),
    end: makeUtcIso(baseDateIso, 0, "America/New_York", "10:15"),
    duration: 45,
    eventTypeId: 1,
    attendees: [
      {
        name: "Acme Security Team",
        email: "security@acme.example",
        timeZone: "America/New_York",
      },
    ],
    hosts: [{ id: 103, name: "Marcus Chen", username: "marcus" }],
    meetingUrl: "https://app.cal.com/video/bk_sandbox_1001",
  };

  const store: SandboxStore = {
    baseDateIso,
    hosts,
    reservations: new Map(),
    bookings: new Map([[initialBooking.uid, initialBooking]]),
    nextBookingId: 1002,
  };
  g[globalKey] = store;
  return store;
}

export function resetSandboxStore(baseDateIso?: string): void {
  const g = globalThis as Record<string, unknown>;
  delete g[globalKey];
  if (baseDateIso) {
    getOrCreateStore(baseDateIso);
  }
}

export class SandboxSchedulingRepository implements ISchedulingRepository {
  readonly mode = "sandbox" as const;

  private pruneExpiredHolds(store: SandboxStore): void {
    const nowMs = Date.now();
    for (const [uid, reservation] of store.reservations.entries()) {
      if (Date.parse(reservation.expiresAt) <= nowMs) {
        store.reservations.delete(uid);
        for (const host of store.hosts) {
          host.busyBlocks = host.busyBlocks.filter((b) => b.id !== `hold-${uid}`);
        }
      }
    }
  }

  async listEventTypes(baseDateIso?: string): Promise<EventTypeDto[]> {
    const store = getOrCreateStore(baseDateIso);
    this.pruneExpiredHolds(store);
    return [
      {
        id: 1,
        slug: "global-arch-sync",
        title: "Global Engineering Architecture Sync",
        description: "Collective multi-timezone panel across India, UK, US East, and Germany.",
        lengthInMinutes: 30,
        beforeBufferMinutes: 10,
        afterBufferMinutes: 15,
        minimumBookingNoticeMinutes: 30,
        schedulingMode: "collective",
        hosts: structuredClone(store.hosts),
      },
      {
        id: 2,
        slug: "round-robin-triage",
        title: "Round-Robin Customer Escalation",
        description: "Assigns the highest-fairness available engineer across timezones.",
        lengthInMinutes: 30,
        beforeBufferMinutes: 5,
        afterBufferMinutes: 10,
        minimumBookingNoticeMinutes: 15,
        schedulingMode: "round_robin",
        hosts: structuredClone(store.hosts),
      },
    ];
  }

  async getEventTypeById(eventTypeId: number, baseDateIso?: string): Promise<EventTypeDto | null> {
    const list = await this.listEventTypes(baseDateIso);
    return list.find((e) => e.id === eventTypeId) ?? null;
  }

  async listBookings(): Promise<BookingDto[]> {
    const store = getOrCreateStore();
    return Array.from(store.bookings.values()).sort(
      (a, b) => Date.parse(a.start) - Date.parse(b.start),
    );
  }

  async reserveSlot(input: ReserveSlotInput): Promise<SlotReservationDto> {
    const store = getOrCreateStore();
    this.pruneExpiredHolds(store);

    const uid = `res_${crypto.randomUUID().slice(0, 8)}`;
    const startDate = new Date(input.slotStart);
    const slotEnd = addMinutes(startDate, input.slotDuration).toISOString();
    const expiresAt = addMinutes(new Date(), input.reservationDuration).toISOString();

    const reservation: SlotReservationDto = {
      uid,
      eventTypeId: input.eventTypeId,
      slotStart: startDate.toISOString(),
      slotEnd,
      expiresAt,
    };

    store.reservations.set(uid, reservation);
    for (const host of store.hosts) {
      host.busyBlocks.push({
        id: `hold-${uid}`,
        title: `5m Slot Hold (${uid})`,
        startIso: reservation.slotStart,
        endIso: reservation.slotEnd,
        source: "hold",
      });
    }

    return reservation;
  }

  async createBooking(input: CreateBookingInput): Promise<BookingDto> {
    const store = getOrCreateStore();
    this.pruneExpiredHolds(store);

    if (input.reservationUid) {
      store.reservations.delete(input.reservationUid);
      for (const host of store.hosts) {
        host.busyBlocks = host.busyBlocks.filter((b) => b.id !== `hold-${input.reservationUid}`);
      }
    }

    const eventType = await this.getEventTypeById(input.eventTypeId);
    const uid = `bk_${crypto.randomUUID().slice(0, 8)}`;
    const id = store.nextBookingId++;
    const startIso = new Date(input.start).toISOString();
    const endIso = addMinutes(new Date(startIso), input.lengthInMinutes).toISOString();
    const title = eventType?.title ?? "Scheduled Sync";

    const booking: BookingDto = {
      uid,
      id,
      title,
      status: "accepted",
      start: startIso,
      end: endIso,
      duration: input.lengthInMinutes,
      eventTypeId: input.eventTypeId,
      attendees: [input.attendee],
      hosts: (eventType?.hosts ?? []).map((h) => ({
        id: h.id,
        name: h.name,
        username: h.username,
      })),
      meetingUrl: `https://app.cal.com/video/${uid}`,
    };

    store.bookings.set(uid, booking);
    for (const host of store.hosts) {
      host.busyBlocks.push({
        id: `booking-${uid}`,
        title: `${title} (${input.attendee.name})`,
        startIso,
        endIso,
        source: "booking",
      });
    }

    return booking;
  }

  async rescheduleBooking(input: RescheduleBookingInput): Promise<BookingDto> {
    const store = getOrCreateStore();
    const existing = store.bookings.get(input.uid);
    if (!existing) {
      throw new Error(`Booking ${input.uid} not found`);
    }

    const newStartIso = new Date(input.start).toISOString();
    const newEndIso = addMinutes(new Date(newStartIso), existing.duration).toISOString();
    const newUid = `bk_${crypto.randomUUID().slice(0, 8)}`;

    const cancelledOld: BookingDto = {
      ...existing,
      status: "cancelled",
      cancellationReason: input.reason ?? "Rescheduled to new time",
    };
    store.bookings.set(existing.uid, cancelledOld);

    const updated: BookingDto = {
      ...existing,
      uid: newUid,
      id: store.nextBookingId++,
      status: "accepted",
      start: newStartIso,
      end: newEndIso,
      rescheduledFromUid: existing.uid,
    };
    store.bookings.set(newUid, updated);

    for (const host of store.hosts) {
      host.busyBlocks = host.busyBlocks.filter((b) => b.id !== `booking-${existing.uid}`);
      host.busyBlocks.push({
        id: `booking-${newUid}`,
        title: existing.title,
        startIso: newStartIso,
        endIso: newEndIso,
        source: "booking",
      });
    }

    return updated;
  }

  async cancelBooking(input: CancelBookingInput): Promise<BookingDto> {
    const store = getOrCreateStore();
    const existing = store.bookings.get(input.uid);
    if (!existing) {
      throw new Error(`Booking ${input.uid} not found`);
    }

    const cancelled: BookingDto = {
      ...existing,
      status: "cancelled",
      cancellationReason: input.reason ?? "Cancelled via SlotPilot",
    };
    store.bookings.set(input.uid, cancelled);

    for (const host of store.hosts) {
      host.busyBlocks = host.busyBlocks.filter((b) => b.id !== `booking-${existing.uid}`);
    }

    return cancelled;
  }
}
