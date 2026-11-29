/**
 * Decision Drill: decisions under time pressure, the military observe -> orient -> decide -> act
 * loop trained on short scenarios. Each scenario has one best first action and the principle behind
 * it, so a wrong answer still teaches the rule. Fixed, reviewed content (no AI); the safety and
 * first-aid ones follow widely taught basics and are not a substitute for a first-aid course.
 *
 * Pure (tests/decision-drills.test.ts).
 */

export interface DecisionScenario {
  id: string;
  domain: 'first aid' | 'environment' | 'safety' | 'priorities' | 'people';
  situation: string;
  /** The first option is the best one; options are shuffled for display. */
  options: [string, string, string, string];
  /** The principle, shown after the answer. */
  why: string;
}

export const DECISION_SECONDS = 20;
export const DRILL_LENGTH = 5;

export const DECISION_SCENARIOS: DecisionScenario[] = [
  {
    id: 'scene-safety',
    domain: 'first aid',
    situation: 'A cyclist is down in the middle of a busy road, not moving. Cars are still passing. What do you do first?',
    options: [
      'Make the scene safe first: warn or stop traffic, then approach',
      'Run straight to them',
      'Move them to the pavement immediately',
      'Look for their phone to call their family',
    ],
    why: 'Scene safety first. A second casualty helps no one: secure the danger, then assess and call emergency services.',
  },
  {
    id: 'severe-bleeding',
    domain: 'first aid',
    situation: "A friend's forearm is cut and bright red blood is spurting. First action?",
    options: [
      'Firm, direct pressure on the wound with a cloth, and call emergency services',
      'Rinse the wound under the tap first',
      'Go and look for antiseptic',
      'Raise the arm and wait to see if it stops',
    ],
    why: 'Catastrophic bleeding kills in minutes: stop it first with hard, direct pressure, and get help coming.',
  },
  {
    id: 'not-breathing',
    domain: 'first aid',
    situation: 'Someone collapses. They do not respond and are not breathing normally. What now?',
    options: [
      'Call the emergency number and start chest compressions',
      'Give them some water',
      'Wait a minute for breathing to return',
      'Put them in the recovery position and go for help',
    ],
    why: 'Unresponsive and not breathing normally means cardiac arrest: call, then compress hard and fast. Every minute without CPR costs survival.',
  },
  {
    id: 'breathing-unresponsive',
    domain: 'first aid',
    situation: 'Someone is unresponsive but breathing normally. No sign of injury to the neck or back. What do you do?',
    options: [
      'Recovery position, call for help, keep checking their breathing',
      'Start chest compressions',
      'Sit them upright against a wall',
      'Try to give them something to drink',
    ],
    why: 'Breathing but unresponsive: protect the airway (recovery position), get help, and monitor. Start CPR only if breathing stops.',
  },
  {
    id: 'choking',
    domain: 'first aid',
    situation: 'An adult is choking: they cannot speak, cough or breathe. What do you do?',
    options: [
      'Back blows and abdominal thrusts, and call emergency services if it does not clear',
      'Give them a glass of water',
      'Wait for it to pass',
      'Lie them down on their back',
    ],
    why: 'A complete blockage will not clear on its own: act immediately with back blows and abdominal thrusts, and get help.',
  },
  {
    id: 'heat-stroke',
    domain: 'environment',
    situation: 'On a hot march a teammate becomes confused, has hot skin and has stopped sweating. What do you do?',
    options: [
      'Stop, get them into shade, cool them aggressively with water, call for medical help',
      'Keep going: the finish is close',
      'Give them an energy drink and slow the pace',
      'Put a jacket on them so they do not get chilled',
    ],
    why: 'Confusion plus hot skin in the heat is heat stroke, a medical emergency: stop the activity, cool fast, get help.',
  },
  {
    id: 'hypothermia',
    domain: 'environment',
    situation: 'After hours in cold rain a teammate is shivering hard, slurring and clumsy. What do you do?',
    options: [
      'Get them out of the wind, replace wet clothes, insulate them, give a warm sweet drink if alert',
      'Give them alcohol to warm them up',
      'Rub their arms and legs hard',
      'Make them run to warm up',
    ],
    why: 'Stop the heat loss: shelter, dry layers, insulation (also from the ground), warm sugary drink if they can swallow. No alcohol, no rough handling.',
  },
  {
    id: 'lost',
    domain: 'environment',
    situation: 'On a hike you realise you are lost and the sun is setting. First move?',
    options: [
      'Stop, think, observe, plan: stay put if unsure and make yourself easy to find',
      'Walk fast in the direction that feels right',
      'Split up to find the trail quicker',
      'Take the steep gully down: it is the shortest way',
    ],
    why: 'S.T.O.P. Moving while lost usually makes it worse. Conserve energy, stay together, and help rescuers find you.',
  },
  {
    id: 'fire',
    domain: 'safety',
    situation: 'The fire alarm goes off and there is light smoke in the hallway. What do you do?',
    options: [
      'Stay low, leave by the nearest safe exit, no lifts, close doors behind you',
      'Pack your laptop and bag first',
      'Take the lift: it is faster',
      'Wait in your room to see if it is real',
    ],
    why: 'Get out, stay out, call for help. Belongings are replaceable; smoke rises, and closed doors slow a fire.',
  },
  {
    id: 'de-escalation',
    domain: 'people',
    situation: 'A stranger is shouting at you and moving closer. You are not in danger yet. Best response?',
    options: [
      'Calm low voice, open hands, create distance, and leave if it continues',
      'Match their volume so they back down',
      'Put a hand on their shoulder to calm them',
      'Insult them back',
    ],
    why: 'De-escalate and create distance: you lose nothing by walking away, and you avoid giving the conflict fuel.',
  },
  {
    id: 'last-30-min',
    domain: 'priorities',
    situation: 'Thirty minutes before an exam you can: review your weakest topic, reorganise your notes, or answer messages. What do you do?',
    options: [
      'Review the weakest topic',
      'Reorganise the notes so they look clean',
      'Answer the messages to clear your head',
      'A bit of all three',
    ],
    why: 'Spend scarce time where it changes the outcome most. Tidy notes and an empty inbox feel productive but do not move the mission.',
  },
  {
    id: 'deadline-request',
    domain: 'priorities',
    situation: "Two hours before a hard deadline, a teammate asks for help with something that isn't urgent. What do you do?",
    options: [
      'Acknowledge it and agree a time right after the deadline',
      'Drop your work and help now',
      'Ignore the message',
      'Do half of each',
    ],
    why: 'Protect the main effort, but keep the team: acknowledge, and commit to a specific time. Splitting attention fails both.',
  },
  {
    id: 'plan-breaks',
    domain: 'priorities',
    situation: 'Your bus is cancelled and you will miss your evening gym session. What do you do?',
    options: [
      'Switch to your alternate plan: a bodyweight session or a run, now',
      'Skip training today: the plan is ruined',
      'Wait for the next bus and train late, whatever happens',
      'Make it up with a double session tomorrow',
    ],
    why: 'PACE: when the primary plan fails, move to the alternate at once. The routine matters more than the perfect session; doubling up tomorrow invites injury.',
  },
  {
    id: 'conflicting-reports',
    domain: 'priorities',
    situation: 'Two people tell you opposite things about where the group should meet, ten minutes before the start. What do you do?',
    options: [
      'Check the source: confirm with the organiser, then tell the group one clear answer',
      'Go with whoever sounded more confident',
      'Go to both places',
      'Wait until someone sorts it out',
    ],
    why: 'Observe before you decide: go to the source of truth, decide, then communicate it clearly so the group acts together.',
  },
];

