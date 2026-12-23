package com.jacobcraig.stridehearth.api

import io.swagger.v3.oas.annotations.Hidden
import jakarta.servlet.RequestDispatcher
import jakarta.servlet.http.HttpServletRequest
import org.springframework.boot.webmvc.error.ErrorController
import org.springframework.http.HttpStatus
import org.springframework.http.HttpStatusCode
import org.springframework.http.MediaType
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

/**
 * Answers the servlet container's error dispatch, which Spring Boot sends to `/error`, with the [ApiErrorResponse]
 * envelope in place of Boot's own error body. It sees only failures outside Spring MVC, such as an exception
 * thrown in a servlet filter, because [GlobalApiExceptionHandler] answers everything raised inside it.
 */
@Hidden
@RestController
class ApiErrorController : ErrorController {
    @RequestMapping("\${server.error.path:\${error.path:/error}}")
    fun error(request: HttpServletRequest): ResponseEntity<ApiErrorResponse> {
        val status =
            (request.getAttribute(RequestDispatcher.ERROR_STATUS_CODE) as? Int)
                ?.let(HttpStatusCode::valueOf)
                ?.takeIf { it.isError }
                ?: HttpStatus.INTERNAL_SERVER_ERROR
        val kind = apiErrorKindOf(status)
        val message =
            when (kind) {
                ApiErrorKind.INTERNAL_ERROR -> INTERNAL_ERROR_MESSAGE
                ApiErrorKind.RESOURCE_NOT_FOUND -> NO_SUCH_PATH_MESSAGE
                ApiErrorKind.PAYLOAD_TOO_LARGE -> PAYLOAD_TOO_LARGE_MESSAGE
                ApiErrorKind.FORBIDDEN -> FORBIDDEN_MESSAGE
                ApiErrorKind.UNAUTHORIZED -> AUTHENTICATION_REQUIRED_MESSAGE
                else -> HttpStatus.resolve(status.value())?.reasonPhrase ?: "Bad request"
            }
        return ResponseEntity
            .status(status)
            .contentType(MediaType.APPLICATION_JSON)
            .body(ApiErrorResponse(kind = kind, message = message))
    }
}
