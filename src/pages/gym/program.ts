import type { Unit } from './lib';

/** The 12-week program from GYM_PLAN.md as data. `demo` is a key into public/demos/manifest.json. */
export interface ProgEx { name: string; sets: number; reps: number; unit: Unit; text?: string; note?: string; demo?: string; one?: boolean }
export interface ProgDay { dow: number; name: string; kind: 'workout' | 'mobility' | 'free'; blurb: string; exercises: ProgEx[] }

const ex = (name: string, sets: number, reps: number, unit: Unit, demo?: string, text?: string, note?: string, one?: boolean): ProgEx => ({ name, sets, reps, unit, demo, text, note, one });

export const PROGRAM: ProgDay[] = [
  { dow: 1, name: 'Push', kind: 'workout', blurb: 'Bench heavy, then chest, shoulders and arms. Flying push-ups first while fresh.', exercises: [
    ex('Flying push-up power reps', 3, 3, 'bw', 'clap_pushup', '3 × 3', 'Explosive, stop before form breaks. Do these first.'),
    ex('Planche lean', 2, 20, 'sec', 'planche_lean', '2 × 15–20 s', 'Light touch only. Stop on wrist pain or elbow tingling.'),
    ex('Bench press', 4, 5, 'kg', 'bench', '4 × 5 · start ~35 kg', '3 s lowering, elbows about 45°, 2–3 reps left.'),
    ex('Incline dumbbell press', 3, 9, 'kg', 'incline_db', '3 × 8–10'),
    ex('Cable lateral raise', 3, 13, 'kg', 'lateral', '3 × 12–15', 'Slow, feel the side delt (mind-muscle).'),
    ex('Overhead press', 3, 7, 'kg', 'ohp', '3 × 6–8 · bar 20 kg or 10 kg dumbbells'),
    ex('Triceps pushdown', 3, 11, 'kg', 'pushdown', '3 × 10–12'),
    ex('Cable fly', 3, 12, 'kg', 'cable_fly', '3 × 12'),
    ex('Dips', 3, 7, 'bw', 'dips', '3 × 6–8', "Today's one exercise. Skip if the elbow tingles.", true),
  ] },
  { dow: 2, name: 'Pull', kind: 'workout', blurb: 'Pull-ups and muscle-up work, then back and biceps.', exercises: [
    ex('Pull-up', 5, 2, 'bw', 'pullup', '5 × 1–2', "Today's one exercise. Clean reps, full hang.", true),
    ex('Pull-up negative', 3, 3, 'bw', 'pullup', '3 × 3', '5 s lowering.'),
    ex('Explosive pull-up', 3, 2, 'bw', 'explosive_pullup', '3 × 2', 'Pull toward the chest.'),
    ex('Chest-supported row', 3, 9, 'kg', 'chest_row', '3 × 8–10'),
    ex('Rear delt fly', 3, 13, 'kg', 'rear_delt', '3 × 12–15'),
    ex('Cable curl', 3, 11, 'kg', 'cable_curl', '3 × 10–12', 'Slow, mind-muscle.'),
    ex('Hammer curl', 2, 10, 'kg', 'hammer', '2 × 10'),
    ex('One-arm chin-up negative', 1, 2, 'bw', 'oac_negative', '1 × 2', 'Very slow. Elbow tendons work hard here.'),
    ex('Muscle-up transition drill', 2, 3, 'bw', 'mu_transition', '2 × 3'),
    ex('Dead hang', 2, 30, 'sec', 'bar_hang', '2 × 30 s'),
    ex('Fingertip hang', 2, 10, 'sec', 'finger_hang', '2 × 10 s'),
  ] },
  { dow: 3, name: 'Mobility: hips and back', kind: 'mobility', blurb: '35 min. Open the Mobility tab for the full routine, then keep the one exercise easy.', exercises: [
    ex('Split squat', 3, 8, 'bw', 'split_squat', '3 × 8 each leg', "Today's one exercise, easy effort (or a light RDL).", true),
  ] },
  { dow: 4, name: 'Deadlift + legs', kind: 'workout', blurb: 'Deadlift heavy, then legs. Finish with hip mobility.', exercises: [
    ex('Deadlift', 4, 4, 'kg', 'deadlift', '4 × 4 · start ~60 kg', 'Add 2.5 kg when every set is clean with 2 reps left.'),
    ex('Back squat', 4, 6, 'kg', 'squat', '4 × 6', 'Week 1: find a weight with 2–3 reps left.'),
    ex('Romanian deadlift', 3, 8, 'kg', 'rdl', '3 × 8', "Today's one exercise.", true),
    ex('Seated leg curl', 3, 11, 'kg', 'leg_curl', '3 × 10–12'),
    ex('Bulgarian split squat', 3, 8, 'kg', 'split_squat', '3 × 8 each leg'),
    ex('Standing calf raise', 3, 12, 'kg', 'calf', '3 × 12', '3 s lowering (tendon work).'),
    ex('Nordic lowering', 2, 4, 'bw', 'nordic', '2 × 3–4 (from week 3)', 'Slow lowering, hamstring tendon work.'),
  ] },
  { dow: 5, name: 'Upper pump + skills', kind: 'workout', blurb: 'Handstand and planche work, then shoulders, arms and chest. Keep pulling light after Thursday.', exercises: [
    ex('Wall handstand hold', 5, 18, 'sec', 'wall_handstand', '5 × 15–20 s'),
    ex('Pike push-up', 4, 6, 'bw', 'pike_pushup', '4 × 5–8', "Today's one exercise. On parallettes.", true),
    ex('Pseudo-planche push-up', 3, 5, 'bw', 'pppu', '3 × 5'),
    ex('Planche lean', 3, 20, 'sec', 'planche_lean', '3 × 20 s'),
    ex('Frog stand', 3, 20, 'sec', 'frog_stand', '3 × 20 s'),
    ex('Incline dumbbell press', 3, 11, 'kg', 'incline_db', '3 × 10–12'),
    ex('Cable lateral raise', 3, 13, 'kg', 'lateral', '3 × 12–15'),
    ex('Rear delt fly', 3, 13, 'kg', 'rear_delt', '3 × 12–15'),
    ex('Cable curl', 3, 13, 'kg', 'cable_curl', '3 × 12–15'),
    ex('Overhead cable triceps extension', 3, 13, 'kg', 'oh_triceps', '3 × 12–15'),
  ] },
  { dow: 6, name: 'Free day', kind: 'free', blurb: 'Your choice: home dumbbells, skills, a run, a sport. The one exercise is the minimum.', exercises: [] },
  { dow: 0, name: 'Mobility: shoulders and spine', kind: 'mobility', blurb: '35 min. Open the Mobility tab for the full routine, then keep the one exercise easy.', exercises: [
    ex('Inverted row', 4, 10, 'bw', 'inv_row', '4 × 8–12', "Today's one exercise, easy effort (or easy push-ups).", true),
  ] },
];

