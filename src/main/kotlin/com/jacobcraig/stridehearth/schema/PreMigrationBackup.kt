package com.jacobcraig.stridehearth.schema

import org.slf4j.LoggerFactory
import java.io.IOException
import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.attribute.PosixFilePermissions
import java.security.KeyFactory
import java.security.spec.PKCS8EncodedKeySpec
import java.time.Clock
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.util.Base64
import java.util.concurrent.TimeUnit
import javax.crypto.EncryptedPrivateKeyInfo

/** How to reach the database being dumped. */
data class DatabaseConnection(
    val jdbcUrl: String,
    val username: String?,
    val password: String?,
)

/** Writes a restorable dump of a database to a file; throws [BackupFailedException] if it cannot. */
fun interface DatabaseDumper {
    fun dump(
        connection: DatabaseConnection,
        target: Path,
    )
}

/**
 * The backup the Server takes just before applying pending migrations, so a One-way Release can be undone by
 * restoring it (ADR-0010). Each dump is a `pg_dump` custom-format archive in [directory], named with the schema
 * versions it was taken between and a UTC timestamp. Only the latest [keep] are kept, newest by that timestamp.
 */
class PreMigrationBackup(
    private val directory: Path,
    private val dumper: DatabaseDumper,
    private val keep: Int = 3,
    private val clock: Clock = Clock.systemUTC(),
) {
    init {
        require(keep >= 1) { "stridehearth.backup.keep must be at least 1, was $keep" }
    }

    private val log = LoggerFactory.getLogger(javaClass)

    /** Dumps the database as it stands at schema version [from], about to move to [to]. Returns the dump's path. */
    fun take(
        connection: DatabaseConnection,
        from: String,
        to: String,
    ): Path {
        val stamp = TIMESTAMP.format(clock.instant().atOffset(ZoneOffset.UTC))
        val target = directory.resolve("$PREFIX-v$from-to-v$to-$stamp$SUFFIX")
        val partial = target.resolveSibling("${target.fileName}$PARTIAL")
        try {
            Files.createDirectories(directory)
            removeStalePartials()
            dumper.dump(connection, partial)
            Files.move(partial, target)
        } catch (e: IOException) {
            throw BackupFailedException("cannot write to the backups directory $directory (${e.message}).", e)
        } finally {
            runCatching { Files.deleteIfExists(partial) }
        }
        prune()
        return target
    }

    private fun names(): List<Path> = Files.list(directory).use { it.toList() }

    /** Half-written dumps left by a Server killed mid-backup. */
    private fun removeStalePartials() {
        names()
            .filter { it.fileName.toString().let { n -> n.startsWith("$PREFIX-") && n.endsWith("$SUFFIX$PARTIAL") } }
            .forEach { runCatching { Files.deleteIfExists(it) } }
    }

    /** Keeps the [keep] newest dumps by the timestamp in their names (not mtime, and not the name: v9 sorts after v10). */
    private fun prune() {
        try {
            names()
                .mapNotNull { path -> NAME.matchEntire(path.fileName.toString())?.let { path to it.groupValues[1] } }
                .sortedWith(compareByDescending<Pair<Path, String>> { it.second }.thenByDescending { it.first.fileName.toString() })
                .drop(keep)
                .forEach { (path, _) -> Files.deleteIfExists(path) }
        } catch (e: IOException) {
            log.warn("Could not prune old backups in {}: {}", directory, e.message)
        }
    }

    private companion object {
        const val PREFIX = "stridehearth"
        const val SUFFIX = ".dump"
        const val PARTIAL = ".partial"
        val TIMESTAMP: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss'Z'")
        val NAME = Regex("$PREFIX-v.+-to-v.+-(\\d{8}T\\d{6}Z)\\.dump")
    }
}

/**
 * Dumps with a `pg_dump` executable, in custom format so `pg_restore` can restore it. The JDBC URL is parsed here and
 * handed over as `PG*` environment variables: libpq rejects JDBC-only URL parameters, and nothing secret goes in the
 * process arguments.
 */
