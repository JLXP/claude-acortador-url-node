import { buildClickInfo, isBot, type ClickRequest } from './click-info.js';
import type { ClicksRepository } from './clicks.repository.js';

export interface ClicksService {
  /** Stores the click unless it comes from a known bot. Returns whether it was stored. */
  record(code: string, request: ClickRequest): boolean;
}

export function clicksService(repo: ClicksRepository, hashSecret: string): ClicksService {
  return {
    record(code, request) {
      if (isBot(request.userAgent)) return false;
      return repo.record(code, buildClickInfo(request, hashSecret));
    },
  };
}
