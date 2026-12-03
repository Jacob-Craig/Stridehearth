package com.jacobcraig.stridehearth.activities

import com.jacobcraig.stridehearth.analytics.ActivityAnalysis
import com.jacobcraig.stridehearth.analytics.ActivityConditions
import com.jacobcraig.stridehearth.analytics.RaceReference
import com.jacobcraig.stridehearth.analytics.ThresholdDependentMetrics
import com.jacobcraig.stridehearth.analytics.TrainingLoadResult
import com.jacobcraig.stridehearth.analytics.TrainingLoadUnavailableReason
import com.jacobcraig.stridehearth.analytics.Vo2maxResult
import com.jacobcraig.stridehearth.analytics.Vo2maxUnavailableReason
import com.jacobcraig.stridehearth.analytics.WorkoutType
import com.jacobcraig.stridehearth.analytics.WorkoutTypeClassifier
import com.jacobcraig.stridehearth.athlete.AthleteAnalyticsStateRepository
import com.jacobcraig.stridehearth.athlete.AthleteRollups
import com.jacobcraig.stridehearth.athlete.AthleteThresholdRepository
import com.jacobcraig.stridehearth.athlete.RacePrognosisService
import com.jacobcraig.stridehearth.athlete.ThresholdHistory
import com.jacobcraig.stridehearth.athlete.ThresholdsOn
import com.jacobcraig.stridehearth.system.ActivitySport
import com.jacobcraig.stridehearth.system.fit.FitTelemetry
import com.jacobcraig.stridehearth.weather.ActivityWeatherRepository
import jakarta.persistence.EntityManager
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Propagation
import org.springframework.transaction.annotation.Transactional
import java.time.Instant
import java.time.ZoneId

/**
 * The version of the derived-data algorithms (Telemetry Cleaning, Grade-Adjusted Pace, the Run metrics and whatever
 * later analytics [ActivityAnalysis] adds). Raise it whenever any of them would compute different values from the same Activity
 * Details: the recompute worker then **Recomputes** every Activity whose row is of an older version (ADR-0014).
 * Separate from the Parser Version.
 *
 * - 1: Grade-Adjusted Pace (#32).
 * - 2: Moving Time, Normalized Graded Pace, Efficiency Factor and Aerobic Decoupling of Runs (#33).
 * - 3: Grade-Adjusted Pace measures grade over a 180 m baseline between 60 m altitude anchors (#51).
 * - 4: Peak Efforts of Runs by Benchmark Duration, over GAP speed and power (#38).
 * - 5: Training Load of every Activity (#35).
 * - 6: Activity conditions (#43): the device and Ambient Temperature and the Mean Altitude of every Activity.
 * - 7: VO2max Estimate of Runs (#42).
 * - 8: Cadence-lock requires heart rate to follow cadence, so steady true heart rate at step rate is kept (#52).
 * - 9: Detected Intervals of Runs (#47).
 * - 10: Workout Type of Runs (#48); Detected Intervals smooth each moving stretch on its own (#102).
 * - 11: A Run within 2% of the Race Prognosis of the day before it is a Race (#84).
 * - 12: Seiler zone seconds of Runs, for Polarized Load Focus (#49).
 */
const val DERIVED_DATA_VERSION: Short = 12

/**
 * The derived-data module (ADR-0014): the only writer of `activity_derived_metrics`, which holds one row per
 * **Activity** of every sport, computed in one pure pass ([ActivityAnalysis]) from its **Cleaned Activity
 * Details** and stamped with [DERIVED_DATA_VERSION], and of `activity_peak_effort` and `activity_detected_interval`,
 * a Run's **Peak Efforts** and **Detected Intervals** from the same pass. A Run's **Workout Type** is stored with its row,
 * classified from its own evidence and the median Moving Time of the athlete's Runs in the 28 days before it, which it
 * only reads: when this Activity's start or Moving Time changes, or it is deleted, the Runs of the next 28 days are
 * reclassified by the recompute worker from a `workout_type_request`, as a refresh never writes another Activity's
 * derived data. It also marks the athlete's rollups ([AthleteRollups]).
 *
 * Caller contract, as for [BestEffortRefresh]:
 * - Call it in the caller's transaction whenever an input changes: an Activity is created (with or without Activity
 *   Details, MANUAL included), its stored details change (an Upgrade), its sport or `startedAt` is edited, a manual
 *   Activity's Protected Metrics are edited (its distance feeds Marathon Shape), or it is deleted. Title-only edits do
 *   not need it.
 * - Call it directly after [BestEffortRefresh.refresh] and before heatmap and Activity History writes: it flushes
 *   the caller's pending change, and its write key-share locks the Activity's row, both of which ADR-0006 orders
 *   after the Personal Record lock.
 * - `details`, if passed, must be the Activity Details just stored; otherwise the stored ones are read.
 * - The **Training Load** and a Run's **VO2max Estimate** are computed against the **Thresholds** in force on the
 *   Activity's athlete-local date (in the **Athlete Time Zone**). When the Thresholds or the time zone change,
 *   [refreshThresholdDependent] recomputes only them.
 * - A deleted Activity's rows go by `ON DELETE CASCADE`; the refresh only marks its athlete's rollups.
 * - It is idempotent and writes no **Activity History Entry**. Its only lock of its own is the shared side of each
 *   athlete's scoring lock, taken before it reads their Thresholds and held to commit, so a Threshold or time-zone
 *   change waits for it and the recompute that change requests sees this transaction's Activities (ADR-0014).
 */
