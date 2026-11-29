/**
 * Long effort days: nutrition for the days a normal training-day target is far too low: a ruck
 * march, a field exercise, a selection-style day, a long hike or a race. The Hunter declares the
 * day (duration, intensity, heat); that day's targets gain the extra energy, most of it as
 * carbohydrate, and the System gives a fuelling and hydration plan for before, during and after.
 *
 * Numbers follow standard sports-nutrition guidance, kept conservative:
 *   - extra energy = (average MET of the effort - ~1.5 already counted in the daily target) x kg x
 *     hours (x 0.85 moving time past 2 hours): a 6 h hard loaded march adds ~2,500 kcal for 75 kg;
 *   - during efforts over 90 minutes: 30-60 g carbohydrate an hour (up to 60-90 g past 2.5 h);
 *   - fluids about 0.4-0.8 L an hour (more in heat), never over ~1 L an hour (over-drinking dilutes
 *     blood sodium), with salt/electrolytes past 2 hours or in heat;
 *   - after: protein ~0.3 g/kg and carbohydrate ~1 g/kg within two hours.
 *
 * Pure rules + storage (tests/field-fuel.test.ts).
 */
import { requestSync } from '@/lib/sync-signal';

export const EFFORT_DAYS_KEY = 'wrp_effort_days';
export const EFFORT_DAYS_EVENT = 'wrp:effort-days-updated';

export type EffortIntensity = 'moderate' | 'hard';

export interface EffortDay {
  date: string;
  hours: number;
  intensity: EffortIntensity;
  heat: boolean;
  /** Carrying a load (ruck, kit): more energy for the same pace. */
  loaded: boolean;
}

/** Rough average METs over the effort: steady hike/walk vs a hard march or mixed run/walk. A load
 * adds ~1. Deliberately average, not peak: long efforts are never at full intensity throughout. */
const MET: Record<EffortIntensity, number> = { moderate: 5, hard: 7 };
const LOAD_MET = 1;
/** Efforts over 2 hours include stops: count ~85% of the time as moving. */
const movingShare = (hours: number) => (hours > 2 ? 0.85 : 1);
/** Activity already inside the daily target (its activity multiplier), per hour. */
const BASELINE_MET = 1.5;

export interface EffortPlan {
  extraKcal: number;
  extraCarbs: number;
  /** Litres across the whole day (baseline + the effort). */
  fluidLitresDay: number;
  /** Litres an hour during the effort. */
  fluidPerHour: number;
  /** Grams of carbohydrate an hour during the effort (0 when it is short). */
  carbsPerHour: [number, number];
  electrolytes: boolean;
  before: string;
  during: string;
  after: string;
  warnings: string[];
}

export const MAX_EFFORT_HOURS = 16;
/** Share of an effort day's extra energy given as carbohydrate; the rest is fat. */
export const EFFORT_CARB_SHARE = 0.75;

export function effortPlan(day: Pick<EffortDay, 'hours' | 'intensity' | 'heat' | 'loaded'>, bodyKg: number): EffortPlan {
  const kg = bodyKg > 30 && bodyKg < 250 ? bodyKg : 75;
  const hours = Math.max(0.5, Math.min(MAX_EFFORT_HOURS, Number(day.hours) || 0));
  const met = MET[day.intensity] + (day.loaded ? LOAD_MET : 0);
  const extraKcal = Math.round(((met - BASELINE_MET) * kg * hours * movingShare(hours)) / 50) * 50;
  // ~75% of the extra as carbohydrate (what long efforts burn, and the body stores least of), the
  // rest as fat (nutrition-lab.ts), keeping total carbohydrate under ~12 g/kg on the hardest days.
  const extraCarbs = Math.round((extraKcal * EFFORT_CARB_SHARE) / 4 / 5) * 5;

  const perHour = Math.min(1, (day.intensity === 'hard' ? 0.6 : 0.45) + (day.heat ? 0.25 : 0) + (day.loaded ? 0.05 : 0));
  const fluidPerHour = Math.round(perHour * 20) / 20;
  const fluidLitresDay = Math.round((kg * 0.035 + fluidPerHour * hours) * 10) / 10;

  const carbsPerHour: [number, number] = hours < 1.5 ? [0, 0] : hours >= 2.5 ? [60, 90] : [30, 60];
  const electrolytes = hours >= 2 || day.heat;
  const preCarbs = Math.round(kg * 1.5);
  const protein = Math.round(kg * 0.3);
  const postCarbs = Math.round(kg * 1);

  const warnings = [
    'Do not drink more than about 1 L an hour: over-drinking without salt is dangerous too.',
    ...(day.heat
      ? ['Heat: stop, cool down and get help if you feel dizzy, confused, stop sweating, or get a headache with nausea.']
      : []),
    ...(hours >= 6 ? ['Over 6 hours: eat real food at every long stop, not only snacks.'] : []),
  ];

  return {
    extraKcal,
    extraCarbs,
    fluidLitresDay,
    fluidPerHour,
    carbsPerHour,
    electrolytes,
    before: `2-3 hours before: a familiar carb-based meal, about ${preCarbs} g of carbohydrate, low in fat and fibre. 0.5 L of water.`,
    during:
      carbsPerHour[1] === 0
        ? `About ${fluidPerHour} L of water an hour. No food needed for an effort this short.`
        : `${carbsPerHour[0]}-${carbsPerHour[1]} g of carbohydrate an hour (dates, bananas, bread, sports drink), starting in the first hour; about ${fluidPerHour} L of fluid an hour${electrolytes ? ', with salt or an electrolyte drink' : ''}.`,
    after: `Within 2 hours: about ${protein} g of protein and ${postCarbs} g of carbohydrate (a full meal), and drink until your urine is pale.`,
    warnings,
  };
}

/** Clean input, or an error the form can show. */
export function validateEffortDay(input: Partial<EffortDay> & { date: string }): { day: EffortDay } | { error: string } {
  const hours = Math.round((Number(input.hours) || 0) * 2) / 2;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return { error: 'Pick the day.' };
  if (!(hours >= 1) || hours > MAX_EFFORT_HOURS) return { error: `Duration between 1 and ${MAX_EFFORT_HOURS} hours.` };
  return {
    day: {
      date: input.date,
      hours,
      intensity: input.intensity === 'hard' ? 'hard' : 'moderate',
      heat: Boolean(input.heat),
      loaded: Boolean(input.loaded),
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Storage (synced, 14 days kept)
// ---------------------------------------------------------------------------------------------

export function getEffortDays(): EffortDay[] {
  try {
    const v = JSON.parse(localStorage.getItem(EFFORT_DAYS_KEY) || '[]');
    return Array.isArray(v) ? v.filter((d) => d && typeof d.date === 'string' && Number.isFinite(d.hours)) : [];
  } catch {
    return [];
  }
}

export const getEffortDay = (date: string): EffortDay | null => getEffortDays().find((d) => d.date === date) || null;

const save = (list: EffortDay[]) => {
  const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date)).slice(-14);
  try {
    localStorage.setItem(EFFORT_DAYS_KEY, JSON.stringify(sorted));
  } catch {
    // ignore
  }
  requestSync();
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(EFFORT_DAYS_EVENT));
};

export const saveEffortDay = (day: EffortDay): void => save([...getEffortDays().filter((d) => d.date !== day.date), day]);
export const removeEffortDay = (date: string): void => save(getEffortDays().filter((d) => d.date !== date));
