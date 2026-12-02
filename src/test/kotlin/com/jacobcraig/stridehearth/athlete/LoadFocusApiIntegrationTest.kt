package com.jacobcraig.stridehearth.athlete

import com.jacobcraig.stridehearth.TestcontainersConfiguration
import com.jacobcraig.stridehearth.activities.ActivityImportService
import com.jacobcraig.stridehearth.activities.ActivityRepository
import com.jacobcraig.stridehearth.activities.acceptParsedFixtures
import com.jacobcraig.stridehearth.activities.importParsed
import com.jacobcraig.stridehearth.system.ActivitySport
import com.jacobcraig.stridehearth.system.fit.FitActivityParser
import com.jacobcraig.stridehearth.system.fit.FitTelemetry
import com.jacobcraig.stridehearth.testutils.parsedActivity
import com.jacobcraig.stridehearth.users.User
import com.jacobcraig.stridehearth.users.UserRepository
import org.hamcrest.Matchers.closeTo
import org.hamcrest.Matchers.hasSize
import org.hamcrest.Matchers.nullValue
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.context.annotation.Import
import org.springframework.security.crypto.password.PasswordEncoder
import org.springframework.security.test.context.support.TestExecutionEvent
import org.springframework.security.test.context.support.WithAnonymousUser
import org.springframework.security.test.context.support.WithUserDetails
import org.springframework.test.context.bean.override.convention.TestBean
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import java.time.Clock
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset

/**
 * `GET /api/athlete/load-focus` (#49): the signed-in athlete's 7- and 28-day **Polarized Load Focus** by day, from the
 * Seiler zone seconds of their Runs against the Thresholds in force on each Run's date, and never another athlete's.
 */
@SpringBootTest
@Import(TestcontainersConfiguration::class)
@AutoConfigureMockMvc
@WithUserDetails(value = "focus_runner", setupBefore = TestExecutionEvent.TEST_EXECUTION)
class LoadFocusApiIntegrationTest {
    @MockitoSpyBean
    private lateinit var fitActivityParser: FitActivityParser

    @TestBean
    private lateinit var clock: Clock

    @Autowired
    private lateinit var mockMvc: MockMvc

    @Autowired
    private lateinit var userRepository: UserRepository

    @Autowired
    private lateinit var passwordEncoder: PasswordEncoder

    @Autowired
    private lateinit var activityImportService: ActivityImportService

    @Autowired
    private lateinit var activityRepository: ActivityRepository

    @Autowired
    private lateinit var athleteThresholds: AthleteThresholds

    @Autowired
    private lateinit var worker: DerivedDataRecomputeWorker

    private lateinit var runner: User
    private lateinit var other: User

    private val today: LocalDate = LocalDate.ofInstant(NOW, ZoneOffset.UTC)

    @BeforeEach
    fun setUp() {
        fitActivityParser.acceptParsedFixtures()
        runner = save("focus_runner")
        other = save("focus_other")
        // Friel's heart-rate zones for LTHR 170: Z3 (Seiler 2) from 153 bpm, Z5 (Seiler 3) from 170 bpm.
        listOf(runner, other).forEach { athleteThresholds.record(it.id!!, ThresholdKind.LTHR, LocalDate.parse("2020-01-01"), 170.0) }
    }

    @AfterEach
    fun tearDown() {
        activityRepository.deleteAll()
        userRepository.deleteAll(listOf(runner, other))
    }

    private fun save(username: String) =
        userRepository.save(
            User(email = "$username@example.com", passwordHash = passwordEncoder.encode("secret123")!!, username = username),
        )

    /** [minutes] of steady running at [bpm] on [day] at 08:00 UTC, as [sport]. */
    private fun importRun(
        day: LocalDate,
        minutes: Int,
        bpm: Int,
        owner: User = runner,
        sport: ActivitySport = ActivitySport.RUN,
    ) {
        val n = minutes * 60 + 1
        activityImportService.importParsed(
            listOf(
                parsedActivity(
                    sport = sport,
                    title = "Focus fixture",
                    startedAt = day.atTime(8, 0).toInstant(ZoneOffset.UTC),
                    distance = n * 3.0 / 1000,
                    timeTakenSeconds = n - 1,
                    externalId = "focus-$day-$bpm-$minutes",
                    telemetry =
                        FitTelemetry(
                            t = IntArray(n) { it },
                            lons = DoubleArray(n) { -1.5 },
                            lats = DoubleArray(n) { 53.0 + it * 3.0 / 111_195.0 },
                            routeIndex = Array(n) { it },
                            speed = Array(n) { 3.0f },
                            distance = Array(n) { it * 3.0f },
                            altitude = Array(n) { 30.0f },
                            heartRate = Array(n) { bpm.toShort() },
                        ),
                ),
            ),
            owner.id!!,
        )
    }

    @Test
    @WithAnonymousUser
    fun `a signed-out request is refused`() {
        mockMvc.perform(get("/api/athlete/load-focus")).andExpect(status().isUnauthorized)
    }

