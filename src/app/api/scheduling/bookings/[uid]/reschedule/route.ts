import { buildSchedulingService, handleRouteError } from "@/lib/http/routeHelpers";
import { NextResponse } from "next/server";
import { z } from "zod";

const BodySchema = z.object({
  start: z.string().datetime({ offset: true }),
  reason: z.string().max(300).optional(),
});

export async function POST(request: Request, context: { params: Promise<{ uid: string }> }) {
  try {
    const { uid } = await context.params;
    const body = BodySchema.parse(await request.json());
    const service = buildSchedulingService(request);
    const data = await service.rescheduleBooking({ uid, ...body });
    return NextResponse.json({ status: "success", data });
  } catch (error) {
    return handleRouteError(error);
  }
}
