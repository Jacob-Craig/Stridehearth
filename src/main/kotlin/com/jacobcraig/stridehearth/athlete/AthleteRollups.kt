package com.jacobcraig.stridehearth.athlete

import com.jacobcraig.stridehearth.activities.WorkoutTypeRepository
import com.jacobcraig.stridehearth.quota.StorageQuota
import jakarta.persistence.EntityManager
import org.springframework.stereotype.Component
import org.springframework.transaction.support.TransactionSynchronization
import org.springframework.transaction.support.TransactionSynchronizationManager
import java.time.Instant

/**
 * The version of the athlete rollups. Raise it whenever a rollup would compute different rows from the same inputs:
 * the recompute worker then rebuilds every athlete's rollups in full, and until it has, the before-commit pass leaves
 * an athlete's stale rollups alone (ADR-0016).
 *
 * - 1: Daily Load and the Performance Management Chart (#36).
 * - 2: Critical Speed and Critical Power models (#39).
 * - 3: Heat Acclimation and Altitude Acclimation (#43).
 * - 4: Effective VO2max (#42).
 * - 5: Marathon Shape (#44).
 */
const val ROLLUP_VERSION = 5

/**
 * What one transaction marked for one athlete: the earliest moment from which their daily rollups must be rebuilt
 * ([dailyLoadFrom]), and every moment at which their peaks changed ([peaksChangedAt]). Peaks keep each moment rather
 * than the earliest one, because a model fitted over a window is affected only near each change.
 */
data class RollupMarks(
    val dailyLoadFrom: Instant?,
    val peaksChangedAt: Set<Instant>,
)

/**
 * Athlete-level rollups, recomputed once per transaction just before it commits (ADR-0014, ADR-0016).
 *
 * Per-Activity writers ([com.jacobcraig.stridehearth.activities.DerivedDataRefresh]) only *mark* what changed, by
 * the Activity's `startedAt` instant; the conversion to athlete-local days happens in the before-commit pass, where
 * the athlete's time zone is read under the rollup's own lock. Marks live in a transaction-bound resource with a
 * single [TransactionSynchronization], so many marks in one transaction cost one rollup per athlete.
 *
 * The before-commit pass flushes the caller's pending changes, then, for each athlete in ascending id order, takes
 * their rollup lock, always the last lock a transaction takes (ADR-0016), refits their **Critical Speed** models
 * within 90 days of each day their peaks changed ([CriticalSpeedRollup]), and rebuilds their **Daily Load** and
 * **Performance Management Chart** ([DailyLoadRollup]), their **Heat Acclimation** and **Altitude Acclimation**
 * ([AcclimationRollup]) and their **Effective VO2max** and **Marathon Shape** ([FitnessRollup]) from the earliest marked day. An athlete without a state row
 * gets a full rebuild, and their row is created current; an athlete whose rollups are stale ([ROLLUP_VERSION]) is left
 * to the recompute worker's full rebuild.
 *
 * The same lock makes the **Storage Quota** safe under concurrent imports, so it is checked here, before the rollups
 * (ADR-0019): a transaction that stored data ([markStorageGrowth]) and went over the quota is refused and rolled back.
 */
