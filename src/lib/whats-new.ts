/**
 * "What's new": a one-time card for existing Hunters after a big update (WhatsNewCard.tsx). New
 * Hunters get the orientation tour instead, so starting the tour marks the current version as
 * seen (system-guide.ts). Bump WHATS_NEW_VERSION and rewrite WHATS_NEW_ITEMS for the next one.
 */
import { requestSync } from '@/lib/sync-signal';

export const WHATS_NEW_KEY = 'wrp_whats_new_seen';
export const WHATS_NEW_VERSION = '2026-11-training-doctrine';

export interface WhatsNewItem {
  title: string;
  body: string;
  /** Where "OPEN" takes the Hunter. */
  to: string;
}

export const WHATS_NEW_ITEMS: WhatsNewItem[] = [
  {
    title: 'Start of day',
    body: 'A 20-second readiness check-in (sleep, soreness) adapts your training; the Morning Brief sets your intent and timed priorities.',
    to: '/?view=quests',
  },
  {
    title: 'Fairer penalties, and a sick day',
    body: 'A missed day now means make-up work and a short After-Action Review, never punishing exercise. Sick or injured? Report Unfit for Training in your Profile.',
    to: '/profile',
  },
  {
    title: 'Gates as missions',
    body: 'Give each Gate an intent and a backup plan, see if you are on schedule, review it when it ends, and re-plan a breach.',
    to: '/?view=dungeons',
  },
  {
    title: 'Fitness test preparation',
    body: 'THEIA plans toward a test date: military entry, US Army, Navy SEAL PST, special operations selection. Set your targets, get run paces and ruck steps.',
    to: '/dailyphysical',
  },
  {
    title: 'Mental Skills Training',
    body: 'Tactical breathing, thought checks, mental rehearsal and timed decision drills (Mental Lab).',
    to: '/mental-skills',
  },
  {
    title: 'Weekly Report and team readiness',
    body: 'Your week as an After-Action Review (SYSTEM menu). In your Party, share your readiness level if you want to.',
    to: '/weekly-report',
  },
];

export function shouldShowWhatsNew(): boolean {
  try {
    return localStorage.getItem(WHATS_NEW_KEY) !== WHATS_NEW_VERSION;
  } catch {
    return false;
  }
}

export function markWhatsNewSeen(): void {
  try {
    localStorage.setItem(WHATS_NEW_KEY, WHATS_NEW_VERSION);
  } catch {
    // ignore
  }
  requestSync();
}
