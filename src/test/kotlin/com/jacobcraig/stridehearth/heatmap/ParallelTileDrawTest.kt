package com.jacobcraig.stridehearth.heatmap

import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.Timeout
import java.awt.Rectangle
import java.util.concurrent.Callable
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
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
        // Equal bytes prove nothing if the helpers always lost the race and the request's thread drew everything.
        assertTrue(parallel.helperJoins() > 0, "helpers drew part of a tile")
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
            assertTrue(small.helperJoins() > 0, "helpers drew part of a tile")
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
        TileDrawPool(threads = 1).use { pool -> assertEquals(1, pool.threads) }
        assertFailsWith<IllegalArgumentException> { TileDrawPool(threads = -1) }
    }

    @Test
    fun `a configured thread count is capped at the available processors, so a typo cannot make hundreds of threads`() {
        assertEquals(5, TileDrawPool.configuredThreads(0, processors = 10))
        assertEquals(1, TileDrawPool.configuredThreads(0, processors = 1))
        assertEquals(3, TileDrawPool.configuredThreads(3, processors = 10))
        assertEquals(10, TileDrawPool.configuredThreads(10, processors = 10))
        assertEquals(10, TileDrawPool.configuredThreads(1000, processors = 10))
        assertEquals(-1, TileDrawPool.configuredThreads(-1, processors = 10), "left for the pool to reject")
        val processors = Runtime.getRuntime().availableProcessors()
        TileDrawPool(threads = 1000).use { pool -> assertEquals(processors, pool.threads) }
    }

    @Test
    @Timeout(value = 60, unit = TimeUnit.SECONDS)
    fun `a helper that fails fails its tile, and the next tile on the pool is still byte-identical`() {
        val case = Case(zoom = 13, activities = 200)
        val routes = case.routes()
        val expected = DensityRaster.render(routes, case.zoom, 50.0, RasterSettings.SHIPPED, serial)

        // One helper thread and one buffer, so the next tile's helper reuses the buffer the failed one left.
        TileDrawPool(threads = 2, activitiesPerWorker = 1).use { pool ->
            val failure =
                assertFailsWith<IllegalStateException> {
                    DensityRaster.render(routes, case.zoom, 50.0, AwaitHelper(helperThrows = true), pool)
                }
            assertEquals(HELPER_FAILED, failure.message)

            // The failed helper stopped part-way through an Activity: drawn into its mask but not added up or cleared.
            val next = DensityRaster.render(routes, case.zoom, 50.0, AwaitHelper(), pool)
            assertContentEquals(expected, next, "the tile after a helper failed")
            assertEquals(2, pool.helperJoins())
        }
    }

    @Test
    @Timeout(value = 60, unit = TimeUnit.SECONDS)
    fun `a helper with no memory for a buffer leaves the tile to the request's thread and keeps the pool whole`() {
        val case = Case(zoom = 13, activities = 200)
        val routes = case.routes()
        val expected = DensityRaster.render(routes, case.zoom, 50.0, RasterSettings.SHIPPED, serial)

        // Fail as many times as the pool may make buffers (two per helper thread): a slot not given back is lost for good.
        val attempts = AtomicInteger()
        var attempted = CountDownLatch(1)
        val pool =
            TileDrawPool(threads = 2, activitiesPerWorker = 1) {
                val attempt = attempts.incrementAndGet()
                attempted.countDown()
                if (attempt <= 2) throw OutOfMemoryError("test: no memory for a buffer")
                TileDrawPool.WorkerBuffer()
            }
        pool.use {
            repeat(2) { i ->
                attempted = CountDownLatch(1)
                val tile = DensityRaster.render(routes, case.zoom, 50.0, AwaitSignal(attempted), pool)
                assertContentEquals(expected, tile, "tile $i, drawn while a helper ran out of memory")
            }
            assertEquals(0, pool.helperJoins())

            val after = DensityRaster.render(routes, case.zoom, 50.0, AwaitHelper(), pool)
            assertContentEquals(expected, after, "the tile after")
            assertEquals(1, pool.helperJoins(), "a helper still draws once memory is back")
            assertEquals(1, pool.trackedPoolThreads(), "no pool thread died, or none is still tracked")
        }
    }

    @Test
    @Timeout(value = 60, unit = TimeUnit.SECONDS)
    fun `a pool thread that dies is replaced and forgotten`() {
        val case = Case(zoom = 13, activities = 200)
        val routes = case.routes()
        val expected = DensityRaster.render(routes, case.zoom, 50.0, RasterSettings.SHIPPED, serial)
        var attempted = CountDownLatch(1)
        val died = LinkedBlockingQueue<Thread>()

        // Only running out of memory is caught when a buffer is made; anything else kills the pool thread.
        val pool =
            TileDrawPool(threads = 2, activitiesPerWorker = 1) {
                Thread.currentThread().setUncaughtExceptionHandler { _, _ -> }
                died += Thread.currentThread()
                attempted.countDown()
                error("test: this pool thread dies")
            }
        pool.use {
            val dead =
                List(2) { i ->
                    attempted = CountDownLatch(1)
                    val tile = DensityRaster.render(routes, case.zoom, 50.0, AwaitSignal(attempted), pool)
                    assertContentEquals(expected, tile, "tile $i, drawn while its helper's thread died")
                    // Dead before the next one dies, so making the next one's replacement can forget it.
                    died.take().also { it.join() }
                }

            assertEquals(2, dead.toSet().size, "each tile killed a thread of its own")
            // The second to die, still alive while it made its own replacement, and that replacement; not the first.
            assertEquals(2, pool.trackedPoolThreads())
        }
    }

    /**
     * The shipped settings, except that the request's thread waits, before adding up its first Activity, until a
     * helper has drawn one, so a helper always draws part of the tile. With [helperThrows], each helper fails there.
     */
    private class AwaitHelper(
        private val helperThrows: Boolean = false,
    ) : RasterSettings() {
        private val helperDrew = CountDownLatch(1)

        override fun sweeps(
            route: TileRoute,
            drawn: Rectangle,
            reach: Int,
        ): List<Rectangle> {
            if (Thread.currentThread().name.startsWith(TileDrawPool.THREAD_PREFIX)) {
                helperDrew.countDown()
                check(!helperThrows) { HELPER_FAILED }
            } else {
                check(helperDrew.await(30, TimeUnit.SECONDS)) { "No helper drew within 30 s" }
            }
            return super.sweeps(route, drawn, reach)
        }
    }

    /** The shipped settings, except that the request's thread waits for [signal] before adding up its first Activity. */
    private class AwaitSignal(
        private val signal: CountDownLatch,
    ) : RasterSettings() {
        override fun sweeps(
            route: TileRoute,
            drawn: Rectangle,
            reach: Int,
        ): List<Rectangle> {
            if (!Thread.currentThread().name.startsWith(TileDrawPool.THREAD_PREFIX)) {
                check(signal.await(30, TimeUnit.SECONDS)) { "No helper tried to make a buffer within 30 s" }
            }
            return super.sweeps(route, drawn, reach)
        }
    }

    private companion object {
        const val HELPER_FAILED = "test: a helper failed"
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