/** Deterministic shuffle (mulberry32) so a drill can be replayed and tested. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], next: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export interface DrillQuestion {
  scenario: DecisionScenario;
  /** Options in display order. */
  options: string[];
  /** Index of the best option in `options`. */
  answer: number;
}

/** A drill of `count` different scenarios with shuffled options. */
export function buildDrill(seed: number, count = DRILL_LENGTH): DrillQuestion[] {
  const next = rng(seed);
  return shuffle(DECISION_SCENARIOS, next)
    .slice(0, Math.min(count, DECISION_SCENARIOS.length))
    .map((scenario) => {
      const options = shuffle([...scenario.options], next);
      return { scenario, options, answer: options.indexOf(scenario.options[0]) };
    });
}

export interface DrillResult {
  correct: number;
  total: number;
  /** Average seconds to decide, over answered questions (timeouts count as the full time). */
  avgSeconds: number;
}

/** `answers[i]` = chosen option index, or null on timeout; `seconds[i]` = time taken. */
export function scoreDrill(drill: DrillQuestion[], answers: Array<number | null>, seconds: number[]): DrillResult {
  const correct = drill.filter((q, i) => answers[i] === q.answer).length;
  const times = drill.map((_, i) => (answers[i] === null ? DECISION_SECONDS : Math.min(DECISION_SECONDS, Math.max(0, seconds[i] ?? DECISION_SECONDS))));
  const avg = times.length ? times.reduce((s, t) => s + t, 0) / times.length : 0;
  return { correct, total: drill.length, avgSeconds: Math.round(avg * 10) / 10 };
}