/** Cardio the user can add whenever; never required. */
export const CARDIO = [
  { id: 'zone2', name: 'Easy run or run-walk (zone 2)', minutes: 20, demo: undefined },
  { id: 'intervals', name: 'Intervals: 4 × 200–400 m, walk between', minutes: 20, demo: undefined },
  { id: 'rope', name: 'Jump rope', minutes: 10, demo: 'jump_rope' },
  { id: 'incline', name: 'Incline walk', minutes: 25, demo: undefined },
  { id: 'rower', name: 'Rower or air bike', minutes: 15, demo: undefined },
] as const;

// ---------------------------------------------------------------- mobility

export interface MobItem { name: string; dose: string; demo?: string; src: string; note?: string }
export interface MobRoutine { id: string; name: string; when: string; minutes: number; blurb: string; items: MobItem[] }

const WR = 'Wrestler mobility reel', TK = 'Tim Kuijsters', GL = 'Glute-length reel', BC = 'Brett Contreras reel', MW = 'Morning warm-up reel', PL = 'Plan', RH = 'Rehab';

export const MOBILITY: MobRoutine[] = [
  { id: 'neck', name: 'Neck and upper-back rehab', when: 'Every day, and before every workout', minutes: 12, blurb: 'Calms the neck and the muscles below the traps and teaches the shoulder blades to sit back and down. Slow, easy reps. Stop any drill that makes the tingling worse or spread, and check with a doctor or physio before pushing on.', items: [
    { name: 'Chin tucks', dose: '2 × 10, hold 5 s', src: RH, note: 'Slide the chin straight back (a double chin), not down. Lying on your back first; seated once that is easy.' },
    { name: 'Deep neck nods', dose: '2 × 10', src: RH, note: 'Lying on your back, head on the floor: a tiny "yes" nod. Gentle, no straining at the front of the neck.' },
    { name: 'Shoulder-blade squeeze, back and down', dose: '2 × 12, hold 3 s', src: RH, note: 'Pull the shoulder blades back and DOWN toward the back pockets. Never shrug up toward the ears.' },
    { name: 'Wall slides', dose: '2 × 8', src: RH, note: 'Back and forearms on the wall, slide up only as far as the shoulders stay down. Works the low traps.' },
    { name: 'Open book', dose: '8 each side', demo: 'thoracic_rot', src: RH, note: 'Lying on your side, knees bent: open the top arm across. Turns the upper back, not the neck.' },
    { name: 'Cat-cow', dose: '10 slow reps', demo: 'cat_cow', src: RH },
    { name: 'Doorway chest stretch', dose: '2 × 30 s', demo: 'chest_stretch', src: RH, note: 'Forearm on the door frame, step through gently. Back off if the hand tingles.' },
    { name: 'Nerve glides (sliders)', dose: '10 easy each arm', src: RH, note: 'Arm out to the side, palm up. Bend the wrist back while tilting the head TOWARD that arm, then release both together. Gentle sliders only, never into tingling.' },
    { name: 'Grip and fingers', dose: '2 × 15', demo: 'forearm_s', src: RH, note: 'Putty squeeze, finger extension against a rubber band, light wrist curls.' },
    { name: "Child's pose", dose: '60 s', demo: 'childs', src: RH, note: 'Breathe slowly into the upper back.' },
  ] },
  { id: 'primer', name: 'Daily primer', when: 'Every day, before training', minutes: 10, blurb: 'Loosens the back and hips and preps wrists and shoulders. Dynamic only: static holds go after lifting.', items: [
    { name: 'Arm circles and hip circles', dose: '30 s each', demo: 'arm_circles', src: MW, note: 'Loosen joints and spine, get rid of sleep stiffness.' },
    { name: 'Cat-cow', dose: '10 slow reps', demo: 'cat_cow', src: MW },
    { name: 'Thoracic rotation (open book)', dose: '8 each side', demo: 'thoracic_rot', src: PL },
    { name: 'Hip 90/90 transitions', dose: '8 each way', demo: 'hip_9090', src: WR, note: 'Feels intense. Stay in a range you control.' },
    { name: 'Hip flexor stretch', dose: '45 s each side', demo: 'hip_flexor', src: PL, note: 'Squeeze the glute on the back leg (helps the pelvic tilt).' },
    { name: 'Deep squat hold at the wall', dose: '60 s', demo: 'deep_squat_wall', src: TK },
    { name: 'Wrist prep', dose: '2 min', demo: 'wrist_prep', src: PL, note: 'Circles, palm lifts, finger extensions.' },
    { name: 'Bar hang', dose: '30–60 s', demo: 'bar_hang', src: PL, note: 'Decompresses the spine and opens the shoulders.' },
    { name: 'Spinal locomotion', dose: '15 s', demo: 'spinal_loco', src: TK },
    { name: 'Coiling core', dose: '5 reps each side', demo: 'coiling_core', src: TK },
  ] },
  { id: 'wrestler', name: 'Wrestler mobility routine', when: 'Wed or any warm-up', minutes: 8, blurb: 'The routine from the Russian wrestler reel. Start with easy ranges: it looks harder than it is.', items: [
    { name: 'Hand walkouts', dose: '2 × 6', demo: 'walkout', src: WR, note: 'Walk out to plank, then walk yourself back up.' },
    { name: 'Hamstring lunges', dose: '2 × 6 each side', demo: 'hamstring_lunge', src: WR, note: 'Try to bring chest toward the knee. Do not force it.' },
    { name: '90/90s', dose: '2 × 8', demo: 'hip_9090', src: WR },
    { name: 'Kick-throughs', dose: '2 × 10', demo: 'kick_through', src: WR, note: 'Go as fast as you can with control.' },
  ] },
  { id: 'wed', name: 'Mobility day: hips and back', when: 'Wednesday', minutes: 35, blurb: 'The long session for your tight back and hips. Do the daily primer first. Hold stretches 60–90 s: strong pull, not pain.', items: [
    { name: 'Hamstring lunges and walkouts', dose: '2 × 6', demo: 'hamstring_lunge', src: WR },
    { name: 'Hip 90/90 transitions', dose: '2 × 8', demo: 'hip_9090', src: WR },
    { name: 'Pigeon pose', dose: '90 s each side', demo: 'pigeon', src: PL },
    { name: 'Hip flexor with glute squeeze', dose: '60 s each side', demo: 'hip_flexor', src: PL },
    { name: 'Lengthened glute work', dose: '2 × 8 each side', demo: 'lengthened_glute', src: GL, note: 'Start with hand support, then slowly let the leg reach further back. Strong in the long position.' },
    { name: 'Toe-tuck sit and crawling', dose: '3 × 30 s', demo: 'toe_tuck', src: BC, note: 'Trains the foot-to-glute line.' },
    { name: 'Hamstring stretch', dose: '60 s each side', demo: 'hamstring', src: PL },
    { name: 'Standing pancake (hinge)', dose: '3 × 45 s', demo: 'pancake', src: TK },
    { name: 'Deep squat hold at the wall', dose: '2 × 60 s', demo: 'deep_squat_wall', src: TK },
    { name: 'Bar hang', dose: '60–90 s', demo: 'bar_hang', src: PL },
  ] },
  { id: 'sun', name: 'Mobility day: shoulders and spine', when: 'Sunday', minutes: 35, blurb: 'Opens the shoulders, spine and wrists for handstand, planche and the bridge. Do the daily primer first. Do not force end range.', items: [
    { name: 'Chest and shoulder stretch', dose: '60 s each side', demo: 'chest_stretch', src: PL },
    { name: 'Wall bridge', dose: '3 × 20 s', demo: 'wall_bridge', src: TK, note: 'Hands on a wall or bench, not the floor, until your shoulders open up.' },
    { name: 'Skin-the-cat and German hang', dose: '3 × 5 s', demo: 'german_hang', src: TK, note: 'Start with feet on the floor. Never hang in the full German hang before your shoulders are ready.' },
    { name: 'Cross-reach bridge', dose: '2 × 8 each side', demo: 'cross_bridge', src: TK },
    { name: 'Seiza and sissy squat', dose: '3 × 8–10', demo: 'seiza', src: TK, note: 'Knee tendon work: go slowly and use a support.' },
    { name: 'Spinal locomotion', dose: '3 × 15 s', demo: 'spinal_loco', src: TK },
    { name: 'Coiling core', dose: '2 × 6 each side', demo: 'coiling_core', src: TK },
    { name: 'Wrist prep and frog stand', dose: '3 × 20 s', demo: 'frog_stand', src: PL },
    { name: "Child's pose", dose: '60 s', demo: 'childs', src: PL },
  ] },
  { id: 'post', name: 'After-workout stretch', when: 'After every workout', minutes: 3, blurb: 'Static stretch for what you just worked. Soreness is fine. Tightness is not.', items: [
    { name: 'Chest and shoulder stretch', dose: '45 s', demo: 'chest_stretch', src: PL },
    { name: 'Hamstring stretch', dose: '45 s', demo: 'hamstring', src: PL },
    { name: 'Hip flexor stretch', dose: '45 s each side', demo: 'hip_flexor', src: PL },
    { name: "Child's pose", dose: '45 s', demo: 'childs', src: PL },
  ] },
  { id: 'eve', name: 'Evening flexibility holds', when: 'Every evening, while watching something', minutes: 10, blurb: 'Where "extremely flexible" comes from. Long, easy holds of 60–120 s. Rotate the focus each night.', items: [
    { name: 'Front and middle splits', dose: '2 × 90 s', demo: 'splits', src: PL },
    { name: 'Standing pancake / butterfly', dose: '2 × 90 s', demo: 'butterfly_s', src: TK },
    { name: 'Pigeon pose', dose: '90 s each side', demo: 'pigeon', src: PL },
    { name: 'Groin stretch', dose: '90 s', demo: 'groin', src: PL },
    { name: 'Wall bridge', dose: '2 × 20 s', demo: 'wall_bridge', src: TK },
  ] },
  { id: 'posture', name: 'Pelvic tilt fix', when: 'Add to the primer 3 days a week', minutes: 6, blurb: 'From the glute and posterior-chain reels, for the anterior pelvic tilt.', items: [
    { name: 'Hip flexor stretch with glute squeeze', dose: '45 s each side', demo: 'hip_flexor', src: GL },
    { name: 'Glute bridge', dose: '2 × 12', demo: 'glute_bridge', src: BC },
    { name: 'Dead bug', dose: '2 × 8 each side', demo: 'dead_bug', src: PL, note: 'Keep the lower back flat to the floor.' },
    { name: 'Toe-tuck sit and crawling', dose: '2 × 30 s', demo: 'toe_tuck', src: BC },
  ] },
];

