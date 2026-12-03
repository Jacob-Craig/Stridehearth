package com.jacobcraig.stridehearth.heatmap

import org.springframework.beans.factory.annotation.Autowired
import org.springframework.beans.factory.annotation.Value
import org.springframework.stereotype.Component
import java.awt.BasicStroke
import java.awt.Color
import java.awt.Rectangle
import java.awt.RenderingHints
import java.awt.geom.Path2D
import java.awt.image.BufferedImage
import java.awt.image.DataBufferByte
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.SynchronousQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min

/**
 * Draws a raster tile's Activities on several threads (#122, ADR-0008), shared by every tile the application renders.
 *
 * Drawing is one antialiased scan conversion per Activity, and each Activity must be counted once, so its routes cannot
 * be merged into one path. Instead a busy tile's Activities are shared out among workers: the request's own thread and
 * up to [threads] − 1 helpers from one application-wide pool. Each worker draws the Activities it claims into its own
 * mask and adds their coverage, in whole 0–255 steps, into its own counts, and the counts are added up at the end.
 * Integer addition does not care about order, so the tile is byte-for-byte the tile drawn on one thread.
 *
 * - **Bounded.** By default a tile may use half the available processors ([defaultThreads]), so one busy tile leaves
 *   CPU for imports and the recompute worker. [threads] is also the budget for every tile at once: request threads
 *   drawing tiles and helpers together. A tile gets a helper only while fewer than [threads] threads are drawing and
 *   a pool thread is idle to take it at once. Nothing queues, so under load each tile is drawn on its own request
 *   thread, as before #122, and helpers never add threads on top of the requests already drawing.
 * - **No waiting on the pool.** The request's thread draws whatever the helpers do not, and waits only for helpers
 *   already drawing; a helper that starts after its tile is done, or finds no free buffer, does nothing. No pool
 *   task ever waits on the pool.
 * - **Small tiles stay on one thread.** A tile gets one worker per [activitiesPerWorker] Activities, so it is drawn on
 *   several threads only from twice that.
 * - **Memory.** A helper's buffers (a canvas mask and its counts, about 1.5 MB) are reused across tiles, and there are
 *   at most two per pool thread, made on first use.
 */
