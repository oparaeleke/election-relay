package gov.election.relay.domain.broadcaster

import android.media.MediaExtractor
import android.media.MediaFormat
import android.util.Log
import java.io.BufferedOutputStream
import java.io.File
import java.io.FileOutputStream
import java.nio.ByteBuffer

/**
 * Turns a short CameraX MP4 into a self-contained MPEG-TS segment.
 * Each file starts with PAT/PMT and H.264 access units in Annex-B.
 * AAC, when present, is wrapped in ADTS. Packet size is always 188 bytes.
 */
object MpegTsTransmuxer {
    private const val TAG = "MpegTsTransmuxer"
    private const val PACKET = 188
    private const val VIDEO_PID = 0x0100
    private const val AUDIO_PID = 0x0101
    private const val PMT_PID = 0x1000

    data class Result(val videoSamples: Int, val audioSamples: Int, val bytes: Long)

    fun transmux(source: File, destination: File): Result {
        val parent = destination.parentFile ?: error("segment has no directory")
        if (!parent.exists() && !parent.mkdirs()) {
            error("could not create ${parent.absolutePath}")
        }
        val partial = File(parent, destination.name + ".partial")
        if (partial.exists() && !partial.delete()) {
            Log.w(TAG, "stale partial could not be removed: ${partial.name}")
        }
        try {
            val result = write(source, partial)
            if (partial.length() <= 0L || partial.length() % PACKET != 0L) {
                error("TS length ${partial.length()} is not a multiple of $PACKET")
            }
            if (destination.exists() && !destination.delete()) {
                error("could not replace ${destination.name}")
            }
            if (!partial.renameTo(destination)) {
                partial.copyTo(destination, overwrite = true)
                if (!partial.delete()) Log.w(TAG, "partial left behind ${partial.name}")
            }
            return result.copy(bytes = destination.length())
        } catch (t: Throwable) {
            if (partial.exists() && !partial.delete()) {
                Log.e(TAG, "failed to delete partial after transmux error", t)
            }
            throw t
        }
    }

    private fun write(source: File, destination: File): Result {
        val extractor = MediaExtractor()
        try {
            extractor.setDataSource(source.absolutePath)
            var videoTrack = -1
            var audioTrack = -1
            var videoFormat: MediaFormat? = null
            var audioFormat: MediaFormat? = null
            for (index in 0 until extractor.trackCount) {
                val format = extractor.getTrackFormat(index)
                val mime = format.getString(MediaFormat.KEY_MIME) ?: continue
                if (mime.startsWith("video/") && videoTrack < 0) {
                    videoTrack = index
                    videoFormat = format
                } else if (mime.startsWith("audio/") && audioTrack < 0) {
                    audioTrack = index
                    audioFormat = format
                }
            }
            val format = videoFormat ?: error("no video track in ${source.name}")
            if ((format.getString(MediaFormat.KEY_MIME) ?: "") != MediaFormat.MIMETYPE_VIDEO_AVC) {
                Log.w(TAG, "video mime is ${format.getString(MediaFormat.KEY_MIME)}; writing access units as-is")
            }
            val csd0 = bytes(format, "csd-0") ?: ByteArray(0)
            val csd1 = bytes(format, "csd-1")
            val avc = parseAvc(csd0, csd1)
            val audioConfig = audioFormat?.let { parseAac(it) }
            val videoUnits = drain(extractor, videoTrack, video = true).map { unit ->
                val annex = sampleToAnnexB(unit.bytes, avc.lengthSize, avc.sps, avc.pps, unit.key)
                unit.copy(bytes = annex)
            }
            val audioUnits = if (audioTrack >= 0 && audioConfig != null) {
                drain(extractor, audioTrack, video = false).map { unit ->
                    unit.copy(bytes = adts(unit.bytes, audioConfig))
                }
            } else {
                emptyList()
            }
            if (videoUnits.isEmpty()) error("video track contained no samples")
            val ordered = (videoUnits + audioUnits).sortedWith(compareBy({ it.ptsUs }, { if (it.video) 0 else 1 }))
            FileOutputStream(destination).use { fileOut ->
                BufferedOutputStream(fileOut).use { stream ->
                    val mux = Mux(stream, audio = audioUnits.isNotEmpty())
                    mux.psi()
                    for (unit in ordered) {
                        val pts90 = if (unit.ptsUs <= 0L) 0L else unit.ptsUs * 9L / 100L
                        val pes = buildPes(
                            streamId = if (unit.video) 0xE0 else 0xC0,
                            pts90k = pts90,
                            payload = unit.bytes,
                            unbounded = unit.video,
                        )
                        mux.media(
                            video = unit.video,
                            pes = pes,
                            keyframe = unit.key,
                            pcr90k = if (unit.video) pts90 else null,
                        )
                    }
                    stream.flush()
                }
            }
            Log.i(
                TAG,
                "muxed ${source.name} video=${videoUnits.size} audio=${audioUnits.size} bytes=${destination.length()}",
            )
            return Result(videoUnits.size, audioUnits.size, destination.length())
        } finally {
            try {
                extractor.release()
            } catch (t: Throwable) {
                Log.w(TAG, "extractor release failed", t)
            }
        }
    }

