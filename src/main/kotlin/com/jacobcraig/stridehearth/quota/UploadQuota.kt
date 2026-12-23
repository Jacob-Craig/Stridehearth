package com.jacobcraig.stridehearth.quota

import org.slf4j.LoggerFactory
import org.springframework.dao.DataAccessException
import org.springframework.data.redis.core.StringRedisTemplate
import org.springframework.data.redis.core.script.RedisScript
import org.springframework.stereotype.Component
import java.time.Duration
import java.util.Locale

/**
 * An upload that would take an athlete over their **Upload Quota**. [retryAfter] is how long until the same upload can
 * succeed, or null when it never can because it holds more files than a whole day allows.
 */
class UploadQuotaExceededException(
    message: String,
    val retryAfter: Duration?,
) : RuntimeException(message)

/**
 * The **Upload Quota** (ADR-0019): counts the files each athlete uploads in the 24 hours from their first, in Redis so
 * a restart does not reset it. Files count whether or not they are usable and are never given back, because reading
 * them is the work being limited.
 */
@Component
class UploadQuota(
    private val settings: QuotaSettings,
    private val redis: StringRedisTemplate,
) {
    /**
     * Counts [files] uploaded by [userId], all of them or, by throwing, none. If Redis cannot be reached they are
     * allowed, as the Throttle allows an attempt.
     *
     * @throws UploadQuotaExceededException
     */
    fun take(
        userId: Long,
        files: Int,
    ) {
        val limit = settings.uploadsPerDay ?: return
        if (files > limit) {
            throw UploadQuotaExceededException(
                "This import has ${count(files)}, more than this Server's limit of ${count(limit, "uploaded file")} a day " +
                    "for each athlete. Split it into smaller imports. Nothing was imported.",
                retryAfter = null,
            )
        }
        val (granted, used, remainingMillis) =
            try {
                redis.execute(TAKE, listOf("$KEY_PREFIX$userId"), "$files", "$limit", "${WINDOW.toMillis()}")
            } catch (ex: DataAccessException) {
                log.warn("The Upload Quota could not reach Redis, so this upload is not counted: {}", ex.message)
                return
            }.map { it as Long }
        if (granted == 1L) return

        val left = (limit - used).coerceAtLeast(0)
        val retryAfter = Duration.ofMillis(remainingMillis.coerceAtLeast(1))
        val wait = waitText(retryAfter)
        throw UploadQuotaExceededException(
            "This would go over this Server's limit of ${count(limit, "uploaded file")} a day for each athlete. " +
                (if (left > 0) "You can upload $left more now, or try again in $wait." else "Please try again in $wait.") +
                " Nothing was imported, and what you have already stored is unchanged.",
            retryAfter,
        )
    }

    private companion object {
        const val KEY_PREFIX = "stridehearth:quota:uploads:"
        val WINDOW: Duration = Duration.ofDays(1)
        val log = LoggerFactory.getLogger(UploadQuota::class.java)

        /** Returns whether the files were counted, how many were counted before them, and the window's time left. */
        @Suppress("UNCHECKED_CAST")
        val TAKE: RedisScript<List<Any>> =
            RedisScript.of(
                """
                local used = tonumber(redis.call('GET', KEYS[1]) or '0')
                if used + tonumber(ARGV[1]) > tonumber(ARGV[2]) then return {0, used, redis.call('PTTL', KEYS[1])} end
                redis.call('INCRBY', KEYS[1], ARGV[1])
                if redis.call('PTTL', KEYS[1]) < 0 then redis.call('PEXPIRE', KEYS[1], ARGV[3]) end
                return {1, used, redis.call('PTTL', KEYS[1])}
                """.trimIndent(),
                List::class.java,
            ) as RedisScript<List<Any>>

        fun count(
            number: Int,
            noun: String = "file",
        ): String = "%,d %s".format(Locale.ENGLISH, number, if (number == 1) noun else "${noun}s")

        /** Whole minutes below an hour, whole hours from there, rounded up. */
        fun waitText(wait: Duration): String {
            val minutes = (wait.toMillis() + 59_999) / 60_000
            return if (minutes < 60) unit(minutes, "minute") else unit((minutes + 59) / 60, "hour")
        }

        private fun unit(
            number: Long,
            noun: String,
        ) = if (number == 1L) "1 $noun" else "$number ${noun}s"
    }
}
