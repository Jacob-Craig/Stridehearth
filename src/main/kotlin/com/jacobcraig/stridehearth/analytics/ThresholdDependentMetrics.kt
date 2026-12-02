package com.jacobcraig.stridehearth.analytics

/**
 * The derived data of one Activity that depends on the **Thresholds** in force on its date, and so is recomputed alone
 * when they or the **Athlete Time Zone** change (ADR-0014): its **Training Load** and, for a Run, its **VO2max
 * Estimate** ([vo2max], null for any other sport) and the [WorkoutEvidence] its **Workout Type** is classified from
 * ([workoutEvidence], null for any other sport or a Run without Grade-Adjusted Pace), and its seconds in each of Seiler's
 * zones for **Polarized Load Focus** ([zoneSeconds], null for any other sport, a Run without Grade-Adjusted Pace, or a
 * Run with no sample placed in a zone).
 */
data class ThresholdDependentMetrics(
    val trainingLoad: TrainingLoadResult,
    val vo2max: Vo2maxResult? = null,
    val workoutEvidence: WorkoutEvidence? = null,
    val zoneSeconds: SeilerZoneSeconds? = null,
)