@Component
class AthleteRollups(
    private val entityManager: EntityManager,
    private val stateRepository: AthleteAnalyticsStateRepository,
    private val dailyLoadRollup: DailyLoadRollup,
    private val criticalSpeedRollup: CriticalSpeedRollup,
    private val acclimationRollup: AcclimationRollup,
    private val fitnessRollup: FitnessRollup,
    private val workoutTypeRepository: WorkoutTypeRepository,
    private val storageQuota: StorageQuota,
) {
    /** Marks that [userId]'s daily rollups must be rebuilt from the day containing [startedAt] onwards. */
    fun markDailyLoad(
        userId: Long,
        startedAt: Instant,
    ) {
        val marks = pending().getOrPut(userId) { MutableMarks() }
        marks.dailyLoadFrom = marks.dailyLoadFrom?.let { minOf(it, startedAt) } ?: startedAt
    }

    /** Marks that [userId]'s peaks changed for an Activity started at [startedAt]. */
    fun markPeaksChanged(
        userId: Long,
        startedAt: Instant,
    ) {
        pending().getOrPut(userId) { MutableMarks() }.peaksChangedAt += startedAt
    }

    /**
     * Marks that this transaction stores more data for [userId], so it commits only if they stay within their
     * **Storage Quota**; otherwise the commit throws `StorageQuotaExceededException`. Does nothing without a quota.
     */
    fun markStorageGrowth(userId: Long) {
        if (storageQuota.isLimited) pending().getOrPut(userId) { MutableMarks() }.storageGrew = true
    }

    /** The marks recorded so far in the current transaction, by athlete; empty outside one or before any mark. */
    fun pendingMarks(): Map<Long, RollupMarks> {
        @Suppress("UNCHECKED_CAST")
        val bound = TransactionSynchronizationManager.getResource(RESOURCE_KEY) as? Map<Long, MutableMarks> ?: return emptyMap()
        return bound.mapValues { (_, marks) -> RollupMarks(marks.dailyLoadFrom, marks.peaksChangedAt.toSet()) }
    }

    /** The current transaction's marks, binding them and registering the before-commit pass on first use. */
    private fun pending(): MutableMap<Long, MutableMarks> {
        check(TransactionSynchronizationManager.isSynchronizationActive()) {
            "Athlete rollups are marked inside the caller's transaction"
        }
        @Suppress("UNCHECKED_CAST")
        (TransactionSynchronizationManager.getResource(RESOURCE_KEY) as? MutableMap<Long, MutableMarks>)?.let { return it }

        val marks = sortedMapOf<Long, MutableMarks>()
        TransactionSynchronizationManager.bindResource(RESOURCE_KEY, marks)
        TransactionSynchronizationManager.registerSynchronization(
            object : TransactionSynchronization {
                override fun beforeCommit(readOnly: Boolean) {
                    entityManager.flush()
                    // The daily fitness rebuilt below moves the Race Prognosis that later Runs' Workout Type is held
                    // against (#84): request their reclassification first, so the rollup locks stay the last taken.
                    // Each request spans about 13 months of Runs, and the worker merges an athlete's pending requests
                    // by their earliest start and latest end, so a back-dated import alongside a recent one can have
                    // it reclassify the athlete's whole history. Each Run it reclassifies reads its median and prognosis
                    // again: more worker load than the 28-day median requests alone, accepted for a background pass.
                    marks.forEach { (userId, marked) ->
                        marked.dailyLoadFrom?.let { workoutTypeRepository.requestPrognosisChange(userId, it) }
                    }
                    // Ascending athlete id: the order the per-athlete rollup locks are taken in.
                    marks.forEach { (userId, marked) ->
                        rollUp(userId, RollupMarks(marked.dailyLoadFrom, marked.peaksChangedAt.toSet()), marked.storageGrew)
                    }
                }

                override fun afterCompletion(status: Int) {
                    TransactionSynchronizationManager.unbindResourceIfPossible(RESOURCE_KEY)
                }
            },
        )
        return marks
    }

    /**
     * Recomputes [userId]'s rollups from [marks], under their rollup lock. It takes the shared scoring lock first, as
     * a scoring writer does (ADR-0016's lock order): an Activity written without a Training Load to score (a manual
     * one) then cannot slip past a time-zone change that found no Activities to mark stale, because the change either
     * commits before this reads the zone, or waits for this transaction to commit and sees its Activity.
     */
    private fun rollUp(
        userId: Long,
        marks: RollupMarks,
        storageGrew: Boolean,
    ) {
        stateRepository.lockScoringInputs(userId)
        stateRepository.lockRollups(userId)
        if (storageGrew) storageQuota.requireWithin(userId)
        if (marks.dailyLoadFrom == null && marks.peaksChangedAt.isEmpty()) return
        val version = stateRepository.findRollupVersion(userId)
        when {
            version == null -> {
                criticalSpeedRollup.refit(userId, changedAt = null)
                dailyLoadRollup.recomputeFrom(userId, from = null)
                acclimationRollup.recomputeFrom(userId, from = null)
                fitnessRollup.recomputeFrom(userId, from = null)
                stateRepository.insertRollupVersionIfAbsent(userId)
            }
            version < ROLLUP_VERSION -> return
            else -> {
                if (marks.peaksChangedAt.isNotEmpty()) criticalSpeedRollup.refit(userId, marks.peaksChangedAt)
                marks.dailyLoadFrom?.let {
                    dailyLoadRollup.recomputeFrom(userId, it)
                    acclimationRollup.recomputeFrom(userId, it)
                    fitnessRollup.recomputeFrom(userId, it)
                }
            }
        }
    }

    /**
     * Rebuilds [userId]'s rollups in full and records them as current, unless they already are; for the recompute
     * worker, inside its own transaction. Returns whether it rebuilt them.
     *
     * An athlete with a state row has it locked from the read to commit, so a concurrent time-zone change waits and
     * marks the rebuild stale after it. One without a row has nothing to lock: a time-zone change can commit a stale
     * row during the rebuild, so the rebuild only inserts its row if absent, and a stale mark that got there first
     * stands for the next rebuild (ADR-0016).
     */
    fun rebuildStale(userId: Long): Boolean {
        // Every day's Race Prognosis may move (#84). Requested before the rollup lock, which stays the last taken; a
        // rebuild that turns out not to be needed (another rebuild got there first) still costs one reclassification
        // pass over every one of the athlete's Runs.
        workoutTypeRepository.requestPrognosisChange(userId, from = null)
        stateRepository.lockRollups(userId)
        val version = stateRepository.findRollupVersion(userId, forUpdate = true)
        if (version != null && version >= ROLLUP_VERSION) return false
        criticalSpeedRollup.refit(userId, changedAt = null)
        dailyLoadRollup.recomputeFrom(userId, from = null)
        acclimationRollup.recomputeFrom(userId, from = null)
        fitnessRollup.recomputeFrom(userId, from = null)
        if (version == null) stateRepository.insertRollupVersionIfAbsent(userId) else stateRepository.setRollupVersion(userId)
        return true
    }

    private class MutableMarks(
        var dailyLoadFrom: Instant? = null,
        val peaksChangedAt: MutableSet<Instant> = linkedSetOf(),
        var storageGrew: Boolean = false,
    )

    private companion object {
        val RESOURCE_KEY = Any()
    }
}
