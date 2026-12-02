package com.jacobcraig.stridehearth.analytics

import com.jacobcraig.stridehearth.athlete.ThresholdsOn
import io.swagger.v3.oas.annotations.media.Schema
import java.time.LocalDate

/**
 * Seconds of Moving Time in each of Seiler's three zones (Friel Z1-Z2, Z3-Z4 and Z5), of one Run or added up over
 * several.
 */
data class SeilerZoneSeconds(
    val zone1: Int,
    val zone2: Int,
    val zone3: Int,
) {
    /** All the seconds placed in a zone. */
    val total: Int get() = zone1 + zone2 + zone3

    operator fun plus(other: SeilerZoneSeconds) = SeilerZoneSeconds(zone1 + other.zone1, zone2 + other.zone2, zone3 + other.zone3)

    companion object {
        val NONE = SeilerZoneSeconds(0, 0, 0)

        /**
         * A Run's seconds in each Seiler zone against the [thresholds] in force on its date, or null when no moving
         * sample can be placed in a zone. Zones are read from heart rate and LTHR when heart rate covers at least
         * [RunMetrics.MIN_COVERAGE] of the moving samples, else from Grade-Adjusted Pace and threshold pace. Recording
         * pauses and samples slower than [RunMetrics.MOVING_SPEED_MPS] are left out.
         */
        fun of(
            cleaned: CleanedTelemetry,
            gapSpeed: Array<Float?>,
            thresholds: ThresholdsOn,
        ): SeilerZoneSeconds? {
            val t = cleaned.t
            val hrZones = thresholds.lthr?.let { Zones.heartRate(it, thresholds.maxHr) }
            val paceZones = thresholds.thresholdSpeedMps?.let { Zones.pace(it) }
            // Steps that are not recording pauses, and of those the ones moving.
            val moving =
                (1 until t.size).filter {
                    t[it] - t[it - 1] in 1..RunMetrics.RECORDING_PAUSE_SECONDS && (cleaned.speed[it] ?: 0f) >= RunMetrics.MOVING_SPEED_MPS
                }
            val heartRateSteps = moving.count { cleaned.heartRate[it] != null }
            val useHeartRate = hrZones != null && heartRateSteps > 0 && heartRateSteps >= RunMetrics.MIN_COVERAGE * moving.size
            val seilerZoneOf: (Int) -> Int? =
                when {
                    useHeartRate -> { i ->
                        cleaned.heartRate[i]?.let { bpm -> hrZones!!.last { it.lowerBpm == null || bpm >= it.lowerBpm }.seilerZone }
                    }
                    paceZones != null -> { i ->
                        gapSpeed[i]?.let { v -> paceZones.last { it.lowerSpeedMps == null || v >= it.lowerSpeedMps }.seilerZone }
                    }
                    else -> return null
                }
            val seconds = IntArray(3)
            for (i in moving) {
                val seiler = seilerZoneOf(i) ?: continue
                seconds[seiler - 1] += t[i] - t[i - 1]
            }
            return SeilerZoneSeconds(seconds[0], seconds[1], seconds[2]).takeIf { it.total > 0 }
        }
    }
}

/** The shape of an athlete's **Intensity Distribution** over a window, by [PolarizedLoadFocus.distribution]. */
@Schema(enumAsRef = true)
enum class IntensityDistribution(
    val displayName: String,
) {
    POLARIZED("Polarized"),
    PYRAMIDAL("Pyramidal"),
    THRESHOLD_HEAVY("Threshold-heavy"),
}

/** The time an athlete spent in each Seiler zone over one window, its shares of the zoned time, and its label. */
data class LoadFocus(
    val seconds: SeilerZoneSeconds,
    val distribution: IntensityDistribution?,
) {
    val zone1Share: Double? get() = share(seconds.zone1)
    val zone2Share: Double? get() = share(seconds.zone2)
    val zone3Share: Double? get() = share(seconds.zone3)

    private fun share(zone: Int): Double? = if (seconds.total == 0) null else zone.toDouble() / seconds.total
}

/** One day's **Polarized Load Focus**: the 7 and 28 days ending on [date], that day included. */
data class LoadFocusDay(
    val date: LocalDate,
    val sevenDay: LoadFocus,
    val twentyEightDay: LoadFocus,
)

/**
 * **Polarized Load Focus** (#49): the share of an athlete's Run time in each of Seiler's three zones over the last 7 and
 * 28 days, each Run's time placed against the Thresholds in force on its date ([SeilerZoneSeconds.of]), and the
 * **Intensity Distribution** that share has. No Spring and no I/O.
 */
object PolarizedLoadFocus {
    const val SHORT_WINDOW_DAYS = 7
    const val LONG_WINDOW_DAYS = 28

    /** Below this much zoned time in a window, its distribution is not labelled. */
    const val MIN_LABELLED_SECONDS = 60 * 60

    /** The target share of each Seiler zone (1, 2, 3) for polarized training, as inclusive ranges. */
    val CORRIDORS: List<ClosedFloatingPointRange<Double>> = listOf(0.75..0.85, 0.0..0.05, 0.15..0.20)

    /**
     * The label of a window with [seconds] in each zone: **Threshold-heavy** when zone 2 has at least as much time as
     * zone 1, else **Polarized** when zone 3 has more than zone 2, else **Pyramidal**. Null below
     * [MIN_LABELLED_SECONDS] of zoned time.
     */
    fun distribution(seconds: SeilerZoneSeconds): IntensityDistribution? =
        when {
            seconds.total < MIN_LABELLED_SECONDS -> null
            seconds.zone2 >= seconds.zone1 -> IntensityDistribution.THRESHOLD_HEAVY
            seconds.zone3 > seconds.zone2 -> IntensityDistribution.POLARIZED
            else -> IntensityDistribution.PYRAMIDAL
        }

    fun focus(seconds: SeilerZoneSeconds): LoadFocus = LoadFocus(seconds, distribution(seconds))

    /**
     * Each day from [from] to [to] with the focus of the 7 and 28 days ending on it, from the [daily] zone seconds of
     * the athlete's Runs by local day. [daily] must hold every day from 27 days before [from]; a missing day counts as
     * no running.
     */
    fun series(
        daily: Map<LocalDate, SeilerZoneSeconds>,
        from: LocalDate,
        to: LocalDate,
    ): List<LoadFocusDay> =
        generateSequence(from) { it.plusDays(1) }
            .takeWhile { it <= to }
            .map { date -> LoadFocusDay(date, focus(window(daily, date, SHORT_WINDOW_DAYS)), focus(window(daily, date, LONG_WINDOW_DAYS))) }
            .toList()

    private fun window(
        daily: Map<LocalDate, SeilerZoneSeconds>,
        end: LocalDate,
        days: Int,
    ): SeilerZoneSeconds =
        (0 until days).fold(SeilerZoneSeconds.NONE) { sum, back -> sum + (daily[end.minusDays(back.toLong())] ?: SeilerZoneSeconds.NONE) }
}