    @Test
    fun `by default it is today's focus, empty and unlabelled without Runs, with the corridors`() {
        mockMvc
            .perform(get("/api/athlete/load-focus"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.timeZone").value("UTC"))
            .andExpect(jsonPath("$.minLabelledSeconds").value(3600))
            .andExpect(jsonPath("$.corridors", hasSize<Any>(3)))
            .andExpect(jsonPath("$.corridors[0].lowerShare").value(0.75))
            .andExpect(jsonPath("$.corridors[0].upperShare").value(0.85))
            .andExpect(jsonPath("$.corridors[1].upperShare").value(0.05))
            .andExpect(jsonPath("$.corridors[2].lowerShare").value(0.15))
            .andExpect(jsonPath("$.days", hasSize<Any>(1)))
            .andExpect(jsonPath("$.days[0].date").value(today.toString()))
            .andExpect(jsonPath("$.days[0].sevenDay.zone1Seconds").value(0))
            .andExpect(jsonPath("$.days[0].sevenDay.zone1Share").value(nullValue()))
            .andExpect(jsonPath("$.days[0].sevenDay.distribution").value(nullValue()))
    }

    @Test
    fun `a polarized week inside a threshold-heavy month is labelled each way`() {
        // This week: 80 easy minutes and 20 high: Polarized.
        importRun(today, 80, 140)
        importRun(today.minusDays(3), 20, 175)
        // Two and three weeks ago: 120 threshold minutes and 30 easy.
        importRun(today.minusDays(14), 120, 160)
        importRun(today.minusDays(21), 30, 140)
        // Before the 28 days: left out.
        importRun(today.minusDays(28), 100, 140)
        // Not a Run: left out.
        importRun(today.minusDays(1), 300, 160, sport = ActivitySport.RIDE)

        mockMvc
            .perform(get("/api/athlete/load-focus"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.days[0].sevenDay.zone1Seconds").value(80 * 60))
            .andExpect(jsonPath("$.days[0].sevenDay.zone2Seconds").value(0))
            .andExpect(jsonPath("$.days[0].sevenDay.zone3Seconds").value(20 * 60))
            .andExpect(jsonPath("$.days[0].sevenDay.zone1Share").value(closeTo(0.8, 1e-9)))
            .andExpect(jsonPath("$.days[0].sevenDay.distribution").value("POLARIZED"))
            .andExpect(jsonPath("$.days[0].twentyEightDay.zone1Seconds").value(110 * 60))
            .andExpect(jsonPath("$.days[0].twentyEightDay.zone2Seconds").value(120 * 60))
            .andExpect(jsonPath("$.days[0].twentyEightDay.zone3Seconds").value(20 * 60))
            .andExpect(jsonPath("$.days[0].twentyEightDay.distribution").value("THRESHOLD_HEAVY"))
    }

    @Test
    fun `time in zone uses the Thresholds in force on each Run's date`() {
        // 160 bpm is Seiler zone 2 against LTHR 170, and zone 1 against LTHR 200, in force from 3 days ago.
        athleteThresholds.record(runner.id!!, ThresholdKind.LTHR, today.minusDays(3), 200.0)
        worker.drain(onlyUserIds = listOf(runner.id!!))
        importRun(today.minusDays(5), 30, 160)
        importRun(today.minusDays(1), 40, 160)

        mockMvc
            .perform(get("/api/athlete/load-focus"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.days[0].sevenDay.zone1Seconds").value(40 * 60))
            .andExpect(jsonPath("$.days[0].sevenDay.zone2Seconds").value(30 * 60))
    }

    @Test
    fun `a Threshold recorded later replaces the Runs' zone seconds once the recompute is served`() {
        importRun(today.minusDays(1), 40, 160)
        athleteThresholds.record(runner.id!!, ThresholdKind.LTHR, LocalDate.parse("2020-01-01"), 200.0)
        worker.drain(onlyUserIds = listOf(runner.id!!))

        mockMvc
            .perform(get("/api/athlete/load-focus"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.days[0].sevenDay.zone1Seconds").value(40 * 60))
            .andExpect(jsonPath("$.days[0].sevenDay.zone2Seconds").value(0))
    }

    @Test
    fun `from and to give one entry per day, and to is capped at today`() {
        importRun(today.minusDays(3), 30, 140)

        mockMvc
            .perform(get("/api/athlete/load-focus").param("from", today.minusDays(4).toString()).param("to", today.plusDays(10).toString()))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.days", hasSize<Any>(5)))
            .andExpect(jsonPath("$.days[0].date").value(today.minusDays(4).toString()))
            .andExpect(jsonPath("$.days[0].sevenDay.zone1Seconds").value(0))
            .andExpect(jsonPath("$.days[1].sevenDay.zone1Seconds").value(30 * 60))
            .andExpect(jsonPath("$.days[4].date").value(today.toString()))
    }

    @Test
    fun `a from after to, a malformed date, or more than a year of days is refused`() {
        mockMvc
            .perform(get("/api/athlete/load-focus").param("from", "2026-03-10").param("to", "2026-03-01"))
            .andExpect(status().isBadRequest)
            .andExpect(jsonPath("$.fieldErrors.from").exists())
        mockMvc
            .perform(get("/api/athlete/load-focus").param("to", "yesterday"))
            .andExpect(status().isBadRequest)
            .andExpect(jsonPath("$.fieldErrors.to").exists())
        mockMvc
            .perform(get("/api/athlete/load-focus").param("from", today.minusDays(366).toString()))
            .andExpect(status().isBadRequest)
            .andExpect(jsonPath("$.fieldErrors.from").exists())
        mockMvc
            .perform(get("/api/athlete/load-focus").param("from", today.minusDays(365).toString()))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.days", hasSize<Any>(366)))
    }

    @Test
    fun `an athlete never sees another athlete's Runs`() {
        importRun(today.minusDays(1), 90, 140, owner = other)

        mockMvc
            .perform(get("/api/athlete/load-focus"))
            .andExpect(status().isOk)
            .andExpect(jsonPath("$.days[0].twentyEightDay.zone1Seconds").value(0))
    }

    companion object {
        private val NOW: Instant = Instant.parse("2026-03-30T12:00:00Z")

        @JvmStatic
        fun clock(): Clock = Clock.fixed(NOW, ZoneOffset.UTC)
    }
}
