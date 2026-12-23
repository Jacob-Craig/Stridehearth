package com.jacobcraig.stridehearth.api

import com.jacobcraig.stridehearth.system.InvalidActivityFileException
import com.jacobcraig.stridehearth.users.ADMINISTRATOR_ONLY_MESSAGE
import com.jacobcraig.stridehearth.users.AdministratorOnlyException
import com.jacobcraig.stridehearth.users.InviteUnusableException
import com.jacobcraig.stridehearth.users.REGISTRATION_CLOSED_MESSAGE
import com.jacobcraig.stridehearth.users.RegistrationClosedException
import com.jacobcraig.stridehearth.users.TooManyAttemptsException
import com.jacobcraig.stridehearth.users.UserAlreadyExistsException
import jakarta.servlet.http.HttpServletResponse
import org.slf4j.LoggerFactory
import org.springframework.dao.PessimisticLockingFailureException
import org.springframework.http.HttpHeaders
import org.springframework.http.HttpStatus
import org.springframework.http.HttpStatusCode
import org.springframework.http.MediaType
import org.springframework.http.ProblemDetail
import org.springframework.http.ResponseEntity
import org.springframework.security.access.AccessDeniedException
import org.springframework.security.core.AuthenticationException
import org.springframework.web.HttpMediaTypeNotSupportedException
import org.springframework.web.HttpRequestMethodNotSupportedException
import org.springframework.web.bind.MethodArgumentNotValidException
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.RestControllerAdvice
import org.springframework.web.context.request.ServletWebRequest
import org.springframework.web.context.request.WebRequest
import org.springframework.web.multipart.MaxUploadSizeExceededException
import org.springframework.web.multipart.support.MissingServletRequestPartException
import org.springframework.web.servlet.NoHandlerFoundException
import org.springframework.web.servlet.mvc.method.annotation.ResponseEntityExceptionHandler
import org.springframework.web.servlet.resource.NoResourceFoundException
import org.springframework.web.util.DisconnectedClientHelper

/** The message of a `CONCURRENT_CHANGE` [ApiErrorResponse]: the request lost a database lock and can be retried. */
const val CONCURRENT_CHANGE_MESSAGE = "Another change to your activities is in progress. Please try again."

/** The message of a `FORBIDDEN` [ApiErrorResponse] for a request whose CSRF token is missing or out of date. */
const val CSRF_REJECTED_MESSAGE = "Your session's security token is missing or out of date. Reload the page and try again."

/** The message of a `FORBIDDEN` [ApiErrorResponse] for any other refused request. */
const val FORBIDDEN_MESSAGE = "You are not allowed to do this."

/** The message of a `RESOURCE_NOT_FOUND` [ApiErrorResponse] for a path no endpoint or file serves. */
const val NO_SUCH_PATH_MESSAGE = "Nothing is served at this path."

/** The message of a `PAYLOAD_TOO_LARGE` [ApiErrorResponse]. */
const val PAYLOAD_TOO_LARGE_MESSAGE = "The request is larger than the Server accepts."

/**
 * Turns every exception a controller or Spring MVC raises into the [ApiErrorResponse] envelope (ADR-0004).
 *
 * The application's own exceptions have a handler each. Spring MVC's (an unknown path, an unsupported method or
 * content type, an unreadable body, an upload that is too large) come through [ResponseEntityExceptionHandler],
 * which picks the status, and [handleExceptionInternal] replaces its RFC 9457 body with the envelope. Anything else
 * is a 500 `INTERNAL_ERROR` whose message hides the exception. [ApiErrorController] covers errors raised outside
 * Spring MVC, and `SecurityConfig` the 401 and 403 that Spring Security sends itself.
 */
@RestControllerAdvice
class GlobalApiExceptionHandler : ResponseEntityExceptionHandler() {
    override fun handleMethodArgumentNotValid(
        ex: MethodArgumentNotValidException,
        headers: HttpHeaders,
        status: HttpStatusCode,
        request: WebRequest,
    ): ResponseEntity<Any>? {
        val fieldErrors =
            ex.bindingResult.fieldErrors.associate {
                (it.field) to (it.defaultMessage ?: "Invalid value")
            }
        return handleExceptionInternal(
            ex,
            ApiErrorResponse(
                kind = ApiErrorKind.VALIDATION_FAILED,
                message = VALIDATION_FAILED_MESSAGE,
                fieldErrors = fieldErrors,
            ),
            headers,
            HttpStatus.BAD_REQUEST,
            request,
        )
    }

