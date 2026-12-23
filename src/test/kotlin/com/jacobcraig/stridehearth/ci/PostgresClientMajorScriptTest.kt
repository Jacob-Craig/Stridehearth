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
        assertError(result, Regex("POSTGRES_CLIENT_MAJOR is 18\\b.*deploy/compose\\.yaml pins PostGIS 19\\b"))
    }

    @Test
    fun `a missing postgis image fails`() {
        val result = check(18, "redis:8")
        assertNotEquals(0, result.exitCode)
        assertError(result, Regex("No 'postgis:<major>.*' image found in deploy/compose\\.yaml"))
    }

    /** The script's only output is one GitHub error annotation saying [what]. */
    private fun assertError(
        result: ProcessResult,
        what: Regex,
    ) {
        val error =
            result.output
                .trim()
                .lines()
                .single()
        assertTrue(error.startsWith("::error::") && what.containsMatchIn(error), result.output)
    }
}
