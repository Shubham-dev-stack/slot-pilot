import { z } from "zod";

export const WorkingWindowSchema = z.object({
  dayOfWeek: z.number().int().min(0).max(6),
  startMinute: z.number().int().min(0).max(1439),
  endMinute: z.number().int().min(1).max(1440),
});

export const DateOverrideSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  isOutOfOffice: z.boolean(),
  reason: z.string().optional(),
  startMinute: z.number().int().min(0).max(1439).optional(),
  endMinute: z.number().int().min(1).max(1440).optional(),
});

export const BusyBlockSchema = z.object({
  id: z.string(),
  title: z.string(),
  startIso: z.string().datetime({ offset: true }),
  endIso: z.string().datetime({ offset: true }),
  source: z.enum(["calendar", "booking", "hold"]),
});

export const HostScheduleSchema = z.object({
  id: z.number().int(),
  username: z.string(),
  name: z.string(),
  role: z.string(),
  timeZone: z.string(),
  dailyLimit: z.number().int().positive().optional(),
  workingWindows: z.array(WorkingWindowSchema),
  dateOverrides: z.array(DateOverrideSchema).default([]),
  busyBlocks: z.array(BusyBlockSchema).default([]),
});

export const EventTypeDtoSchema = z.object({
  id: z.number().int(),
  slug: z.string(),
  title: z.string(),
  description: z.string().nullable().optional(),
  lengthInMinutes: z.number().int().positive(),
  beforeBufferMinutes: z.number().int().min(0).default(0),
  afterBufferMinutes: z.number().int().min(0).default(0),
  minimumBookingNoticeMinutes: z.number().int().min(0).default(30),
  schedulingMode: z.enum(["collective", "round_robin"]).default("collective"),
  hosts: z.array(HostScheduleSchema),
});

export const HostLocalWindowSchema = z.object({
  hostId: z.number().int(),
  hostName: z.string(),
  timeZone: z.string(),
  localLabel: z.string(),
  localHour: z.number().min(0).max(24),
  comfort: z.enum(["ideal", "stretch", "off_hours"]),
});

export const SlotConflictReasonSchema = z.object({
  hostId: z.number().int(),
  hostName: z.string(),
  timeZone: z.string(),
  code: z.enum([
    "OUTSIDE_WORKING_HOURS",
    "OUT_OF_OFFICE",
    "BUSY_EVENT",
    "BUFFER_CONFLICT",
    "MINIMUM_NOTICE",
    "DAILY_LIMIT_REACHED",
    "ACTIVE_HOLD",
  ]),
  summary: z.string(),
});

export const EvaluatedSlotDtoSchema = z.object({
  startIso: z.string(),
  endIso: z.string(),
  available: z.boolean(),
  fairnessScore: z.number().min(0).max(100),
  assignedHostIds: z.array(z.number().int()),
  hostLocalTimes: z.array(HostLocalWindowSchema),
  conflicts: z.array(SlotConflictReasonSchema),
});

export const SlotReservationDtoSchema = z.object({
  uid: z.string(),
  eventTypeId: z.number().int(),
  slotStart: z.string(),
  slotEnd: z.string(),
  expiresAt: z.string(),
});

export const BookingAttendeeDtoSchema = z.object({
  name: z.string().min(1),
  email: z.string().email(),
  timeZone: z.string().min(1),
});

export const BookingDtoSchema = z.object({
  uid: z.string(),
  id: z.number().int(),
  title: z.string(),
  status: z.enum(["accepted", "pending", "cancelled", "rejected", "awaiting_host"]),
  start: z.string(),
  end: z.string(),
  duration: z.number().int().positive(),
  eventTypeId: z.number().int(),
  attendees: z.array(BookingAttendeeDtoSchema),
  hosts: z.array(
    z.object({
      id: z.number().int(),
      name: z.string(),
      username: z.string().optional(),
    }),
  ),
  meetingUrl: z.string().nullable().optional(),
  rescheduledFromUid: z.string().optional(),
  cancellationReason: z.string().optional(),
});

export const ParsedIntentDtoSchema = z.object({
  mode: z.enum(["find_slots", "explain_conflict"]),
  durationMinutes: z.number().int().min(15).max(180),
  bufferMinutes: z.number().int().min(0).max(60),
  hostUsernames: z.array(z.string()),
  dayOffsetStart: z.number().int().min(0).max(14),
  dayCount: z.number().int().min(1).max(7),
  targetHourUtc: z.number().int().min(0).max(23).optional(),
  targetMinuteUtc: z.number().int().min(0).max(59).optional(),
  preferComfortableHours: z.boolean(),
  summary: z.string(),
});

export const AnalyzeSlotsRequestSchema = z.object({
  query: z.string().max(400).optional(),
  eventTypeId: z.number().int().positive(),
  hostIds: z.array(z.number().int()).optional(),
  durationMinutes: z.number().int().min(15).max(180).optional(),
  bufferMinutes: z.number().int().min(0).max(60).optional(),
  startDateIso: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  days: z.number().int().min(1).max(7).default(3),
  requesterTimeZone: z.string().default("UTC"),
});

export const ReserveSlotRequestSchema = z.object({
  eventTypeId: z.number().int().positive(),
  slotStart: z.string().datetime({ offset: true }),
  slotDuration: z.number().int().min(15).max(180).default(30),
  reservationDuration: z.number().int().min(1).max(15).default(5),
});

export const CreateBookingRequestSchema = z.object({
  eventTypeId: z.number().int().positive(),
  start: z.string().datetime({ offset: true }),
  lengthInMinutes: z.number().int().min(15).max(180).default(30),
  attendee: BookingAttendeeDtoSchema,
  reservationUid: z.string().optional(),
  note: z.string().max(500).optional(),
});

export const RescheduleBookingRequestSchema = z.object({
  uid: z.string().min(1),
  start: z.string().datetime({ offset: true }),
  reason: z.string().max(300).optional(),
});

export const CancelBookingRequestSchema = z.object({
  uid: z.string().min(1),
  reason: z.string().max(300).optional(),
});

export type WorkingWindow = z.infer<typeof WorkingWindowSchema>;
export type DateOverride = z.infer<typeof DateOverrideSchema>;
export type BusyBlock = z.infer<typeof BusyBlockSchema>;
export type HostSchedule = z.infer<typeof HostScheduleSchema>;
export type EventTypeDto = z.infer<typeof EventTypeDtoSchema>;
export type HostLocalWindow = z.infer<typeof HostLocalWindowSchema>;
export type SlotConflictReason = z.infer<typeof SlotConflictReasonSchema>;
export type EvaluatedSlotDto = z.infer<typeof EvaluatedSlotDtoSchema>;
export type SlotReservationDto = z.infer<typeof SlotReservationDtoSchema>;
export type BookingDto = z.infer<typeof BookingDtoSchema>;
export type ParsedIntentDto = z.infer<typeof ParsedIntentDtoSchema>;
export type AnalyzeSlotsRequest = z.infer<typeof AnalyzeSlotsRequestSchema>;