// ---------------------------------------------------------------- skill ladders

export interface SkillStep { name: string; gate: string; demo?: string }
export interface Skill { id: string; name: string; goal: string; steps: SkillStep[]; /** a safety note shown under the goal */ note?: string }
export const SKILLS: Skill[] = [
  { id: 'first-pushup', name: 'First push-up', goal: 'One full push-up, then 5, then 10', steps: [
    { name: 'Wall push-up', gate: '3 × 12 with a straight body', demo: 'wall_pushup_hold' },
    { name: 'Incline push-up (bench)', gate: '3 × 10', demo: 'pushup' },
    { name: 'Low incline push-up (step)', gate: '3 × 8', demo: 'pushup' },
    { name: 'Push-up negatives', gate: '3 × 3, 5 s down', demo: 'pushup' },
    { name: 'First full push-up', gate: 'One clean rep, chest to the floor', demo: 'pushup' },
    { name: '5 push-ups', gate: '5 clean in a row', demo: 'pushup' },
    { name: '10 push-ups', gate: '10 clean in a row', demo: 'pushup' },
  ] },
  { id: 'first-pullup', name: 'First pull-up', goal: 'One strict pull-up', note: 'Skip the hanging steps (scapular pull-ups, dead hang) for now if they bring on tingling: rows and the pulldown build the same strength.', steps: [
    { name: 'Inverted row, high bar', gate: '3 × 10', demo: 'inv_row' },
    { name: 'Inverted row, waist-high bar', gate: '3 × 8', demo: 'inv_row' },
    { name: 'Lat pulldown', gate: '3 × 10 at half your bodyweight', demo: 'lat_pulldown' },
    { name: 'Scapular pull-ups', gate: '3 × 6, only with no tingling', demo: 'scap_pull' },
    { name: 'Dead hang', gate: '20 s, only with no tingling', demo: 'bar_hang' },
    { name: 'Band-assisted pull-up', gate: '3 × 5', demo: 'band_pullup' },
    { name: 'Pull-up negatives', gate: '3 × 3, 5 s down', demo: 'pullup' },
    { name: 'First pull-up', gate: 'One strict rep from a dead hang', demo: 'pullup' },
  ] },
  { id: 'planche', name: 'Planche', goal: 'Planche and planche push-up (a multi-year goal)', steps: [
    { name: 'Planche lean', gate: '3 × 30 s, arms locked, shoulders well forward of the hands', demo: 'planche_lean' },
    { name: 'Pseudo-planche push-up', gate: '3 × 10 clean with a deep lean', demo: 'pppu' },
    { name: 'Frog stand', gate: '30 s hold', demo: 'frog_stand' },
    { name: 'Tuck planche', gate: '10–15 s hold', demo: 'tuck_planche' },
    { name: 'Advanced tuck planche', gate: '10 s hold, then straddle' },
    { name: 'Planche push-ups', gate: 'Tuck, advanced tuck, straddle, then full' },
  ] },
  { id: 'mu', name: 'Muscle-up', goal: 'A clean muscle-up', steps: [
    { name: '8 clean pull-ups', gate: 'Strict, full range', demo: 'pullup' },
    { name: 'Chest-to-bar / explosive pull-ups', gate: '5 reps to the chest', demo: 'explosive_pullup' },
    { name: 'Transition drills and negatives', gate: '3 × 3', demo: 'mu_transition' },
    { name: 'Banded muscle-up', gate: '3 clean' },
    { name: 'Clean muscle-up', gate: 'Strict, no kip' },
  ] },
  { id: 'oap', name: 'One-arm pull-up', goal: 'A one-arm pull-up', steps: [
    { name: 'Weighted pull-ups', gate: '+25% bodyweight for 5', demo: 'pullup' },
    { name: 'Archer pull-ups', gate: '3 × 5 each side' },
    { name: 'One-arm negatives', gate: '5 s lowering, 3 × 3', demo: 'oac_negative' },
    { name: 'One-arm pull-up', gate: 'One clean rep' },
  ] },
  { id: 'hspu', name: 'Handstand push-up', goal: 'Handstand and handstand push-up', steps: [
    { name: 'Pike push-up', gate: '4 × 8 on parallettes', demo: 'pike_pushup' },
    { name: 'Wall handstand hold', gate: '30 s, belly to the wall', demo: 'wall_handstand' },
    { name: 'Wall handstand push-up', gate: '3 × 3', demo: 'hspu' },
    { name: 'Freestanding handstand', gate: '10 s' },
  ] },
  { id: 'fly', name: 'Flying push-up', goal: 'Flying (superman) push-up', steps: [
    { name: 'Clap push-up', gate: '3 × 5', demo: 'plyo_pushup' },
    { name: 'Explosive push-up', gate: 'Hands clearly leave the floor', demo: 'clap_pushup' },
    { name: 'Flying push-up', gate: 'Hands and feet leave, body in a line' },
  ] },
];

