package com.jacobcraig.stridehearth.api

import com.jacobcraig.stridehearth.TestcontainersConfiguration
import com.jacobcraig.stridehearth.testutils.clearThrottle
import com.jacobcraig.stridehearth.users.User
import com.jacobcraig.stridehearth.users.UserRepository
import jakarta.servlet.Filter
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.context.TestConfiguration
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.boot.web.servlet.FilterRegistrationBean
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Import
import org.springframework.core.Ordered
import org.springframework.data.redis.core.StringRedisTemplate
import org.springframework.security.crypto.password.PasswordEncoder
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RestController
import tools.jackson.databind.JsonNode
import tools.jackson.databind.ObjectMapper
import java.net.CookieManager
import java.net.HttpCookie
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpRequest.BodyPublishers
import java.net.http.HttpResponse
import java.net.http.HttpResponse.BodyHandlers
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/**
 * Every error response, including the ones Spring and Spring Security produce before a controller runs, carries
 * the [ApiErrorResponse] envelope as `application/json` (ADR-0004), so the OpenAPI contract's required `kind` and
 * `message` hold for every status. These tests go through the embedded server over real HTTP, because MockMvc
 * neither parses multipart bodies (the 413) nor performs the servlet error dispatch (a 500 thrown in a filter).
 */
@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = [
        "spring.servlet.multipart.max-file-size=1KB",
        "spring.servlet.multipart.max-request-size=1KB",
    ],
)
@Import(TestcontainersConfiguration::class, ApiErrorResponseIntegrationTest.FailingEndpoints::class)
class ApiErrorResponseIntegrationTest {
    @LocalServerPort
    private var port: Int = 0

    @Autowired
    private lateinit var objectMapper: ObjectMapper

    @Autowired
    private lateinit var userRepository: UserRepository

    @Autowired
    private lateinit var passwordEncoder: PasswordEncoder

    @Autowired
    private lateinit var redis: StringRedisTemplate

    @BeforeEach
    fun setUp() {
        redis.clearThrottle()
        userRepository.deleteAll()
        userRepository.save(
            User(email = "runner@example.com", passwordHash = passwordEncoder.encode(PASSWORD)!!, username = USERNAME),
        )
    }

    @AfterEach
    fun tearDown() {
        userRepository.deleteAll()
    }

    @Test
    fun `a state-changing request without the CSRF token is a 403 FORBIDDEN envelope`() {
        val session = Session()
        val response = session.send(post("/api/auth/logout", BodyPublishers.noBody()))

        assertApiError(response, 403, "FORBIDDEN")
    }

    @Test
    fun `a state-changing request with a wrong CSRF token is a 403 FORBIDDEN envelope`() {
        val session = signedInSession()
        val response =
            session.send(post("/api/auth/logout", BodyPublishers.noBody()).header(CSRF_HEADER, "not-the-token"))

        assertApiError(response, 403, "FORBIDDEN")
    }

    @Test
    fun `an unauthenticated api request is a 401 UNAUTHORIZED envelope`() {
        val response = Session().send(get("/api/activities"))

        assertApiError(response, 401, "UNAUTHORIZED")
    }

    @Test
    fun `an unknown api route is a 404 RESOURCE_NOT_FOUND envelope`() {
        val response = signedInSession().send(get("/api/does-not-exist"))

        assertApiError(response, 404, "RESOURCE_NOT_FOUND")
    }

    @Test
    fun `a missing file outside the api is a 404 RESOURCE_NOT_FOUND envelope, even for a browser`() {
        val response = Session().send(get("/missing-icon.svg").header("Accept", "text/html"))

        assertApiError(response, 404, "RESOURCE_NOT_FOUND")
    }

    @Test
    fun `an unsupported method is a 405 METHOD_NOT_ALLOWED envelope that names the allowed methods`() {
        val response = Session().send(get("/api/auth/login"))

        assertApiError(response, 405, "METHOD_NOT_ALLOWED")
        assertEquals("POST", response.headers().firstValue("Allow").orElse(null))
    }

    @Test
    fun `a body that is too large is a 413 PAYLOAD_TOO_LARGE envelope`() {
        val session = signedInSession()
        val boundary = "stridehearth-test-boundary"
        val body =
            "--$boundary\r\n" +
                "Content-Disposition: form-data; name=\"file\"; filename=\"big.fit\"\r\n" +
                "Content-Type: application/octet-stream\r\n\r\n" +
                "x".repeat(4096) +
                "\r\n--$boundary--\r\n"
        val response =
            session.send(
                session
                    .withCsrf(post("/api/activities/upload", BodyPublishers.ofString(body)))
                    .header("Content-Type", "multipart/form-data; boundary=$boundary"),
            )

        assertApiError(response, 413, "PAYLOAD_TOO_LARGE")
    }

