package com.jacobcraig.stridehearth.ci

import com.jacobcraig.stridehearth.testutils.TestProcessUtils.ProcessResult
import com.jacobcraig.stridehearth.testutils.TestProcessUtils.findProjectRoot
import com.jacobcraig.stridehearth.testutils.TestProcessUtils.runProcess
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.File

/** `.github/scripts/check-postgres-client-major.sh` (ADR-0010) passes when the majors agree and fails when they do not. */
class PostgresClientMajorScriptTest {
    @TempDir
    lateinit var sandbox: File

    private val script = File(findProjectRoot(), ".github/scripts/check-postgres-client-major.sh").absolutePath

    private fun check(
        clientMajor: Int,
        composeImage: String,
    ): ProcessResult {
        File(sandbox, "Dockerfile").writeText("FROM scratch\nARG POSTGRES_CLIENT_MAJOR=$clientMajor\n")
        File(sandbox, "deploy").mkdirs()
        File(sandbox, "deploy/compose.yaml").writeText("services:\n  db:\n    image: '$composeImage'\n")
        return runProcess(listOf("bash", script), workingDir = sandbox)
    }

    @Test
    fun `agreeing majors pass`() {
        val result = check(18, "imresamu/postgis:18-3.6@sha256:abc")
        assertEquals(0, result.exitCode, result.output)
    }

    @Test
    fun `a compose PostGIS major newer than the client fails`() {
        val result = check(18, "imresamu/postgis:19-3.6@sha256:abc")
        assertNotEquals(0, result.exitCode)
        // The wording is the script's to change; what must stay is that the error names both majors.
        assertTrue("18" in result.stderr && "19" in result.stderr, result.output)
    }

    @Test
    fun `a missing postgis image fails`() {
        val result = check(18, "redis:8")
        assertNotEquals(0, result.exitCode)
        assertTrue(result.stderr.contains("postgis", ignoreCase = true), result.output)
    }
}
