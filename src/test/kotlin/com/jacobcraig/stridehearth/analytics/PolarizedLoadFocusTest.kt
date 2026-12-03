package com.jacobcraig.stridehearth.analytics

import com.jacobcraig.stridehearth.athlete.ThresholdsOn
import org.junit.jupiter.api.Test
import java.time.LocalDate
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull

/** **Polarized Load Focus** (#49): Seiler zone seconds per Run, their rolling windows and the **Intensity Distribution**. */
class PolarizedLoadFocusTest {
    private fun minutes(
        z1: Int,
        z2: Int,
        z3: Int,
    ) = SeilerZoneSeconds(z1 * 60, z2 * 60, z3 * 60)

    // Fixture weeks.

    @Test
    fun `a week of mostly easy running with some high intensity and little threshold is Polarized`() {
        // 80 / 4 / 16 %: inside every corridor.
        assertEquals(IntensityDistribution.POLARIZED, PolarizedLoadFocus.distribution(minutes(400, 20, 80)))
    }

    @Test
    fun `a week that tapers from easy through threshold to high intensity is Pyramidal`() {
        // 75 / 17 / 8 %.
        assertEquals(IntensityDistribution.PYRAMIDAL, PolarizedLoadFocus.distribution(minutes(300, 70, 30)))
        // Equal threshold and high time is not Polarized either.
        assertEquals(IntensityDistribution.PYRAMIDAL, PolarizedLoadFocus.distribution(minutes(300, 40, 40)))
    }

    @Test
    fun `a week of nothing but easy running is Pyramidal, as intended`() {
        // 100 / 0 / 0 %: zone 3 does not exceed zone 2, so it is not Polarized (GLOSSARY.md, Intensity Distribution).
        assertEquals(IntensityDistribution.PYRAMIDAL, PolarizedLoadFocus.distribution(minutes(90, 0, 0)))
    }

    @Test
    fun `the label compares the zones with each other, not with their corridors`() {
        // 40 / 25 / 35 %: zone 2 is far outside its 0-5 % corridor and zone 1 far below 75 %, yet zone 3 > zone 2.
        assertEquals(IntensityDistribution.POLARIZED, PolarizedLoadFocus.distribution(minutes(40, 25, 35)))
    }

    @Test
    fun `a week with as much threshold as easy running is Threshold-heavy`() {
        assertEquals(IntensityDistribution.THRESHOLD_HEAVY, PolarizedLoadFocus.distribution(minutes(120, 120, 30)))
        // However much high intensity there is.
        assertEquals(IntensityDistribution.THRESHOLD_HEAVY, PolarizedLoadFocus.distribution(minutes(60, 90, 200)))
    }

    @Test
    fun `under an hour of zoned time has no label`() {
        assertNull(PolarizedLoadFocus.distribution(minutes(45, 5, 9)))
        assertNotNull(PolarizedLoadFocus.distribution(minutes(45, 5, 10)))
        assertNull(PolarizedLoadFocus.distribution(SeilerZoneSeconds.NONE))
    }

    @Test
    fun `shares are of the zoned time, and none without any`() {
        val focus = PolarizedLoadFocus.focus(minutes(400, 20, 80))

        assertEquals(0.8, focus.zone1Share!!, 1e-9)
        assertEquals(0.04, focus.zone2Share!!, 1e-9)
        assertEquals(0.16, focus.zone3Share!!, 1e-9)
        assertNull(PolarizedLoadFocus.focus(SeilerZoneSeconds.NONE).zone1Share)
    }

    // Rolling windows.

    @Test
    fun `each day's 7-day and 28-day windows end on that day and include it`() {
        val day = LocalDate.parse("2026-03-30")
        val daily =
            mapOf(
                day to minutes(60, 0, 0),
                day.minusDays(6) to minutes(0, 10, 0),
                day.minusDays(7) to minutes(0, 0, 10),
                day.minusDays(27) to minutes(1, 0, 0),
                day.minusDays(28) to minutes(100, 0, 0),
            )

        val series = PolarizedLoadFocus.series(daily, day.minusDays(1), day)

        assertEquals(listOf(day.minusDays(1), day), series.map { it.date })
        val today = series.last()
        assertEquals(minutes(60, 10, 0), today.sevenDay.seconds)
        assertEquals(minutes(61, 10, 10), today.twentyEightDay.seconds)
        // Yesterday's 28 days still reach back to the 100 easy minutes.
        assertEquals(minutes(101, 10, 10), series.first().twentyEightDay.seconds)
        assertEquals(minutes(0, 10, 10), series.first().sevenDay.seconds)
    }

    // Zone seconds of one Run.

    private fun run(
        seconds: Int,
        speed: (Int) -> Double,
        hr: (Int) -> Int?,
    ): Pair<CleanedTelemetry, Array<Float?>> {
        var travelled = 0.0
        val cleaned =
            CleanedTelemetry(
                t = IntArray(seconds) { it },
                speed = Array(seconds) { speed(it).toFloat() },
                distance = Array(seconds) { s -> travelled.toFloat().also { travelled += speed(s) } },
                heartRate = Array(seconds) { hr(it)?.toShort() },
                altitude = arrayOfNulls(seconds),
                hasGps = true,
            )
        return cleaned to Array(seconds) { speed(it).toFloat() }
    }

    private val lthr170 = ThresholdsOn(maxHr = null, restingHr = null, lthr = 170.0, thresholdSpeedMps = 4.0, criticalPowerWatts = null)

    @Test
    fun `zone seconds come from heart rate against LTHR when the Run has heart rate`() {
        // 600 s at 140 bpm (Z1), 300 s at 160 (Z3), 300 s at 175 (Z5), all at an easy pace.
        val (cleaned, gap) =
            run(1201, { 3.0 }) { s ->
                when {
                    s <= 600 -> 140
                    s <= 900 -> 160
                    else -> 175
                }
            }

        assertEquals(SeilerZoneSeconds(600, 300, 300), SeilerZoneSeconds.of(cleaned, gap, lthr170))
    }

    @Test
    fun `zone seconds come from pace against threshold pace when the Run has no heart rate`() {
        // 600 s at 3.0 m/s (Z1-Z2), 600 s at 4.5 m/s (Z5) against a threshold of 4.0 m/s.
        val (cleaned, gap) = run(1201, { s -> if (s <= 600) 3.0 else 4.5 }) { null }

        assertEquals(SeilerZoneSeconds(600, 0, 600), SeilerZoneSeconds.of(cleaned, gap, lthr170))
    }

    @Test
    fun `the same Run falls in other zones against other Thresholds`() {
        val (cleaned, gap) = run(601, { 3.0 }) { 160 }

        assertEquals(SeilerZoneSeconds(0, 600, 0), SeilerZoneSeconds.of(cleaned, gap, lthr170))
        assertEquals(SeilerZoneSeconds(600, 0, 0), SeilerZoneSeconds.of(cleaned, gap, lthr170.copy(lthr = 200.0)))
        assertNull(SeilerZoneSeconds.of(cleaned, gap, ThresholdsOn.NONE))
    }
}
