package com.jacobcraig.stridehearth.athlete

import com.jacobcraig.stridehearth.analytics.IntensityDistribution
import com.jacobcraig.stridehearth.analytics.LoadFocus
import com.jacobcraig.stridehearth.analytics.PolarizedLoadFocus
import io.swagger.v3.oas.annotations.media.Schema
import java.time.LocalDate
import java.time.ZoneOffset

/** The athlete's **Polarized Load Focus**: one entry per calendar day, ascending, and the target corridors. */
data class LoadFocusResponseDTO(
    @field:Schema(requiredMode = Schema.RequiredMode.REQUIRED, description = "The IANA time zone the days are counted in")
    val timeZone: String,
    @field:Schema(
        requiredMode = Schema.RequiredMode.REQUIRED,
        description = "The target share of each Seiler zone for polarized training, zone 1 first",
    )
    val corridors: List<LoadFocusCorridorDTO>,
    @field:Schema(
        requiredMode = Schema.RequiredMode.REQUIRED,
        description = "Least zoned time, in seconds, a window needs to be given a distribution",
    )
    val minLabelledSeconds: Int,
    @field:Schema(requiredMode = Schema.RequiredMode.REQUIRED, description = "Every day in range, ascending")
    val days: List<LoadFocusDayDTO>,
)

/** The target share of one Seiler zone, inclusive. */
data class LoadFocusCorridorDTO(
    @field:Schema(requiredMode = Schema.RequiredMode.REQUIRED, minimum = "1", maximum = "3")
    val zone: Int,
    @field:Schema(requiredMode = Schema.RequiredMode.REQUIRED)
    val lowerShare: Double,
    @field:Schema(requiredMode = Schema.RequiredMode.REQUIRED)
    val upperShare: Double,
)

/** One day's focus over the 7 and 28 days ending on it, that day included. */
data class LoadFocusDayDTO(
    @field:Schema(requiredMode = Schema.RequiredMode.REQUIRED)
    val date: LocalDate,
    @field:Schema(requiredMode = Schema.RequiredMode.REQUIRED)
    val sevenDay: LoadFocusWindowDTO,
    @field:Schema(requiredMode = Schema.RequiredMode.REQUIRED)
    val twentyEightDay: LoadFocusWindowDTO,
)

/** Run time in each Seiler zone over one window. Shares are unrounded and null without zoned time. */
data class LoadFocusWindowDTO(
    @field:Schema(requiredMode = Schema.RequiredMode.REQUIRED, description = "Seconds in Seiler's zone 1 (easy)")
    val zone1Seconds: Int,
    @field:Schema(requiredMode = Schema.RequiredMode.REQUIRED, description = "Seconds in Seiler's zone 2 (threshold)")
    val zone2Seconds: Int,
    @field:Schema(requiredMode = Schema.RequiredMode.REQUIRED, description = "Seconds in Seiler's zone 3 (high)")
    val zone3Seconds: Int,
    @field:Schema(requiredMode = Schema.RequiredMode.REQUIRED, types = ["number", "null"])
    val zone1Share: Double?,
    @field:Schema(requiredMode = Schema.RequiredMode.REQUIRED, types = ["number", "null"])
    val zone2Share: Double?,
    @field:Schema(requiredMode = Schema.RequiredMode.REQUIRED, types = ["number", "null"])
    val zone3Share: Double?,
    @field:Schema(
        requiredMode = Schema.RequiredMode.REQUIRED,
        types = ["string", "null"],
        description = "The Intensity Distribution; null under minLabelledSeconds of zoned time",
    )
    val distribution: IntensityDistribution?,
)

fun LoadFocusSeries.toDTO() =
    LoadFocusResponseDTO(
        timeZone = if (timeZone == ZoneOffset.UTC) "UTC" else timeZone.id,
        corridors =
            PolarizedLoadFocus.CORRIDORS.mapIndexed { i, corridor ->
                LoadFocusCorridorDTO(zone = i + 1, lowerShare = corridor.start, upperShare = corridor.endInclusive)
            },
        minLabelledSeconds = PolarizedLoadFocus.MIN_LABELLED_SECONDS,
        days = days.map { LoadFocusDayDTO(it.date, it.sevenDay.toDTO(), it.twentyEightDay.toDTO()) },
    )

private fun LoadFocus.toDTO() =
    LoadFocusWindowDTO(
        zone1Seconds = seconds.zone1,
        zone2Seconds = seconds.zone2,
        zone3Seconds = seconds.zone3,
        zone1Share = zone1Share,
        zone2Share = zone2Share,
        zone3Share = zone3Share,
        distribution = distribution,
    )