class PgDumpDumper(
    private val command: String,
    private val timeout: java.time.Duration = java.time.Duration.ofMinutes(60),
    /** Writes the PEM copy of a DER key; tests replace it to fail part-way, as a full disk can. */
    private val writePem: (Path, String) -> Unit = { file, pem -> Files.writeString(file, pem) },
) : DatabaseDumper {
    override fun dump(
        connection: DatabaseConnection,
        target: Path,
    ) {
        val env = libpqEnvironment(connection).toMutableMap()
        val log = Files.createTempFile("pg_dump-", ".log")
        var pemKey: Path? = null
        try {
            env["PGSSLKEY"]?.let { sslKey ->
                val pem = pemOfDerKey(Path.of(sslKey)) ?: return@let
                try {
                    // Recorded before it is written, so a copy that fails part-way is deleted too.
                    val copy = Files.createTempFile("pg_dump-key-", ".pem", OWNER_ONLY).also { pemKey = it }
                    writePem(copy, pem)
                    env["PGSSLKEY"] = copy.toString()
                } catch (e: IOException) {
                    throw BackupFailedException("could not write a PEM copy of the sslkey $sslKey (${e.message}).", e)
                }
            }
            val process =
                try {
                    ProcessBuilder(command, "--format=custom", "--file=$target")
                        .redirectErrorStream(true)
                        .redirectOutput(log.toFile())
                        .apply { replacePgVariables(environment(), env) }
                        .start()
                } catch (e: IOException) {
                    throw BackupFailedException("could not run $command (${e.message}).", e)
                }
            if (!process.waitFor(timeout.toMillis(), TimeUnit.MILLISECONDS)) {
                process.destroyForcibly()
                throw BackupFailedException("pg_dump did not finish within $timeout.")
            }
            if (process.exitValue() != 0) {
                val output = runCatching { Files.readString(log) }.getOrDefault("").trim()
                throw BackupFailedException("pg_dump exited with status ${process.exitValue()}. ${output.takeLast(2000)}".trim())
            }
        } finally {
            runCatching { Files.deleteIfExists(log) }
            pemKey?.let { runCatching { Files.deleteIfExists(it) } }
        }
    }

    internal companion object {
        private val KEY_ALGORITHMS = listOf("RSA", "EC", "Ed25519", "Ed448", "DSA", "X25519", "X448", "RSASSA-PSS")

        private val OWNER_ONLY = PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------"))

        /**
         * pgjdbc's `sslkey` is a PKCS#8 DER file, while libpq reads only PEM. Returns a DER key's PEM form, which [dump]
         * writes to a temp file only its owner can read (libpq refuses a key others can read) and deletes afterwards.
         * Null when the key is already PEM, or unreadable (pg_dump then reports it). An encrypted DER key is refused:
         * pg_dump has no way to be given its password.
         */
        private fun pemOfDerKey(key: Path): String? {
            val bytes =
                try {
                    Files.readAllBytes(key)
                } catch (e: IOException) {
                    return null
                }
            val head = String(bytes, 0, minOf(bytes.size, 64), StandardCharsets.US_ASCII)
            if (head.trimStart().startsWith("-----BEGIN")) return null
            if (runCatching { EncryptedPrivateKeyInfo(bytes) }.isSuccess) {
                throw BackupFailedException(
                    "the sslkey $key is an encrypted PKCS#8 DER key, and pg_dump cannot be given its password. " +
                        "Give the Server an unencrypted key.",
                )
            }
            val isKey =
                KEY_ALGORITHMS.any { algorithm ->
                    runCatching { KeyFactory.getInstance(algorithm).generatePrivate(PKCS8EncodedKeySpec(bytes)) }.isSuccess
                }
            if (!isKey) throw BackupFailedException("the sslkey $key is not a PEM or PKCS#8 DER private key.")
            return "-----BEGIN PRIVATE KEY-----\n" + Base64.getMimeEncoder(64, "\n".toByteArray()).encodeToString(bytes) +
                "\n-----END PRIVATE KEY-----\n"
        }

        /** Drops every ambient `PG*` variable from [environment] (a service file, options, a password file...) and sets [env]. */
        fun replacePgVariables(
            environment: MutableMap<String, String>,
            env: Map<String, String>,
        ) {
            environment.keys.removeIf { it.startsWith("PG") }
            environment.putAll(env)
        }

        private fun decode(raw: String): String =
            try {
                URLDecoder.decode(raw, StandardCharsets.UTF_8)
            } catch (e: IllegalArgumentException) {
                throw BackupFailedException("cannot understand the JDBC URL (${e.message}).", e)
            }

        /**
         * `ssl=true` verifies the server's certificate and host name in pgjdbc by default, so it is `verify-full`; with
         * pgjdbc's `NonValidatingFactory` it verifies nothing, which is libpq's `require`.
         */
        private fun sslModeFromSslParameter(params: Map<String, String>): String? {
            val ssl = params["ssl"]
            if (ssl == null || ssl.equals("false", true)) return null
            return if (params["sslfactory"].orEmpty().endsWith("NonValidatingFactory")) "require" else "verify-full"
        }

        /**
         * A URL listing several hosts that prefers a standby would have pgjdbc (and Flyway) connect to one, and a dump of
         * a standby can lag the primary. Rather than guess, the backup refuses it.
         */
        private fun refuseReplicaFirst(targetServerType: String?) {
            if (targetServerType == null) return
            if (REPLICA_FIRST.any { it.equals(targetServerType, ignoreCase = true) }) {
                throw BackupFailedException(
                    "the JDBC URL lists several hosts with targetServerType=$targetServerType, but the backup must come " +
                        "from the primary the migrations run on. Use targetServerType=primary, or list only the primary.",
                )
            }
        }

        private val REPLICA_FIRST = listOf("secondary", "preferSecondary", "slave", "preferSlave")

        /**
         * The `PG*` variables for [connection]. Understood from the JDBC URL: hosts and ports, database, the `user` and
         * `password` query parameters, `ssl=true` and `sslmode` (to PGSSLMODE), and `sslrootcert`, `sslcert` and
         * `sslkey` ([dump] turns a DER `sslkey` into PEM). Everything else (`currentSchema`, `ApplicationName`,
         * `reWriteBatchedInserts`, ...) is JDBC-only and dropped. The connection's own username and password win over
         * the query's. `user:password@` before the hosts is refused, as pgjdbc reads it as part of the host name.
         * Several hosts are all handed to libpq with PGTARGETSESSIONATTRS=primary, so the primary is dumped whichever
         * is listed first; a replica-first `targetServerType` with several hosts is refused.
         */
        fun libpqEnvironment(connection: DatabaseConnection): Map<String, String> {
            val url = connection.jdbcUrl
            val uri =
                try {
                    URI(url.removePrefix("jdbc:").replaceFirst(Regex("^postgresql://[^/?]*"), "postgresql://placeholder"))
                } catch (e: java.net.URISyntaxException) {
                    throw BackupFailedException("cannot understand the JDBC URL (${e.message}).", e)
                }
            val authority =
                Regex("^(?:jdbc:)?postgres(?:ql)?://([^/?]*)").find(url)?.groupValues?.get(1)
                    ?: throw BackupFailedException("the JDBC URL is not a jdbc:postgresql:// URL.")
            // The message must not repeat the authority: it may hold a password.
            if ('@' in authority) {
                throw BackupFailedException(
                    "the JDBC URL has credentials before the host, which the JDBC driver does not support. " +
                        "Use SPRING_DATASOURCE_USERNAME and SPRING_DATASOURCE_PASSWORD.",
                )
            }
            // Several hosts may be listed (failover). libpq takes them as comma-separated lists, an empty port being
            // the default one.
            val hostPorts =
                authority.split(',').map { entry ->
                    if (entry.startsWith("[")) {
                        entry.substringAfter('[').substringBefore(']') to entry.substringAfter(']', "").removePrefix(":")
                    } else {
                        entry.substringBefore(':') to entry.substringAfter(':', "")
                    }
                }
            val host = hostPorts.joinToString(",") { it.first }.takeIf { hostPorts.any { (h, _) -> h.isNotEmpty() } }.orEmpty()
            val port = hostPorts.joinToString(",") { it.second }.takeIf { hostPorts.any { (_, p) -> p.isNotEmpty() } }.orEmpty()
            val params =
                (uri.rawQuery ?: "")
                    .split('&')
                    .filter { it.isNotEmpty() }
                    .associate { decode(it.substringBefore('=')) to decode(it.substringAfter('=', "")) }
            val database = decode(uri.rawPath.orEmpty().removePrefix("/"))
            val sslMode = params["sslmode"] ?: sslModeFromSslParameter(params)
            val severalHosts = hostPorts.size > 1
            if (severalHosts) refuseReplicaFirst(params["targetServerType"])
            return buildMap {
                if (host.isNotEmpty()) put("PGHOST", host)
                if (port.isNotEmpty()) put("PGPORT", port)
                if (database.isNotEmpty()) put("PGDATABASE", database)
                (connection.username ?: params["user"])?.let { put("PGUSER", it) }
                (connection.password ?: params["password"])?.let { put("PGPASSWORD", it) }
                sslMode?.let { put("PGSSLMODE", it) }
                params["sslrootcert"]?.let { put("PGSSLROOTCERT", it) }
                params["sslcert"]?.let { put("PGSSLCERT", it) }
                params["sslkey"]?.let { put("PGSSLKEY", it) }
                // The dump must come from the primary the migrations are about to run on, never a lagging standby.
                if (severalHosts) put("PGTARGETSESSIONATTRS", "primary")
            }
        }
    }
}