// ---------------------------------------------------------------- 12-week targets

export interface WeekTarget { wk: number; phase: string; bench: string; deadlift: string; note: string }
export const TARGETS: WeekTarget[] = [
  { wk: 1, phase: 'Baseline', bench: '4 × 5 @ 35', deadlift: '4 × 4 @ 60', note: 'Find squat and overhead-press weights. Test max reps.' },
  { wk: 2, phase: 'Base', bench: '4 × 5 @ 37.5', deadlift: '4 × 4 @ 65', note: 'Add reps first.' },
  { wk: 3, phase: 'Base', bench: '4 × 5 @ 40', deadlift: '4 × 4 @ 70', note: 'Nordic lowering starts.' },
  { wk: 4, phase: 'Deload + mini-test', bench: '3 × 5 @ 35', deadlift: '3 × 4 @ 60', note: '60% volume. Test pull-ups, push-ups and plank.' },
  { wk: 5, phase: 'Strength', bench: '4 × 5 @ 40', deadlift: '4 × 4 @ 72.5', note: '' },
  { wk: 6, phase: 'Strength', bench: '4 × 5 @ 42.5', deadlift: '4 × 3 @ 77.5', note: '' },
  { wk: 7, phase: 'Strength', bench: '4 × 4 @ 45', deadlift: '4 × 3 @ 82.5', note: '' },
  { wk: 8, phase: 'Deload + mini-test', bench: '3 × 4 @ 40', deadlift: '3 × 3 @ 70', note: '60% volume. Re-test.' },
  { wk: 9, phase: 'Peak', bench: '4 × 4 @ 45', deadlift: '4 × 3 @ 85', note: '' },
  { wk: 10, phase: 'Peak', bench: '4 × 3 @ 47.5', deadlift: '4 × 2 @ 92.5', note: '' },
  { wk: 11, phase: 'Peak', bench: '3 × 3 @ 50', deadlift: '3 × 2 @ 97.5', note: '' },
  { wk: 12, phase: 'Test week', bench: 'Work to a 3-rep max', deadlift: 'Work to a 3-rep max', note: 'Re-test everything.' },
];

