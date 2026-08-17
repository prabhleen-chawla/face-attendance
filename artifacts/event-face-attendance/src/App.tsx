import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as faceapi from '@vladmandic/face-api';
import * as XLSX from 'xlsx';
import {
  Activity,
  ArrowUpRight,
  Camera,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Clock3,
  Download,
  FolderOpen,
  Pause,
  Play,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  UsersRound,
  X,
  Zap,
} from 'lucide-react';

type EngineState = 'loading' | 'ready' | 'error';
type ScanState = 'idle' | 'scanning' | 'recognized' | 'unknown';

type Reference = {
  id: string;
  name: string;
  fileName: string;
  imageUrl?: string;
  descriptor?: Float32Array;
};

type AttendanceEntry = {
  id: string;
  referenceId: string;
  name: string;
  time: string;
  confidence: number;
  imageUrl?: string;
};

const demoReferences: Reference[] = [
  { id: 'demo-01', name: 'Maya Chen', fileName: 'maya_chen.jpg' },
  { id: 'demo-02', name: 'Jon Bell', fileName: 'jon_bell.jpg' },
  { id: 'demo-03', name: 'Ari Okafor', fileName: 'ari_okafor.jpg' },
  { id: 'demo-04', name: 'Nadia Reyes', fileName: 'nadia_reyes.jpg' },
  { id: 'demo-05', name: 'Theo Laurent', fileName: 'theo_laurent.jpg' },
  { id: 'demo-06', name: 'Sora Kim', fileName: 'sora_kim.jpg' },
];

const demoAttendance: AttendanceEntry[] = [
  { id: 'check-1', referenceId: 'demo-04', name: 'Nadia Reyes', time: '18:42:11', confidence: 98.4 },
  { id: 'check-2', referenceId: 'demo-01', name: 'Maya Chen', time: '18:41:36', confidence: 96.8 },
  { id: 'check-3', referenceId: 'demo-06', name: 'Sora Kim', time: '18:40:58', confidence: 94.7 },
];

function initials(name: string) {
  return name.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase();
}

function formatClock(date = new Date()) {
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
}

