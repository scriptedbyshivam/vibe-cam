import {
  Input,
  Output,
  Conversion,
  ALL_FORMATS,
  BlobSource,
  Mp4OutputFormat,
  BufferTarget,
  canEncodeAudio,
  canEncodeVideo
} from 'mediabunny';
import { registerAacEncoder } from '@mediabunny/aac-encoder';

let aacEncoderRegistered = false;
async function ensureAacSupport() {
  if (aacEncoderRegistered) return;
  try {
    const hasNativeAac = await canEncodeAudio('aac');
    if (!hasNativeAac) {
      registerAacEncoder();
      console.log('Mediabunny AAC WASM encoder registered successfully.');
    }
  } catch {
    registerAacEncoder();
  }
  aacEncoderRegistered = true;
}

export class ClipRecorder {
  private mediaRecorder: MediaRecorder | null = null;
  private recordedChunks: Blob[] = [];
  private lastBlobUrl: string | null = null;
  private lastMp4BlobUrl: string | null = null;
  private isRecording = false;
  private isConverting = false;
  private conversionPromise: Promise<string | null> | null = null;
  private onStateChange: ((converting: boolean) => void) | null = null;

  public setOnStateChange(cb: (converting: boolean) => void) {
    this.onStateChange = cb;
  }

  public getIsConverting(): boolean {
    return this.isConverting;
  }

  