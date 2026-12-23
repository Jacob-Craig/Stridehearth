package com.jacobcraig.stridehearth.api

import jakarta.servlet.RequestDispatcher
import jakarta.servlet.http.HttpServletResponse
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.extension.ExtendWith
import org.springframework.boot.test.system.CapturedOutput
import org.springframework.boot.test.system.OutputCaptureExtension
import org.springframework.http.converter.HttpMessageNotWritableException
import org.springframework.mock.web.MockHttpServletRequest
import org.springframework.mock.web.MockHttpServletResponse
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get
import org.springframework.test.web.servlet.setup.MockMvcBuilders
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RestController
import java.io.IOException
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** What [GlobalApiExceptionHandler] logs and answers for a 5xx; `ApiErrorResponseIntegrationTest` covers the envelope over HTTP. */
@ExtendWith(OutputCaptureExtension::class)
class GlobalApiExceptionHandlerTest {
    private val mockMvc: MockMvc =
        MockMvcBuilders.standaloneSetup(FailingController()).setControllerAdvice(GlobalApiExceptionHandler()).build()

    private fun call(path: String): MockHttpServletResponse = mockMvc.perform(get(path)).andReturn().response

    @Test
    fun `a 5xx that Spring MVC raises is logged as an error, and its details stay out of the answer`(output: CapturedOutput) {
        val response = call("/not-writable")

        assertEquals(500, response.status)
        assertTrue("INTERNAL_ERROR" in response.contentAsString, response.contentAsString)
        assertFalse(DETAIL in response.contentAsString, response.contentAsString)
        assertTrue(Regex("ERROR .*Unhandled exception").containsMatchIn(output), "nothing was logged at ERROR")
        assertTrue(DETAIL in output, "the log should hold the exception")
    }

    @Test
    fun `a client that goes away mid-response is not an error, and gets no body`(output: CapturedOutput) {
        listOf("/broken-pipe", "/broken-pipe-while-writing").forEach { path ->
            val response = call(path)

            assertEquals(SENT, response.contentAsString, path)
        }
        assertFalse(Regex("(ERROR|WARN) ").containsMatchIn(output), output.toString())
    }

    @Test
    fun `an unhandled exception after the response has started is logged, and adds nothing to it`(output: CapturedOutput) {
        val response = call("/fails-after-start")

        assertEquals(SENT, response.contentAsString)
        assertTrue(Regex("ERROR .*Unhandled exception").containsMatchIn(output), "nothing was logged at ERROR")
    }

    @Test
    fun `an exception that only looks like a lost client before the response starts is still answered and logged`(output: CapturedOutput) {
        val response = call("/end-of-file")

        assertEquals(500, response.status)
        assertTrue("INTERNAL_ERROR" in response.contentAsString, response.contentAsString)
        assertTrue(Regex("WARN .*EOFException").containsMatchIn(output), "nothing was logged at WARN")
    }

    @Test
    fun `a 401 through the error dispatch says what the security entry point says`() {
        val request = MockHttpServletRequest().apply { setAttribute(RequestDispatcher.ERROR_STATUS_CODE, 401) }

        assertEquals(
            ApiErrorResponse(ApiErrorKind.UNAUTHORIZED, "Authentication required"),
            ApiErrorController().error(request).body,
        )
    }

    @RestController
    private class FailingController {
        @GetMapping("/not-writable")
        fun notWritable(): String = throw HttpMessageNotWritableException(DETAIL)

        @GetMapping("/broken-pipe")
        fun brokenPipe(response: HttpServletResponse) {
            response.start()
            throw IOException("Broken pipe")
        }

        @GetMapping("/broken-pipe-while-writing")
        fun brokenPipeWhileWriting(response: HttpServletResponse) {
            response.start()
            throw HttpMessageNotWritableException("Could not write JSON", IOException("Broken pipe"))
        }

        @GetMapping("/fails-after-start")
        fun failsAfterStart(response: HttpServletResponse) {
            response.start()
            throw IllegalStateException(DETAIL)
        }

        @GetMapping("/end-of-file")
        fun endOfFile(): String = throw java.io.EOFException()

        private fun HttpServletResponse.start() {
            writer.write(SENT)
            flushBuffer()
        }
    }

    private companion object {
        const val DETAIL = "a detail only the log may hold"
        const val SENT = "partly sent"
    }
}