function exportWorkbook(entries: AttendanceEntry[]) {
  const rows = entries.map((entry, index) => ({
    '#': index + 1,
    Attendee: entry.name,
    'Check-in time': entry.time,
    'Match confidence': `${entry.confidence.toFixed(1)}%`,
    Status: 'Confirmed',
  }));
  const sheet = XLSX.utils.json_to_sheet(rows);
  sheet['!cols'] = [{ wch: 6 }, { wch: 28 }, { wch: 18 }, { wch: 20 }, { wch: 14 }];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, 'Attendance');
  XLSX.writeFile(workbook, `nightshift-attendance-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

function Avatar({ name, imageUrl, size = 'normal' }: { name: string; imageUrl?: string; size?: 'normal' | 'large' }) {
  return (
    <div className={`avatar ${size === 'large' ? 'avatar-large' : ''}`}>
      {imageUrl ? <img src={imageUrl} alt={`${name} reference`} /> : initials(name)}
    </div>
  );
}

function App() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanIndexRef = useRef(0);
  const scanBusyRef = useRef(false);
  const toastTimerRef = useRef<number | undefined>(undefined);
  const [engineState, setEngineState] = useState<EngineState>('loading');
  const [engineMessage, setEngineMessage] = useState('Warming local runtime');
  const [references, setReferences] = useState<Reference[]>(demoReferences);
  const [attendance, setAttendance] = useState<AttendanceEntry[]>([]);
  const [search, setSearch] = useState('');
  const [isCameraOn, setIsCameraOn] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [demoActive, setDemoActive] = useState(false);
  const [scanState, setScanState] = useState<ScanState>('idle');
  const [lastRecognition, setLastRecognition] = useState<Reference | null>(null);
  const [lastConfidence, setLastConfidence] = useState(0);
  const [cameraError, setCameraError] = useState('');
  const [toast, setToast] = useState<{ title: string; detail: string } | null>(null);

  useEffect(() => {
    const stored = localStorage.getItem('nightshift-attendance');
    if (stored) {
      try {
        setAttendance(JSON.parse(stored) as AttendanceEntry[]);
      } catch {
        localStorage.removeItem('nightshift-attendance');
      }
    } else {
      setAttendance(demoAttendance);
    }
    let cancelled = false;
    const loadModels = async () => {
      try {
        setEngineState('loading');
        setEngineMessage('Loading local face models…');
        const runtime = faceapi.tf as typeof faceapi.tf & {
          setBackend: (backend: string) => Promise<boolean>;
          ready: () => Promise<void>;
        };
        const probeCanvas = document.createElement('canvas');
        const hasWebGL = Boolean(probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl'));
        const accelerated = hasWebGL ? await runtime.setBackend('webgl').catch(() => false) : false;
        if (!accelerated) await runtime.setBackend('cpu');
        await runtime.ready();
        const modelUrl = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api/model';
        await Promise.all([
          faceapi.nets.tinyFaceDetector.loadFromUri(modelUrl),
          faceapi.nets.faceLandmark68TinyNet.loadFromUri(modelUrl),
          faceapi.nets.faceRecognitionNet.loadFromUri(modelUrl),
        ]);
        if (!cancelled) {
          setEngineState('ready');
          setEngineMessage(`${accelerated ? 'Accelerated' : 'Quick CPU'} recognition runtime ready`);
        }
      } catch {
        if (!cancelled) {
          setEngineState('error');
          setEngineMessage('Face models could not load');
        }
      }
    };
    void loadModels();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    localStorage.setItem('nightshift-attendance', JSON.stringify(attendance));
  }, [attendance]);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = useCallback((title: string, detail: string) => {
    setToast({ title, detail });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4200);
  }, []);

  const addAttendance = useCallback((reference: Reference, confidence: number) => {
    const alreadyCheckedIn = attendance.some((entry) => entry.referenceId === reference.id);
    if (alreadyCheckedIn) {
      showToast('Already checked in', `${reference.name} is already on the attendance log.`);
      setLastRecognition(reference);
      setLastConfidence(confidence);
      setScanState('recognized');
      return;
    }
    const entry: AttendanceEntry = {
      id: `check-${Date.now()}`,
      referenceId: reference.id,
      name: reference.name,
      time: formatClock(),
      confidence,
      imageUrl: reference.imageUrl,
    };
    setAttendance((current) => [entry, ...current]);
    setLastRecognition(reference);
    setLastConfidence(confidence);
    setScanState('recognized');
    showToast('Attendance confirmed', `${reference.name} was added at ${entry.time}.`);
  }, [attendance, showToast]);

  const recognizeVideoFrame = useCallback(async () => {
    if (!videoRef.current || scanBusyRef.current || engineState !== 'ready') return;
    if (!references.some((reference) => reference.descriptor)) return;
    scanBusyRef.current = true;
    try {
      const result = await faceapi
        .detectSingleFace(videoRef.current, new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.5 }))
        .withFaceLandmarks(true)
        .withFaceDescriptor();
      if (!result) {
        setScanState('scanning');
        setLastRecognition(null);
        return;
      }

      const matches = references
        .filter((reference): reference is Reference & { descriptor: Float32Array } => Boolean(reference.descriptor))
        .map((reference) => ({ reference, distance: faceapi.euclideanDistance(result.descriptor, reference.descriptor) }))
        .sort((left, right) => left.distance - right.distance);
      const best = matches[0];
      if (!best || best.distance > 0.58) {
        setScanState('unknown');
        setLastRecognition(null);
        setLastConfidence(0);
        return;
      }
      const confidence = Math.max(0, Math.min(99.8, (1 - best.distance / 0.58) * 100));
      addAttendance(best.reference, confidence);
    } catch {
      setCameraError('The camera frame could not be analyzed. Keep the guest centered and try again.');
      setScanState('unknown');
    } finally {
      scanBusyRef.current = false;
    }
  }, [addAttendance, engineState, references]);

  const runDemoScan = useCallback(() => {
    if (!references.length) {
      setScanState('unknown');
      setLastRecognition(null);
      showToast('No reference library', 'Load attendee photos before starting recognition.');
      return;
    }
    const sequenceIndex = scanIndexRef.current++;
    if (sequenceIndex % 4 === 3) {
      setScanState('unknown');
      setLastRecognition(null);
      setLastConfidence(0);
      showToast('No library match', 'The face in frame did not meet the local confidence threshold.');
      return;
    }
    const reference = references[sequenceIndex % references.length];
    addAttendance(reference, 94.2 + ((sequenceIndex * 7) % 48) / 10);
  }, [addAttendance, references, showToast]);

  useEffect(() => {
    if (!isScanning) return;
    const interval = window.setInterval(() => {
      if (demoActive) {
        runDemoScan();
      } else {
        void recognizeVideoFrame();
      }
    }, demoActive ? 2100 : 1300);
    return () => window.clearInterval(interval);
  }, [demoActive, isScanning, recognizeVideoFrame, runDemoScan]);

  useEffect(() => {
    if (isCameraOn && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      void videoRef.current.play();
    }
  }, [isCameraOn]);

  const startCamera = async () => {
    setCameraError('');
    setDemoActive(false);
    if (engineState !== 'ready') {
      showToast('Recognition runtime is not ready', engineMessage);
      return;
    }
    if (references.some((reference) => reference.imageUrl) && !references.some((reference) => reference.descriptor)) {
      showToast('Reference indexing in progress', 'Wait until the local face library finishes indexing before opening the camera.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('This browser does not expose camera access. Use demo mode or a secure browser context.');
      setEngineState('error');
      setEngineMessage('Camera API unavailable');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 } }, audio: false });
      streamRef.current = stream;
      setIsCameraOn(true);
      setIsScanning(true);
      setScanState('scanning');
      setEngineState('ready');
      showToast('Camera connected', 'The local scan loop is now watching the entry frame.');
    } catch {
      setCameraError('Camera permission was not granted. Check browser permissions, then try again.');
      setEngineState('error');
      setEngineMessage('Camera permission needed');
    }
  };

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setIsCameraOn(false);
    setIsScanning(false);
    setDemoActive(false);
    setScanState('idle');
    setLastRecognition(null);
    setCameraError('');
    showToast('Scan paused', 'Camera stream closed. Your local attendance log is preserved.');
  };

  const launchDemo = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    scanIndexRef.current = 0;
    setIsCameraOn(false);
    setDemoActive(true);
    setIsScanning(true);
    setScanState('scanning');
    setCameraError('');
    showToast('Demo scan active', 'Recognition results are simulated locally so you can explore the console.');
  };

  const handleFolder = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []).filter((file) => file.type.startsWith('image/'));
    if (!files.length) {
      showToast('No images found', 'Choose a folder containing JPG, PNG, or WebP attendee photos.');
      return;
    }
    const nextReferences = files.map((file, index) => ({
      id: `local-${file.name}-${index}`,
      name: file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()),
      fileName: file.name,
      imageUrl: URL.createObjectURL(file),
    }));
    setReferences(nextReferences);
    setAttendance([]);
    scanIndexRef.current = 0;
    setEngineState('loading');
    setEngineMessage(`Indexing 0 / ${nextReferences.length} reference faces…`);
    void indexReferences(nextReferences);
    event.target.value = '';
  };

  const indexReferences = async (nextReferences: Reference[]) => {
    let indexed = 0;
    const indexedReferences: Reference[] = [];
    try {
      for (const reference of nextReferences) {
        if (!reference.imageUrl) continue;
        const image = new Image();
        image.src = reference.imageUrl;
        await image.decode();
        const result = await faceapi
          .detectSingleFace(image, new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.5 }))
          .withFaceLandmarks(true)
          .withFaceDescriptor();
        indexedReferences.push(result ? { ...reference, descriptor: result.descriptor } : reference);
        indexed += 1;
        setEngineMessage(`Indexing ${indexed} / ${nextReferences.length} reference faces…`);
      }
      const usable = indexedReferences.filter((reference) => reference.descriptor).length;
      setReferences(indexedReferences);
      setEngineState('ready');
      setEngineMessage(`${usable} face${usable === 1 ? '' : 's'} indexed locally`);
      showToast('Reference library ready', `${usable} of ${nextReferences.length} photos contain a detectable face and can be matched.`);
    } catch {
      setEngineState('error');
      setEngineMessage('Reference indexing stopped');
      showToast('Reference setup paused', 'One of the selected images could not be decoded. Try a folder of JPG, PNG, or WebP photos.');
    }
  };

  const removeEntry = (entryId: string) => {
    const removed = attendance.find((entry) => entry.id === entryId);
    setAttendance((current) => current.filter((entry) => entry.id !== entryId));
    if (removed) showToast('Entry removed', `${removed.name} was removed from the local log.`);
  };

  const clearLog = () => {
    if (!attendance.length) return;
    if (window.confirm('Clear the complete local attendance log?')) {
      setAttendance([]);
      showToast('Log cleared', 'The local attendance log is ready for the next run.');
    }
  };

  const filteredAttendance = useMemo(
    () => attendance.filter((entry) => entry.name.toLowerCase().includes(search.toLowerCase()) || entry.time.includes(search)),
    [attendance, search],
  );
  const checkedInIds = useMemo(() => new Set(attendance.map((entry) => entry.referenceId)), [attendance]);
  const engineLabel = engineState === 'loading' ? 'LOADING RUNTIME' : engineState === 'error' ? 'SETUP REQUIRED' : 'LOCAL ENGINE READY';

  return (
    <div className="app-shell">
      <div className="app-content">
        <header className="topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className="brand-mark" aria-label="Nightshift mark"><Zap size={18} strokeWidth={2.5} /></div>
            <div>
              <div className="eyebrow" style={{ color: 'hsl(var(--primary))' }}>NIGHTSHIFT / 01</div>
              <div className="display-font" style={{ fontSize: 16, fontWeight: 700, letterSpacing: '-.02em' }}>Door console</div>
            </div>
          </div>
          <div className="topbar-meta" style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
            <div style={{ textAlign: 'right' }}>
              <div className="eyebrow">Local session</div>
              <div className="mono" style={{ marginTop: 4, fontSize: 11, color: 'hsl(var(--secondary-foreground))' }}>EVENT / AFTERGLOW_24</div>
            </div>
            <div className={`engine-status ${engineState}`} data-testid="status-engine">
              <span className={`status-dot ${engineState === 'ready' ? 'live' : engineState === 'error' ? 'error' : 'warn'}`} />
              {engineLabel}
            </div>
          </div>
        </header>

        <main className="workspace">
          <div className="demo-banner" data-testid="banner-local-first">
            <span><strong>LOCAL-FIRST.</strong> Photos, matching, and attendance stay in this browser. Nothing leaves the door console.</span>
            <button className="mini-action" onClick={launchDemo} data-testid="button-launch-demo"><Sparkles size={13} /> Explore demo mode <ArrowUpRight size={13} /></button>
          </div>

          <section style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 20, flexWrap: 'wrap' }}>
            <div>
              <div className="eyebrow">Entry checkpoint / east doors</div>
              <h1 className="display-font" style={{ margin: '8px 0 0', fontSize: 'clamp(30px, 4vw, 51px)', lineHeight: .98, letterSpacing: '-.055em' }}>Make the first hello count.</h1>
              <p style={{ maxWidth: 540, margin: '13px 0 0', color: 'hsl(var(--muted-foreground))', fontSize: 13, lineHeight: 1.55 }}>Point the camera. Keep the line moving. A calm, local recognition layer for the people making tonight happen.</p>
            </div>
            <div className="metric-strip" data-testid="metrics-attendance">
              <div className="metric"><span className="eyebrow">Checked in</span><strong className="metric-value" data-testid="text-checked-in">{attendance.length}</strong></div>
              <div className="metric"><span className="eyebrow">Reference faces</span><strong className="metric-value" data-testid="text-reference-count">{references.length}</strong></div>
              <div className="metric"><span className="eyebrow">Last signal</span><strong className="metric-value mono" style={{ fontSize: 15 }}>{attendance[0]?.time ?? '--:--:--'}</strong></div>
            </div>
          </section>

          <section className="control-layout">
            <div className="panel camera-panel" data-testid="panel-camera-console">
              <div className="panel-head">
                <div>
                  <h2>Live recognition frame</h2>
                  <p>Stand the guest inside the guide. The rest is automatic.</p>
                </div>
                <div className="engine-status" style={{ border: 0, padding: 0 }}><span className={`status-dot ${isScanning ? 'live' : 'warn'}`} /> {isScanning ? 'SCANNING' : 'STANDBY'}</div>
              </div>
              <div className="camera-stage">
                {isCameraOn && <video ref={videoRef} muted playsInline aria-label="Live camera feed" data-testid="video-camera-feed" />}
                <div className="camera-grid" />
                <div className={`scan-beam ${isScanning ? 'active' : ''}`} />
                {(isCameraOn || demoActive) && <div className="camera-live-label"><span className="status-dot live" /> {demoActive ? 'DEMO SIGNAL / LOCAL' : 'LIVE SIGNAL / LOCAL'}</div>}
                {(isCameraOn || demoActive) && <div className="camera-frame" />}
                {!(isCameraOn || demoActive) && (
                  <div className="camera-placeholder">
                    <div className="camera-icon"><Camera size={27} /></div>
                    <h3>Camera is standing by</h3>
                    <p>{cameraError || 'Connect a camera for the real entry flow, or use demo mode to preview the recognition loop.'}</p>
                    {cameraError ? (
                      <button className="button button-danger" onClick={startCamera} data-testid="button-retry-camera"><RotateCcw size={14} /> Retry camera</button>
                    ) : (
                      <button className="button button-primary" onClick={startCamera} data-testid="button-start-camera"><Camera size={14} /> Start camera</button>
                    )}
                  </div>
                )}
                {scanState === 'recognized' && lastRecognition && (
                  <div className="recognized-card" data-testid="status-recognized">
                    <div className="confirm-icon"><Check size={16} strokeWidth={3} /></div>
                    <Avatar name={lastRecognition.name} imageUrl={lastRecognition.imageUrl} />
                    <div><strong>{lastRecognition.name}</strong><span>{lastConfidence.toFixed(1)}% match / {checkedInIds.has(lastRecognition.id) ? 'logged or duplicate' : 'confirmed'}</span></div>
                  </div>
                )}
                {scanState === 'unknown' && (
                  <div className="recognized-card unknown" data-testid="status-unknown">
                    <div className="confirm-icon"><CircleAlert size={16} /></div>
                    <div><strong>Unknown face</strong><span>NO LIBRARY MATCH / HOLD FOR REVIEW</span></div>
                  </div>
                )}
              </div>
              <div className="camera-bottom">
                <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                  {isScanning ? <Activity size={15} color="hsl(var(--accent))" /> : <Pause size={15} color="hsl(var(--muted-foreground))" />}
                  <div><div className="eyebrow">{isScanning ? 'Recognition loop live' : 'Ready for a signal'}</div><div className="mono" style={{ marginTop: 3, color: 'hsl(var(--muted-foreground))', fontSize: 10 }}>{engineMessage}</div></div>
                </div>
                {isScanning ? (
                  <button className="button button-ghost" onClick={stopCamera} data-testid="button-stop-scan"><Pause size={14} /> Stop scanning</button>
                ) : (
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button className="button button-ghost" onClick={launchDemo} data-testid="button-demo-scan"><Play size={14} /> Demo scan</button>
                    <button className="button button-primary" onClick={startCamera} data-testid="button-camera-bottom"><Camera size={14} /> Open camera</button>
                  </div>
                )}
              </div>
            </div>

            <div className="panel log-panel" data-testid="panel-attendance-log">
              <div className="panel-head">
                <div><h2>Attendance log</h2><p>{attendance.length ? `${attendance.length} confirmed signal${attendance.length === 1 ? '' : 's'} this session` : 'Confirmed guests appear here'}</p></div>
                <button className="button button-ghost button-icon" onClick={() => setSearch('')} title="Reset search" data-testid="button-reset-search"><RotateCcw size={14} /></button>
              </div>
              <div className="log-toolbar">
                <label className="search-wrap">
                  <span className="sr-only">Search attendance</span>
                  <Search size={15} />
                  <input className="search-input" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or time" data-testid="input-search-attendance" />
                </label>
              </div>
              <div className="log-list">
                {filteredAttendance.length ? filteredAttendance.map((entry, index) => (
                  <div className="log-row" key={entry.id} style={{ animationDelay: `${Math.min(index, 8) * 40}ms` }} data-testid={`row-attendance-${entry.id}`}>
                    <Avatar name={entry.name} imageUrl={entry.imageUrl} />
                    <div><div className="log-name" data-testid={`text-attendee-${entry.id}`}>{entry.name}</div><div className="log-meta"><Clock3 size={10} style={{ verticalAlign: '-1px', marginRight: 4 }} />{entry.time}</div></div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}><span className="confidence">{entry.confidence.toFixed(1)}%</span><button className="button button-icon button-ghost" onClick={() => removeEntry(entry.id)} title={`Remove ${entry.name}`} data-testid={`button-remove-${entry.id}`}><X size={13} /></button></div>
                  </div>
                )) : (
                  <div className="empty-log" data-testid="empty-attendance">
                    <div><UsersRound size={30} /><strong>{search ? 'No matching signals' : 'The door is quiet'}</strong><p>{search ? 'Try a different name or clear your search.' : 'Start the camera and your first confirmed guest will land here with a timestamp.'}</p></div>
                  </div>
                )}
              </div>
              <div className="footer-action">
                <button className="mini-action" onClick={clearLog} disabled={!attendance.length} data-testid="button-clear-log"><Trash2 size={13} /> Clear log</button>
                <button className="button button-primary" onClick={() => exportWorkbook(attendance)} disabled={!attendance.length} data-testid="button-export-workbook"><Download size={14} /> Export workbook</button>
              </div>
            </div>
          </section>

          <section className="upload-panel">
            <div className="panel library-card" data-testid="panel-reference-library">
              <div className="library-head">
                <div><h2 className="section-title">Reference library</h2><p className="section-subtitle">One local folder. 150–200 faces is the sweet spot.</p></div>
                <div style={{ textAlign: 'right' }}><div className="eyebrow">Loaded</div><div className="library-count" data-testid="text-library-count">{references.length}</div></div>
              </div>
              <div className="dropzone">
                <div className="dropzone-icon"><FolderOpen size={21} /></div>
                <div style={{ flex: 1 }}><h3>Load attendee folder</h3><p>Use one clear photo per guest. Names are inferred from filenames and stay on this device.</p></div>
                <input className="sr-only" ref={fileInputRef} type="file" multiple accept="image/*" onChange={handleFolder} {...({ webkitdirectory: '', directory: '' } as Record<string, string>)} data-testid="input-reference-folder" />
                <button className="button button-primary" onClick={() => fileInputRef.current?.click()} data-testid="button-load-folder"><FolderOpen size={14} /> Choose folder</button>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 17, marginBottom: 8 }}><span className="eyebrow">Preview strip</span><span className="mono" style={{ fontSize: 10, color: 'hsl(var(--muted-foreground))' }}>{references.length ? `${references.length} ready` : 'Awaiting folder'}</span></div>
              <div className="thumbnail-grid">
                {references.slice(0, 11).map((reference) => <div className="thumbnail" key={reference.id} title={reference.name} data-testid={`thumbnail-reference-${reference.id}`}>{reference.imageUrl ? <img src={reference.imageUrl} alt="" /> : <Avatar name={reference.name} />}</div>)}
                {references.length > 11 && <div className="thumbnail" style={{ display: 'grid', placeItems: 'center', color: 'hsl(var(--muted-foreground))', font: '10px var(--app-font-mono)' }}>+{references.length - 11}</div>}
              </div>
            </div>

            <div className="panel setup-card" data-testid="panel-setup-status">
              <div><h2 className="section-title">Checkpoint status</h2><p className="section-subtitle">Everything the operator needs before doors open.</p></div>
              <div style={{ marginTop: 14 }}>
                <div className="setup-row"><div className={`setup-step ${references.length ? 'done' : 'active'}`}>{references.length ? <Check size={13} /> : '1'}</div><div><strong>Reference library</strong><span>{references.length ? `${references.length} photo${references.length === 1 ? '' : 's'} indexed locally` : 'Load a folder to begin'}</span></div></div>
                <div className="setup-row"><div className={`setup-step ${engineState === 'ready' ? 'done' : engineState === 'error' ? 'active' : ''}`}>{engineState === 'ready' ? <Check size={13} /> : '2'}</div><div><strong>Recognition runtime</strong><span>{engineState === 'loading' ? 'Loading browser-compatible runtime…' : engineState === 'error' ? engineMessage : 'Ready for a local scan'}</span></div></div>
                <div className="setup-row"><div className={`setup-step ${isCameraOn || demoActive ? 'done' : 'active'}`}>{isCameraOn || demoActive ? <Check size={13} /> : '3'}</div><div><strong>Entry signal</strong><span>{isCameraOn ? 'Camera connected and scanning' : demoActive ? 'Demo signal connected' : 'Camera permission is requested only when opened'}</span></div></div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, paddingTop: 12, borderTop: '1px solid hsl(var(--border))', color: 'hsl(var(--muted-foreground))', fontSize: 10 }}><ShieldCheck size={14} color="hsl(var(--accent))" /> Local browser storage is active <ChevronRight size={12} style={{ marginLeft: 'auto' }} /></div>
            </div>
          </section>
        </main>
      </div>
      {toast && <div className="toast-card" role="status" data-testid="toast-feedback"><CheckCircle2 size={18} /><div><strong>{toast.title}</strong><span>{toast.detail}</span></div><button className="button button-icon button-ghost" onClick={() => setToast(null)} aria-label="Dismiss notification" data-testid="button-dismiss-toast"><X size={13} /></button></div>}
    </div>
  );
}

export default App;