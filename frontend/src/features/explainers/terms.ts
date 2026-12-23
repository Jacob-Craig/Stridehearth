import type { TermDefinition } from './explainer';

/**
 * Every abbreviation and jargon term the UI explains with a `Term`. Definitions are shared across features,
 * so they all live here: plain-language versions of GLOSSARY.md that may leave detail out but are never
 * wrong. Check a changed definition against the glossary entry named in its comment.
 */
export const TERM_IDS = [
  'ctl',
  'atl',
  'tsb',
  'acwr',
  'monotony',
  'strain',
  'training-load',
  'cs',
  'd-prime',
  'cp',
  'w-prime',
  'lthr',
  'max-hr',
  'resting-hr',
  'threshold-pace',
  'ngp',
  'gap',
  'ef',
  'aerobic-decoupling',
  'vdot',
  'vo2max',
  'effective-vo2max',
  'correction-factor',
  'marathon-shape',
  'course-derating',
  'seiler-zone',
  'intensity-distribution',
  'stamina',
  'rss',
  'rtss',
  'hrss',
  'ambient-temperature',
  'heat-acclimation',
  'altitude-acclimation',
] as const;

export type TermId = (typeof TERM_IDS)[number];

export const TERMS: Readonly<Record<TermId, TermDefinition>> = {
  // Fitness (CTL): EWMA of Daily Load, 42-day time constant.
  ctl: {
    id: 'ctl',
    label: 'CTL',
    expansion: 'Chronic Training Load',
    definition:
      'Your Fitness: your average daily Training Load over about the last six weeks, with recent days counting most.',
  },
  // Fatigue (ATL): EWMA of Daily Load, 7-day time constant.
  atl: {
    id: 'atl',
    label: 'ATL',
    expansion: 'Acute Training Load',
    definition:
      'Your Fatigue: your average daily Training Load over about the last week, with recent days counting most.',
  },
  // Form (TSB): yesterday's Fitness minus yesterday's Fatigue.
  tsb: {
    id: 'tsb',
    label: 'TSB',
    expansion: 'Training Stress Balance',
    definition:
      'Your Form: yesterday’s Fitness minus yesterday’s Fatigue. Below zero you are tired from training; above zero you are fresh.',
  },
  // Acute:Chronic Workload Ratio (ACWR) and ACWR Corridor (0.80–1.30).
  acwr: {
    id: 'acwr',
    label: 'ACWR',
    expansion: 'Acute:Chronic Workload Ratio',
    definition:
      'Your average daily load of the last 7 days divided by that of the 28 days before. 0.8 to 1.3 is steady.',
  },
  // Monotony: mean of the last 7 Daily Loads over their standard deviation.
  monotony: {
    id: 'monotony',
    label: 'Monotony',
    definition:
      'How little your daily Training Load varied over the last 7 days. Higher means the days were more alike.',
  },
  // Strain: the last 7 days' total Daily Load times their Monotony.
  strain: {
    id: 'strain',
    label: 'Strain',
    definition:
      'Your total Training Load of the last 7 days times its Monotony. A hard week with little variety scores high.',
  },
  // Training Load: one hour at threshold is 100.
  'training-load': {
    id: 'training-load',
    label: 'Training Load',
    definition:
      'How hard one activity was on your body, as one number. One hour at your threshold scores 100.',
  },
  // Critical Speed (CS): fitted from 2–20 minute Peak Efforts of the last 90 days.
  cs: {
    id: 'cs',
    label: 'CS',
    expansion: 'Critical Speed',
    definition:
      'The fastest pace you can hold without steadily using up your D′, fitted from your best 2–20 minute efforts of 90 days.',
  },
  // D′ (D prime): metres above CS; spent above it, recovers below it.
  'd-prime': {
    id: 'd-prime',
    label: 'D′',
    expansion: 'D prime',
    definition:
      'The distance, in metres, you can run faster than your Critical Speed before you must slow down. It refills below it.',
  },
  // Critical Power (CP): CS's counterpart for running power, in watts.
  cp: {
    id: 'cp',
    label: 'CP',
    expansion: 'Critical Power',
    definition:
      'Critical Speed’s counterpart for running power: the highest power, in watts, you can hold without steadily using up your W′.',
  },
  // W′ (W prime): joules above CP.
  'w-prime': {
    id: 'w-prime',
    label: 'W′',
    expansion: 'W prime',
    definition:
      'The work, in joules, you can do above your Critical Power before you must ease off. Power’s version of D′.',
  },
  // Threshold: lactate-threshold heart rate, in bpm; heart-rate Zones are percentages of it.
  lthr: {
    id: 'lthr',
    label: 'LTHR',
    expansion: 'Lactate threshold heart rate',
    definition:
      'Your heart rate, in bpm, at the hardest effort you can keep up for a long time. Your heart-rate Zones come from it.',
  },
  // Threshold: max HR; VO2max Estimate uses heart-rate reserve from max and resting HR.
  'max-hr': {
    id: 'max-hr',
    label: 'Max HR',
    expansion: 'Maximum heart rate',
    definition:
      'The highest heart rate, in bpm, you reach in an all-out effort. With Resting HR it lets us estimate your aerobic fitness (VO2max).',
  },
  // Threshold: resting HR.
  'resting-hr': {
    id: 'resting-hr',
    label: 'Resting HR',
    expansion: 'Resting heart rate',
    definition:
      'Your heart rate, in bpm, when fully at rest, such as on waking. With Max HR it lets us estimate your aerobic fitness (VO2max).',
  },
  // Threshold: threshold pace; pace Zones and rTSS Training Load use it.
  'threshold-pace': {
    id: 'threshold-pace',
    label: 'Threshold pace',
    definition:
      'The fastest pace per km you can keep up for a long time. Your pace Zones and pace-based Training Load come from it.',
  },
  // Normalized Graded Pace (NGP): GAP weighted towards the harder stretches.
  ngp: {
    id: 'ngp',
    label: 'NGP',
    expansion: 'Normalized Graded Pace',
    definition:
      'Your pace adjusted for hills and weighted towards your harder stretches, so an uneven Run compares fairly with a steady one.',
  },
  // Grade-Adjusted Pace (GAP): the flat-ground pace for the same effort.
  gap: {
    id: 'gap',
    label: 'GAP',
    expansion: 'Grade-Adjusted Pace',
    definition:
      'The pace you would have held on flat ground for the same effort. Uphill it is faster than your real pace.',
  },
  // Efficiency Factor (EF): NGP in m/min over average heart rate.
  ef: {
    id: 'ef',
    label: 'EF',
    expansion: 'Efficiency Factor',
    definition:
      'Your Normalized Graded Pace, in metres per minute, divided by your average heart rate. Higher means more speed per heartbeat.',
  },
  // Aerobic Decoupling: EF's fall from the first half to the second; below 5% is coupled.
  'aerobic-decoupling': {
    id: 'aerobic-decoupling',
    label: 'Aerobic Decoupling',
    definition:
      'How much your Efficiency Factor fell from the first half of a steady Run to the second. Under 5% means heart rate kept pace.',
  },
  // VDOT: Daniels' measure of running ability; a 19:57 5K is VDOT 50.
  vdot: {
    id: 'vdot',
    label: 'VDOT',
    definition:
      'Jack Daniels’ score of running ability, in ml/kg/min, read from a race time. A 19:57 5K is VDOT 50.',
  },
  // VO2max Estimate: from steady pace against heart-rate reserve, on the VDOT scale.
  vo2max: {
    id: 'vo2max',
    label: 'VO2max',
    expansion: 'VO2max Estimate',
    definition:
      'The most oxygen your body can use, in ml/kg/min, estimated from a steady Run’s pace and heart rate. Higher is fitter.',
  },
  // Effective VO2max: Moving-Time-weighted 30-day mean times the Correction Factor.
  'effective-vo2max': {
    id: 'effective-vo2max',
    label: 'Effective VO2max',
    definition:
      'Your VO2max on a day: the average estimate of your Runs over the 30 days before, adjusted to agree with your races.',
  },
  // Correction Factor: best race VDOT of 365 days over the 30-day mean, kept within 0.8–1.2.
  'correction-factor': {
    id: 'correction-factor',
    label: 'Correction Factor',
    definition:
      'What your VO2max Estimates are multiplied by, between 0.8 and 1.2, so they agree with your best race of the last year.',
  },
  // Marathon Shape: volume and long runs against targets set by Effective VO2max, 0–100%.
  'marathon-shape': {
    id: 'marathon-shape',
    label: 'Marathon Shape',
    definition:
      'How ready your weekly volume and long runs are for a marathon, from 0 to 100%. Below 100% slows longer race predictions.',
  },
  // Course Derating: Heat Derating of the race-day temperature times 1 + 4 x climb / distance.
  'course-derating': {
    id: 'course-derating',
    label: 'Course Derating',
    definition:
      'How much slower heat above 20 °C and a hilly course make your race-day times. A metre of climb costs about 4 flat metres.',
  },
  // Zone: Seiler's three, grouping Friel's five (1–2, 3–4, 5).
  'seiler-zone': {
    id: 'seiler-zone',
    label: 'Seiler zone',
    definition:
      'One of three effort bands: zone 1 is easy, zone 2 is between your two thresholds, zone 3 is above the second.',
  },
  // Intensity Distribution: Threshold-heavy if zone 2 >= zone 1, else Polarized if zone 3 > zone 2, else
  // Pyramidal; compares the zones with each other, not with their target corridors.
  'intensity-distribution': {
    id: 'intensity-distribution',
    label: 'Intensity Distribution',
    definition:
      'Threshold-heavy: zone 2 at least matches zone 1. Otherwise Polarized: more zone 3 than zone 2. Otherwise Pyramidal. It ignores the targets.',
  },
  // Stamina: the share of D′ left at each moment of a Run.
  stamina: {
    id: 'stamina',
    label: 'Stamina',
    definition:
      'How much of your D′ you have left at each moment of a Run, from 100% (full) to 0% (empty).',
  },
  // Training Load Method RSS: power against Critical Power, for Runs, Walks and Hikes; tried first.
  rss: {
    id: 'rss',
    label: 'RSS',
    expansion: 'Running Stress Score',
    definition:
      'Training Load from running power against your Critical Power. Used first, when a Run, Walk or Hike has power and CP is set.',
  },
  // Training Load Method rTSS: NGP against threshold pace over Moving Time, for Runs; tried second.
  rtss: {
    id: 'rtss',
    label: 'rTSS',
    definition:
      'Training Load from a Run’s Normalized Graded Pace against your threshold pace. Used when RSS is not possible.',
  },
  // Training Load Method HRSS: Banister's TRIMP over heart rate, normalised to one hour at LTHR; any sport; last.
  hrss: {
    id: 'hrss',
    label: 'HRSS',
    expansion: 'Heart Rate Stress Score',
    definition:
      'Training Load from heart rate, using your Resting and Max HR. Used for any sport when power and pace cannot be.',
  },
  // Ambient Temperature: the device's median temperature less the 6 °C Wrist-Heat Correction, or a weather service.
  'ambient-temperature': {
    id: 'ambient-temperature',
    label: 'Ambient Temperature',
    definition:
      'The air temperature during the activity: your watch’s reading less 6 °C for wrist heat, or a weather service’s.',
  },
  // Heat Acclimation: +100/14 a day with 20 min or more above 22 °C, −100/21 any other day.
  'heat-acclimation': {
    id: 'heat-acclimation',
    label: 'Heat Acclimation',
    definition:
      'How adapted you are to heat, 0–100%. A day with 20 min or more of activity above 22 °C raises it; other days lower it.',
  },
  // Altitude Acclimation: as Heat Acclimation, for 20 min or more above 800 m Mean Altitude.
  'altitude-acclimation': {
    id: 'altitude-acclimation',
    label: 'Altitude Acclimation',
    definition:
      'How adapted you are to altitude, 0–100%. A day with 20 min or more of activity above 800 m raises it; other days lower it.',
  },
};
