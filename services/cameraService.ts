/**
 * CameraService — manages camera capture + evidence recording
 * Desktop: uses any available camera (typically front-facing webcam)
 * Mobile: uses rear camera (environment-facing) for deterrence
 */
export class CameraService {
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  videoElement: HTMLVideoElement | null = null;

  /** Detect if running on mobile device */
  private static isMobile(): boolean {
    const ua = navigator.userAgent || navigator.vendor || (window as any).opera || '';
    // Check for mobile user agents
    if (/android|webos|iphone|ipad|ipod|blackberry|iemobile|opera mini/i.test(ua)) {
      return true;
    }
    // Check for touch + small screen (tablets with keyboard excluded)
    if ('ontouchstart' in window && window.innerWidth < 1024) {
      return true;
    }
    return false;
  }

  async start(videoEl: HTMLVideoElement): Promise<boolean> {
    try {
      const mobile = CameraService.isMobile();
      console.log(`[Camera] Starting in ${mobile ? 'MOBILE' : 'DESKTOP'} mode`);

      if (mobile) {
        // Mobile: try rear camera first, fallback to any
        try {
          this.stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' }, width: { ideal: 640 }, height: { ideal: 480 } },
            audio: false,
          });
          console.log('[Camera] Mobile rear camera acquired');
        } catch (e) {
          console.warn('[Camera] Rear camera failed, trying any camera:', e);
          this.stream = await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 640 }, height: { ideal: 480 } },
            audio: false,
          });
          console.log('[Camera] Mobile fallback camera acquired');
        }
      } else {
        // Desktop: just grab any camera available (typically webcam)
        this.stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        console.log('[Camera] Desktop camera acquired');
      }

      videoEl.srcObject = this.stream;
      await videoEl.play();
      this.videoElement = videoEl;

      // Evidence recording
      try {
        const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
          ? 'video/webm;codecs=vp8'
          : 'video/webm';
        this.recorder = new MediaRecorder(this.stream, { mimeType });
        this.recorder.ondataavailable = (e) => {
          if (e.data.size > 0) this.chunks.push(e.data);
        };
        this.recorder.start(1000);
      } catch (e) {
        console.warn('MediaRecorder unavailable, evidence recording disabled');
      }

      return true;
    } catch (e) {
      console.error('Camera access denied:', e);
      return false;
    }
  }

  /** Capture a JPEG frame as base64 (no data URI prefix) */
  captureFrame(): string | null {
    if (!this.videoElement || !this.stream) return null;
    const canvas = document.createElement('canvas');
    const vw = this.videoElement.videoWidth || 640;
    const vh = this.videoElement.videoHeight || 480;
    canvas.width = Math.min(vw, 512);
    canvas.height = Math.min(vh, 384);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(this.videoElement, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.5).split(',')[1];
  }

  /** Stop camera + recording. Returns evidence blob or null. */
  stop(): Blob | null {
    if (this.recorder && this.recorder.state !== 'inactive') {
      try { this.recorder.stop(); } catch {}
    }
    if (this.stream) {
      this.stream.getTracks().forEach(t => t.stop());
    }
    this.stream = null;
    if (this.videoElement) {
      this.videoElement.srcObject = null;
    }
    this.videoElement = null;
    this.recorder = null;

    if (this.chunks.length > 0) {
      const blob = new Blob(this.chunks, { type: 'video/webm' });
      this.chunks = [];
      return blob;
    }
    return null;
  }

  get isActive(): boolean {
    return !!this.stream && this.stream.active;
  }

  /** Get the current MediaStream (for external preview elements) */
  getStream(): MediaStream | null {
    return this.stream;
  }
}
