import { CalApiSchedulingRepository } from "./CalApiSchedulingRepository";
import type { ISchedulingRepository } from "./ISchedulingRepository";
import { SandboxSchedulingRepository } from "./SandboxSchedulingRepository";

export function createSchedulingRepository(requestApiKey?: string | null): ISchedulingRepository {
  const apiKey = requestApiKey?.trim() || process.env.CAL_API_KEY?.trim();
  if (apiKey) {
    const apiUrl = process.env.CAL_API_URL?.trim() || "https://api.cal.com/v2";
    const username = process.env.NEXT_PUBLIC_CAL_USERNAME?.trim() || undefined;
    return new CalApiSchedulingRepository(apiKey, apiUrl, username);
  }
  return new SandboxSchedulingRepository();
}