@Component
class DerivedDataRefresh(
    private val entityManager: EntityManager,
    private val activityDetailsService: ActivityDetailsService,
    private val derivedMetricsRepository: ActivityDerivedMetricsRepository,
    private val peakEffortRepository: ActivityPeakEffortRepository,
    private val detectedIntervalRepository: ActivityDetectedIntervalRepository,
    private val workoutTypeRepository: WorkoutTypeRepository,
    private val athleteRollups: AthleteRollups,
    private val thresholdRepository: AthleteThresholdRepository,
    private val analyticsStateRepository: AthleteAnalyticsStateRepository,
    private val weatherRepository: ActivityWeatherRepository,
    private val racePrognosisService: RacePrognosisService,
) {
    /**
     * Recomputes [activity]'s derived data from [details] (or its stored Activity Details) if it still exists, and
     * marks its athlete's rollups. [previousStartedAt] and [previousSport] are its values before an edit, if the
     * edit changed them.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    fun refresh(
        activity: Activity,
        details: FitTelemetry? = null,
        previousStartedAt: Instant? = null,
        previousSport: ActivitySport? = null,
    ) {
        entityManager.flush()
        val activityId = checkNotNull(activity.id) { "Only a saved Activity has derived data" }
        if (activityId in derivedMetricsRepository.findExistingActivityIds(listOf(activityId))) {
            recompute(activity, details, Thresholds(), previousStartedAt)
        } else {
            // Deleted: the Runs after it no longer have it in their median.
            workoutTypeRepository.request(checkNotNull(activity.user.id), activity.startedAt)
        }
        markRollups(activity, previousStartedAt, previousSport)
    }

    /**
     * [refresh] for each of [activities] from their stored Activity Details. [previousSports] holds, by Activity id,
     * the sport before an edit that changed it.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    fun refresh(
        activities: Collection<Activity>,
        previousSports: Map<Long, ActivitySport> = emptyMap(),
    ) {
        if (activities.isEmpty()) return
        entityManager.flush()
        val existing = derivedMetricsRepository.findExistingActivityIds(activities.map { checkNotNull(it.id) })
        val thresholds = Thresholds()
        for (activity in activities) {
            if (activity.id in existing) {
                recompute(activity, details = null, thresholds, previousStartedAt = null)
            } else {
                workoutTypeRepository.request(checkNotNull(activity.user.id), activity.startedAt)
            }
            markRollups(activity, previousStartedAt = null, previousSport = previousSports[activity.id])
        }
    }

    /**
     * Recomputes only the Threshold-dependent derived data ([ThresholdDependentMetrics]: the **Training Load** and a
     * Run's **VO2max Estimate**) of each of [activities] that still exists and has a derived-data row, from its stored
     * Activity Details and the Thresholds now in force on its date, and marks its athlete's daily rollups. Used when
     * the athlete's Thresholds or time zone change; returns how many rows it replaced. An Activity without
     * a row, or with a row of an older version, is left to the version Backfill or Recompute, which computes everything.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    fun refreshThresholdDependent(activities: Collection<Activity>): Int {
        if (activities.isEmpty()) return 0
        entityManager.flush()
        val existing = derivedMetricsRepository.findExistingActivityIds(activities.map { checkNotNull(it.id) })
        val thresholds = Thresholds()
        var replaced = 0
        for (activity in activities) {
            if (activity.id !in existing) continue
            val analysis = analyse(activity, details = null, thresholds)
            val metrics = analysis?.thresholdDependent ?: noActivityDetails(activity)
            // Thresholds change the evidence, not the Moving Time the neighbours' medians are made of.
            val activityId = checkNotNull(activity.id)
            val type = workoutType(activity, analysis, analysis?.conditions?.withCachedWeather(activityId))
            if (derivedMetricsRepository.updateThresholdDependent(activityId, DERIVED_DATA_VERSION, metrics, type)) replaced++
            athleteRollups.markDailyLoad(checkNotNull(activity.user.id), activity.startedAt)
        }
        return replaced
    }

    private fun recompute(
        activity: Activity,
        details: FitTelemetry?,
        thresholds: Thresholds,
        previousStartedAt: Instant?,
    ) {
        val activityId = checkNotNull(activity.id)
        val analysis = analyse(activity, details, thresholds)
        val previousMovingSeconds = derivedMetricsRepository.findRunMetrics(activityId)?.movingSeconds
        val conditions = analysis?.conditions?.withCachedWeather(activityId)
        derivedMetricsRepository.upsert(
            activityId,
            DERIVED_DATA_VERSION,
            analysis?.gapSpeed,
            analysis?.runMetrics,
            analysis?.thresholdDependent ?: noActivityDetails(activity),
            conditions,
            workoutType(activity, analysis, conditions),
        )
        val userId = checkNotNull(activity.user.id)
        if (previousStartedAt != null) workoutTypeRepository.request(userId, previousStartedAt)
        if (previousStartedAt != null || previousMovingSeconds != analysis?.runMetrics?.movingSeconds) {
            workoutTypeRepository.request(userId, activity.startedAt)
        }
        peakEffortRepository.replace(activityId, analysis?.peakEfforts.orEmpty())
        detectedIntervalRepository.replace(activityId, analysis?.detectedIntervals.orEmpty())
    }

    /**
     * [activity]'s **Workout Type** from its [analysis]'s evidence, the median Moving Time of the athlete's Runs in the
     * 28 days before it and the **Race Prognosis** of the day before it (heat-derated for the Ambient Temperature of
     * its [conditions], with cached weather), or null without evidence (not a Run, or a Run without Grade-Adjusted Pace).
     *
     * The temperature is rounded to the `REAL` it is stored as, the value [WorkoutTypeReclassifier] reads back, so the
     * refresh and the worker agree on a Run at the 2% Race boundary.
     */
    private fun workoutType(
        activity: Activity,
        analysis: ActivityAnalysis?,
        conditions: ActivityConditions?,
    ): WorkoutType? {
        val evidence = analysis?.workoutEvidence ?: return null
        val movingSeconds = analysis.runMetrics?.movingSeconds ?: return null
        val userId = checkNotNull(activity.user.id)
        val (median, runs) = workoutTypeRepository.findMedianMovingSeconds(userId, activity.startedAt)
        val reference =
            racePrognosisService.dayBefore(userId, activity.startedAt)?.let {
                RaceReference(it.predictions, conditions?.ambientTemperatureC?.toFloat()?.toDouble())
            }
        return WorkoutTypeClassifier.classify(evidence, movingSeconds, median, runs, reference)
    }

    /**
     * These conditions, with the Ambient Temperature of the Activity's cached external weather (ADR-0017, #83) when the
     * device recorded no temperature. A device temperature always wins; the weather is air temperature, so it takes
     * no Wrist-Heat Correction.
     */
    private fun ActivityConditions.withCachedWeather(activityId: Long): ActivityConditions {
        if (ambientTemperatureC != null) return this
        val weather = weatherRepository.findTemperatureC(activityId) ?: return this
        return copy(ambientTemperatureC = weather)
    }

    /** [activity]'s analysis from [details] or its stored Activity Details, or null when it has none. */
    private fun analyse(
        activity: Activity,
        details: FitTelemetry?,
        thresholds: Thresholds,
    ): ActivityAnalysis? {
        val source = details ?: activityDetailsService.findAnalyticsSeries(checkNotNull(activity.id)) ?: return null
        return ActivityAnalysis.analyse(source, activity.sport, thresholds.on(activity))
    }

    private val noActivityDetailsVo2max = Vo2maxResult.Unavailable(Vo2maxUnavailableReason.NO_ACTIVITY_DETAILS)

    /**
     * An Activity without Activity Details: no Training Load and, for a Run, no VO2max Estimate, each with that reason.
     * Other sports never have a VO2max Estimate, so they get no reason for it.
     */
    private fun noActivityDetails(activity: Activity): ThresholdDependentMetrics =
        ThresholdDependentMetrics(
            TrainingLoadResult.Unavailable(TrainingLoadUnavailableReason.NO_ACTIVITY_DETAILS),
            vo2max = noActivityDetailsVo2max.takeIf { activity.sport == ActivitySport.RUN },
        )

    /**
     * The Thresholds in force on each Activity's athlete-local date, reading each athlete's history and zone once per
     * call. Both are read under the athlete's shared scoring lock
     * ([AthleteAnalyticsStateRepository.lockScoringInputs]), so a concurrent Threshold or zone change either is read
     * here or requests a recompute that covers this transaction's Activities.
     */
    private inner class Thresholds {
        private val inputs = mutableMapOf<Long, Pair<ZoneId, ThresholdHistory>>()

        fun on(activity: Activity): ThresholdsOn {
            val userId = checkNotNull(activity.user.id)
            val (zone, history) =
                inputs.getOrPut(userId) {
                    analyticsStateRepository.lockScoringInputs(userId) to ThresholdHistory(thresholdRepository.findAll(userId))
                }
            return history.asOf(activity.startedAt.atZone(zone).toLocalDate())
        }
    }

    /**
     * Marks, from the in-memory entity, the athlete's daily rollups at the Activity's start (and its previous start),
     * and their peaks when it is a Run or was one before the edit.
     */
    private fun markRollups(
        activity: Activity,
        previousStartedAt: Instant?,
        previousSport: ActivitySport?,
    ) {
        val userId = checkNotNull(activity.user.id)
        val moments = listOfNotNull(activity.startedAt, previousStartedAt)
        moments.forEach { athleteRollups.markDailyLoad(userId, it) }
        if (activity.sport == ActivitySport.RUN || previousSport == ActivitySport.RUN) {
            moments.forEach { athleteRollups.markPeaksChanged(userId, it) }
        }
    }
}
