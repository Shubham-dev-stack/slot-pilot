import { CalApiError } from "@/features/scheduling/repositories/CalApiSchedulingRepository";
import { createSchedulingRepository } from "@/features/scheduling/repositories/SchedulingRepositoryFactory";
import { SchedulingApplicationService } from "@/features/scheduling/services/SchedulingApplicationService";
import { NextResponse } from "next/server";
import { ZodError } from "zod";

export function buildSchedulingService(request: Request): SchedulingApplicationService {
  const headerApiKey = request.headers.get("x-cal-api-key");
  const repository = createSchedulingRepository(headerApiKey);
  return new SchedulingApplicationService(repository);
}

export function handleRouteError(error: unknown): NextResponse {
  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        status: "error",
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid request payload",
          details: error.flatten(),
        },
      },
      { status: 400 },
    );
  }

  if (error instanceof CalApiError) {
    return NextResponse.json(
      {
        status: "error",
        error: {
          code: error.code,
          message: error.message,
        },
      },
      { status: error.status },
    );
  }

  const message = error instanceof Error ? error.message : "Unexpected error";
  return NextResponse.json(
    {
      status: "error",
      error: {
        code: "INTERNAL_ERROR",
        message,
      },
    },
    { status: 500 },
  );
}
