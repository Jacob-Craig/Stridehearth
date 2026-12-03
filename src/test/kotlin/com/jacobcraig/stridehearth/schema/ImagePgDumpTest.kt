package com.jacobcraig.stridehearth.schema

import org.junit.jupiter.api.Tag
import org.junit.jupiter.api.Test
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.jdbc.datasource.DriverManagerDataSource
import org.testcontainers.containers.GenericContainer
import org.testcontainers.containers.Network
import org.testcontainers.postgresql.PostgreSQLContainer
import org.testcontainers.utility.DockerImageName
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * The release image's own `pg_dump` (the PostgreSQL client the Dockerfile installs from PGDG) dumps the PostgreSQL the
 * sample compose file runs, reached the way the Server reaches it: through the `PG*` variables
 * [PgDumpDumper.libpqEnvironment] makes from a JDBC URL, writing with `--file=` into `/app/backups` as the image's user.
 *
 * Tagged `image`, so `check` leaves it out: build the image first, then run
 * `./gradlew imageTest -Pimage=<tag>` (for example `docker build -t stridehearth:local .` and `-Pimage=stridehearth:local`).
 */
@Tag("image")
class ImagePgDumpTest {
    private val image =
        checkNotNull(System.getProperty("stridehearth.image")) { "Run with ./gradlew imageTest -Pimage=<built image tag>" }

    @Test
    fun `the image's pg_dump dumps a PostGIS 18 database it reaches through the PG variables`() {
        Network.newNetwork().use { network ->
            PostgreSQLContainer(COMPOSE_POSTGIS_IMAGE).withNetwork(network).withNetworkAliases("db").use { postgres ->
                postgres.start()
                JdbcTemplate(DriverManagerDataSource(postgres.jdbcUrl, postgres.username, postgres.password)).execute(
                    "create extension if not exists postgis; create table probe (id int primary key, at geometry(Point, 4326)); " +
                        "insert into probe values (1, st_setsrid(st_makepoint(1, 2), 4326))",
                )
                // As the Server would see it inside the compose network: JDBC-only parameters, an sslmode, and a port.
                val url = "jdbc:postgresql://db:5432/${postgres.databaseName}?sslmode=prefer&ApplicationName=stridehearth"
                val env = PgDumpDumper.libpqEnvironment(DatabaseConnection(url, postgres.username, postgres.password))
                assertEquals(setOf("PGHOST", "PGPORT", "PGDATABASE", "PGUSER", "PGPASSWORD", "PGSSLMODE"), env.keys)

                GenericContainer(DockerImageName.parse(image))
                    .withNetwork(network)
                    .withEnv(env)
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

                        val dump = server.execInContainer("pg_dump", "--format=custom", "--file=/app/backups/probe.dump")
                        assertEquals(0, dump.exitCode, dump.stderr)

                        val listing = server.execInContainer("pg_restore", "--list", "/app/backups/probe.dump")
                        assertEquals(0, listing.exitCode, listing.stderr)
                        assertTrue("TABLE public probe" in listing.stdout, listing.stdout)
                        assertTrue("EXTENSION - postgis" in listing.stdout, listing.stdout)
                    }
            }
        }
    }

    private companion object {
        /** The PostgreSQL in deploy/compose.yaml, as in [PreMigrationBackupIntegrationTest]. */
        val COMPOSE_POSTGIS_IMAGE: DockerImageName = DockerImageName.parse("imresamu/postgis:18-3.6").asCompatibleSubstituteFor("postgres")
    }
}
