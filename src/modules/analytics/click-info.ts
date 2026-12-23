import { createHmac } from 'node:crypto';

export const MAX_USER_AGENT_LENGTH = 512;

/**
 * Crawlers and link-preview fetchers (Slack, WhatsApp, X…) that follow a
 * short link without a human clicking it. Best effort: not exhaustive.
 */
const BOT_PATTERN =
  /bot\b|bot\/|crawler|spider|crawling|preview|facebookexternalhit|slackbot|whatsapp|telegram|discord|embedly|headless/i;

/** Raw request data the click recorder needs. */
export interface ClickRequest {
  ip: string | undefined;
  referer: string | undefined;
  userAgent: string | undefined;
}

/** What is stored for each click. */
export interface ClickInfo {
  referrer: string | null;
  userAgent: string | null;
  ipHash: string | null;
}

export function isBot(userAgent: string | undefined): boolean {
  return userAgent !== undefined && BOT_PATTERN.test(userAgent);
}

/** Keeps only the hostname (lowercase, without "www."), or null if absent/invalid. */
export function normalizeReferrer(referer: string | undefined): string | null {
  if (referer === undefined || referer.trim() === '') return null;
  try {
    const url = new URL(referer);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.hostname.toLowerCase().replace(/^www\./, '') || null;
  } catch {
    return null;
  }
}

/** "::ffff:1.2.3.4" (IPv4-mapped IPv6) and "1.2.3.4" are the same visitor. */
export function normalizeIp(ip: string): string {
  const trimmed = ip.trim().toLowerCase();
  return trimmed.startsWith('::ffff:') && trimmed.includes('.') ? trimmed.slice(7) : trimmed;
}

/** Keyed hash: counts unique visitors without storing the IP itself. */
export function hashIp(ip: string | undefined, secret: string): string | null {
  if (ip === undefined || ip.trim() === '') return null;
  return createHmac('sha256', secret).update(normalizeIp(ip)).digest('base64url');
}

export function truncateUserAgent(userAgent: string | undefined): string | null {
  if (userAgent === undefined || userAgent.trim() === '') return null;
  return userAgent.slice(0, MAX_USER_AGENT_LENGTH);
}

export function buildClickInfo(request: ClickRequest, secret: string): ClickInfo {
  return {
    referrer: normalizeReferrer(request.referer),
    userAgent: truncateUserAgent(request.userAgent),
    ipHash: hashIp(request.ip, secret),
  };
}

/**
 * Fallback when CLICK_HASH_SECRET is not set: a key derived from the JWT
 * secret, so the JWT secret itself is never used as the HMAC key.
 */
export function deriveClickHashSecret(jwtSecret: string): string {
  return createHmac('sha256', jwtSecret).update('snap:click-ip-hash').digest('base64url');
}