    @Test
    fun `an unsupported content type is a 415 UNSUPPORTED_MEDIA_TYPE envelope`() {
        val session = Session()
        val response =
            session.send(
                session
                    .withCsrf(post("/api/auth/login", BodyPublishers.ofString("runner")))
                    .header("Content-Type", "text/plain"),
            )

        assertApiError(response, 415, "UNSUPPORTED_MEDIA_TYPE")
    }

    @Test
    fun `an unreadable json body is still a 400 BAD_REQUEST envelope`() {
        val session = Session()
        val response =
            session.send(
                session
                    .withCsrf(post("/api/auth/login", BodyPublishers.ofString("{")))
                    .header("Content-Type", "application/json"),
            )

        assertApiError(response, 400, "BAD_REQUEST")
    }

    @Test
    fun `an unhandled exception in a controller is a 500 INTERNAL_ERROR envelope that hides the exception`() {
        val response = signedInSession().send(get(CONTROLLER_FAILURE_PATH))

        val body = assertApiError(response, 500, "INTERNAL_ERROR")
        assertFalse(body["message"].asString().contains(SECRET_DETAIL))
    }

    @Test
    fun `an unhandled exception outside spring mvc is a 500 INTERNAL_ERROR envelope that hides the exception`() {
        val response = Session().send(get(FILTER_FAILURE_PATH))

        val body = assertApiError(response, 500, "INTERNAL_ERROR")
        assertFalse(body["message"].asString().contains(SECRET_DETAIL))
    }

    private fun assertApiError(
        response: HttpResponse<String>,
        status: Int,
        kind: String,
    ): JsonNode {
        assertEquals(status, response.statusCode(), response.body())
        val contentType = response.headers().firstValue("Content-Type").orElse("")
        assertTrue(contentType.startsWith("application/json"), "Content-Type was '$contentType'")
        val body = objectMapper.readTree(response.body())
        assertEquals(kind, body["kind"]?.asString(), response.body())
        assertNotNull(body["message"]?.asString()?.takeIf { it.isNotBlank() }, response.body())
        return body
    }

    private fun signedInSession(): Session {
        val session = Session()
        val login =
            session.send(
                session
                    .withCsrf(
                        post(
                            "/api/auth/login",
                            BodyPublishers.ofString("""{"username":"$USERNAME","password":"$PASSWORD"}"""),
                        ),
                    ).header("Content-Type", "application/json"),
            )
        assertEquals(200, login.statusCode(), login.body())
        return session
    }

    private fun get(path: String): HttpRequest.Builder = HttpRequest.newBuilder(uri(path)).GET()

    private fun post(
        path: String,
        body: HttpRequest.BodyPublisher,
    ): HttpRequest.Builder = HttpRequest.newBuilder(uri(path)).POST(body)

    private fun uri(path: String) = URI.create("http://localhost:$port$path")

    /** A browser-like client: it keeps the session and XSRF-TOKEN cookies between requests. */
    private inner class Session {
        private val cookies = CookieManager()
        private val client: HttpClient = HttpClient.newBuilder().cookieHandler(cookies).build()

        fun send(request: HttpRequest.Builder): HttpResponse<String> = client.send(request.build(), BodyHandlers.ofString())

        /** Adds the CSRF header the SPA sends, fetching the XSRF-TOKEN cookie first if this client has none. */
        fun withCsrf(request: HttpRequest.Builder): HttpRequest.Builder {
            val token = csrfCookie() ?: send(get("/api/auth/registration")).let { csrfCookie() }
            return request.header(CSRF_HEADER, checkNotNull(token) { "The Server set no XSRF-TOKEN cookie" }.value)
        }

        private fun csrfCookie(): HttpCookie? = cookies.cookieStore.cookies.lastOrNull { it.name == "XSRF-TOKEN" }
    }

    /** A controller and a servlet filter that fail with an exception nothing in the application handles. */
    @TestConfiguration(proxyBeanMethods = false)
    class FailingEndpoints {
        @Bean
        fun failingController() = FailingController()

        @Bean
        fun failingFilter(): FilterRegistrationBean<Filter> =
            FilterRegistrationBean<Filter>(
                Filter { request, response, chain ->
                    val path = (request as jakarta.servlet.http.HttpServletRequest).requestURI
                    if (path == FILTER_FAILURE_PATH) throw IllegalStateException(SECRET_DETAIL)
                    chain.doFilter(request, response)
                },
            ).apply { order = Ordered.HIGHEST_PRECEDENCE }
    }

    @RestController
    class FailingController {
        @GetMapping(CONTROLLER_FAILURE_PATH)
        fun fail(): String = throw IllegalStateException(SECRET_DETAIL)
    }

    private companion object {
        const val USERNAME = "runner"
        const val PASSWORD = "secret123"
        const val CSRF_HEADER = "X-XSRF-TOKEN"
        const val CONTROLLER_FAILURE_PATH = "/api/test-failures/controller"
        const val FILTER_FAILURE_PATH = "/api/test-failures/filter"
        const val SECRET_DETAIL = "connection string with a secret"
    }
}
