// Camera QR reader. The camera starts only after the person presses "Start camera" (so the
// browser's permission prompt follows a clear explanation), stops as soon as a code is read,
// and is released when the component unmounts. Frames are decoded on the device and never
// uploaded: only the decoded text is passed to onScan.
//
// Uses the browser's BarcodeDetector where available, otherwise jsQR on canvas frames.
import jsQR from 'jsqr';
import { useCallback, useEffect, useRef, useState } from 'react';

const SCAN_INTERVAL_MS = 200;

function cameraErrorMessage(error) {
  switch (error?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Camera access was blocked. Allow the camera for this site in your browser settings and try again, or enter the manual code below.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No camera was found on this device. Enter the manual code below instead.';
    case 'NotReadableError':
    case 'AbortError':
      return 'The camera is being used by another app. Close it and try again, or enter the manual code below.';
    case 'Insecure':
      return 'The camera only works on a secure (https) connection or on localhost. Enter the manual code below instead.';
    default:
      return 'The camera could not be started. Enter the manual code below instead.';
  }
}

async function createDetector() {
  if ('BarcodeDetector' in window) {
    try {
      const formats = await window.BarcodeDetector.getSupportedFormats();
      if (formats.includes('qr_code')) {
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        return async (video) => (await detector.detect(video))[0]?.rawValue ?? null;
      }
    } catch {
      // fall through to jsQR
    }
  }
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  return async (video) => {
    const { videoWidth: width, videoHeight: height } = video;
    if (!width || !height) return null;
    canvas.width = width;
    canvas.height = height;
    context.drawImage(video, 0, 0, width, height);
    const result = jsQR(context.getImageData(0, 0, width, height).data, width, height, { inversionAttempts: 'dontInvert' });
    return result?.data ?? null;
  };
}

export default function QrScanner({ onScan, disabled = false }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const timerRef = useRef(null);
  const [state, setState] = useState('idle'); // idle | starting | scanning | error
  const [error, setError] = useState(null);

  const stop = useCallback(() => {
    clearTimeout(timerRef.current);
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  useEffect(() => stop, [stop]);

  async function start() {
    setError(null);
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setState('error');
      setError(cameraErrorMessage({ name: 'Insecure' }));
      return;
    }
    setState('starting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      streamRef.current = stream;
      const video = videoRef.current;
      video.srcObject = stream;
      await video.play();
      setState('scanning');

      const detect = await createDetector();
      const tick = async () => {
        if (!streamRef.current) return;
        try {
          const text = await detect(video);
          if (text) {
            stop();
            setState('idle');
            onScan(text);
            return;
          }
        } catch {
          // A frame that cannot be read yet; keep trying.
        }
        timerRef.current = setTimeout(tick, SCAN_INTERVAL_MS);
      };
      tick();
    } catch (cameraError) {
      stop();
      setState('error');
      setError(cameraErrorMessage(cameraError));
    }
  }

  function cancel() {
    stop();
    setState('idle');
  }

  const live = state === 'starting' || state === 'scanning';

  return (
    <div>
      <div className={`relative mx-auto aspect-square w-full max-w-sm overflow-hidden rounded border border-line bg-black ${live ? '' : 'hidden'}`}>
        {/* muted + playsInline let iOS Safari show the camera inline without a user gesture on the video. */}
        <video ref={videoRef} muted playsInline className="h-full w-full object-cover" aria-label="Camera view for scanning the QR code" />
        <div aria-hidden="true" className="pointer-events-none absolute inset-[15%] rounded border-2 border-white/80" />
        <p role="status" className="absolute inset-x-0 bottom-0 bg-black/75 px-3 py-2 text-center text-sm text-white">
          {state === 'starting' ? 'Starting camera…' : 'Point the camera at the QR code on the renter’s phone.'}
        </p>
      </div>

      {!live && (
        <div className="rounded border border-line bg-surface p-4 text-sm">
          <p>
            EquipShare uses your camera only to read the renter’s QR code. The picture stays on this device and nothing is recorded
            until you confirm. Your browser will ask for permission.
          </p>
          <button type="button" onClick={start} disabled={disabled}
            className="mt-3 rounded bg-forest px-4 py-2 font-medium text-on-primary hover:bg-forest-dark disabled:opacity-50">
            {state === 'error' ? 'Try the camera again' : 'Start camera'}
          </button>
        </div>
      )}
      {live && (
        <div className="mt-2 text-center">
          <button type="button" onClick={cancel} className="text-sm font-medium text-forest underline underline-offset-4">Stop camera</button>
        </div>
      )}
      {error && <p role="alert" className="mt-2 border-l-4 border-warn bg-warn-bg px-3 py-2 text-sm text-warn">{error}</p>}
    </div>
  );
}
