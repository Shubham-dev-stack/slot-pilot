import {
  AnalyzeSlotsRequestSchema,
  CancelBookingRequestSchema,
  CreateBookingRequestSchema,
  RescheduleBookingRequestSchema,
  ReserveSlotRequestSchema,
} from "@/features/scheduling/dto/scheduling.dto";
import type { SchedulingApplicationService } from "@/features/scheduling/services/SchedulingApplicationService";
import { z } from "zod";

export const MCP_TOOL_DEFINITIONS = [
  {
    name: "find_team_slots",
    description:
      "Evaluate multi-timezone team availability using Cal.com v2 scheduling rules, buffers, and fairness ranking.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        eventTypeId: { type: "number" },
        startDateIso: { type: "string" },
        days: { type: "number" },
        requesterTimeZone: { type: "string" },
      },
      required: ["eventTypeId", "startDateIso"],
    },
  },
  {
    name: "explain_slot_conflict",
    description:
      "Return exact per-host blocking reasons (busy event, buffer conflict, OOO override, daily cap, outside working hours) for unavailable slots.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        eventTypeId: { type: "number" },
        startDateIso: { type: "string" },
        requesterTimeZone: { type: "string" },
      },
      required: ["query", "eventTypeId", "startDateIso"],
    },
  },
  {
    name: "hold_slot",
    description: "Create a temporary 5-minute slot reservation (POST /v2/slots/reservations).",
    inputSchema: {
      type: "object",
      properties: {
        eventTypeId: { type: "number" },
        slotStart: { type: "string" },
        slotDuration: { type: "number" },
      },
      required: ["eventTypeId", "slotStart"],
    },
  },
  {
    name: "create_booking",
    description: "Confirm and book an open or held slot (POST /v2/bookings).",
    inputSchema: {
      type: "object",
      properties: {
        eventTypeId: { type: "number" },
        start: { type: "string" },
        lengthInMinutes: { type: "number" },
        attendee: {
          type: "object",
          properties: {
            name: { type: "string" },
            email: { type: "string" },
            timeZone: { type: "string" },
          },
          required: ["name", "email", "timeZone"],
        },
        reservationUid: { type: "string" },
      },
      required: ["eventTypeId", "start", "attendee"],
    },
  },
  {
    name: "reschedule_booking",
    description: "Reschedule an existing booking UID to a new ISO timestamp.",
    inputSchema: {
      type: "object",
      properties: {
        uid: { type: "string" },
        start: { type: "string" },
        reason: { type: "string" },
      },
      required: ["uid", "start"],
    },
  },
  {
    name: "cancel_booking",
    description: "Cancel an existing booking UID and free the host busy blocks.",
    inputSchema: {
      type: "object",
      properties: {
        uid: { type: "string" },
        reason: { type: "string" },
      },
      required: ["uid"],
    },
  },
] as const;

export const JsonRpcRequestSchema = z.object({
  jsonrpc: z.literal("2.0").default("2.0"),
  id: z.union([z.string(), z.number()]).default(1),
  method: z.enum(["tools/list", "tools/call"]),
  params: z
    .object({
      name: z.string().optional(),
      arguments: z.record(z.string(), z.unknown()).optional(),
    })
    .optional(),
});

export class McpToolService {
  constructor(private readonly schedulingService: SchedulingApplicationService) {}

  async dispatch(rawBody: unknown) {
    const parsed = JsonRpcRequestSchema.parse(rawBody);

    if (parsed.method === "tools/list") {
      return {
        jsonrpc: "2.0" as const,
        id: parsed.id,
        result: { tools: MCP_TOOL_DEFINITIONS },
      };
    }

    const toolName = parsed.params?.name;
    const args = parsed.params?.arguments ?? {};

    switch (toolName) {
      case "find_team_slots": {
        const dto = AnalyzeSlotsRequestSchema.parse(args);
        const analysis = await this.schedulingService.analyzeSlots(dto);
        return {
          jsonrpc: "2.0" as const,
          id: parsed.id,
          result: {
            tool: toolName,
            summary: `Found ${analysis.stats.openCount} open slots out of ${analysis.stats.totalSlotsEvaluated} evaluated in ${analysis.stats.computeTimeMs}ms`,
            topOpenSlots: analysis.topOpenSlots,
          },
        };
      }
      case "explain_slot_conflict": {
        const dto = AnalyzeSlotsRequestSchema.parse(args);
        const analysis = await this.schedulingService.analyzeSlots(dto);
        return {
          jsonrpc: "2.0" as const,
          id: parsed.id,
          result: {
            tool: toolName,
            intent: analysis.intent,
            conflictHighlights: analysis.conflictHighlights,
          },
        };
      }
      case "hold_slot": {
        const dto = ReserveSlotRequestSchema.parse(args);
        const reservation = await this.schedulingService.reserveSlot(dto);
        return {
          jsonrpc: "2.0" as const,
          id: parsed.id,
          result: { tool: toolName, reservation },
        };
      }
      case "create_booking": {
        const dto = CreateBookingRequestSchema.parse(args);
        const booking = await this.schedulingService.createBooking(dto);
        return {
          jsonrpc: "2.0" as const,
          id: parsed.id,
          result: { tool: toolName, booking },
        };
      }
      case "reschedule_booking": {
        const dto = RescheduleBookingRequestSchema.parse(args);
        const booking = await this.schedulingService.rescheduleBooking(dto);
        return {
          jsonrpc: "2.0" as const,
          id: parsed.id,
          result: { tool: toolName, booking },
        };
      }
      case "cancel_booking": {
        const dto = CancelBookingRequestSchema.parse(args);
        const booking = await this.schedulingService.cancelBooking(dto);
        return {
          jsonrpc: "2.0" as const,
          id: parsed.id,
          result: { tool: toolName, booking },
        };
      }
      default:
        throw new Error(`Unknown MCP tool: ${toolName ?? "(missing)"}`);
    }
  }
}
