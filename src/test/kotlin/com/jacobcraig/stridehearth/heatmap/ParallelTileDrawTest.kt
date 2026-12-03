package com.jacobcraig.stridehearth.heatmap

import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.Timeout
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.random.Random
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

/**
 * A tile drawn on several threads (#122) is byte-for-byte the tile drawn on one: each Activity's coverage is counted
 * once, in whole numbers, so the order the workers add it up in cannot change a pixel.
 */
class ParallelTileDrawTest {
    private val serial = TileDrawPool(threads = 1)
    private val parallel = TileDrawPool(threads = 4)
    private val small = TileDrawPool(threads = 2)

    @AfterEach
    fun close() {
        listOf(serial, parallel, small).forEach { it.close() }
    }

    @Test
    fun `a tile drawn on several threads is byte-identical to the tile drawn on one`() {
        // Each zoom band's line width and glow, a sparse tile below the threshold and dense street tiles well above it.
        listOf(
            Case(zoom = 3, activities = 40),
            Case(zoom = 8, activities = 900),
            Case(zoom = 13, activities = 2_500),
            Case(zoom = 16, activities = 6_000),
        ).forEach { case ->
            val routes = case.routes()
            val fullHeat = case.activities / 4.0

            val one = DensityRaster.render(routes, case.zoom, fullHeat, RasterSettings.SHIPPED, serial)
            val several = DensityRaster.render(routes, case.zoom, fullHeat, RasterSettings.SHIPPED, parallel)

            assertTrue(!one.contentEquals(DensityRaster.EMPTY_PNG), "z${case.zoom} draws something")
            assertContentEquals(one, several, "z${case.zoom} with ${case.activities} Activities")
        }
    }

    @Test
    @Timeout(value = 120, unit = TimeUnit.SECONDS)
    fun `many tiles at once on a small pool are each byte-identical to the tile drawn on one thread`() {
        // More request threads than the pool has: helpers queue, are dropped or arrive late, and the callers carry on.
        val cases = (0 until 12).map { Case(zoom = listOf(10, 13, 14, 16)[it % 4], activities = 1_200 + 100 * it, seed = it) }
        val expected = cases.map { DensityRaster.render(it.routes(), it.zoom, 50.0, RasterSettings.SHIPPED, serial) }

        val requests = Executors.newFixedThreadPool(8)
        try {
            val drawn =
                requests
                    .invokeAll(cases.map { Callable { DensityRaster.render(it.routes(), it.zoom, 50.0, RasterSettings.SHIPPED, small) } })
                    .map { it.get() }
            expected.zip(drawn).forEachIndexed { i, (one, several) -> assertContentEquals(one, several, "tile $i") }
        } finally {
            requests.shutdownNow()
        }
    }

    @Test
    fun `by default a tile may use half the processors, so one busy tile leaves the rest for other work`() {
        val processors = Runtime.getRuntime().availableProcessors()
        TileDrawPool(threads = 0).use { pool ->
            assertEquals(if (processors >= 2) processors / 2 else 1, pool.threads)
        }
        TileDrawPool(threads = 3).use { pool -> assertEquals(3, pool.threads) }
        assertFailsWith<IllegalArgumentException> { TileDrawPool(threads = -1) }
    }

    /**
     * [activities] synthetic Activities in one tile, most of them along the same few streets with a little GPS drift,
     * as around an athlete's home, and the rest wandering across it.
     */
    private data class Case(
        val zoom: Int,
        val activities: Int,
        val seed: Int = 122,
    ) {
        fun routes(): List<TileRoute> {
            val random = Random(seed * 31 + zoom)
            val streets =
                List(4) {
                    FloatArray(12) { i -> if (i % 2 == 0) i * 50f + random.nextFloat() * 40 else 100f + random.nextFloat() * 340 }
                }
            return List(activities) { a ->
                val lines =
                    if (a % 5 == 4) {
                        listOf(FloatArray(2 * (3 + random.nextInt(20))) { random.nextFloat() * DensityRaster.CANVAS })
                    } else {
                        // A run along one or two streets, each point drifting by up to a few pixels.
                        streets.shuffled(random).take(1 + random.nextInt(2)).map { street ->
                            FloatArray(street.size) { i -> street[i] + (random.nextFloat() - 0.5f) * 6 }
                        }
                    }
                TileRoute(lines)
            }
        }
    }
}
