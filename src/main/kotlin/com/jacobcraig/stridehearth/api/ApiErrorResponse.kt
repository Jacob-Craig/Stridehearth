package com.jacobcraig.stridehearth.api

import com.fasterxml.jackson.annotation.JsonInclude
import org.springframework.http.HttpStatus
import org.springframework.http.HttpStatusCode

enum class ApiErrorKind {
    VALIDATION_FAILED,
    DUPLICATE_RESOURCE,
    INVALID_ACTIVITY_FILE,
    RESOURCE_NOT_FOUND,
    BAD_REQUEST,
    UNAUTHORIZED,

    /** The Server's Registration Mode does not allow this sign-up (ADR-0011). */
    REGISTRATION_CLOSED,

    /** The Throttle refused this sign-in or sign-up attempt; the response's Retry-After says when to try again. */
    TOO_MANY_ATTEMPTS,

    /** The athlete has no room left for this in their Storage Quota (ADR-0019). */
    STORAGE_QUOTA_EXCEEDED,

    /** The upload would go over the athlete's Upload Quota; Retry-After is set when waiting helps (ADR-0019). */
    UPLOAD_QUOTA_EXCEEDED,

    /** The Invite link is unknown, used, expired or revoked, so it cannot be used to sign up. */
    INVITE_UNUSABLE,

    /** Only the Server's Administrator may do this. */
    ADMINISTRATOR_ONLY,

    /** A concurrent change to the athlete's data won a database lock; retrying the request is safe. */
    CONCURRENT_CHANGE,

    /** The request was refused, most often because its CSRF token is missing or out of date. */
    FORBIDDEN,

    /** The path exists but does not accept this HTTP method; the response's Allow header lists those it does. */
    METHOD_NOT_ALLOWED,

    /** The request body, such as an uploaded file, is larger than the Server accepts. */
    PAYLOAD_TOO_LARGE,

    /** The request body's Content-Type is not one this endpoint reads. */
    UNSUPPORTED_MEDIA_TYPE,

    /** The Server failed in a way it did not expect. The message never carries the failure's details. */
    INTERNAL_ERROR,
}

/** The message of an `INTERNAL_ERROR` [ApiErrorResponse]. */
const val INTERNAL_ERROR_MESSAGE = "An unexpected error occurred. Please try again."

/**
 * The [ApiErrorKind] of an error response that no more specific handler classified, such as one Spring MVC or the
 * servlet container produced: a 404, 405, 413 or 415 has its own kind, any other 4xx is `BAD_REQUEST`, and any 5xx
 * is `INTERNAL_ERROR`.
 */
fun apiErrorKindOf(status: HttpStatusCode): ApiErrorKind =
    when {
        status.isSameCodeAs(HttpStatus.UNAUTHORIZED) -> ApiErrorKind.UNAUTHORIZED
        status.isSameCodeAs(HttpStatus.FORBIDDEN) -> ApiErrorKind.FORBIDDEN
        status.isSameCodeAs(HttpStatus.NOT_FOUND) -> ApiErrorKind.RESOURCE_NOT_FOUND
        status.isSameCodeAs(HttpStatus.METHOD_NOT_ALLOWED) -> ApiErrorKind.METHOD_NOT_ALLOWED
        status.isSameCodeAs(HttpStatus.CONTENT_TOO_LARGE) -> ApiErrorKind.PAYLOAD_TOO_LARGE
        status.isSameCodeAs(HttpStatus.UNSUPPORTED_MEDIA_TYPE) -> ApiErrorKind.UNSUPPORTED_MEDIA_TYPE
        status.isSameCodeAs(HttpStatus.TOO_MANY_REQUESTS) -> ApiErrorKind.TOO_MANY_ATTEMPTS
        status.is4xxClientError -> ApiErrorKind.BAD_REQUEST
        else -> ApiErrorKind.INTERNAL_ERROR
    }

@JsonInclude(JsonInclude.Include.NON_NULL)
data class ApiErrorResponse(
    val kind: ApiErrorKind,
    val message: String,
    val fieldErrors: Map<String, String>? = null,
)
