package com.jacobcraig.stridehearth.quota

import com.jacobcraig.stridehearth.users.REGISTRATION_MODE_PROPERTY
import com.jacobcraig.stridehearth.users.RegistrationMode
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.annotation.Value
import org.springframework.boot.diagnostics.AbstractFailureAnalyzer
import org.springframework.boot.diagnostics.FailureAnalysis
import org.springframework.stereotype.Component

/** The settings an Operator uses for the quotas, as properties and as environment variables. */
const val STORAGE_QUOTA_PROPERTY = "stridehearth.quota.storage-per-athlete"
const val STORAGE_QUOTA_ENV_VAR = "STRIDEHEARTH_QUOTA_STORAGE_PER_ATHLETE"
const val UPLOAD_QUOTA_PROPERTY = "stridehearth.quota.uploads-per-day"
const val UPLOAD_QUOTA_ENV_VAR = "STRIDEHEARTH_QUOTA_UPLOADS_PER_DAY"

/** How the API documents each refusal. */
const val STORAGE_QUOTA_EXCEEDED_DESCRIPTION = "The athlete has no room left in their Storage Quota (kind STORAGE_QUOTA_EXCEEDED)"
const val UPLOAD_QUOTA_EXCEEDED_DESCRIPTION =
    "Over the athlete's Upload Quota (kind UPLOAD_QUOTA_EXCEEDED); Retry-After is set when waiting helps"

/**
 * The Server's **Storage Quota** and **Upload Quota**, the same for every athlete (ADR-0019), read once at startup.
 *
 * A limit the Operator leaves unset is [DEFAULT_STORAGE_BYTES] or [DEFAULT_UPLOADS_PER_DAY] on an open Server, where
 * strangers can sign up, and no limit on a closed one. A value they set applies in either Registration Mode.
 */
@Component
class QuotaSettings(
    @Value("\${$STORAGE_QUOTA_PROPERTY:}") storageSetting: String,
    @Value("\${$UPLOAD_QUOTA_PROPERTY:}") uploadsSetting: String,
    @Value("\${$REGISTRATION_MODE_PROPERTY:}") registrationModeSetting: String,
) {
    private val open = RegistrationMode.fromSetting(registrationModeSetting) == RegistrationMode.OPEN

    /** The most bytes stored for one athlete, or null for no limit. */
    val storageBytes: Long? = resolve(storageSetting, DEFAULT_STORAGE_BYTES, ::parseStorageBytes)

    /** The most files one athlete may upload in a day, or null for no limit. */
    val uploadsPerDay: Int? = resolve(uploadsSetting, DEFAULT_UPLOADS_PER_DAY, ::parseUploadsPerDay)

    init {
        log.info(
            "Quotas for each athlete: {} of storage, {} uploaded files a day.",
            storageBytes?.let(::formatBytes) ?: "no limit",
            uploadsPerDay ?: "no limit on",
        )
        if (open) {
            listOfNotNull(
                STORAGE_QUOTA_ENV_VAR.takeIf { storageBytes == null },
                UPLOAD_QUOTA_ENV_VAR.takeIf { uploadsPerDay == null },
            ).forEach {
                log.warn("Registration Mode is open and {} is none, so one account could fill this Server.", it)
            }
        }
    }

    private fun <T> resolve(
        setting: String,
        openDefault: T,
        parse: (String) -> T,
    ): T? {
        val trimmed = setting.trim()
        return when {
            trimmed.isEmpty() -> openDefault.takeIf { open }
            trimmed.equals(NO_LIMIT, ignoreCase = true) -> null
            else -> parse(trimmed)
        }
    }

    companion object {
        const val DEFAULT_STORAGE_BYTES = 10L * 1024 * 1024 * 1024

        /** Two full archives (`stridehearth.storage.max-archive-files`), so a first import of years of files is practical. */
        const val DEFAULT_UPLOADS_PER_DAY = 2000

        private const val NO_LIMIT = "none"
        private val log = LoggerFactory.getLogger(QuotaSettings::class.java)

        /** Units in ascending order, each 1024 times the one before. */
        private val UNITS = listOf("KB", "MB", "GB", "TB")

        /** At most 6 digits, so no value overflows: 999999 TB is about 2^60 bytes. */
        private val SIZE = Regex("""(\d{1,6})\s*([KMGT]B)""", RegexOption.IGNORE_CASE)

        private fun unitBytes(index: Int): Long = 1L shl (10 * (index + 1))

        private fun parseStorageBytes(setting: String): Long {
            val (amount, unit) =
                SIZE.matchEntire(setting)?.destructured ?: throw InvalidQuotaException(
                    STORAGE_QUOTA_ENV_VAR,
                    STORAGE_QUOTA_PROPERTY,
                    setting,
                    STORAGE_EXPECTED,
                )
            val bytes = amount.toLong() * unitBytes(UNITS.indexOf(unit.uppercase()))
            if (bytes == 0L) {
                throw InvalidQuotaException(STORAGE_QUOTA_ENV_VAR, STORAGE_QUOTA_PROPERTY, setting, STORAGE_EXPECTED)
            }
            return bytes
        }

        private fun parseUploadsPerDay(setting: String): Int =
            setting.toIntOrNull()?.takeIf { it > 0 }
                ?: throw InvalidQuotaException(UPLOAD_QUOTA_ENV_VAR, UPLOAD_QUOTA_PROPERTY, setting, UPLOADS_EXPECTED)

        private const val STORAGE_EXPECTED = "a whole number above zero and a unit (KB, MB, GB or TB), such as 10GB"
        private const val UPLOADS_EXPECTED = "a whole number of files above zero, such as 2000"

        /** [bytes] in the largest unit it is a whole number of, as the Operator would write it: `10 GB`. */
        fun formatBytes(bytes: Long): String {
            val index = UNITS.indices.lastOrNull { bytes % unitBytes(it) == 0L } ?: return "$bytes bytes"
            return "${bytes / unitBytes(index)} ${UNITS[index]}"
        }
    }
}

/** The Operator set a quota to something that is not a limit; the Server refuses to start. */
class InvalidQuotaException(
    val envVar: String,
    val property: String,
    val setting: String,
    val expected: String,
) : IllegalStateException("Invalid quota '$setting' ($envVar / $property). Set it to $expected, or to 'none' for no limit.")

/** Turns an [InvalidQuotaException] into Spring Boot's plain "APPLICATION FAILED TO START" report. */
class InvalidQuotaFailureAnalyzer : AbstractFailureAnalyzer<InvalidQuotaException>() {
    override fun analyze(
        rootFailure: Throwable,
        cause: InvalidQuotaException,
    ): FailureAnalysis =
        FailureAnalysis(
            "${cause.envVar} is set to '${cause.setting}', which is not a quota. " +
                "The Server will not start rather than guess a limit.",
            "Set ${cause.envVar} (or ${cause.property}) to ${cause.expected}, or to 'none' for no limit. " +
                "Leave it unset for the default of the Server's Registration Mode.",
            cause,
        )
}