    private data class AccessUnit(
        val ptsUs: Long,
        val video: Boolean,
        val bytes: ByteArray,
        val key: Boolean,
    )

    private fun drain(extractor: MediaExtractor, track: Int, video: Boolean): List<AccessUnit> {
        extractor.selectTrack(track)
        val out = ArrayList<AccessUnit>()
        val buffer = ByteBuffer.allocate(2 * 1024 * 1024)
        try {
            while (true) {
                val size = extractor.readSampleData(buffer, 0)
                if (size < 0) break
                if (size > buffer.capacity()) {
                    error("sample $size exceeds 2MB capture buffer")
                }
                val bytes = ByteArray(size)
                buffer.position(0)
                buffer.get(bytes, 0, size)
                buffer.clear()
                val flags = extractor.sampleFlags
                out.add(
                    AccessUnit(
                        ptsUs = extractor.sampleTime,
                        video = video,
                        bytes = bytes,
                        key = flags and MediaExtractor.SAMPLE_FLAG_SYNC != 0,
                    ),
                )
                if (!extractor.advance()) break
            }
        } finally {
            extractor.unselectTrack(track)
        }
        return out
    }

    private data class AvcConfig(val lengthSize: Int, val sps: ByteArray, val pps: ByteArray)

    private fun parseAvc(csd0: ByteArray, csd1: ByteArray?): AvcConfig {
        if (csd0.size >= 7 && csd0[0] == 1.toByte()) {
            val lengthSize = (csd0[4].toInt() and 0x03) + 1
            var cursor = 5
            val numSps = csd0[cursor].toInt() and 0x1F
            cursor++
            var sps = ByteArray(0)
            repeat(numSps) {
                if (cursor + 2 > csd0.size) return@repeat
                val len = ((csd0[cursor].toInt() and 0xFF) shl 8) or (csd0[cursor + 1].toInt() and 0xFF)
                cursor += 2
                if (len <= 0 || cursor + len > csd0.size) return@repeat
                sps = csd0.copyOfRange(cursor, cursor + len)
                cursor += len
            }
            var pps = ByteArray(0)
            if (cursor < csd0.size) {
                val numPps = csd0[cursor].toInt() and 0xFF
                cursor++
                if (numPps > 0 && cursor + 2 <= csd0.size) {
                    val len = ((csd0[cursor].toInt() and 0xFF) shl 8) or (csd0[cursor + 1].toInt() and 0xFF)
                    cursor += 2
                    if (len > 0 && cursor + len <= csd0.size) {
                        pps = csd0.copyOfRange(cursor, cursor + len)
                    }
                }
            }
            return AvcConfig(lengthSize, sps, pps)
        }
        val nals = splitAnnexB(csd0)
        val sps = nals.firstOrNull { nalType(it) == 7 } ?: csd0
        val pps = csd1?.let { raw -> splitAnnexB(raw).firstOrNull { nalType(it) == 8 } ?: raw }
            ?: nals.firstOrNull { nalType(it) == 8 }
            ?: ByteArray(0)
        return AvcConfig(4, sps, pps)
    }

