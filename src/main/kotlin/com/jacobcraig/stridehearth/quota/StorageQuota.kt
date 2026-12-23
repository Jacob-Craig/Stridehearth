package com.jacobcraig.stridehearth.quota

import org.springframework.jdbc.core.simple.JdbcClient
import org.springframework.stereotype.Component

/**
 * Storing more for an athlete would take them over their **Storage Quota** of [limitBytes]. [fewerFilesMayFit] is set
 * when they still have room and it is the size of the upload that does not fit.
 */
class StorageQuotaExceededException(
    limitBytes: Long,
    fewerFilesMayFit: Boolean = false,
) : RuntimeException(
        "This would go over this Server's storage limit of ${QuotaSettings.formatBytes(limitBytes)} for each athlete. " +
            (if (fewerFilesMayFit) "Import fewer files at a time, delete" else "Delete") +
            " Activities you no longer need to make room, or ask the Server's Operator to raise the limit. " +
            "Everything you have already stored is unchanged.",
    )

/**
 * The **Storage Quota** (ADR-0019): how much one athlete has stored, and whether they may store more.
 *
 * The binding check is [requireWithin], which `AthleteRollups` runs before a transaction that added data commits,
 * under the athlete's rollup lock. [requireRoom] only spares the work of an upload that cannot be kept. Neither
 * queries anything on a Server without a limit.
 */
@Component
class StorageQuota(
    private val settings: QuotaSettings,
    private val jdbcClient: JdbcClient,
) {
    val isLimited: Boolean get() = settings.storageBytes != null

    /**
     * Refuses an athlete who has no room left at all, or none for [incomingBytes] more.
     *
     * @throws StorageQuotaExceededException
     */
    fun requireRoom(
        userId: Long,
        incomingBytes: Long = 0,
    ) {
        val limit = settings.storageBytes ?: return
        val used = usedBytes(userId)
        if (used >= limit) throw StorageQuotaExceededException(limit)
        if (incomingBytes > limit - used) throw StorageQuotaExceededException(limit, fewerFilesMayFit = true)
    }

    /**
     * Refuses the current transaction if what [userId] stores, including its own flushed rows, is over the limit. The
     * caller holds a lock that keeps the athlete's other writers from committing in between (ADR-0016).
     *
     * @throws StorageQuotaExceededException
     */
    fun requireWithin(userId: Long) {
        val limit = settings.storageBytes ?: return
        if (usedBytes(userId) > limit) throw StorageQuotaExceededException(limit)
    }

    /**
     * How many bytes [userId]'s Activities and what is kept with them take. `pg_column_size` reads a large column's
     * stored (compressed) size from its pointer without fetching it, but only column by column, not for a whole row.
     */
    fun usedBytes(userId: Long): Long =
        jdbcClient
            .sql(usageSql)
            .param("userId", userId)
            .query(Long::class.java)
            .single()

    /** Built from the tables' own columns, so one a later migration adds is counted too. */
    private val usageSql: String by lazy {
        """
        SELECT
          (SELECT COALESCE(sum(pg_column_size(a.*) + $BYTES_PER_ACTIVITY), 0)
             FROM activity a WHERE a.user_id = :userId)
        + (SELECT COALESCE(sum(${columnSizes("activity_details", "d")}), 0)
             FROM activity a JOIN activity_details d ON d.activity_id = a.id WHERE a.user_id = :userId)
        + (SELECT COALESCE(sum(${columnSizes("heatmap_route", "r")}), 0)
             FROM activity a JOIN heatmap_route r ON r.activity_id = a.id WHERE a.user_id = :userId)
        + (SELECT COALESCE(sum(${columnSizes("activity_history", "h")} + $BYTES_PER_SMALL_ROW), 0)
             FROM activity a JOIN activity_history h ON h.activity_id = a.id WHERE a.user_id = :userId)
        + (SELECT count(*) * $BYTES_PER_SMALL_ROW
             FROM activity a JOIN activity_laps l ON l.activity_id = a.id WHERE a.user_id = :userId)
        + (SELECT count(*) * $BYTES_PER_SMALL_ROW
             FROM activity a JOIN activity_detected_interval i ON i.activity_id = a.id WHERE a.user_id = :userId)
        """.trimIndent()
    }

    private fun columnSizes(
        table: String,
        alias: String,
    ): String =
        jdbcClient
            .sql(
                """
                SELECT format('COALESCE(pg_column_size(%I.%I), 0)', CAST(:alias AS text), attname)
                FROM pg_attribute
                WHERE attrelid = CAST(:table AS regclass) AND attnum > 0 AND NOT attisdropped
                ORDER BY attnum
                """.trimIndent(),
            ).param("alias", alias)
            .param("table", table)
            .query(String::class.java)
            .list()
            .joinToString(" + ")

    private companion object {
        /** An Activity's small derived rows (Best Efforts, Peak Efforts, derived metrics) and its share of the indexes. */
        const val BYTES_PER_ACTIVITY = 4096

        /** A Lap or Detected Interval with its index entries, or an Activity History Entry's overhead. */
        const val BYTES_PER_SMALL_ROW = 200
    }
}
