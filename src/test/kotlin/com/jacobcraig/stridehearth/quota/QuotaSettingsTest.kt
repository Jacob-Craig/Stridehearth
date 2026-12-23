package com.jacobcraig.stridehearth.quota

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import org.junit.jupiter.api.extension.ExtendWith
import org.springframework.boot.WebApplicationType
import org.springframework.boot.builder.SpringApplicationBuilder
import org.springframework.boot.test.system.CapturedOutput
import org.springframework.boot.test.system.OutputCaptureExtension
import org.springframework.context.annotation.Configuration
import org.springframework.context.annotation.Import

/** How the Server reads its quotas when it starts, and what they are when the Operator sets none (ADR-0019). */
@ExtendWith(OutputCaptureExtension::class)
class QuotaSettingsTest {
    @Configuration(proxyBeanMethods = false)
    @Import(QuotaSettings::class)
    class SettingsOnly

    private fun startServer(vararg properties: String) =
        SpringApplicationBuilder(SettingsOnly::class.java)
            .web(WebApplicationType.NONE)
            .properties(*properties)
            .run()

    private fun settings(
        storage: String = "",
        uploads: String = "",
        mode: String = "closed",
    ) = QuotaSettings(storage, uploads, mode)

    @Test
    fun `an open Server has quotas unless told otherwise, and a closed one has none`() {
        assertEquals(10L * 1024 * 1024 * 1024, settings(mode = "open").storageBytes)
        assertEquals(2000, settings(mode = "open").uploadsPerDay)

        assertNull(settings().storageBytes)
        assertNull(settings().uploadsPerDay)
        assertNull(settings(mode = "").storageBytes)
    }

    @Test
    fun `a quota the Operator sets applies in either Registration Mode`() {
        listOf("open", "closed").forEach { mode ->
            val set = settings(storage = " 500 mb ", uploads = "300", mode = mode)
            assertEquals(500L * 1024 * 1024, set.storageBytes)
            assertEquals(300, set.uploadsPerDay)

            val none = settings(storage = "none", uploads = "None", mode = mode)
            assertNull(none.storageBytes)
            assertNull(none.uploadsPerDay)
        }
    }

    @Test
    fun `anything else is refused, including zero and a size without a unit`() {
        listOf("10", "10 gigs", "0GB", "-1GB", "1.5GB", "99999999TB", "unlimited").forEach {
            assertThrows<InvalidQuotaException>(it) { settings(storage = it) }
        }
        listOf("0", "-5", "many", "1.5", "99999999999").forEach {
            assertThrows<InvalidQuotaException>(it) { settings(uploads = it) }
        }
    }

    @Test
    fun `a malformed quota stops the Server from starting with a clear message`(output: CapturedOutput) {
        assertThrows<Exception> { startServer("stridehearth.quota.storage-per-athlete=10") }

        assertTrue(output.contains("APPLICATION FAILED TO START"), output.toString())
        assertTrue(output.contains("STRIDEHEARTH_QUOTA_STORAGE_PER_ATHLETE is set to '10', which is not a quota."), output.toString())
        assertTrue(output.contains("such as 10GB"), output.toString())
    }

    @Test
    fun `an open Server with its quotas on starts without a warning`(output: CapturedOutput) {
        startServer("stridehearth.registration-mode=open").close()

        assertTrue(output.contains("Quotas for each athlete: 10 GB of storage, 2000 uploaded files a day."), output.toString())
        assertFalse(output.contains("WARN"), output.toString())
    }

    @Test
    fun `an open Server warns about a quota the Operator turned off`(output: CapturedOutput) {
        startServer("stridehearth.registration-mode=open", "stridehearth.quota.storage-per-athlete=none").close()

        assertTrue(output.contains("WARN"), output.toString())
        assertTrue(output.contains("STRIDEHEARTH_QUOTA_STORAGE_PER_ATHLETE is none"), output.toString())
        assertFalse(output.contains("STRIDEHEARTH_QUOTA_UPLOADS_PER_DAY is none"), output.toString())
    }

    @Test
    fun `a size is written in the largest unit it is a whole number of`() {
        assertEquals("10 GB", QuotaSettings.formatBytes(10L * 1024 * 1024 * 1024))
        assertEquals("1 GB", QuotaSettings.formatBytes(1024L * 1024 * 1024))
        assertEquals("1536 MB", QuotaSettings.formatBytes(1536L * 1024 * 1024))
    }
}
