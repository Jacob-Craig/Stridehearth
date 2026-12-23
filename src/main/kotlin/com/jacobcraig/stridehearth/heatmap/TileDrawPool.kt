package com.jacobcraig.stridehearth.heatmap

import org.slf4j.LoggerFactory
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
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong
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
 *   CPU for imports and the recompute worker. The pool has [threads] − 1 threads for the whole application, so concurrent tiles share them rather
 *   than each starting its own. Its queue is short and drops what does not fit; a helper that starts after its tile is
 *   done, or finds no free buffer, does nothing. The request's thread draws whatever the helpers do not, so a tile
 *   never waits for a helper to start, and no pool task ever waits on the pool.
 * - **Small tiles stay on one thread.** A tile gets one worker per [activitiesPerWorker] Activities, so it is drawn on
 *   several threads only from twice that.
 * - **Memory.** A helper's buffers (a canvas mask and its counts, about 1.5 MB) are reused across tiles, and there are
 *   at most two per pool thread, made on first use. The application's constructor caps `draw-threads` at the available
 *   processors ([configuredThreads]), so a typo cannot make hundreds of threads and buffers; the internal one, for
 *   tests and the performance harness, takes its thread count as it is. A helper that cannot make a
 *   buffer (out of memory) does nothing, as one that finds none free does.
 */
@Component
class TileDrawPool internal constructor(
    /** How many threads may draw one tile, counting the request's own; 1 draws every tile on the request's thread. */
    val threads: Int,
    private val activitiesPerWorker: Int,
    /** Makes a helper's buffers; tests replace it to fail as an allocation can. */
    private val newBuffer: () -> WorkerBuffer = ::WorkerBuffer,
) : AutoCloseable {
    @Autowired
    constructor(
        @Value("\${stridehearth.heatmap.draw-threads:0}") threads: Int,
    ) : this(configuredThreads(threads, Runtime.getRuntime().availableProcessors()), ACTIVITIES_PER_WORKER)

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
                ArrayBlockingQueue(helpers * QUEUED_PER_THREAD),
                { task ->
                    // A thread that died is replaced; forget the dead ones so the list cannot grow without bound. The
                    // dying thread makes its own replacement, so it is still alive here and is forgotten next time.
                    poolThreads.removeIf { !it.isAlive }
                    Thread(task, "$THREAD_PREFIX${count.incrementAndGet()}").apply { isDaemon = true }.also(poolThreads::add)
                },
                // A full queue drops the helper: the request's thread draws its share instead.
                ThreadPoolExecutor.DiscardPolicy(),
            )
        }

    /** The ids of the pool's live threads; they start on first use, so a tile may start more. */
    internal fun poolThreadIds(): LongArray = poolThreads.filter { it.isAlive }.map { it.id }.toLongArray()

    /** How many threads the pool has made and still tracks, live or not. */
    internal fun trackedPoolThreads(): Int = poolThreads.size

    private val joins = AtomicLong()

    /** How many times a helper has joined a tile to draw, so tests can prove helpers drew and did not always lose the race. */
    internal fun helperJoins(): Long = joins.get()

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
        val draw = TileDraw(routes, width, settings)
        val workers = min(threads, routes.size / activitiesPerWorker)
        if (executor != null) repeat(workers - 1) { executor.execute { help(draw) } }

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

    private fun help(draw: TileDraw) {
        if (!draw.hasUnclaimed()) return
        val buffer = borrow() ?: return
        if (!draw.join()) {
            release(buffer)
            return
        }
        joins.incrementAndGet()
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
                makeBuffer()
            } else {
                buffersMade.decrementAndGet()
                freeBuffers.poll()
            }

    /**
     * A new buffer, or null if there is no memory for one: the slot is given back, so a later helper may try again,
     * and the pool thread lives on rather than dying with the error. The request's thread draws this helper's share.
     */
    private fun makeBuffer(): WorkerBuffer? =
        try {
            newBuffer()
        } catch (e: OutOfMemoryError) {
            buffersMade.decrementAndGet()
            log.warn("No memory for a Heatmap draw buffer; the tile is drawn on fewer threads", e)
            null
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
    internal class WorkerBuffer {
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
        private val log = LoggerFactory.getLogger(TileDrawPool::class.java)

        /** The name of every pool thread starts with this. */
        internal const val THREAD_PREFIX = "heatmap-draw-"

        /**
         * A tile gets one worker per this many Activities, so it is drawn on several threads only from twice this many.
         * Handing a share to a helper costs about a millisecond at most (adding up and clearing its counts over the
         * area it touched, up to the whole 544-pixel canvas), and an Activity costs from a few microseconds to draw at
         * low zoom to about 100 µs on the busiest street tiles (#24). 256 Activities keep a helper's share well above
         * that cost at every zoom, while a tile under 512 Activities takes at most about 50 ms on one thread.
         */
        const val ACTIVITIES_PER_WORKER = 256

        /** Helpers queued per pool thread before more are dropped; one waiting per thread is enough to keep it busy. */
        private const val QUEUED_PER_THREAD = 2

        /** The default threads per tile: half the available processors, at least 1. */
        fun defaultThreads(): Int = max(1, Runtime.getRuntime().availableProcessors() / 2)

        /**
         * The threads per tile for `stridehearth.heatmap.draw-threads` set to [configured] on a host with [processors]:
         * 0 means [defaultThreads]' half of them, and more than [processors] is capped at [processors] with a warning,
         * since more threads cannot draw faster and each helper may hold two 1.5 MB buffers. A negative value is left
         * for the pool to reject.
         */
        internal fun configuredThreads(
            configured: Int,
            processors: Int,
        ): Int =
            when {
                configured == 0 -> max(1, processors / 2)
                configured > processors -> {
                    log.warn(
                        "stridehearth.heatmap.draw-threads is {}, more than the {} available processors; using {}",
                        configured,
                        processors,
                        processors,
                    )
                    processors
                }
                else -> configured
            }

        /** Draws every tile on the calling thread. */
        val SERIAL = TileDrawPool(threads = 1)
    }
}
