package com.jacobcraig.stridehearth.quota

import com.garmin.fit.BufferEncoder
import com.garmin.fit.DateTime
import com.garmin.fit.FileIdMesg
import com.garmin.fit.Fit
import com.garmin.fit.SessionMesg
import com.garmin.fit.Sport
import com.jacobcraig.stridehearth.TestcontainersConfiguration
import com.jacobcraig.stridehearth.activities.ActivityImportService
import com.jacobcraig.stridehearth.activities.ActivityRepository
import com.jacobcraig.stridehearth.batch.ImportBatchRepository
import com.jacobcraig.stridehearth.batch.ImportBatchStatus
import com.jacobcraig.stridehearth.users.AppUserDetails
import com.jacobcraig.stridehearth.users.User
import com.jacobcraig.stridehearth.users.UserRepository
import com.jayway.jsonpath.JsonPath
import org.hamcrest.Matchers.containsString
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.context.annotation.Import
import org.springframework.core.io.ByteArrayResource
import org.springframework.core.io.ClassPathResource
import org.springframework.http.MediaType
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.mock.web.MockMultipartFile
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.ResultActions
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import java.io.ByteArrayOutputStream
import java.time.Instant
import java.util.concurrent.Callable
import java.util.concurrent.CyclicBarrier
import java.util.concurrent.Executors
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import com.garmin.fit.File as FitFile

/** The Storage Quota and Upload Quota over HTTP (#22, ADR-0011), on a Server whose Operator set both very low. */
@SpringBootTest(
    properties = [
        "stridehearth.quota.storage-per-athlete=1MB",
        "stridehearth.quota.uploads-per-day=5",
        "stridehearth.storage.temp-dir=build/temp-test-quota-batches",
    ],
)
@Import(TestcontainersConfiguration::class)
@AutoConfigureMockMvc
class AthleteQuotaIntegrationTest {
    @Autowired
    private lateinit var mockMvc: MockMvc

    @Autowired
    private lateinit var userRepository: UserRepository

    @Autowired
    private lateinit var activityRepository: ActivityRepository

    @Autowired
    private lateinit var importBatchRepository: ImportBatchRepository

    @Autowired
    private lateinit var activityImportService: ActivityImportService

    @Autowired
    private lateinit var storageQuota: StorageQuota

    @Autowired
    private lateinit var jdbcTemplate: JdbcTemplate

    private lateinit var athlete: User

    @BeforeEach
    fun setUp() {
        athlete = userRepository.save(User(email = "quota@example.com", passwordHash = "x", username = "quota_runner"))
    }

    @AfterEach
    fun tearDown() {
        activityRepository.deleteAll()
        importBatchRepository.findAll().forEach { awaitSettled(it.id!!) }
        jdbcTemplate.update("DELETE FROM import_batch")
        activityRepository.deleteAll()
        userRepository.deleteAll()
    }

    private fun signedIn(by: User = athlete) = user(AppUserDetails(by.id!!, by.username, by.passwordHash))

    /** A FIT file holding one short Run without Activity Details, a different one for each [number]. */
    private fun fitFile(number: Int): ByteArray {
        val start = Instant.parse("2026-06-01T06:00:00Z").plusSeconds(86_400L * number)
        return BufferEncoder(Fit.ProtocolVersion.V2_0).run {
            write(
                FileIdMesg().apply {
                    type = FitFile.ACTIVITY
                    serialNumber = 7777L
                    manufacturer = 1
                    product = 42
                    timeCreated = DateTime(start)
                },
            )
            write(
                SessionMesg().apply {
                    startTime = DateTime(start)
                    totalDistance = 3000f
                    totalTimerTime = 900f
                    totalElapsedTime = 900f
                    sport = Sport.RUNNING
                },
            )
            close()
        }
    }

    private fun upload(
        bytes: ByteArray,
        by: User = athlete,
    ): ResultActions =
        mockMvc.perform(
            multipart("/api/activities/upload")
                .file(MockMultipartFile("file", "run.fit", "application/octet-stream", bytes))
                .with(signedIn(by))
                .with(csrf()),
        )

    private fun submitBatch(vararg files: MockMultipartFile): ResultActions =
        mockMvc.perform(
            multipart("/api/activities/import")
                .apply { files.forEach { file(it) } }
                .with(signedIn())
                .with(csrf()),
        )

    private fun looseFile(
        name: String,
        bytes: ByteArray,
    ) = MockMultipartFile("files", name, "application/octet-stream", bytes)

    private fun archiveOf(numbers: IntRange): MockMultipartFile {
        val out = ByteArrayOutputStream()
        ZipOutputStream(out).use { zip ->
            numbers.forEach {
                zip.putNextEntry(ZipEntry("run-$it.fit"))
                zip.write(fitFile(it))
                zip.closeEntry()
            }
        }
        return MockMultipartFile("files", "export.zip", "application/zip", out.toByteArray())
    }

