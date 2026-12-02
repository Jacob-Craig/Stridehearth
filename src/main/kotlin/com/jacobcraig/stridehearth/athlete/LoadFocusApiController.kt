package com.jacobcraig.stridehearth.athlete

import com.jacobcraig.stridehearth.api.ApiErrorResponseDoc
import com.jacobcraig.stridehearth.api.RequestValidationException
import com.jacobcraig.stridehearth.users.AppUserDetails
import io.swagger.v3.oas.annotations.Operation
import io.swagger.v3.oas.annotations.Parameter
import io.swagger.v3.oas.annotations.media.Schema
import io.swagger.v3.oas.annotations.responses.ApiResponse
import org.springframework.security.core.annotation.AuthenticationPrincipal
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import java.time.Clock
import java.time.LocalDate
import java.time.format.DateTimeParseException
import java.time.temporal.ChronoUnit

/** The signed-in athlete's **Polarized Load Focus**; only ever their own. */
@RestController
@RequestMapping("/api/athlete/load-focus")
@ApiErrorResponseDoc(responseCode = "401", description = "Unauthenticated")
class LoadFocusApiController(
    private val loadFocusService: LoadFocusService,
    private val athleteTimeZone: AthleteTimeZone,
    private val clock: Clock,
) {
    @GetMapping
    @Operation(
        operationId = "getLoadFocus",
        summary = "The athlete's 7-day and 28-day share of Run time in each Seiler zone, by day",
    )
    @ApiResponse(responseCode = "200", description = "The focus, one entry per day")
    @ApiErrorResponseDoc(responseCode = "400", description = "A malformed date, from after to, or more than a year of days")
    fun getLoadFocus(
        @AuthenticationPrincipal currentUser: AppUserDetails,
        @Parameter(description = "First day (YYYY-MM-DD); defaults to to", schema = Schema(format = "date"))
        @RequestParam(required = false)
        from: String?,
        @Parameter(
            description = "Last day (YYYY-MM-DD); defaults to, and is capped at, today in the athlete's time zone",
            schema = Schema(format = "date"),
        )
        @RequestParam(required = false)
        to: String?,
    ): LoadFocusResponseDTO {
        val errors = mutableMapOf<String, String>()
        val fromDay = parseDate(from, "from", errors)
        val toDay = parseDate(to, "to", errors)
        if (errors.isEmpty() && fromDay != null && toDay != null && fromDay > toDay) errors["from"] = "Must not be after to"
        if (errors.isNotEmpty()) throw RequestValidationException(errors)
        val today = athleteTimeZone.localDate(currentUser.id, clock.instant())
        val end = minOf(toDay ?: today, today)
        if (fromDay != null && ChronoUnit.DAYS.between(fromDay, end) >= MAX_DAYS) {
            throw RequestValidationException(mapOf("from" to "Must be fewer than $MAX_DAYS days before to (or today)"))
        }
        return loadFocusService.series(currentUser.id, fromDay, toDay, today).toDTO()
    }

    private fun parseDate(
        value: String?,
        field: String,
        errors: MutableMap<String, String>,
    ): LocalDate? =
        value?.let {
            try {
                LocalDate.parse(it)
            } catch (_: DateTimeParseException) {
                errors[field] = "Must be a date as YYYY-MM-DD"
                null
            }
        }

    private companion object {
        /** The most days one request may span. */
        const val MAX_DAYS = 366L
    }
}
