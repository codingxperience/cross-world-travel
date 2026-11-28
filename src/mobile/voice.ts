const SAMPLE_RATE = 16000;
const MIN_SECONDS = 0.25;
const MAX_SECONDS = 45;

function writeText(view: DataView, offset: number, value: string) {
  for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
}

export async function voiceNoteAsWav(source: Blob): Promise<File> {
  const context = new AudioContext();
  try {
    const audio = await context.decodeAudioData(await source.arrayBuffer());
    if (audio.duration < MIN_SECONDS || audio.duration > MAX_SECONDS) {
      throw new Error("Record a voice note between a quarter of a second and 45 seconds.");
    }

    const count = Math.floor(audio.duration * SAMPLE_RATE);
    const bytes = new ArrayBuffer(44 + count * 2);
    const view = new DataView(bytes);
    writeText(view, 0, "RIFF");
    view.setUint32(4, bytes.byteLength - 8, true);
    writeText(view, 8, "WAVE");
    writeText(view, 12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, SAMPLE_RATE, true);
    view.setUint32(28, SAMPLE_RATE * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeText(view, 36, "data");
    view.setUint32(40, count * 2, true);

    const channels = Array.from({ length: audio.numberOfChannels }, (_, i) =>
      audio.getChannelData(i),
    );
    const sourceStep = audio.sampleRate / SAMPLE_RATE;
    for (let i = 0; i < count; i++) {
      const position = i * sourceStep;
      const lower = Math.floor(position);
      const blend = position - lower;
      let mixed = 0;
      for (const channel of channels) {
        const first = channel[lower] ?? 0;
        const second = channel[Math.min(lower + 1, channel.length - 1)] ?? first;
        mixed += first + (second - first) * blend;
      }
      const sample = Math.max(-1, Math.min(1, mixed / channels.length));
      view.setInt16(44 + i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    }
    return new File([bytes], "voice-note.wav", { type: "audio/wav", lastModified: Date.now() });
  } finally {
    await context.close();
  }
}