    override fun handleExceptionInternal(
        ex: Exception,
        body: Any?,
        headers: HttpHeaders,
        statusCode: HttpStatusCode,
        request: WebRequest,
    ): ResponseEntity<Any>? {
        if (statusCode.is5xxServerError) {
            val committed = (request as? ServletWebRequest)?.response?.isCommitted == true
            logServerError(ex, committed)
            if (committed) return null
        }
        val envelope =
            body as? ApiErrorResponse
                ?: ApiErrorResponse(kind = apiErrorKindOf(statusCode), message = messageOf(ex, body, statusCode))
        // A preset Content-Type makes Spring write the envelope as JSON even when the request accepts only HTML.
        val jsonHeaders = HttpHeaders(headers).apply { contentType = MediaType.APPLICATION_JSON }
        return super.handleExceptionInternal(ex, envelope, jsonHeaders, statusCode, request)
    }

    private fun messageOf(
        ex: Exception,
        body: Any?,
        statusCode: HttpStatusCode,
    ): String =
        when {
            statusCode.is5xxServerError -> INTERNAL_ERROR_MESSAGE
            ex is NoResourceFoundException || ex is NoHandlerFoundException -> NO_SUCH_PATH_MESSAGE
            ex is HttpRequestMethodNotSupportedException -> "The ${ex.method} method is not allowed here."
            ex is HttpMediaTypeNotSupportedException ->
                ex.contentType?.let { "Content type '$it' is not supported here." } ?: "This content type is not supported here."
            ex is MaxUploadSizeExceededException -> PAYLOAD_TOO_LARGE_MESSAGE
            ex is MissingServletRequestPartException -> "Required part '${ex.requestPartName}' is missing"
            else -> (body as? ProblemDetail)?.detail ?: HttpStatus.resolve(statusCode.value())?.reasonPhrase ?: "Bad request"
        }

    @ExceptionHandler(RequestValidationException::class)
    fun handleRequestValidation(ex: RequestValidationException): ResponseEntity<ApiErrorResponse> =
        ResponseEntity.status(HttpStatus.BAD_REQUEST).body(
            ApiErrorResponse(
                kind = ApiErrorKind.VALIDATION_FAILED,
                message = ex.message ?: VALIDATION_FAILED_MESSAGE,
                fieldErrors = ex.fieldErrors,
            ),
        )

    @ExceptionHandler(UserAlreadyExistsException::class)
    fun handleDuplicateUser(ex: UserAlreadyExistsException): ResponseEntity<ApiErrorResponse> =
        ResponseEntity.status(HttpStatus.BAD_REQUEST).body(
            ApiErrorResponse(
                kind = ApiErrorKind.DUPLICATE_RESOURCE,
                message = ex.message ?: "Resource already exists",
                fieldErrors = mapOf(ex.field to (ex.message ?: "Already in use")),
            ),
        )

    @ExceptionHandler(RegistrationClosedException::class)
    fun handleRegistrationClosed(ex: RegistrationClosedException): ResponseEntity<ApiErrorResponse> =
        ResponseEntity.status(HttpStatus.FORBIDDEN).body(
            ApiErrorResponse(
                kind = ApiErrorKind.REGISTRATION_CLOSED,
                message = ex.message ?: REGISTRATION_CLOSED_MESSAGE,
            ),
        )

    @ExceptionHandler(InviteUnusableException::class)
    fun handleInviteUnusable(ex: InviteUnusableException): ResponseEntity<ApiErrorResponse> =
        ResponseEntity.status(HttpStatus.GONE).body(
            ApiErrorResponse(kind = ApiErrorKind.INVITE_UNUSABLE, message = ex.reason.message),
        )

    @ExceptionHandler(AdministratorOnlyException::class)
    fun handleAdministratorOnly(ex: AdministratorOnlyException): ResponseEntity<ApiErrorResponse> =
        ResponseEntity.status(HttpStatus.FORBIDDEN).body(
            ApiErrorResponse(kind = ApiErrorKind.ADMINISTRATOR_ONLY, message = ex.message ?: ADMINISTRATOR_ONLY_MESSAGE),
        )

    @ExceptionHandler(TooManyAttemptsException::class)
    fun handleTooManyAttempts(ex: TooManyAttemptsException): ResponseEntity<ApiErrorResponse> =
        ResponseEntity
            .status(HttpStatus.TOO_MANY_REQUESTS)
            // Whole seconds, rounded up so a client that waits exactly this long is not refused again.
            .header(HttpHeaders.RETRY_AFTER, maxOf(1L, (ex.retryAfter.toMillis() + 999) / 1000).toString())
            .body(
                ApiErrorResponse(
                    kind = ApiErrorKind.TOO_MANY_ATTEMPTS,
                    message = ex.message ?: "Too many attempts. Please try again later.",
                ),
            )

