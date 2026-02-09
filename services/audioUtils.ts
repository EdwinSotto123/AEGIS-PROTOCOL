export function decode(base64: string) {
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

export async function decodeAudioData(
  data: Uint8Array,
  ctx: AudioContext,
  sampleRate: number = 24000,
  numChannels: number = 1
): Promise<AudioBuffer> {
  // Gemini TTS usually returns raw PCM or specific formats. 
  // However, for the TTS preview model, it often returns simple PCM.
  // We will assume 24kHz sample rate as per docs for some models, but let's try standard decode first if it has headers, 
  // otherwise fallback to raw PCM construction.
  
  try {
     // If the response is a standard container (wav/mp3), this works:
     return await ctx.decodeAudioData(data.buffer.slice(0));
  } catch (e) {
     // Fallback for raw PCM if necessary, though TTS preview typically sends containerized audio 
     // or specific PCM structure. For this specific implementation, we assume the API returns
     // a decodable format. If raw PCM 16-bit:
     
     const dataInt16 = new Int16Array(data.buffer);
     const frameCount = dataInt16.length / numChannels;
     const buffer = ctx.createBuffer(numChannels, frameCount, sampleRate);

     for (let channel = 0; channel < numChannels; channel++) {
       const channelData = buffer.getChannelData(channel);
       for (let i = 0; i < frameCount; i++) {
         channelData[i] = dataInt16[i * numChannels + channel] / 32768.0;
       }
     }
     return buffer;
  }
}