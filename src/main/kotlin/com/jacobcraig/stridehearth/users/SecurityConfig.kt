package com.jacobcraig.stridehearth.users

import com.jacobcraig.stridehearth.api.AUTHENTICATION_REQUIRED_MESSAGE
import com.jacobcraig.stridehearth.api.ApiErrorKind
import com.jacobcraig.stridehearth.api.ApiErrorResponse
import com.jacobcraig.stridehearth.api.CSRF_REJECTED_MESSAGE
import com.jacobcraig.stridehearth.api.FORBIDDEN_MESSAGE
import jakarta.servlet.FilterChain
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.http.HttpMethod
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.security.authentication.AuthenticationManager
import org.springframework.security.config.annotation.authentication.configuration.AuthenticationConfiguration
import org.springframework.security.config.annotation.web.builders.HttpSecurity
import org.springframework.security.web.SecurityFilterChain
import org.springframework.security.web.authentication.www.BasicAuthenticationFilter
import org.springframework.security.web.context.HttpSessionSecurityContextRepository
import org.springframework.security.web.context.SecurityContextRepository
import org.springframework.security.web.csrf.CookieCsrfTokenRepository
import org.springframework.security.web.csrf.CsrfException
import org.springframework.security.web.csrf.CsrfToken
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler
import org.springframework.security.web.csrf.CsrfTokenRequestHandler
import org.springframework.web.filter.OncePerRequestFilter
import tools.jackson.databind.ObjectMapper
import java.util.function.Supplier

class SpaCsrfTokenRequestHandler : CsrfTokenRequestHandler {
    private val delegate: CsrfTokenRequestHandler = CsrfTokenRequestAttributeHandler()

    override fun handle(
        request: HttpServletRequest,
        response: HttpServletResponse,
        csrfToken: Supplier<CsrfToken>,
    ) {
        delegate.handle(request, response, csrfToken)
    }

    override fun resolveCsrfTokenValue(
        request: HttpServletRequest,
        csrfToken: CsrfToken,
    ): String? {
        val hasHeader = !request.getHeader(csrfToken.headerName).isNullOrBlank()
        return if (hasHeader) {
            super.resolveCsrfTokenValue(request, csrfToken)
        } else {
            delegate.resolveCsrfTokenValue(request, csrfToken)
        }
    }
}

class CsrfCookieFilter : OncePerRequestFilter() {
    override fun doFilterInternal(
        request: HttpServletRequest,
        response: HttpServletResponse,
        filterChain: FilterChain,
    ) {
        val csrfToken = request.getAttribute(CsrfToken::class.java.name) as? CsrfToken
        csrfToken?.token
        filterChain.doFilter(request, response)
    }
}

@Configuration
class SecurityConfig(
    private val objectMapper: ObjectMapper,
) {
    @Bean
    fun authenticationManager(configuration: AuthenticationConfiguration): AuthenticationManager = configuration.authenticationManager

    @Bean
    fun securityContextRepository(): SecurityContextRepository = HttpSessionSecurityContextRepository()

    @Bean
    fun securityFilterChain(http: HttpSecurity): SecurityFilterChain {
        http
            .authorizeHttpRequests { auth ->
                auth
                    .requestMatchers(
                        "/error",
                        "/api/auth/login",
                        "/api/auth/register",
                        "/api/auth/registration",
                        "/api/auth/invites/**",
                        "/v3/api-docs/**",
                        "/swagger-ui/**",
                        "/swagger-ui.html",
                    ).permitAll()
                    .requestMatchers("/api/**")
                    .authenticated()
                    // The SPA shell, its static assets and client-side deep links; the React router guards
                    // protected screens itself by calling GET /api/auth/me.
                    .requestMatchers(HttpMethod.GET, "/**")
                    .permitAll()
                    .anyRequest()
                    .authenticated()
            }.exceptionHandling { ex ->
                ex
                    .authenticationEntryPoint { _, response, _ ->
                        writeError(response, HttpStatus.UNAUTHORIZED, ApiErrorKind.UNAUTHORIZED, AUTHENTICATION_REQUIRED_MESSAGE)
                    }.accessDeniedHandler { _, response, denied ->
                        // CsrfFilter reports a missing or stale token here too, and that is the usual cause.
                        val message = if (denied is CsrfException) CSRF_REJECTED_MESSAGE else FORBIDDEN_MESSAGE
                        writeError(response, HttpStatus.FORBIDDEN, ApiErrorKind.FORBIDDEN, message)
                    }
            }.csrf { csrf ->
                csrf
                    .csrfTokenRepository(CookieCsrfTokenRepository.withHttpOnlyFalse())
                    .csrfTokenRequestHandler(SpaCsrfTokenRequestHandler())
            }.addFilterAfter(CsrfCookieFilter(), BasicAuthenticationFilter::class.java)
        return http.build()
    }

    /** Writes the [ApiErrorResponse] envelope for a refusal Spring Security sends before any controller runs. */
    private fun writeError(
        response: HttpServletResponse,
        status: HttpStatus,
        kind: ApiErrorKind,
        message: String,
    ) {
        response.status = status.value()
        response.contentType = MediaType.APPLICATION_JSON_VALUE
        objectMapper.writeValue(response.outputStream, ApiErrorResponse(kind = kind, message = message))
    }
}
