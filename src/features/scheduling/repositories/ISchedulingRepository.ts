import type { BookingDto, EventTypeDto, SlotReservationDto } from "../dto/scheduling.dto";

export type ReserveSlotInput = {
  eventTypeId: number;
  slotStart: string;
  slotDuration: number;
  reservationDuration: number;
};

export type CreateBookingInput = {
  eventTypeId: number;
  start: string;
  lengthInMinutes: number;
  attendee: {
    name: string;
    email: string;
    timeZone: string;
  };
  reservationUid?: string;
  note?: string;
};

export type RescheduleBookingInput = {
  uid: string;
  start: string;
  reason?: string;
};

export type CancelBookingInput = {
  uid: string;
  reason?: string;
};

export interface ISchedulingRepository {
  readonly mode: "sandbox" | "cal_api_v2";
  listEventTypes(baseDateIso?: string): Promise<EventTypeDto[]>;
  getEventTypeById(eventTypeId: number, baseDateIso?: string): Promise<EventTypeDto | null>;
  listBookings(): Promise<BookingDto[]>;
  reserveSlot(input: ReserveSlotInput): Promise<SlotReservationDto>;
  createBooking(input: CreateBookingInput): Promise<BookingDto>;
  rescheduleBooking(input: RescheduleBookingInput): Promise<BookingDto>;
  cancelBooking(input: CancelBookingInput): Promise<BookingDto>;
}