// ---------------------------------------------------------------- Plan B: 8-day rotation
/** From the 1-10 reel: one muscle group a day, a total rep target within a time cap. Month 1 is scaled down (see scaleForWeek). */
export interface ProgB { id: string; name: string; blurb: string; target: { minutes: number; reps: number }; tendon: 'pull' | 'push' | 'legs'; exercise: string; unit: Unit; demo?: string; note: string }
export const PROGRAM_B: ProgB[] = [
  { id: 'b1', name: 'Tricep day', blurb: '75 dips in 20 minutes, in any sets.', target: { minutes: 20, reps: 75 }, tendon: 'push', exercise: 'Dips', unit: 'bw', demo: 'dips', note: 'Month 1: use bench dips or a band if full dips are too hard. Stop on elbow tingling.' },
  { id: 'b2', name: 'Back day', blurb: '150 pull-ups in 25 minutes, in any sets.', target: { minutes: 25, reps: 150 }, tendon: 'pull', exercise: 'Pull-up', unit: 'bw', demo: 'pullup', note: 'Month 1: band-assisted pull-ups, negatives and rows count. Keep reps clean.' },
  { id: 'b3', name: 'Chest day', blurb: '300 push-ups in 30 minutes, in any sets.', target: { minutes: 30, reps: 300 }, tendon: 'push', exercise: 'Push-up', unit: 'bw', demo: 'pushup', note: 'Month 1: incline push-ups when the sets get sloppy. Short rests, steady pace.' },
  { id: 'b4', name: 'Quad day', blurb: '250 squats in 25 minutes, in any sets.', target: { minutes: 25, reps: 250 }, tendon: 'legs', exercise: 'Goblet squat', unit: 'bw', demo: 'goblet', note: 'Bodyweight or a light weight. Slow 3 s lowering on some reps is great for the knees.' },
  { id: 'b5', name: 'Upper back day', blurb: '240 rows in 30 minutes, in any sets.', target: { minutes: 30, reps: 240 }, tendon: 'pull', exercise: 'Inverted row', unit: 'bw', demo: 'inv_row', note: 'Month 1: bend the knees to make rows easier. Squeeze the shoulder blades together.' },
  { id: 'b6', name: 'Shoulder day', blurb: '120 pike push-ups in 15 minutes, in any sets.', target: { minutes: 15, reps: 120 }, tendon: 'push', exercise: 'Pike push-up', unit: 'bw', demo: 'pike_pushup', note: 'Month 1: keep the hips high and the head between the arms. Feet-on-floor version.' },
  { id: 'b7', name: 'Hamstring day', blurb: '150 RDLs in 15 minutes, in any sets.', target: { minutes: 15, reps: 150 }, tendon: 'legs', exercise: 'Romanian deadlift', unit: 'kg', demo: 'rdl', note: 'Light dumbbells or a bar. Hinge at the hips, keep the back flat.' },
  { id: 'b8', name: 'Glute day', blurb: '200 split squats in 20 minutes, in any sets.', target: { minutes: 20, reps: 200 }, tendon: 'legs', exercise: 'Split squat', unit: 'bw', demo: 'split_squat', note: 'Count each leg. Hold the wall or a rail for balance in month 1.' },
];

