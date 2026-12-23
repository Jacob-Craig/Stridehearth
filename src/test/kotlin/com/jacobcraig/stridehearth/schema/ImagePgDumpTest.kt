package com.jacobcraig.stridehearth.schema

import org.junit.jupiter.api.Tag
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.jdbc.datasource.DriverManagerDataSource
import org.testcontainers.containers.GenericContainer
import org.testcontainers.containers.Network
import org.testcontainers.postgresql.PostgreSQLContainer
import org.testcontainers.utility.DockerImageName
import java.nio.file.Path
import kotlin.io.path.writeText
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * The release image's own `pg_dump` (the PostgreSQL client the Dockerfile installs from PGDG) dumps the PostgreSQL the
 * sample compose file runs, through the Server's own [PgDumpDumper]: its arguments, its `PG*` environment and its exit
 * status check. The test's host has no PostgreSQL client, so the dumper's command is a stand-in that passes the
 * arguments and the `PG*` variables it was given on to the image's `pg_dump`, which writes into `/app/backups` as the
 * image's user.
 *
 * Tagged `image`, so `check` leaves it out, and CI's `image` job runs it on each image it builds. By hand, build the image first, then run
 * `./gradlew imageTest -Pimage=<tag>` (for example `docker build -t stridehearth:local .` and `-Pimage=stridehearth:local`).
 */
@Tag("image")
class ImagePgDumpTest {
    @TempDir
    lateinit var tools: Path

    private val image =
        checkNotNull(System.getProperty("stridehearth.image")) { "Run with ./gradlew imageTest -Pimage=<built image tag>" }

    @Test
    fun `the image's pg_dump dumps a PostGIS 18 database through PgDumpDumper`() {
        Network.newNetwork().use { network ->
            PostgreSQLContainer(COMPOSE_POSTGIS_IMAGE).withNetwork(network).withNetworkAliases("db").use { postgres ->
                postgres.start()
                JdbcTemplate(DriverManagerDataSource(postgres.jdbcUrl, postgres.username, postgres.password)).execute(
                    "create extension if not exists postgis; create table probe (id int primary key, at geometry(Point, 4326)); " +
                        "insert into probe values (1, st_setsrid(st_makepoint(1, 2), 4326))",
                )
                // As the Server would see it inside the compose network: JDBC-only parameters, an sslmode, and a port.
                val url = "jdbc:postgresql://db:5432/${postgres.databaseName}?sslmode=prefer&ApplicationName=stridehearth"
                val connection = DatabaseConnection(url, postgres.username, postgres.password)

                GenericContainer(DockerImageName.parse(image))
                    .withNetwork(network)
                    .withCreateContainerCmdModifier { it.withEntrypoint("sleep", "600") }
                    .use { server ->
                        server.start()

                        val version = server.execInContainer("pg_dump", "--version")
                        val clientMajor =
                            Regex("""\(PostgreSQL\) (\d+)""")
                                .find(version.stdout)
                                ?.groupValues
                                ?.get(1)
                                ?.toInt()
                        val serverMajor = postgres.createConnection("").use { it.metaData.databaseMajorVersion }
                        assertTrue(clientMajor != null && clientMajor >= serverMajor, "client: ${version.stdout}, server: $serverMajor")

                        PgDumpDumper(pgDumpIn(server)).dump(connection, Path.of("/app/backups/probe.dump"))

                        val listing = server.execInContainer("pg_restore", "--list", "/app/backups/probe.dump")
                        assertEquals(0, listing.exitCode, listing.stderr)
                        assertTrue("TABLE public probe" in listing.stdout, listing.stdout)
                        assertTrue("EXTENSION - postgis" in listing.stdout, listing.stdout)
                    }
            }
        }
    }

    /** A `pg_dump` command that runs the one in [server], handing over its arguments and every `PG*` variable it has. */
    private fun pgDumpIn(server: GenericContainer<*>): String {
        val script = tools.resolve("pg_dump")
        script.writeText(
            """
            #!/bin/sh
            exec docker exec ${'$'}(env | sed -n 's/^\(PG[A-Z]*\)=.*/-e \1/p') ${server.containerId} pg_dump "${'$'}@"
            """.trimIndent() + "\n",
        )
        script.toFile().setExecutable(true)
        return script.toString()
    }

    private companion object {
        /** The PostgreSQL in deploy/compose.yaml, as in [PreMigrationBackupIntegrationTest]. */
        val COMPOSE_POSTGIS_IMAGE: DockerImageName = DockerImageName.parse("imresamu/postgis:18-3.6").asCompatibleSubstituteFor("postgres")
    }
}
