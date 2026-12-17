# SlotPilot

**Multi-timezone team scheduling, O(n log n) availability conflict debugger, 5-minute slot holds, and MCP JSON-RPC endpoint built on Cal.com API v2.**

SlotPilot turns opaque "no slots available" scheduling screens into an interactive diagnostic workbench: ask in plain English, see ranked cross-timezone windows with fairness scores, inspect *exact* per-host conflict causes (busy events, buffer envelopes, out-of-office overrides, daily caps, minimum notice, and active holds), and run the full `hold -> book -> reschedule -> cancel` lifecycle.

---

## Architecture

Structured using Vertical Slice Architecture, Repository Pattern + Dependency Injection, and strict Zod DTO validation:

- `src/features/scheduling/dto/scheduling.dto.ts` — Explicit Zod DTOs for hosts, busy intervals, conflict traces, reservations, bookings, and NL intents.
- `src/features/scheduling/services/SlotEngineService.ts` — O(n log n) interval-merging & binary-search slot engine (no quadratic scans) with timezone comfort scoring and exact conflict attribution.
- `src/features/scheduling/services/IntentParserService.ts` — Deterministic natural-language query parser (durations, buffers, host/timezone aliases, conflict-explanation intent).
- `src/features/scheduling/repositories/`
  - `ISchedulingRepository.ts` — Shared repository contract.
  - `SandboxSchedulingRepository.ts` — Zero-config multi-timezone sandbox (4 global engineers across `Asia/Kolkata`, `Europe/London`, `America/New_York`, `Europe/Berlin`).
  - `CalApiSchedulingRepository.ts` — Live Cal.com API v2 adapter using endpoint-specific `cal-api-version` headers (`2024-06-14` for `/event-types`, `2024-09-04` for `/slots` & `/slots/reservations`, `2026-02-25` for `/bookings`).
  - `SchedulingRepositoryFactory.ts` — Entry-point factory selecting Sandbox or Live API v2 mode.
- `src/features/mcp/services/McpToolService.ts` — JSON-RPC 2.0 MCP tool server (`POST /api/mcp`) exposing `find_team_slots`, `explain_slot_conflict`, `hold_slot`, `create_booking`, `reschedule_booking`, and `cancel_booking`.

---

## Quick Start

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. SlotPilot runs out of the box in **Deterministic Sandbox** mode with zero configuration, or you can click **Connect Cal API v2** in the header (or set `CAL_API_KEY` in `.env.local`) to connect a real Cal.com account.

## Verification

```bash
npm run typecheck
npm test
npm run lint
npm run build
```