    private fun sampleToAnnexB(
        sample: ByteArray,
        lengthSize: Int,
        sps: ByteArray,
        pps: ByteArray,
        keyframe: Boolean,
    ): ByteArray {
        val nals = ArrayList<ByteArray>()
        if (lengthSize in 1..4 && sample.size >= lengthSize) {
            var offset = 0
            var parsed = 0
            while (offset + lengthSize <= sample.size) {
                var len = 0
                for (byteIndex in 0 until lengthSize) {
                    len = (len shl 8) or (sample[offset + byteIndex].toInt() and 0xFF)
                }
                offset += lengthSize
                if (len <= 0 || offset + len > sample.size) break
                nals.add(sample.copyOfRange(offset, offset + len))
                offset += len
                parsed++
            }
            if (parsed == 0) nals.clear()
        }
        if (nals.isEmpty()) {
            if (sample.size >= 3 && sample[0] == 0.toByte() && sample[1] == 0.toByte()) {
                return sample
            }
            nals.add(sample)
        }
        val idr = keyframe || nals.any { nalType(it) == 5 }
        val out = ArrayList<Byte>(sample.size + sps.size + pps.size + 32)
        if (idr) {
            if (sps.isNotEmpty() && nals.none { nalType(it) == 7 }) appendNal(out, sps)
            if (pps.isNotEmpty() && nals.none { nalType(it) == 8 }) appendNal(out, pps)
        }
        nals.forEach { appendNal(out, it) }
        return out.toByteArray()
    }

    private fun appendNal(out: MutableList<Byte>, nal: ByteArray) {
        out.add(0)
        out.add(0)
        out.add(0)
        out.add(1)
        nal.forEach { out.add(it) }
    }

    private fun splitAnnexB(data: ByteArray): List<ByteArray> {
        val starts = ArrayList<Int>()
        var i = 0
        while (i + 3 < data.size) {
            if (data[i] == 0.toByte() && data[i + 1] == 0.toByte()) {
                if (data[i + 2] == 1.toByte()) {
                    starts.add(i + 3)
                    i += 3
                    continue
                }
                if (i + 3 < data.size && data[i + 2] == 0.toByte() && data[i + 3] == 1.toByte()) {
                    starts.add(i + 4)
                    i += 4
                    continue
                }
            }
            i++
        }
        if (starts.isEmpty()) return listOf(data)
        return starts.mapIndexed { index, start ->
            val end = if (index + 1 < starts.size) {
                var cut = starts[index + 1] - 3
                if (cut > start && data[cut - 1] == 0.toByte()) cut--
                cut
            } else {
                data.size
            }
            data.copyOfRange(start, end.coerceAtLeast(start))
        }
    }

    private fun nalType(nal: ByteArray): Int = if (nal.isEmpty()) -1 else nal[0].toInt() and 0x1F

    private data class AacConfig(val aot: Int, val freqIndex: Int, val channels: Int)

    private fun parseAac(format: MediaFormat): AacConfig? {
        val csd = bytes(format, "csd-0")
        if (csd != null && csd.size >= 2) {
            val bits = ((csd[0].toInt() and 0xFF) shl 8) or (csd[1].toInt() and 0xFF)
            val aot = (bits shr 11) and 0x1F
            val freq = (bits shr 7) and 0x0F
            val channels = (bits shr 3) and 0x0F
            if (aot > 0 && freq < 0x0F && channels > 0) {
                return AacConfig(aot, freq, channels)
            }
        }
        val rate = if (format.containsKey(MediaFormat.KEY_SAMPLE_RATE)) format.getInteger(MediaFormat.KEY_SAMPLE_RATE) else 44100
        val channels = if (format.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) {
            format.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
        } else {
            1
        }
        val freqIndex = SAMPLE_RATES.indexOf(rate).let { if (it >= 0) it else 4 }
        return AacConfig(aot = 2, freqIndex = freqIndex, channels = channels.coerceIn(1, 7))
    }

    private fun adts(aac: ByteArray, config: AacConfig): ByteArray {
        val profile = (config.aot - 1).coerceIn(0, 3)
        val frameLength = aac.size + 7
        val out = ByteArray(frameLength)
        out[0] = 0xFF.toByte()
        out[1] = 0xF1.toByte()
        out[2] = (((profile and 3) shl 6) or ((config.freqIndex and 0x0F) shl 2) or ((config.channels shr 2) and 1)).toByte()
        out[3] = (((config.channels and 3) shl 6) or ((frameLength shr 11) and 0x03)).toByte()
        out[4] = ((frameLength shr 3) and 0xFF).toByte()
        out[5] = (((frameLength and 7) shl 5) or 0x1F).toByte()
        out[6] = 0xFC.toByte()
        System.arraycopy(aac, 0, out, 7, aac.size)
        return out
    }

