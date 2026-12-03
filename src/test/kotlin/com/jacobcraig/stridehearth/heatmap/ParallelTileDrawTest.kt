package com.jacobcraig.stridehearth.heatmap

import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.Timeout
import java.awt.Rectangle
import java.util.concurrent.Callable
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.random.Random
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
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
    @Timeout(value = 60, unit = TimeUnit.SECONDS)
    fun `while the draw threads are all busy, a tile is drawn on its own request thread without waiting for them`() {
        // Two threads may draw: tile A's request thread and its one helper. Both stall until A is released.
        TileDrawPool(threads = 2, activitiesPerWorker = 1).use { pool ->
            val release = CountDownLatch(1)
            val aDrawing = CountDownLatch(2)
            val aThreads = ConcurrentHashMap.newKeySet<Thread>()
            val stalled =
                object : RasterSettings() {
                    override fun sweeps(
                        route: TileRoute,
                        drawn: Rectangle,
                        reach: Int,
                    ): List<Rectangle> {
                        if (aThreads.add(Thread.currentThread())) {
                            aDrawing.countDown()
                            release.await()
                        }
                        return super.sweeps(route, drawn, reach)
                    }
                }
            val bThreads = ConcurrentHashMap.newKeySet<String>()
            val recorded =
                object : RasterSettings() {
                    override fun sweeps(
                        route: TileRoute,
                        drawn: Rectangle,
                        reach: Int,
                    ): List<Rectangle> {
                        bThreads.add(Thread.currentThread().name)
                        return super.sweeps(route, drawn, reach)
                    }
                }
            val routes = Case(zoom = 13, activities = 200).routes()
            val requests = Executors.newFixedThreadPool(2)
            try {
                val a = requests.submit<ByteArray> { DensityRaster.render(routes, 13, 50.0, stalled, pool) }
                assertTrue(aDrawing.await(30, TimeUnit.SECONDS), "tile A's request thread and helper are both drawing")

                // Tile B wants helpers too, but no thread is free: it neither queues behind A nor waits for A.
                val b =
                    requests.submit<ByteArray> {
                        Thread.currentThread().name = "tile-b-request"
                        DensityRaster.render(routes, 13, 50.0, recorded, pool)
                    }
                val bBytes = b.get(30, TimeUnit.SECONDS)
                assertEquals(setOf("tile-b-request"), bThreads, "tile B is drawn on its request thread alone")
                assertEquals(0, pool.queuedHelpers(), "no helper is left queued behind tile A")
                assertFalse(a.isDone, "tile A is still stalled while B finished")

                release.countDown()
                val serialBytes = DensityRaster.render(routes, 13, 50.0, RasterSettings.SHIPPED, serial)
                assertContentEquals(serialBytes, bBytes)
                assertContentEquals(serialBytes, a.get(30, TimeUnit.SECONDS))
            } finally {
                release.countDown()
                requests.shutdownNow()
            }
        }
    }

    @Test
    @Timeout(value = 60, unit = TimeUnit.SECONDS)
    fun `tiles already drawing on their request threads use up the draw threads, so an idle helper is not added`() {
        // Two threads may draw. Tiles A and B, one Activity each, need no helper and stall on their request threads.
        TileDrawPool(threads = 2, activitiesPerWorker = 1).use { pool ->
            val release = CountDownLatch(1)
            val drawing = CountDownLatch(2)
            val stalled =
                object : RasterSettings() {
                    override fun sweeps(
                        route: TileRoute,
                        drawn: Rectangle,
                        reach: Int,
                    ): List<Rectangle> {
                        drawing.countDown()
                        release.await()
                        return super.sweeps(route, drawn, reach)
                    }
                }
            val cThreads = ConcurrentHashMap.newKeySet<String>()
            val recorded =
                object : RasterSettings() {
                    override fun sweeps(
                        route: TileRoute,
                        drawn: Rectangle,
                        reach: Int,
                    ): List<Rectangle> {
                        cThreads.add(Thread.currentThread().name)
                        return super.sweeps(route, drawn, reach)
                    }
                }
            val one = listOf(TileRoute(listOf(floatArrayOf(100f, 100f, 400f, 300f))))
            val many = Case(zoom = 13, activities = 200).routes()
            val requests = Executors.newFixedThreadPool(3)
            try {
                val stalledTiles = List(2) { requests.submit<ByteArray> { DensityRaster.render(one, 13, 50.0, stalled, pool) } }
                assertTrue(drawing.await(30, TimeUnit.SECONDS), "tiles A and B are drawing")

                // The pool's thread is idle, but two threads are drawing already: C gets no helper.
                val c =
                    requests.submit<ByteArray> {
                        Thread.currentThread().name = "tile-c-request"
                        DensityRaster.render(many, 13, 50.0, recorded, pool)
                    }
                val cBytes = c.get(30, TimeUnit.SECONDS)
                assertEquals(setOf("tile-c-request"), cThreads, "tile C is drawn on its request thread alone")
                assertContentEquals(DensityRaster.render(many, 13, 50.0, RasterSettings.SHIPPED, serial), cBytes)

                release.countDown()
                stalledTiles.forEach { it.get(30, TimeUnit.SECONDS) }
            } finally {
                release.countDown()
                requests.shutdownNow()
            }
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
