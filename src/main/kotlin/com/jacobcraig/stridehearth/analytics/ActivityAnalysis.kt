package com.jacobcraig.stridehearth.analytics

import com.jacobcraig.stridehearth.athlete.ThresholdsOn
import com.jacobcraig.stridehearth.system.ActivitySport
import com.jacobcraig.stridehearth.system.fit.FitTelemetry

/**
 * Everything derived from one **Activity**'s Activity Details in a single pure pass (ADR-0014): its **Cleaned
 * Activity Details** (ADR-0013), then the analytics computed from them. Later analytics extend this result, so
 * every derived value of an Activity comes from the same cleaning.
 *
 * [gapSpeed] is the **Grade-Adjusted Pace** stream, parallel to `cleaned.t`; `null` for a sport outside
 * [GradeAdjustedPace.GAP_SPORTS] or when no sample has a cleaned speed. [runMetrics] (Moving Time, Normalized Graded
 * Pace, Efficiency Factor and Aerobic Decoupling) exist for a Run only, and so do [peakEfforts]: one per
 * **Benchmark Duration** the Run spans over its GAP stream, plus power peaks when any power sample was recorded.
 * GAP peaks read the cleaned stream, so a GPS spike cannot produce one; power is read as recorded, except that a
 * sample above [MAX_RUN_POWER_WATTS] or below zero is read as missing. [trainingLoad] is the **Training Load**
 * ([TrainingLoadCalculator]) against the Thresholds in force on the Activity's date, from that same plausible power
 * and the cleaned heart rate, so a glitch sample raised to the power 3.5 cannot inflate it either. [conditions] (the
 * temperature and **Mean Altitude** it was done in, [ActivityConditions]) exist for every sport. [vo2max], the
 * **VO2max Estimate** ([Vo2maxEstimator]) or why there is none, exists for a Run only, against the same Thresholds.
 * Both depend on the Thresholds, so [thresholdDependent] groups them for a recompute after a Threshold change.
 * [detectedIntervals] ([IntervalDetector]), the **Detected Intervals** of a Run, are read from the same GAP stream and
 * plausible power; a steady Run, a Run without GAP, and every other sport have none. [workoutEvidence] ([WorkoutEvidence])
 * is what a Run's **Workout Type** is classified from, against the same Thresholds, so it belongs to
 * [thresholdDependent] too; it exists for a Run with GAP only. So do [zoneSeconds], the Run's seconds in each of Seiler's
 * zones against the same Thresholds ([SeilerZoneSeconds.of]), which **Polarized Load Focus** adds up; null as well when
 * no sample can be placed in a zone.
 *
 * No Spring and no I/O.
 */
class ActivityAnalysis private constructor(
    val cleaned: CleanedTelemetry,
    val gapSpeed: Array<Float?>?,
    val runMetrics: RunMetrics?,
    val peakEfforts: List<PeakEffort>,
    val trainingLoad: TrainingLoadResult,
    val conditions: ActivityConditions,
    val vo2max: Vo2maxResult?,
    val detectedIntervals: List<DetectedInterval>,
    val workoutEvidence: WorkoutEvidence?,
    val zoneSeconds: SeilerZoneSeconds?,
) {
    /** The derived data that depends on the Thresholds in force on the Activity's date. */
    val thresholdDependent: ThresholdDependentMetrics get() = ThresholdDependentMetrics(trainingLoad, vo2max, workoutEvidence, zoneSeconds)

    companion object {
        /**
         * The highest power, in W, a Run's power peaks and Training Load believe. Running power meters report well
         * under this even in an all-out sprint, so a sample above it (or below zero, such as a uint16 above 32767
         * stored as a Short) is a glitch: it is read as missing, which counts as zero and can only lower a peak's
         * window, never set a peak, and adds nothing to RSS.
         */
        const val MAX_RUN_POWER_WATTS = 1500

        /**
         * Cleans [details] for [sport], then computes every derived stream from the result, scoring the Training Load
         * against [thresholds].
         */
        fun analyse(
            details: FitTelemetry,
            sport: ActivitySport,
            thresholds: ThresholdsOn = ThresholdsOn.NONE,
        ): ActivityAnalysis {
            val cleaned = TelemetryCleaner.clean(details, sport)
            val gapSpeed = if (sport in GradeAdjustedPace.GAP_SPORTS) GradeAdjustedPace.gapSpeed(cleaned) else null
            val runMetrics = if (sport == ActivitySport.RUN) RunMetrics.of(cleaned, gapSpeed) else null
            val power = plausiblePower(details.power)
            val trainingLoad =
                TrainingLoadCalculator.compute(
                    sport = sport,
                    t = cleaned.t,
                    power = power,
                    heartRate = cleaned.heartRate,
                    ngpMps = runMetrics?.ngpMps,
                    movingSeconds = runMetrics?.movingSeconds,
                    thresholds = thresholds,
                )
            val peakEfforts =
                if (sport == ActivitySport.RUN) peakEfforts(details, power, cleaned, gapSpeed) else emptyList()
            val conditions = ActivityConditions.of(details, cleaned)
            val vo2max = if (sport == ActivitySport.RUN) Vo2maxEstimator.estimate(cleaned, gapSpeed, thresholds, conditions) else null
            val detectedIntervals =
                if (sport == ActivitySport.RUN && gapSpeed != null) IntervalDetector.detect(cleaned, gapSpeed, power) else emptyList()
            val zoneSeconds = if (sport == ActivitySport.RUN && gapSpeed != null) SeilerZoneSeconds.of(cleaned, gapSpeed, thresholds) else null
            val workoutEvidence =
                if (sport == ActivitySport.RUN && gapSpeed != null) {
                    WorkoutEvidence.of(cleaned, gapSpeed, power, detectedIntervals, thresholds, zoneSeconds)
                } else {
                    null
                }
            return ActivityAnalysis(
                cleaned,
                gapSpeed,
                runMetrics,
                peakEfforts,
                trainingLoad,
                conditions,
                vo2max,
                detectedIntervals,
                workoutEvidence,
                zoneSeconds,
            )
        }

        /** [power] with every sample outside 0..[MAX_RUN_POWER_WATTS] read as missing. */
        private fun plausiblePower(power: Array<Short?>): Array<Short?> =
            Array(power.size) { i -> power[i]?.takeIf { it in 0..MAX_RUN_POWER_WATTS } }

        private fun peakEfforts(
            details: FitTelemetry,
            plausiblePower: Array<Short?>,
            cleaned: CleanedTelemetry,
            gapSpeed: Array<Float?>?,
        ): List<PeakEffort> {
            val gapPeaks = gapSpeed?.let { PeakEffortDetector.detect(cleaned.t, it, PeakEffortMetric.GAP_SPEED) }.orEmpty()
            // Power peaks appear once any power was recorded, even if every sample was implausible.
            val powerPeaks =
                if (details.power.any { it != null }) {
                    PeakEffortDetector.detect(details.t, plausiblePower, PeakEffortMetric.POWER)
                } else {
                    emptyList()
                }
            return gapPeaks + powerPeaks
        }
    }
}