    private fun buildPes(streamId: Int, pts90k: Long, payload: ByteArray, unbounded: Boolean): ByteArray {
        val afterLength = 3 + 5 + payload.size
        val declared = if (unbounded || afterLength > 65535) 0 else afterLength
        val out = ByteArray(6 + 3 + 5 + payload.size)
        out[0] = 0
        out[1] = 0
        out[2] = 1
        out[3] = streamId.toByte()
        out[4] = ((declared shr 8) and 0xFF).toByte()
        out[5] = (declared and 0xFF).toByte()
        out[6] = 0x80.toByte()
        out[7] = 0x80.toByte()
        out[8] = 5
        writePts(out, 9, pts90k)
        System.arraycopy(payload, 0, out, 14, payload.size)
        return out
    }

    private fun writePts(target: ByteArray, offset: Int, pts: Long) {
        val value = pts and 0x1FFFFFFFFL
        target[offset] = (((0b0010 shl 4) or (((value shr 30) and 0x07) shl 1) or 1).toInt()).toByte()
        target[offset + 1] = ((value shr 22) and 0xFF).toByte()
        target[offset + 2] = ((((value shr 15) and 0x7F) shl 1) or 1).toByte()
        target[offset + 3] = ((value shr 7) and 0xFF).toByte()
        target[offset + 4] = (((value and 0x7F) shl 1) or 1).toByte()
    }

    private class Mux(private val out: BufferedOutputStream, private val audio: Boolean) {
        private var patCc = 0
        private var pmtCc = 0
        private var videoCc = 0
        private var audioCc = 0
        private var packetsSincePsi = 100

        fun psi() {
            writePsi(0, patSection(), patCc)
            patCc = (patCc + 1) and 0x0F
            writePsi(PMT_PID, pmtSection(audio), pmtCc)
            pmtCc = (pmtCc + 1) and 0x0F
            packetsSincePsi = 0
        }

        fun media(video: Boolean, pes: ByteArray, keyframe: Boolean, pcr90k: Long?) {
            if (packetsSincePsi > 80) psi()
            var offset = 0
            var first = true
            while (offset < pes.size) {
                val remaining = pes.size - offset
                val pcr = if (first && video) pcr90k else null
                val (adapt, payloadLen) = adaptation(remaining, pcr, randomAccess = first && video && keyframe)
                val packet = ByteArray(PACKET)
                packet[0] = 0x47
                val pid = if (video) VIDEO_PID else AUDIO_PID
                val pidField = (if (first) 0x4000 else 0) or pid
                packet[1] = ((pidField shr 8) and 0xFF).toByte()
                packet[2] = (pidField and 0xFF).toByte()
                val cc = if (video) videoCc else audioCc
                val control = if (adapt != null) 0x30 else 0x10
                packet[3] = (control or (cc and 0x0F)).toByte()
                var cursor = 4
                if (adapt != null) {
                    packet[cursor++] = adapt.size.toByte()
                    if (adapt.isNotEmpty()) {
                        System.arraycopy(adapt, 0, packet, cursor, adapt.size)
                        cursor += adapt.size
                    }
                }
                System.arraycopy(pes, offset, packet, cursor, payloadLen)
                out.write(packet)
                offset += payloadLen
                if (video) videoCc = (videoCc + 1) and 0x0F else audioCc = (audioCc + 1) and 0x0F
                packetsSincePsi++
                first = false
            }
        }

        private fun writePsi(pid: Int, section: ByteArray, cc: Int) {
            val packet = ByteArray(PACKET)
            packet[0] = 0x47
            packet[1] = (0x40 or ((pid shr 8) and 0x1F)).toByte()
            packet[2] = (pid and 0xFF).toByte()
            packet[3] = (0x10 or (cc and 0x0F)).toByte()
            packet[4] = 0
            val copy = minOf(section.size, PACKET - 5)
            System.arraycopy(section, 0, packet, 5, copy)
            for (index in 5 + copy until PACKET) packet[index] = 0xFF.toByte()
            out.write(packet)
        }
    }

