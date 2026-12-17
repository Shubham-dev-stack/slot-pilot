import { SlotPilotWorkbench } from "@/features/scheduling/components/SlotPilotWorkbench";
import { createSchedulingRepository } from "@/features/scheduling/repositories/SchedulingRepositoryFactory";
import { SchedulingApplicationService } from "@/features/scheduling/services/SchedulingApplicationService";
import { addDays, format } from "date-fns";

export const dynamic = "force-dynamic";

function getInitialWeekdayIso(): string {
  const now = new Date();
  const day = now.getUTCDay();
  const offset = day === 6 ? 2 : day === 0 ? 1 : 0;
  return format(addDays(now, offset), "yyyy-MM-dd");
}

export default async function HomePage() {
  const defaultStartDateIso = getInitialWeekdayIso();
  const repository = createSchedulingRepository();
  const service = new SchedulingApplicationService(repository);

  const { eventTypes, bookings } = await service.listEventTypes(defaultStartDateIso);
  const firstEventTypeId = eventTypes[0]?.id ?? 1;

  const initialAnalysis = await service.analyzeSlots({
    query: "Find 30m sync across IST, London, and Berlin with 15m buffer",
    eventTypeId: firstEventTypeId,
    durationMinutes: 30,
    bufferMinutes: 15,
    startDateIso: defaultStartDateIso,
    days: 3,
    requesterTimeZone: "Asia/Kolkata",
  });

  return (
    <SlotPilotWorkbench
      initialEventTypes={eventTypes}
      initialBookings={bookings}
      initialAnalysis={initialAnalysis}
      defaultStartDateIso={defaultStartDateIso}
    />
  );
}