/** Month 1 is about half the reel's totals, building to the full target. Week 5 onward is 100%. */
export const scaleForWeek = (week: number): number => (week <= 1 ? 0.5 : week === 2 ? 0.6 : week === 3 ? 0.7 : week === 4 ? 0.8 : 1);

const T = 'Tendon';
const TENDON: Record<'pull' | 'push' | 'legs', MobItem[]> = {
  pull: [
    { name: 'Dead hang', dose: '2 × 30–45 s', demo: 'bar_hang', src: T, note: 'Relaxed shoulders, not a max effort.' },
    { name: 'Fingertip hang', dose: '3 × 10–15 s', demo: 'finger_hang', src: T, note: 'Build the grip tendons slowly.' },
    { name: 'Mid-range pull-up hold', dose: '3 × 15 s', demo: 'pullup', src: T, note: 'About 60–70% effort, elbows bent at 90°.' },
    { name: 'Slow wrist curls', dose: '2 × 15', demo: 'wrist_prep', src: T, note: 'Light weight, 3 s lowering.' },
  ],
  push: [
    { name: 'Wrist prep', dose: '2 min', demo: 'wrist_prep', src: T, note: 'Circles, palm lifts and finger extensions.' },
    { name: 'Push-up bottom hold', dose: '3 × 15 s', demo: 'pushup', src: T, note: 'Hold at the bottom, elbows about 45°. Stop on tingling.' },
    { name: 'Band external rotation', dose: '2 × 12', src: T, note: 'Elbow at the side, slow and controlled.' },
    { name: 'Pike hold', dose: '3 × 15 s', demo: 'pike_pushup', src: T, note: 'Shoulder and wrist tendon work.' },
  ],
  legs: [
    { name: 'Wall squat hold (with a band)', dose: '3 × 30–45 s', src: T, note: 'Spanish squat for the patellar tendon. Easy, not a max effort.' },
    { name: 'Tibialis raise', dose: '2 × 15', src: T, note: 'Back against a wall, lift the toes.' },
    { name: 'Slow calf raise', dose: '2 × 12', demo: 'calf', src: T, note: '3 s lowering for the Achilles.' },
    { name: 'Hamstring bridge hold', dose: '3 × 20 s', demo: 'glute_bridge', src: T },
    { name: 'Nordic lowering', dose: '2 × 3–4', demo: 'nordic', src: T, note: 'From week 3. Slow lowering only.' },
  ],
};
const PRE: MobItem[] = [
  { name: 'Cat-cow', dose: '10 slow reps', demo: 'cat_cow', src: 'Before' },
  { name: 'Hip 90/90 transitions', dose: '8 each way', demo: 'hip_9090', src: 'Before', note: 'Stay in a range you control.' },
  { name: 'Thoracic rotation (open book)', dose: '8 each side', demo: 'thoracic_rot', src: 'Before' },
  { name: 'Hand walkouts', dose: '2 × 6', demo: 'walkout', src: 'Before' },
  { name: 'Hamstring lunges', dose: '2 × 6 each side', demo: 'hamstring_lunge', src: 'Before' },
  { name: 'Deep squat hold at the wall', dose: '60 s', demo: 'deep_squat_wall', src: 'Before' },
];
const POST: MobItem[] = [
  { name: 'Hip flexor stretch with glute squeeze', dose: '45 s each side', demo: 'hip_flexor', src: 'After', note: 'For the anterior pelvic tilt.' },
  { name: 'Lengthened glute work', dose: '2 × 8 each side', demo: 'lengthened_glute', src: 'After' },
  { name: 'Toe-tuck sit and crawling', dose: '2 × 30 s', demo: 'toe_tuck', src: 'After' },
  { name: 'Glute bridge', dose: '2 × 12', demo: 'glute_bridge', src: 'After' },
  { name: 'Dead bug', dose: '2 × 8 each side', demo: 'dead_bug', src: 'After', note: 'Keep the lower back flat to the floor.' },
  { name: 'Pigeon pose', dose: '60–90 s each side', demo: 'pigeon', src: 'After' },
  { name: 'Chest and shoulder stretch', dose: '45 s', demo: 'chest_stretch', src: 'After' },
  { name: 'Bar hang', dose: '30–60 s', demo: 'bar_hang', src: 'After', note: 'Decompresses the spine.' },
];
/** The daily tendon + mobility block for a Plan B day: warm-up mobility, the day's tendon work, then the after-stretch. About 25 minutes. */
export function routineForB(sessionId: string, tendon: 'pull' | 'push' | 'legs'): MobRoutine {
  return { id: `bt-${sessionId}`, name: 'Tendon and mobility', when: 'Every day', minutes: 25, blurb: 'Not optional. Mobility first, then the day\'s tendon work, then the after-stretch. Easy effort: 60–70%, never all-out. Stop on pain or tingling.', items: [...PRE, ...TENDON[tendon], ...POST] };
}