    private fun adaptation(remaining: Int, pcr: Long?, randomAccess: Boolean): Pair<ByteArray?, Int> {
        val withPcr = pcr != null
        if (!withPcr && remaining >= 184) return null to 184
        val minContent = if (withPcr) 7 else 0
        val maxPayload = 183 - minContent
        val payload = minOf(remaining, maxPayload)
        val adaptLen = 183 - payload
        if (adaptLen == 0) return ByteArray(0) to payload
        val content = ByteArray(adaptLen)
        var flags = 0
        if (withPcr) flags = flags or 0x10
        if (randomAccess) flags = flags or 0x40
        content[0] = flags.toByte()
        if (withPcr) {
            val encoded = pcrBytes(pcr!!)
            System.arraycopy(encoded, 0, content, 1, 6)
        }
        val stuffFrom = if (withPcr) 7 else 1
        for (index in stuffFrom until content.size) content[index] = 0xFF.toByte()
        return content to payload
    }

    private fun pcrBytes(base: Long): ByteArray {
        val value = base and 0x1FFFFFFFFL
        return byteArrayOf(
            (value shr 25).toByte(),
            (value shr 17).toByte(),
            (value shr 9).toByte(),
            (value shr 1).toByte(),
            (((value and 1L) shl 7) or 0x7E).toByte(),
            0,
        )
    }

    private fun patSection(): ByteArray {
        val raw = byteArrayOf(
            0x00,
            0xB0.toByte(),
            0x0D,
            0x00,
            0x01,
            0xC1.toByte(),
            0x00,
            0x00,
            0x00,
            0x01,
            0xF0.toByte(),
            0x00,
        )
        return withCrc(raw)
    }

    private fun pmtSection(audio: Boolean): ByteArray {
        val streams = ArrayList<Byte>()
        fun add(type: Int, pid: Int) {
            streams.add(type.toByte())
            streams.add((0xE0 or ((pid shr 8) and 0x1F)).toByte())
            streams.add((pid and 0xFF).toByte())
            streams.add(0xF0.toByte())
            streams.add(0)
        }
        add(0x1B, VIDEO_PID)
        if (audio) add(0x0F, AUDIO_PID)
        val sectionLength = 13 + streams.size
        val raw = ByteArray(3 + 9 + streams.size)
        raw[0] = 0x02
        raw[1] = (0xB0 or ((sectionLength shr 8) and 0x0F)).toByte()
        raw[2] = (sectionLength and 0xFF).toByte()
        raw[3] = 0x00
        raw[4] = 0x01
        raw[5] = 0xC1.toByte()
        raw[6] = 0x00
        raw[7] = 0x00
        raw[8] = 0xE1.toByte()
        raw[9] = 0x00
        raw[10] = 0xF0.toByte()
        raw[11] = 0x00
        streams.forEachIndexed { index, value -> raw[12 + index] = value }
        return withCrc(raw)
    }

    private fun withCrc(sectionWithoutCrc: ByteArray): ByteArray {
        val crc = mpegCrc(sectionWithoutCrc, 0, sectionWithoutCrc.size)
        val out = ByteArray(sectionWithoutCrc.size + 4)
        System.arraycopy(sectionWithoutCrc, 0, out, 0, sectionWithoutCrc.size)
        out[out.size - 4] = (crc ushr 24).toByte()
        out[out.size - 3] = (crc ushr 16).toByte()
        out[out.size - 2] = (crc ushr 8).toByte()
        out[out.size - 1] = crc.toByte()
        return out
    }

    private fun mpegCrc(data: ByteArray, offset: Int, length: Int): Int {
        var crc = -1
        for (index in offset until offset + length) {
            crc = crc xor ((data[index].toInt() and 0xFF) shl 24)
            repeat(8) {
                crc = if (crc and 0x80000000.toInt() != 0) {
                    (crc shl 1) xor 0x04C11DB7
                } else {
                    crc shl 1
                }
            }
        }
        return crc
    }

    private fun bytes(format: MediaFormat, key: String): ByteArray? {
        if (!format.containsKey(key)) return null
        val buffer = format.getByteBuffer(key) ?: return null
        val duplicate = buffer.duplicate()
        val out = ByteArray(duplicate.remaining())
        duplicate.get(out)
        return out
    }

    private val SAMPLE_RATES = intArrayOf(
        96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350,
    )
}