    @ExceptionHandler(AuthenticationException::class)
    fun handleAuthenticationException(ex: AuthenticationException): ResponseEntity<ApiErrorResponse> =
        ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(
            ApiErrorResponse(
                kind = ApiErrorKind.UNAUTHORIZED,
                message = "Invalid username or password",
            ),
        )

    @ExceptionHandler(InvalidActivityFileException::class)
    fun handleInvalidActivityFile(ex: InvalidActivityFileException): ResponseEntity<ApiErrorResponse> =
        ResponseEntity.status(HttpStatus.BAD_REQUEST).body(
            ApiErrorResponse(
                kind = ApiErrorKind.INVALID_ACTIVITY_FILE,
                message = ex.message ?: "Invalid activity file",
            ),
        )

    @ExceptionHandler(NoSuchElementException::class)
    fun handleNotFound(ex: NoSuchElementException): ResponseEntity<ApiErrorResponse> =
        ResponseEntity.status(HttpStatus.NOT_FOUND).body(
            ApiErrorResponse(
                kind = ApiErrorKind.RESOURCE_NOT_FOUND,
                message = ex.message ?: "Resource not found",
            ),
        )

    /**
     * A transaction aborted on a database lock (a deadlock, PostgreSQL's 40P01, or a lock timeout). Nothing was
     * written, so the athlete can retry. ADR-0006 orders the Personal Record locks, so this happens only when an
     * import upgrade and a delete of the same Activity race.
     */
    @ExceptionHandler(PessimisticLockingFailureException::class)
    fun handleLockFailure(ex: PessimisticLockingFailureException): ResponseEntity<ApiErrorResponse> =
        ResponseEntity.status(HttpStatus.CONFLICT).body(
            ApiErrorResponse(
                kind = ApiErrorKind.CONCURRENT_CHANGE,
                message = CONCURRENT_CHANGE_MESSAGE,
            ),
        )

    /** A refusal raised inside a controller; Spring Security answers the ones it raises in its filters itself. */
    @ExceptionHandler(AccessDeniedException::class)
    fun handleAccessDenied(ex: AccessDeniedException): ResponseEntity<ApiErrorResponse> =
        ResponseEntity.status(HttpStatus.FORBIDDEN).body(
            ApiErrorResponse(kind = ApiErrorKind.FORBIDDEN, message = FORBIDDEN_MESSAGE),
        )

    @ExceptionHandler(IllegalArgumentException::class)
    fun handleIllegalArgument(ex: IllegalArgumentException): ResponseEntity<ApiErrorResponse> =
        ResponseEntity.status(HttpStatus.BAD_REQUEST).body(
            ApiErrorResponse(
                kind = ApiErrorKind.BAD_REQUEST,
                message = ex.message ?: "Bad request",
            ),
        )

    /**
     * Any exception nothing above handles. Its message may hold internals, so only the log sees it. Null, for no body,
     * when part of the response has already been sent.
     */
    @ExceptionHandler(Exception::class)
    fun handleUnexpected(
        ex: Exception,
        response: HttpServletResponse,
    ): ResponseEntity<ApiErrorResponse>? {
        logServerError(ex, response.isCommitted)
        if (response.isCommitted) return null
        return ResponseEntity
            .status(HttpStatus.INTERNAL_SERVER_ERROR)
            .contentType(MediaType.APPLICATION_JSON)
            .body(ApiErrorResponse(kind = ApiErrorKind.INTERNAL_ERROR, message = INTERNAL_ERROR_MESSAGE))
    }

    /**
     * Logs [ex], which is answered with a 5xx, at ERROR, unless it says the client went away. That is routine once the
     * response has started (a closed tab, a map panned past its tiles), so it is DEBUG. Before that it may also be a
     * failure of the Server's own that only looks like one, such as reading past the end of a file, so it is a WARN.
     */
    private fun logServerError(
        ex: Exception,
        committed: Boolean,
    ) {
        when {
            !DisconnectedClientHelper.isClientDisconnectedException(ex) -> log.error("Unhandled exception", ex)
            committed -> log.debug("The client went away before the whole response was sent: {}", ex.toString())
            else -> log.warn("The client seems to have gone away before it was answered: {}", ex.toString())
        }
    }

    private companion object {
        private val log = LoggerFactory.getLogger(GlobalApiExceptionHandler::class.java)
    }
}
