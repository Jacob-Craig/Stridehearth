package com.jacobcraig.stridehearth.athlete

import com.jacobcraig.stridehearth.analytics.LoadFocusDay
import com.jacobcraig.stridehearth.analytics.PolarizedLoadFocus
import com.jacobcraig.stridehearth.analytics.SeilerZoneSeconds
import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Isolation
import org.springframework.transaction.annotation.Transactional
import java.sql.Types
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZoneOffset

/** An athlete's **Polarized Load Focus** by day, and the zone those days are counted in. */
data class LoadFocusSeries(
    val timeZone: ZoneId,
    val days: List<LoadFocusDay>,
)

/**
 * Reads an athlete's **Polarized Load Focus** (#49). Each Run's Seiler zone seconds are stored with its derived data
 * against the Thresholds in force on its date; they are added up into 7- and 28-day windows here, when read, so there
 * is no rollup to keep current.
 */
@Service
class LoadFocusService(
    private val jdbcClient: JdbcClient,
    private val athleteTimeZone: AthleteTimeZone,
) {
    /**
     * [userId]'s focus for each day from [from] (default [to]) to [to] (default and cap: [today] in their zone),
     * ascending. Empty when [from] is after the capped [to].
     */
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    fun series(
        userId: Long,
        from: LocalDate?,
        to: LocalDate?,
        today: LocalDate,
    ): LoadFocusSeries {
        val zone = athleteTimeZone.of(userId)
        val end = minOf(to ?: today, today)
        val start = from ?: end
        if (start > end) return LoadFocusSeries(zone, emptyList())
        val daily = findDailyZoneSeconds(userId, zone, start.minusDays(PolarizedLoadFocus.LONG_WINDOW_DAYS - 1L), end)
        return LoadFocusSeries(zone, PolarizedLoadFocus.series(daily, start, end))
    }

    /** The summed Seiler zone seconds of [userId]'s Runs on each local day [from, to] in [zone] that has any. */
    private fun findDailyZoneSeconds(
        userId: Long,
        zone: ZoneId,
        from: LocalDate,
        to: LocalDate,
    ): Map<LocalDate, SeilerZoneSeconds> =
        jdbcClient
            .sql(
                """
                SELECT (a.started_at AT TIME ZONE :zone)::date AS day, sum(m.seiler_z1_seconds) AS z1,
                    sum(m.seiler_z2_seconds) AS z2, sum(m.seiler_z3_seconds) AS z3
                FROM activity a JOIN activity_derived_metrics m ON m.activity_id = a.id
                WHERE a.user_id = :u AND a.sport = 'RUN' AND m.seiler_z1_seconds IS NOT NULL
                  AND (a.started_at AT TIME ZONE :zone)::date BETWEEN :from AND :to
                GROUP BY day
                """.trimIndent(),
            ).param("u", userId)
            .param("zone", if (zone == ZoneOffset.UTC) "UTC" else zone.id)
            .param("from", from, Types.DATE)
            .param("to", to, Types.DATE)
            .query { rs, _ ->
                rs.getObject("day", LocalDate::class.java) to SeilerZoneSeconds(rs.getInt("z1"), rs.getInt("z2"), rs.getInt("z3"))
            }.list()
            .toMap()
}
