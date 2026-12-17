import { MCP_TOOL_DEFINITIONS, McpToolService } from "@/features/mcp/services/McpToolService";
import { buildSchedulingService, handleRouteError } from "@/lib/http/routeHelpers";
import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json({
    protocol: "mcp-jsonrpc-2.0",
    server: "slot-pilot",
    tools: MCP_TOOL_DEFINITIONS,
  });
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const service = new McpToolService(buildSchedulingService(request));
    const response = await service.dispatch(body);
    return NextResponse.json(response);
  } catch (error) {
    return handleRouteError(error);
  }
}
