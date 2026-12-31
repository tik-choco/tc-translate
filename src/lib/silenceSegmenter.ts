const startMs = 100
const silenceMs = 600
const minRms = 0.0015
const noiseRatio = 2.5
const maxInitialNoise = 0.02
const defaultMaxUtteranceMs = 15000

export class SilenceSegmenter {
  private noise: number | undefined
  private activeMs = 0
  private quietMs = 0
  private lowestRms = Infinity
  private readonly maxUtteranceMs: number

  constructor(maxUtteranceMs = defaultMaxUtteranceMs) {
    this.maxUtteranceMs = maxUtteranceMs
  }

  // Includes the short onset window so an idle recorder won't cut it off.
  get hasActivity(): boolean {
    return this.activeMs > 0
  }

  push(frame: Float32Array, sampleRate: number): 'start' | 'end' | null {
    if (!frame.length) return null
    const ms = frame.length * 1000 / sampleRate
    let energy = 0
    for (const sample of frame) energy += sample * sample
    const rms = Math.sqrt(energy / frame.length)
    this.noise ??= Math.min(rms, maxInitialNoise)
    const loud = rms >= Math.max(minRms, this.noise * noiseRatio)
    const speaking = this.activeMs >= startMs
    if (!speaking && !loud) {
      // Follow the ambient level, settling faster when the room gets quieter.
      const decayMs = rms < this.noise ? 100 : 1000
      this.noise += (rms - this.noise) * (1 - Math.exp(-ms / decayMs))
      this.activeMs = 0
      this.lowestRms = Infinity
      return null
    }

    this.activeMs += ms
    this.lowestRms = Math.min(this.lowestRms, rms)
    if (!speaking) return this.activeMs >= startMs ? 'start' : null

    this.quietMs = loud ? 0 : this.quietMs + ms
    if (this.quietMs < silenceMs && this.activeMs < this.maxUtteranceMs) return null

    // A constant new noise source shouldn't keep opening turns at the time limit.
    if (this.activeMs >= this.maxUtteranceMs) this.noise = this.lowestRms
    this.activeMs = 0
    this.quietMs = 0
    this.lowestRms = Infinity
    return 'end'
  }
}