// ---------------------------------------------------------------- Rehab first (beginner, DRAFT)
/** A beginner program for a desk worker with trap pain and nerve tingling: rehab first, then strength, then the push-up and pull-up ladders.
    DRAFT: to be finalised after her answers. Four sessions in a rotating cycle; every workout starts with two rehab drills. */
export interface ProgR { id: string; name: string; kind: 'workout' | 'mobility'; blurb: string; routine?: string; exercises: ProgEx[] }
const STOP = 'Stop if the tingling gets worse or spreads; go back one step.';
const tucks = ex('Chin tucks', 2, 10, 'bw', undefined, '2 × 10 · hold 5 s', 'Chin straight back, not down. Rehab first.');
export const PROGRAM_R: ProgR[] = [
  { id: 'r1', name: 'Legs and core', kind: 'workout', blurb: `Two rehab drills, then legs and core. Light weights, slow reps, 2–3 reps left in every set. ${STOP}`, exercises: [
    tucks,
    ex('Shoulder-blade squeeze', 2, 12, 'bw', undefined, '2 × 12 · hold 3 s', 'Back and down, never shrug.'),
    ex('Goblet squat', 3, 10, 'kg', 'goblet', '3 × 10 · start 4–6 kg', 'Hold the bell at the chest, elbows in.'),
    ex('Hip thrust', 3, 10, 'kg', 'hip_thrust', '3 × 10'),
    ex('Romanian deadlift', 3, 10, 'kg', 'rdl', '3 × 10 · light dumbbells', 'Let the arms hang, no shrug. Hinge at the hips, back flat.'),
    ex('Leg curl', 2, 12, 'kg', 'leg_curl', '2 × 12'),
    ex('Dead bug', 3, 8, 'bw', 'dead_bug', '3 × 8 each side', 'Lower back stays flat on the floor.'),
    ex('Calf raise', 2, 15, 'kg', 'calf', '2 × 15'),
  ] },
  { id: 'r2', name: 'Upper back and push', kind: 'workout', blurb: `Two rehab drills, then the upper back that holds the shoulders down, and the first steps to a push-up. Very light. ${STOP}`, exercises: [
    tucks,
    ex('Wall slides', 2, 8, 'bw', undefined, '2 × 8', 'Low traps. Shoulders stay down.'),
    ex('Seated cable row', 3, 12, 'kg', 'chest_row', '3 × 12 · light', 'Pull the shoulder blades back and down first, then the arms.'),
    ex('Face pull', 3, 12, 'kg', 'face_pull', '3 × 12 · very light'),
    ex('Lat pulldown', 3, 10, 'kg', 'lat_pulldown', '3 × 10 · light', 'Stop if the neck or arm tingles.'),
    ex('Wall push-up', 3, 12, 'bw', 'wall_pushup_hold', '3 × 12', 'Body in one line. Step 1 of the push-up ladder.'),
    ex('Push-up plus', 2, 10, 'bw', 'push_up_plus', '2 × 10', 'At the wall or on the knees: push the floor away at the top.'),
    ex('Side plank on knees', 2, 20, 'sec', 'plank', '2 × 20 s each side'),
  ] },
  { id: 'r3', name: 'Full body and pull', kind: 'workout', blurb: `Two rehab drills, then legs, rows and the first steps to a pull-up. Light weights. ${STOP}`, exercises: [
    tucks,
    ex('Nerve glides (sliders)', 1, 10, 'bw', undefined, '10 easy each arm', 'Gentle sliders only, never into tingling.'),
    ex('Leg press', 3, 12, 'kg', 'squat', '3 × 12 · light'),
    ex('One-arm dumbbell row', 3, 10, 'kg', 'db_row', '3 × 10 each arm · 4–6 kg', 'Shoulder away from the ear.'),
    ex('Inverted row, high bar', 3, 8, 'bw', 'inv_row', '3 × 8', 'Step 1 of the pull-up ladder.'),
    ex('Incline push-up', 3, 8, 'bw', 'pushup', '3 × 8 · hands on a bench'),
    ex('Glute bridge', 2, 12, 'bw', 'glute_bridge', '2 × 12'),
    ex('Bird dog', 2, 8, 'bw', 'superman', '2 × 8 each side', 'Slow, keep the hips level.'),
  ] },
  { id: 'r4', name: 'Rehab and mobility day', kind: 'mobility', routine: 'neck', blurb: `The full neck and upper-back routine, slowly. Then an easy walk and one easy exercise. ${STOP}`, exercises: [
    ex('Easy walk', 1, 20, 'bw', undefined, '20–30 min', 'Log 20 when done (minutes). Arms swinging loose.'),
    ex('Wall push-up', 2, 10, 'bw', 'wall_pushup_hold', '2 × 10', 'Easy effort.'),
  ] },
];