@Component
class TileDrawPool internal constructor(
    /** How many threads may draw one tile, counting the request's own; 1 draws every tile on the request's thread. */
    val threads: Int,
    private val activitiesPerWorker: Int,
) : AutoCloseable {
    @Autowired
    constructor(
        @Value("\${stridehearth.heatmap.draw-threads:0}") threads: Int,
    ) : this(if (threads == 0) defaultThreads() else threads, ACTIVITIES_PER_WORKER)

    init {
        require(threads >= 1) { "stridehearth.heatmap.draw-threads must be at least 1, or 0 for half the processors, was $threads" }
        require(activitiesPerWorker >= 1) { "Activities per worker must be at least 1, was $activitiesPerWorker" }
    }

    private val helpers = threads - 1

    /** The pool's threads, so the performance harness can count their CPU time and allocations. */
    private val poolThreads = CopyOnWriteArrayList<Thread>()

    private val executor: ThreadPoolExecutor? =
        if (helpers == 0) {
            null
        } else {
            val count = AtomicInteger()
            ThreadPoolExecutor(
                helpers,
                helpers,
                0,
                TimeUnit.MILLISECONDS,
                // A helper is handed straight to an idle thread, or refused: it never waits behind another tile's.
                SynchronousQueue(),
                { task ->
                    Thread(task, "heatmap-draw-${count.incrementAndGet()}").apply { isDaemon = true }.also(poolThreads::add)
                },
                ThreadPoolExecutor.AbortPolicy(),
            )
        }

    /** The ids of the pool's live threads; they start on first use, so a tile may start more. */
    internal fun poolThreadIds(): LongArray = poolThreads.filter { it.isAlive }.map { it.id }.toLongArray()

    /** Threads drawing a tile now, request threads and helpers alike; helpers are added only below [threads]. */
    private val drawing = AtomicInteger()

    /** Helpers waiting for a pool thread; always 0, as a helper is handed only to an idle thread. */
    internal fun queuedHelpers(): Int = executor?.queue?.size ?: 0

    /** Helpers' buffers not in use; at most [maxBuffers] are ever made. */
    private val freeBuffers = ConcurrentLinkedQueue<WorkerBuffer>()
    private val buffersMade = AtomicInteger()
    private val maxBuffers = 2 * helpers

    /**
     * Each canvas pixel's coverage by [routes] drawn [width] pixels wide, summed over the Activities in 0–255 steps:
     * 255 per Activity that fully covers it. Each Activity is drawn once, so it adds at most 255 anywhere.
     */
    internal fun coverage(
        routes: List<TileRoute>,
        width: Float,
        settings: RasterSettings,
    ): IntArray {
        drawing.incrementAndGet()
        try {
            return drawn(routes, width, settings)
        } finally {
            drawing.decrementAndGet()
        }
    }

    private fun drawn(
        routes: List<TileRoute>,
        width: Float,
        settings: RasterSettings,
    ): IntArray {
        val draw = TileDraw(routes, width, settings)
        val workers = min(threads, routes.size / activitiesPerWorker)
        if (executor != null) {
            for (helper in 1 until workers) {
                if (!reserveThread()) break
                try {
                    executor.execute {
                        try {
                            help(draw)
                        } finally {
                            drawing.decrementAndGet()
                        }
                    }
                } catch (_: RejectedExecutionException) {
                    // No pool thread is idle: the request's thread draws this share.
                    drawing.decrementAndGet()
                    break
                }
            }
        }

        val counts = IntArray(DensityRaster.CANVAS * DensityRaster.CANVAS)
        val mask = BufferedImage(DensityRaster.CANVAS, DensityRaster.CANVAS, BufferedImage.TYPE_BYTE_GRAY)
        val drawError = runCatching { draw.drawClaimed(mask, counts, null) }.exceptionOrNull()
        // Once closed no helper can start on this tile; wait only for those already drawing.
        val finished = draw.closeAndAwait()
        try {
            for (buffer in finished) buffer.addTo(counts)
        } finally {
            finished.forEach(::release)
        }
        (drawError ?: draw.helperError)?.let { throw it }
        return counts
    }

    /** Counts one more thread drawing, if fewer than [threads] are. */
    private fun reserveThread(): Boolean {
        while (true) {
            val now = drawing.get()
            if (now >= threads) return false
            if (drawing.compareAndSet(now, now + 1)) return true
        }
    }

    private fun help(draw: TileDraw) {
        if (!draw.hasUnclaimed()) return
        val buffer = borrow() ?: return
        if (!draw.join()) {
            release(buffer)
            return
        }
        var error: Throwable? = null
        try {
            draw.drawClaimed(buffer.mask, buffer.counts, buffer)
        } catch (e: Throwable) {
            error = e
        }
        draw.leave(buffer, error)
    }

    private fun borrow(): WorkerBuffer? =
        freeBuffers.poll()
            ?: if (buffersMade.incrementAndGet() <= maxBuffers) {
                WorkerBuffer()
            } else {
                buffersMade.decrementAndGet()
                freeBuffers.poll()
            }

    private fun release(buffer: WorkerBuffer) {
        buffer.clear()
        freeBuffers.add(buffer)
    }

    override fun close() {
        executor?.shutdownNow()
    }

    /** One tile being drawn: which of its Activities are claimed, and the helpers drawing it. */
    private class TileDraw(
        val routes: List<TileRoute>,
        val width: Float,
        val settings: RasterSettings,
    ) {
        private val next = AtomicInteger()
        private val lock = ReentrantLock()
        private val helpersDone = lock.newCondition()
        private var closed = false
        private var drawing = 0
        private val finished = mutableListOf<WorkerBuffer>()
        var helperError: Throwable? = null
            private set

        fun hasUnclaimed() = next.get() < routes.size

        /** Lets a helper draw this tile, unless the request's thread has already finished it. */
        fun join(): Boolean =
            lock.withLock {
                if (closed) return false
                drawing++
                true
            }

        /** A helper is done: its [buffer] holds counts for the request's thread to add. */
        fun leave(
            buffer: WorkerBuffer,
            error: Throwable?,
        ) = lock.withLock {
            finished += buffer
            if (error != null && helperError == null) helperError = error
            if (--drawing == 0) helpersDone.signalAll()
        }

        /** Stops more helpers joining and waits for those drawing; returns their buffers. */
        fun closeAndAwait(): List<WorkerBuffer> =
            lock.withLock {
                closed = true
                while (drawing > 0) helpersDone.awaitUninterruptibly()
                finished.toList()
            }

        /**
         * Draws Activities as they are claimed, each once into [mask], adding its coverage into [counts] and clearing
         * the mask after it. [buffer], for a helper, records where it added.
         */
        fun drawClaimed(
            mask: BufferedImage,
            counts: IntArray,
            buffer: WorkerBuffer?,
        ) {
            val coverage = (mask.raster.dataBuffer as DataBufferByte).data
            val canvas = Rectangle(0, 0, DensityRaster.CANVAS, DensityRaster.CANVAS)
            val reach = ceil(width).toInt() + 2
            val graphics = mask.createGraphics()
            try {
                graphics.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON)
                graphics.setRenderingHint(RenderingHints.KEY_STROKE_CONTROL, RenderingHints.VALUE_STROKE_PURE)
                graphics.stroke = BasicStroke(width, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND)
                graphics.color = Color.WHITE
                while (true) {
                    val index = next.getAndIncrement()
                    if (index >= routes.size) break
                    val route = routes[index]
                    val path = pathOf(route) ?: continue
                    val drawn = path.bounds.apply { grow(reach, reach) }.intersection(canvas)
                    if (drawn.isEmpty) continue
                    buffer?.touched(drawn)
                    graphics.draw(path)
                    // Add this Activity's coverage, then clear the mask for the next one.
                    for (sweep in settings.sweeps(route, drawn, reach)) {
                        for (y in sweep.y until sweep.y + sweep.height) {
                            for (i in y * DensityRaster.CANVAS + sweep.x until y * DensityRaster.CANVAS + sweep.x + sweep.width) {
                                val covered = coverage[i].toInt() and 0xff
                                if (covered != 0) {
                                    counts[i] += covered
                                    coverage[i] = 0
                                }
                            }
                        }
                    }
                }
            } finally {
                graphics.dispose()
            }
        }

        private fun pathOf(route: TileRoute): Path2D.Float? {
            val path = Path2D.Float()
            for (line in route.lines) {
                if (line.size < 4) continue
                path.moveTo(line[0], line[1])
                for (i in 2 until line.size step 2) path.lineTo(line[i], line[i + 1])
            }
            return path.takeIf { it.currentPoint != null }
        }
    }

    /**
     * A helper's mask and counts, reused across tiles. Only the area it [touched] is added up and cleared, and one
     * that failed part-way is cleared in full.
     */
    private class WorkerBuffer {
        val mask = BufferedImage(DensityRaster.CANVAS, DensityRaster.CANVAS, BufferedImage.TYPE_BYTE_GRAY)
        val counts = IntArray(DensityRaster.CANVAS * DensityRaster.CANVAS)
        private var minX = Int.MAX_VALUE
        private var minY = Int.MAX_VALUE
        private var maxX = Int.MIN_VALUE
        private var maxY = Int.MIN_VALUE

        fun touched(area: Rectangle) {
            minX = min(minX, area.x)
            minY = min(minY, area.y)
            maxX = max(maxX, area.x + area.width)
            maxY = max(maxY, area.y + area.height)
        }

        fun addTo(total: IntArray) = forEachTouched { i -> total[i] += counts[i] }

        fun clear() {
            forEachTouched { i -> counts[i] = 0 }
            // The mask is clear after every Activity unless drawing failed part-way through one.
            (mask.raster.dataBuffer as DataBufferByte).data.fill(0)
            minX = Int.MAX_VALUE
            minY = Int.MAX_VALUE
            maxX = Int.MIN_VALUE
            maxY = Int.MIN_VALUE
        }

        private inline fun forEachTouched(action: (Int) -> Unit) {
            for (y in minY until maxY) {
                for (i in y * DensityRaster.CANVAS + minX until y * DensityRaster.CANVAS + maxX) action(i)
            }
        }
    }

    companion object {
        /**
         * A tile gets one worker per this many Activities, so it is drawn on several threads only from twice this many.
         * Handing a share to a helper costs about a millisecond at most (adding up and clearing its counts over the
         * area it touched, up to the whole 544-pixel canvas), and an Activity costs from a few microseconds to draw at
         * low zoom to about 100 µs on the busiest street tiles (#24). 256 Activities keep a helper's share well above
         * that cost at every zoom, while a tile under 512 Activities takes at most about 50 ms on one thread.
         */
        const val ACTIVITIES_PER_WORKER = 256

        /** The default threads per tile: half the available processors, at least 1. */
        fun defaultThreads(): Int = max(1, Runtime.getRuntime().availableProcessors() / 2)

        /** Draws every tile on the calling thread. */
        val SERIAL = TileDrawPool(threads = 1)
    }
}
