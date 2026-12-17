import { buildSchedulingService, handleRouteError } from "@/lib/http/routeHelpers";
import { NextResponse } from "next/server";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const baseDateIso = url.searchParams.get("baseDateIso") ?? undefined;
    const service = buildSchedulingService(request);
    const data = await service.listEventTypes(baseDateIso);
    return NextResponse.json({ status: "success", data });
  } catch (error) {
    return handleRouteError(error);
  }
}
