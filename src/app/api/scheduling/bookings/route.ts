import { CreateBookingRequestSchema } from "@/features/scheduling/dto/scheduling.dto";
import { buildSchedulingService, handleRouteError } from "@/lib/http/routeHelpers";
import { NextResponse } from "next/server";

export async function POST(request: Request) {
  try {
    const raw = await request.json();
    const dto = CreateBookingRequestSchema.parse(raw);
    const service = buildSchedulingService(request);
    const data = await service.createBooking(dto);
    return NextResponse.json({ status: "success", data });
  } catch (error) {
    return handleRouteError(error);
  }
}