    private fun createManually(): ResultActions =
        mockMvc.perform(
            post("/api/activities")
                .with(signedIn())
                .with(csrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(MANUAL_RUN),
        )

    private fun batchIdOf(result: ResultActions): Long =
        JsonPath.read<Number>(result.andReturn().response.contentAsString, "$.batchId").toLong()

    private fun awaitSettled(batchId: Long) {
        val deadline = Instant.now().plusSeconds(30)
        while (importBatchRepository.findById(batchId).map { it.status in ImportBatchStatus.ACTIVE }.orElse(false)) {
            check(Instant.now().isBefore(deadline)) { "Import Batch $batchId did not settle within 30 seconds" }
            Thread.sleep(50)
        }
    }

    /** Gives the athlete one Activity that takes all of their Storage Quota but about [roomKilobytes], and returns its id. */
    private fun fillStorage(roomKilobytes: Int): Long {
        activityImportService.import(ByteArrayResource(fitFile(500)), athlete.id!!)
        val id = activityRepository.findByUserId(athlete.id!!).single().id!!
        // Each entry counts as 1,235 bytes: its columns (too few characters for PostgreSQL to compress) and 200 more.
        jdbcTemplate.update(
            "INSERT INTO activity_history (activity_id, change_type, description) " +
                "SELECT ?, 'EDITED', repeat('x', 1000) FROM generate_series(1, ?)",
            id,
            (LIMIT_BYTES - storageQuota.usedBytes(athlete.id!!) - roomKilobytes * 1024) / 1235,
        )
        return id
    }

    private fun ResultActions.andExpectStorageRefusal(): ResultActions =
        andExpect(status().isForbidden)
            .andExpect(jsonPath("$.kind").value("STORAGE_QUOTA_EXCEEDED"))
            .andExpect(jsonPath("$.message").value(containsString("storage limit of 1 MB")))
            .andExpect(jsonPath("$.message").value(containsString("elete Activities")))

    private fun ResultActions.andExpectUploadRefusal(message: String): ResultActions =
        andExpect(status().isTooManyRequests)
            .andExpect(jsonPath("$.kind").value("UPLOAD_QUOTA_EXCEEDED"))
            .andExpect(jsonPath("$.message").value(containsString("5 uploaded files a day")))
            .andExpect(jsonPath("$.message").value(containsString(message)))

    @Test
    fun `an athlete over their Storage Quota can add nothing, but keeps reading, editing and deleting what they have`() {
        val id = fillStorage(roomKilobytes = -10)

        upload(fitFile(1)).andExpectStorageRefusal()
        submitBatch(looseFile("run.fit", fitFile(1))).andExpectStorageRefusal()
        createManually().andExpectStorageRefusal()
        mockMvc
            .perform(
                patch("/api/activities/batch")
                    .with(signedIn())
                    .with(csrf())
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("""{"activityIds": [$id], "title": "Renamed in bulk"}"""),
            ).andExpectStorageRefusal()
        assertEquals(1, activityRepository.count())
        assertEquals(0, importBatchRepository.count())

        mockMvc.perform(get("/api/activities").with(signedIn())).andExpect(status().isOk)
        mockMvc
            .perform(get("/api/activities/$id").with(signedIn()))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.title").value(activityRepository.findById(id).get().title))
        mockMvc
            .perform(
                put("/api/activities/$id")
                    .with(signedIn())
                    .with(csrf())
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("""{"title": "Renamed", "sport": "RUN"}"""),
            ).andExpect(status().isOk)

        // Deleting makes room again.
        mockMvc.perform(delete("/api/activities/$id").with(signedIn()).with(csrf())).andExpect(status().isNoContent)
        upload(fitFile(1)).andExpect(status().isOk)
    }

    @Test
    fun `one athlete's Storage Quota says nothing about another's`() {
        fillStorage(roomKilobytes = -10)
        val other = userRepository.save(User(email = "other@example.com", passwordHash = "x", username = "other_runner"))

        upload(fitFile(1), by = other).andExpect(status().isOk)
    }

    @Test
    fun `an Import Batch that reaches the Storage Quota keeps what fitted and says why the rest failed`() {
        fillStorage(roomKilobytes = 12)

        val batchId = batchIdOf(submitBatch(archiveOf(1..5)).andExpect(status().isAccepted))
        awaitSettled(batchId)

        val kept = activityRepository.count().toInt() - 1
        mockMvc
            .perform(get("/api/activities/import/batches/$batchId").with(signedIn()))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.processedFiles").value(5))
            .andExpect { result ->
                val body = result.response.contentAsString
                val succeeded = JsonPath.read<Int>(body, "$.successfulFiles")
                val errors = JsonPath.read<List<String>>(body, "$.itemErrors[*].errorMessage")
                assertTrue(succeeded in 1..4, "$succeeded items fitted")
                assertEquals(succeeded, kept)
                assertEquals(5 - succeeded, errors.size)
                assertTrue(errors.all { "storage limit of 1 MB" in it }, errors.toString())
            }
    }

    @Test
    fun `an Import Batch whose files are larger than the room left is refused before it is staged`() {
        submitBatch(looseFile("huge.fit", ByteArray(2 * 1024 * 1024))).andExpectStorageRefusal()

        assertEquals(0, importBatchRepository.count())
        submitBatch(looseFile("huge.fit", ByteArray(2 * 1024 * 1024)))
            .andExpect(jsonPath("$.message").value(containsString("Import fewer files at a time")))
    }

    @Test
    fun `usage counts Activity Details as stored, and only the athlete's own`() {
        assertEquals(0, storageQuota.usedBytes(athlete.id!!))
        activityImportService.import(ClassPathResource("runs/sample.fit"), athlete.id!!)

        val stored =
            jdbcTemplate.queryForObject(
                "SELECT sum(pg_column_size(t) + pg_column_size(distance) + pg_column_size(route)) FROM activity_details",
                Long::class.java,
            )!!
        assertTrue(storageQuota.usedBytes(athlete.id!!) > stored + 4096, "the series alone take $stored bytes")
    }

    @Test
    fun `imports racing for the last of the Storage Quota cannot overshoot it together`() {
        fillStorage(roomKilobytes = 30)
        val barrier = CyclicBarrier(RACERS)
        val pool = Executors.newFixedThreadPool(RACERS)
        val outcomes =
            try {
                (1..RACERS)
                    .map { number ->
                        pool.submit(
                            Callable {
                                barrier.await()
                                (1..10).map { nth ->
                                    runCatching {
                                        activityImportService.import(ByteArrayResource(fitFile(number * 20 + nth)), athlete.id!!)
                                    }
                                }
                            },
                        )
                    }.flatMap { it.get() }
            } finally {
                pool.shutdownNow()
            }

        val refused = outcomes.filter { it.isFailure }
        assertTrue(refused.all { "storage limit of 1 MB" in it.exceptionOrNull()!!.message.orEmpty() }, refused.toString())
        assertTrue(refused.size in 1 until outcomes.size, "some fit and some do not, but ${refused.size} were refused")
        assertTrue(storageQuota.usedBytes(athlete.id!!) <= LIMIT_BYTES, "used ${storageQuota.usedBytes(athlete.id!!)} bytes")
        assertEquals(outcomes.size - refused.size, activityRepository.count().toInt() - 1)
    }

    @Test
    fun `files count towards the Upload Quota however they are sent, and an import over it is refused whole`() {
        submitBatch(archiveOf(1..6)).andExpectUploadRefusal("6 files")

        awaitSettled(batchIdOf(submitBatch(archiveOf(1..3)).andExpect(status().isAccepted)))
        upload("not a FIT file".toByteArray()).andExpect(status().isBadRequest)

        submitBatch(archiveOf(4..5))
            .andExpectUploadRefusal("1 more now")
            .andExpect { result ->
                val retryAfter = result.response.getHeader("Retry-After")?.toLongOrNull()
                assertTrue(retryAfter != null && retryAfter in 1..86_400, "Retry-After was $retryAfter")
            }
        upload(fitFile(4)).andExpect(status().isOk)
        upload(fitFile(5)).andExpectUploadRefusal("try again in 24 hours")
        assertEquals(4, activityRepository.count())
        assertEquals(1, importBatchRepository.count())

        // The Upload Quota limits files only.
        createManually().andExpect(status().isCreated)
    }

    @Test
    fun `uploads sent at once cannot slip past the Upload Quota together`() {
        val barrier = CyclicBarrier(RACERS)
        val pool = Executors.newFixedThreadPool(RACERS)
        val statuses =
            try {
                (1..RACERS)
                    .map { number ->
                        pool.submit(
                            Callable {
                                barrier.await()
                                upload(fitFile(number)).andReturn().response.status
                            },
                        )
                    }.map { it.get() }
            } finally {
                pool.shutdownNow()
            }

        assertEquals(mapOf(200 to 5, 429 to RACERS - 5), statuses.groupingBy { it }.eachCount())
        assertEquals(5, activityRepository.count())
    }

    private companion object {
        const val RACERS = 8
        const val LIMIT_BYTES = 1024L * 1024
        const val MANUAL_RUN =
            """{"title": "Manual", "sport": "RUN", "startedAt": "2026-03-01T08:00:00Z", "distance": 5.0, "timeTakenSeconds": 1800}"""
    }
}
