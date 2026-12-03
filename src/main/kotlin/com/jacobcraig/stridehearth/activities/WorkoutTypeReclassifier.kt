package com.jacobcraig.stridehearth.activities

import com.jacobcraig.stridehearth.analytics.RaceReference
import com.jacobcraig.stridehearth.analytics.WorkoutTypeClassifier
import com.jacobcraig.stridehearth.athlete.RacePrognosisService
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Propagation
import org.springframework.transaction.annotation.Transactional

/**
 * Reclassifies Runs' **Workout Type** from their stored evidence when the Runs of the 28 days before them changed, or
 * the **Race Prognosis** they are held against did (#84) (ADR-0014): the recompute worker's serving of a
 * `workout_type_request`. It never analyses an Activity again, so it is cheap per Run, and it writes only a row whose
 * type actually changes.
 */
@Component
class WorkoutTypeReclassifier(
    private val workoutTypeRepository: WorkoutTypeRepository,
    private val racePrognosisService: RacePrognosisService,
) {
    /**
     * Reclassifies each of [activityIds] that is a Run with evidence; returns how many it changed. The caller holds
     * their row locks (the worker's page does), so the Moving Times it reads were committed.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    fun reclassify(activityIds: Collection<Long>): Int {
        val types =
            workoutTypeRepository.findEvidence(activityIds).associate { stored ->
                val (median, runs) = workoutTypeRepository.findMedianMovingSeconds(stored.userId, stored.startedAt)
                val reference =
                    racePrognosisService.dayBefore(stored.userId, stored.startedAt)?.let {
                        RaceReference(it.predictions, stored.ambientTemperatureC)
                    }
                stored.activityId to WorkoutTypeClassifier.classify(stored.evidence, stored.movingSeconds, median, runs, reference)
            }
        return workoutTypeRepository.setTypes(types)
    }
}
