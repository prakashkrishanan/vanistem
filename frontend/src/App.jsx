import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { analyzeDiagram, askQuestion, generateQuiz, getHealth, getLanguages } from "./api";
import DiagramGraph from "./components/DiagramGraph";
import { DEMO_STEM_DIAGRAM } from "./demoSample";
import {
  createSpeechRecognition,
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  speakText,
  stopSpeaking,
} from "./speech";

const FALLBACK_LANGUAGES = [
  { code: "ta-IN", name: "Tamil", native_name: "தமிழ்" },
  { code: "hi-IN", name: "Hindi", native_name: "हिन्दी" },
  { code: "kn-IN", name: "Kannada", native_name: "ಕನ್ನಡ" },
  { code: "te-IN", name: "Telugu", native_name: "తెలుగు" },
  { code: "ml-IN", name: "Malayalam", native_name: "മലയാളം" },
  { code: "en-IN", name: "English", native_name: "English" },
];
const QUICK_LANG_CODES = ["ta-IN", "hi-IN", "kn-IN", "te-IN", "ml-IN", "en-IN"];
const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5];
const THEME_ORDER = ["dark", "light", "high-contrast"];
const THEME_LABELS = { dark: "Dark Studio", light: "Light", "high-contrast": "High Contrast" };
const STORAGE_KEYS = {
  theme: "vanistem_theme",
  display: "vanistem_display",
  rate: "vanistem_rate",
  session: "vanistem_last_session",
};
const ANALYZING_STEPS = [
  "Reading diagram labels and visual layers…",
  "Mapping spatial relationships into a JSON graph…",
  "Generating TTS-friendly bilingual walkthrough…",
];

function safeReadStorage(key, fallback) {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

function safeReadSession() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEYS.session) || "null");
    return Array.isArray(parsed?.diagram?.nodes) ? parsed : null;
  } catch {
    return null;
  }
}

function cloneObj(value) {
  return JSON.parse(JSON.stringify(value));
}

function downloadFile(filename, content, mimeType) {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function slugify(value) {
  return (value || "vanistem-diagram").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function SampleStemArtwork() {
  const angles = [0, 45, 90, 135, 180, 225, 270, 315];
  return (
    <svg viewBox="0 0 280 200" className="sample-stem-svg" role="img" aria-label="Plant stem cross-section showing epidermis, cortex, vascular bundles, and pith">
      <circle cx="140" cy="100" r="82" fill="#0f3d2e" stroke="#4ade80" strokeWidth="6" />
      <circle cx="140" cy="100" r="68" fill="#166534" stroke="#86efac" strokeWidth="1.5" strokeDasharray="4 3" />
      {angles.map((deg) => (
        <g key={deg} transform={`translate(140, 100) rotate(${deg})`}>
          <ellipse cx="0" cy="-50" rx="11" ry="6" fill="#f59e0b" />
          <rect x="-10" y="-44" width="20" height="4" rx="2" fill="#38bdf8" />
          <ellipse cx="0" cy="-34" rx="9" ry="7" fill="#ec4899" />
        </g>
      ))}
      <circle cx="140" cy="100" r="21" fill="#1e293b" stroke="#94a3b8" strokeWidth="2" />
      <g fontSize="9.5" fontWeight="700" fill="currentColor" opacity="0.88">
        <line x1="218" y1="68" x2="232" y2="54" stroke="#4ade80" strokeWidth="1.4" />
        <text x="235" y="54">Epidermis</text>
        <line x1="196" y1="100" x2="226" y2="100" stroke="#86efac" strokeWidth="1.4" />
        <text x="229" y="103">Cortex</text>
        <line x1="140" y1="45" x2="54" y2="28" stroke="#f59e0b" strokeWidth="1.4" />
        <text x="6" y="31">Phloem</text>
        <line x1="130" y1="58" x2="56" y2="68" stroke="#38bdf8" strokeWidth="1.4" />
        <text x="4" y="71">Cambium</text>
        <line x1="126" y1="70" x2="54" y2="112" stroke="#ec4899" strokeWidth="1.4" />
        <text x="14" y="115">Xylem</text>
        <line x1="128" y1="108" x2="58" y2="152" stroke="#94a3b8" strokeWidth="1.4" />
        <text x="24" y="156">Pith</text>
      </g>
    </svg>
  );
}

const Icon = ({ children, size = 17 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);
const WaveIcon = () => <Icon size={20}><path d="M2 12h2M6 8v8M10 4v16M14 9v6M18 6v12M22 12h-1" /></Icon>;
const UploadIcon = () => <Icon size={24}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" /></Icon>;
const GraphIcon = () => <Icon><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><line x1="8.59" y1="13.51" x2="15.42" y2="17.49" /><line x1="15.41" y1="6.51" x2="8.59" y2="10.49" /></Icon>;
const ShieldIcon = () => <Icon><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="m9 12 2 2 4-4" /></Icon>;
const MicIcon = () => <Icon><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" /><path d="M19 10v2a7 7 0 0 1-14 0v-2" /><line x1="12" y1="19" x2="12" y2="22" /></Icon>;
const QuizIcon = () => <Icon><circle cx="12" cy="12" r="10" /><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" /><line x1="12" y1="17" x2="12.01" y2="17" /></Icon>;
const EditIcon = () => <Icon><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" /></Icon>;
const SparklesIcon = () => <Icon><path d="M12 3l1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3L12 3z" /></Icon>;

export default function App() {
  const initialSession = useMemo(() => safeReadSession(), []);

  const [theme, setTheme] = useState(() => {
    const s = safeReadStorage(STORAGE_KEYS.theme, "dark");
    return THEME_ORDER.includes(s) ? s : "dark";
  });
  const [displayMode, setDisplayMode] = useState(() => {
    const s = safeReadStorage(STORAGE_KEYS.display, "both");
    return ["both", "local", "english"].includes(s) ? s : "both";
  });
  const [speechRate, setSpeechRate] = useState(() => {
    const p = Number(safeReadStorage(STORAGE_KEYS.rate, "1"));
    return SPEED_OPTIONS.includes(p) ? p : 1;
  });

  const [health, setHealth] = useState(null);
  const [healthError, setHealthError] = useState("");
  const [languages, setLanguages] = useState(FALLBACK_LANGUAGES);
  const [selectedLang, setSelectedLang] = useState(initialSession?.diagram?.language_code || "ta-IN");

  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [isDragOver, setIsDragOver] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzingStep, setAnalyzingStep] = useState(0);
  const [analyzeError, setAnalyzeError] = useState("");

  const [diagram, setDiagram] = useState(initialSession?.diagram || null);
  const [draftSnapshot, setDraftSnapshot] = useState(initialSession?.draftSnapshot || initialSession?.diagram || null);
  const [isDemoSample, setIsDemoSample] = useState(Boolean(initialSession?.isDemoSample));
  const [isTeacherVerified, setIsTeacherVerified] = useState(Boolean(initialSession?.isTeacherVerified));
  const [verifiedAt, setVerifiedAt] = useState(initialSession?.verifiedAt || "");
  const [hasEdits, setHasEdits] = useState(Boolean(initialSession?.hasEdits));

  const [activeTab, setActiveTab] = useState("explore");
  const [selectedNodeId, setSelectedNodeId] = useState(initialSession?.diagram?.nodes?.[0]?.id || null);
  const [highlightedNodeIds, setHighlightedNodeIds] = useState([]);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [toast, setToast] = useState("");

  const [voices, setVoices] = useState([]);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [activeSpeechLabel, setActiveSpeechLabel] = useState("");
  const [speechNotice, setSpeechNotice] = useState("");
  const [tourActive, setTourActive] = useState(false);
  const [tourIndex, setTourIndex] = useState(0);
  const tourCancelRef = useRef(false);
  const tourTimerRef = useRef(null);
  const toastTimerRef = useRef(null);
  const recognitionRef = useRef(null);
  const [isListening, setIsListening] = useState(false);

  const [question, setQuestion] = useState("");
  const [askLang, setAskLang] = useState(initialSession?.diagram?.language_code || "ta-IN");
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState("");
  const [chatHistory, setChatHistory] = useState([]);

  const [quizLang, setQuizLang] = useState(initialSession?.diagram?.language_code || "ta-IN");
  const [numQuestions, setNumQuestions] = useState(5);
  const [loadingQuiz, setLoadingQuiz] = useState(false);
  const [quizError, setQuizError] = useState("");
  const [quiz, setQuiz] = useState(null);
  const [quizAnswers, setQuizAnswers] = useState({});
  const [quizSubmitted, setQuizSubmitted] = useState(false);

  const micSupported = isSpeechRecognitionSupported();
  const readyForStage2 = Boolean(diagram?.is_readable && diagram?.nodes?.length > 0);

  const showToast = useCallback((message) => {
    setToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(""), 2800);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try { localStorage.setItem(STORAGE_KEYS.theme, theme); } catch { /* ignore */ }
  }, [theme]);

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEYS.display, displayMode); } catch { /* ignore */ }
  }, [displayMode]);

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEYS.rate, String(speechRate)); } catch { /* ignore */ }
  }, [speechRate]);

  useEffect(() => {
    if (!diagram) return;
    try {
      localStorage.setItem(
        STORAGE_KEYS.session,
        JSON.stringify({ diagram, draftSnapshot, isDemoSample, isTeacherVerified, verifiedAt, hasEdits })
      );
    } catch { /* ignore */ }
  }, [diagram, draftSnapshot, isDemoSample, isTeacherVerified, verifiedAt, hasEdits]);

  useEffect(() => {
    let active = true;
    getHealth()
      .then((data) => { if (active) setHealth(data); })
      .catch((err) => { if (active) setHealthError(err.message); });
    getLanguages()
      .then((data) => { if (active && Array.isArray(data) && data.length > 0) setLanguages(data); })
      .catch(() => { /* keep fallback list */ });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!isSpeechSynthesisSupported()) return;
    const loadVoices = () => setVoices(window.speechSynthesis.getVoices());
    loadVoices();
    window.speechSynthesis.addEventListener("voiceschanged", loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener("voiceschanged", loadVoices);
      tourCancelRef.current = true;
      if (tourTimerRef.current) clearTimeout(tourTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      stopSpeaking();
      recognitionRef.current?.stop();
    };
  }, []);

  useEffect(() => {
    if (!selectedFile) { setPreviewUrl(""); return; }
    const url = URL.createObjectURL(selectedFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [selectedFile]);

  useEffect(() => {
    if (!analyzing) { setAnalyzingStep(0); return; }
    const t = setInterval(() => setAnalyzingStep((p) => (p + 1) % ANALYZING_STEPS.length), 1800);
    return () => clearInterval(t);
  }, [analyzing]);

  const langByCode = useMemo(() => Object.fromEntries(languages.map((l) => [l.code, l])), [languages]);
  const nodeById = useMemo(() => Object.fromEntries((diagram?.nodes || []).map((n) => [n.id, n])), [diagram]);
  const quickLanguages = useMemo(() => QUICK_LANG_CODES.map((c) => langByCode[c]).filter(Boolean), [langByCode]);
  const selectedNode = selectedNodeId ? nodeById[selectedNodeId] : null;
  const selectedNodeIndex = useMemo(() => (diagram?.nodes || []).findIndex((n) => n.id === selectedNodeId), [diagram, selectedNodeId]);
  const selectedNodeEdges = useMemo(
    () => (diagram?.edges || []).filter((e) => e.source_id === selectedNodeId || e.target_id === selectedNodeId),
    [diagram, selectedNodeId]
  );

  const stopAllSpeech = useCallback((notice = "") => {
    tourCancelRef.current = true;
    if (tourTimerRef.current) { clearTimeout(tourTimerRef.current); tourTimerRef.current = null; }
    stopSpeaking();
    setTourActive(false);
    setIsSpeaking(false);
    setActiveSpeechLabel("");
    if (notice) setSpeechNotice(notice);
  }, []);

  const handleSpeak = useCallback(
    ({ text, langCode, fallbackEnglishText = "", label = "Audio", onDone }) => {
      const outcome = speakText({
        text,
        langCode,
        languageName: langByCode[langCode]?.name || langCode,
        fallbackEnglishText,
        rate: speechRate,
        voices,
        onEnd: () => { setIsSpeaking(false); setActiveSpeechLabel(""); onDone?.(); },
        onError: () => {
          setIsSpeaking(false);
          setActiveSpeechLabel("");
          setTourActive(false);
          setSpeechNotice("Audio playback interrupted. Read the text directly or switch to English audio.");
        },
      });
      setSpeechNotice(outcome.message);
      setIsSpeaking(outcome.ok);
      setActiveSpeechLabel(outcome.ok ? label : "");
      return outcome.ok;
    },
    [langByCode, speechRate, voices]
  );

  const buildNodeNarration = useCallback((node) => {
    if (!node || !diagram) return { local: "", english: "" };
    const out = diagram.edges.filter((e) => e.source_id === node.id);
    const inc = diagram.edges.filter((e) => e.target_id === node.id);
    const enLinks = [
      ...out.map((e) => `${e.relationship_en} ${nodeById[e.target_id]?.label_en || e.target_id}`),
      ...inc.map((e) => `${nodeById[e.source_id]?.label_en || e.source_id} ${e.relationship_en} this part`),
    ];
    const localLinks = out.map((e) => e.relationship_local);
    return {
      local: `${node.label_local}. ${node.role_local}${localLinks.length ? `. ${localLinks.join(". ")}` : ""}`,
      english: `${node.label_en}, positioned at ${node.position_hint}. ${node.role_en}${enLinks.length ? ` Connections: ${enLinks.join("; ")}.` : ""}`,
    };
  }, [diagram, nodeById]);

  const handleSelectNode = useCallback((node, speakNow = true) => {
    if (!node || !diagram) return;
    if (tourActive) stopAllSpeech();
    setSelectedNodeId(node.id);
    setHighlightedNodeIds([]);
    if (speakNow) {
      const n = buildNodeNarration(node);
      const useEn = displayMode === "english";
      handleSpeak({ text: useEn ? n.english : n.local, langCode: useEn ? "en-IN" : diagram.language_code, fallbackEnglishText: n.english, label: node.label_en });
    }
  }, [buildNodeNarration, diagram, displayMode, handleSpeak, stopAllSpeech, tourActive]);

  const stepNode = useCallback((delta) => {
    if (!diagram?.nodes?.length) return;
    const len = diagram.nodes.length;
    const next = ((selectedNodeIndex >= 0 ? selectedNodeIndex : 0) + delta + len) % len;
    handleSelectNode(diagram.nodes[next], true);
  }, [diagram, selectedNodeIndex, handleSelectNode]);

  const startGuidedTour = useCallback((startIdx = 0) => {
    if (!diagram?.nodes?.length) return;
    stopAllSpeech();
    tourCancelRef.current = false;
    setTourActive(true);
    setHighlightedNodeIds([]);

    const playStep = (idx) => {
      if (tourCancelRef.current || idx >= diagram.nodes.length) {
        setTourActive(false); setIsSpeaking(false); setActiveSpeechLabel("");
        if (!tourCancelRef.current && idx >= diagram.nodes.length) showToast("Guided spatial tour completed");
        return;
      }
      const node = diagram.nodes[idx];
      setTourIndex(idx);
      setSelectedNodeId(node.id);
      const n = buildNodeNarration(node);
      const useEn = displayMode === "english";
      const ok = handleSpeak({
        text: useEn ? n.english : n.local,
        langCode: useEn ? "en-IN" : diagram.language_code,
        fallbackEnglishText: n.english,
        label: `Tour ${idx + 1}/${diagram.nodes.length}: ${node.label_en}`,
        onDone: () => {
          if (!tourCancelRef.current) tourTimerRef.current = setTimeout(() => playStep(idx + 1), 450);
        },
      });
      if (!ok) setTourActive(false);
    };
    playStep(startIdx);
  }, [buildNodeNarration, diagram, displayMode, handleSpeak, showToast, stopAllSpeech]);

  const cycleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = THEME_ORDER[(THEME_ORDER.indexOf(prev) + 1) % THEME_ORDER.length];
      showToast(`Theme: ${THEME_LABELS[next]}`);
      return next;
    });
  }, [showToast]);

  const toggleWalkthroughSpeech = useCallback(() => {
    if (!diagram) return;
    if (isSpeaking) { stopAllSpeech("Audio stopped."); return; }
    const useEn = displayMode === "english";
    handleSpeak({
      text: useEn ? diagram.walkthrough_en : diagram.walkthrough_local,
      langCode: useEn ? "en-IN" : diagram.language_code,
      fallbackEnglishText: diagram.walkthrough_en,
      label: useEn ? "Walkthrough (English)" : `Walkthrough (${diagram.language_name})`,
    });
  }, [diagram, displayMode, handleSpeak, isSpeaking, stopAllSpeech]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        if (showShortcuts) { setShowShortcuts(false); return; }
        if (isSpeaking || tourActive) stopAllSpeech("Audio stopped.");
        return;
      }
      const tag = document.activeElement?.tagName;
      const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || document.activeElement?.isContentEditable;
      if (!typing && e.key === "?") { e.preventDefault(); setShowShortcuts((p) => !p); return; }
      if (!e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "c") { e.preventDefault(); cycleTheme(); }
      else if (k === "l" && readyForStage2) { e.preventDefault(); toggleWalkthroughSpeech(); }
      else if (k === "1" && readyForStage2) { e.preventDefault(); setActiveTab("explore"); }
      else if (k === "2" && readyForStage2) { e.preventDefault(); setActiveTab("ask"); }
      else if (k === "3" && readyForStage2) { e.preventDefault(); setActiveTab("quiz"); }
      else if (k === "4" && readyForStage2) { e.preventDefault(); setActiveTab("teacher"); }
      else if (e.key === "ArrowRight" && readyForStage2) { e.preventDefault(); stepNode(1); }
      else if (e.key === "ArrowLeft" && readyForStage2) { e.preventDefault(); stepNode(-1); }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cycleTheme, isSpeaking, readyForStage2, showShortcuts, stepNode, stopAllSpeech, toggleWalkthroughSpeech, tourActive]);

  function resetStage2State(langCode) {
    setChatHistory([]); setAskError(""); setQuestion(""); setAskLang(langCode);
    setQuizLang(langCode); setQuiz(null); setQuizError(""); setQuizAnswers({}); setQuizSubmitted(false);
    setHighlightedNodeIds([]);
  }

  function loadValidatedFile(file) {
    setAnalyzeError("");
    if (!file) { setSelectedFile(null); return; }
    if (!["image/png", "image/jpeg", "image/jpg", "image/webp"].includes(file.type)) {
      setAnalyzeError("Upload a PNG, JPEG, or WebP diagram image."); setSelectedFile(null); return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setAnalyzeError("Image exceeds the 5 MB limit. Choose a smaller file."); setSelectedFile(null); return;
    }
    setSelectedFile(file);
  }

  async function handleAnalyze(e) {
    e.preventDefault();
    if (!selectedFile) { setAnalyzeError("Choose or drop a STEM diagram image first."); return; }
    stopAllSpeech(); setAnalyzing(true); setAnalyzeError("");
    try {
      const result = await analyzeDiagram(selectedFile, selectedLang);
      setDiagram(result); setDraftSnapshot(cloneObj(result)); setIsDemoSample(false);
      setIsTeacherVerified(false); setVerifiedAt(""); setHasEdits(false);
      setSelectedNodeId(result.nodes?.[0]?.id || null); setActiveTab("explore");
      resetStage2State(result.language_code);
      showToast(`Analyzed in ${result.language_name}`);
    } catch (err) {
      setAnalyzeError(err.message);
    } finally {
      setAnalyzing(false);
    }
  }

  function handleLoadDemoSample() {
    stopAllSpeech();
    const copy = cloneObj(DEMO_STEM_DIAGRAM);
    setSelectedFile(null); setAnalyzeError(""); setDiagram(copy); setDraftSnapshot(cloneObj(copy));
    setIsDemoSample(true); setIsTeacherVerified(true); setVerifiedAt("Verified demo sample"); setHasEdits(false);
    setSelectedLang(copy.language_code); setSelectedNodeId(copy.nodes?.[0]?.id || null);
    setActiveTab("explore"); resetStage2State(copy.language_code);
    showToast("Loaded verified Plant Stem (Tamil) demo");
  }

  function handleNewDiagram() {
    stopAllSpeech(); setDiagram(null); setDraftSnapshot(null); setIsDemoSample(false);
    setSelectedFile(null); setSelectedNodeId(null); setHighlightedNodeIds([]);
    setIsTeacherVerified(false); setVerifiedAt(""); setHasEdits(false);
    setChatHistory([]); setQuiz(null); setQuizAnswers({}); setQuizSubmitted(false); setSpeechNotice("");
    try { localStorage.removeItem(STORAGE_KEYS.session); } catch { /* ignore */ }
  }

  function markEdited() { setHasEdits(true); setIsTeacherVerified(false); setVerifiedAt(""); }
  function updateDiagramField(field, value) { setDiagram((p) => (p ? { ...p, [field]: value } : p)); markEdited(); }
  function updateNodeField(idx, field, value) {
    setDiagram((p) => (p ? { ...p, nodes: p.nodes.map((n, i) => (i === idx ? { ...n, [field]: value } : n)) } : p));
    markEdited();
  }
  function addNode() {
    setDiagram((p) => p ? {
      ...p,
      nodes: [...p.nodes, { id: `n${Date.now().toString().slice(-4)}`, label_en: "New Part", label_local: "புதிய பகுதி (New Part)", role_en: "Describe this component's function.", role_local: "இதன் பணியை உள்ளிடவும்.", position_hint: "specify location" }],
    } : p);
    markEdited(); showToast("Added new part to graph");
  }
  function deleteNode(nodeId) {
    setDiagram((p) => {
      if (!p || p.nodes.length <= 1) return p;
      const nodes = p.nodes.filter((n) => n.id !== nodeId);
      const edges = p.edges.filter((e) => e.source_id !== nodeId && e.target_id !== nodeId);
      if (selectedNodeId === nodeId) setSelectedNodeId(nodes[0]?.id || null);
      return { ...p, nodes, edges };
    });
    markEdited();
  }
  function updateEdgeField(idx, field, value) {
    setDiagram((p) => (p ? { ...p, edges: p.edges.map((e, i) => (i === idx ? { ...e, [field]: value } : e)) } : p));
    markEdited();
  }
  function addEdge() {
    setDiagram((p) => (!p || p.nodes.length < 2) ? p : {
      ...p,
      edges: [...p.edges, { source_id: p.nodes[0].id, target_id: p.nodes[1].id, relationship_en: "connects to", relationship_local: "இணைக்கப்பட்டுள்ளது" }],
    });
    markEdited();
  }
  function deleteEdge(idx) {
    setDiagram((p) => (p ? { ...p, edges: p.edges.filter((_, i) => i !== idx) } : p));
    markEdited();
  }
  function handleResetToDraft() {
    if (!draftSnapshot) return;
    setDiagram(cloneObj(draftSnapshot));
    setSelectedNodeId(draftSnapshot.nodes?.[0]?.id || null);
    setHasEdits(false); setIsTeacherVerified(false); setVerifiedAt("");
    showToast("Restored original AI extraction");
  }
  function handleToggleVerify() {
    if (isTeacherVerified) { setIsTeacherVerified(false); setVerifiedAt(""); showToast("Verification removed"); return; }
    const stamp = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
    setIsTeacherVerified(true); setVerifiedAt(`Verified at ${stamp}`); showToast("Graph marked as Teacher Verified");
  }

  function buildAccessibleSummaryText() {
    if (!diagram) return "";
    const parts = diagram.nodes.map((n, i) => `${i + 1}. ${n.label_en} (${n.label_local}) [${n.position_hint}]: ${n.role_en} | ${n.role_local}`).join("\n");
    const links = diagram.edges.map((e) => `- ${nodeById[e.source_id]?.label_en || e.source_id} -> ${e.relationship_en} -> ${nodeById[e.target_id]?.label_en || e.target_id} (${e.relationship_local})`).join("\n");
    return [
      `# ${diagram.title_en} — ${diagram.title_local}`,
      `Subject: ${diagram.subject} | Language: ${diagram.language_name} (${diagram.language_code})`,
      `Verification: ${isTeacherVerified ? `Teacher Verified (${verifiedAt || "yes"})` : "AI Draft"}`,
      "", "## Walkthrough (English)", diagram.walkthrough_en, "",
      `## Walkthrough (${diagram.language_name})`, diagram.walkthrough_local, "",
      "## Parts", parts, "", "## Spatial Connections", links || "None listed.",
    ].join("\n");
  }

  async function handleCopySummary() {
    const text = buildAccessibleSummaryText();
    try { await navigator.clipboard.writeText(text); showToast("Accessible summary copied to clipboard"); }
    catch { downloadFile(`${slugify(diagram?.title_en)}-summary.txt`, text, "text/plain"); showToast("Downloaded .txt summary"); }
  }
  function handleExportJson() {
    if (!diagram) return;
    downloadFile(
      `${slugify(diagram.title_en)}-${diagram.language_code}.json`,
      JSON.stringify({ ...diagram, meta: { teacher_verified: isTeacherVerified, verified_at: verifiedAt || null, exported_at: new Date().toISOString(), generator: "VaniSTEM" } }, null, 2),
      "application/json"
    );
    showToast("Verified JSON downloaded");
  }
  function handleExportStudyGuide() {
    if (!diagram) return;
    let md = buildAccessibleSummaryText();
    if (quiz?.questions?.length) {
      md += "\n\n## Self-Check Quiz\n" + quiz.questions.map((q, i) =>
        `### Q${i + 1}. ${q.question_en}\n${q.question_local}\n` +
        q.options_en.map((o, idx) => `- ${String.fromCharCode(65 + idx)}. ${o} (${q.options_local[idx]})${idx === q.correct_index ? " **[Correct]**" : ""}`).join("\n") +
        `\nExplanation: ${q.explanation_en}`
      ).join("\n\n");
    }
    downloadFile(`${slugify(diagram.title_en)}-study-guide.md`, md, "text/markdown;charset=utf-8");
    showToast("Study guide exported (.md)");
  }

  const suggestionPrompts = useMemo(() => {
    if (!diagram?.nodes?.length) return [];
    const n = diagram.nodes;
    const list = [];
    if (n.length >= 5) list.push({ label: `Spatial: Between ${n[2].label_en} & ${n[4].label_en}`, text: `Which layer lies between ${n[2].label_en} and ${n[4].label_en}, and what is its role?`, isTest: false });
    else if (n.length >= 2) list.push({ label: `Link: ${n[0].label_en} → ${n[1].label_en}`, text: `How does ${n[0].label_en} relate to ${n[1].label_en}?`, isTest: false });
    list.push({ label: `Locate: ${n[n.length - 1].label_en}`, text: `Where is ${n[n.length - 1].label_en} located and what is its function?`, isTest: false });
    const isBio = diagram.subject?.toLowerCase().includes("bio") || diagram.title_en?.toLowerCase().includes("stem");
    list.push({ label: "Anti-Hallucination Test", text: isBio ? "Where are the stomata and guard cells located in this diagram?" : "Where is the backup lithium battery and pricing label in this diagram?", isTest: true });
    return list;
  }, [diagram]);

  async function submitQuestion(rawQuestion) {
    if (!readyForStage2) return;
    const trimmed = (rawQuestion ?? question).trim();
    if (!trimmed) { setAskError("Type or speak a question about the diagram first."); return; }
    setChatHistory((prev) => [...prev, { id: `u-${Date.now()}`, role: "user", text: trimmed }]);
    setQuestion(""); setAsking(true); setAskError("");
    try {
      const result = await askQuestion(diagram, trimmed, askLang);
      setChatHistory((prev) => [...prev, { id: `a-${Date.now() + 1}`, role: "assistant", result }]);
      setHighlightedNodeIds(result.referenced_node_ids || []);
      if (result.referenced_node_ids?.length) setSelectedNodeId(result.referenced_node_ids[0]);
    } catch (err) {
      setAskError(err.message);
    } finally {
      setAsking(false);
    }
  }

  function handleVoiceInput() {
    if (!micSupported) return;
    if (isListening) { recognitionRef.current?.stop(); setIsListening(false); return; }
    const recognition = createSpeechRecognition(askLang);
    if (!recognition) return;
    recognitionRef.current = recognition;
    setAskError(""); setIsListening(true);
    setSpeechNotice(`Listening in ${langByCode[askLang]?.name || askLang}… speak your question.`);
    recognition.onresult = (ev) => {
      const t = ev.results?.[0]?.[0]?.transcript || "";
      if (t) { setQuestion((prev) => (prev ? `${prev} ${t}` : t)); showToast("Voice question captured"); }
    };
    recognition.onerror = (ev) => { setAskError(`Microphone issue (${ev.error}). You can type your question instead.`); setIsListening(false); };
    recognition.onend = () => setIsListening(false);
    recognition.start();
  }

  async function handleGenerateQuiz() {
    if (!readyForStage2) return;
    setLoadingQuiz(true); setQuizError(""); setQuiz(null); setQuizAnswers({}); setQuizSubmitted(false);
    try {
      const result = await generateQuiz(diagram, quizLang, Number(numQuestions));
      setQuiz(result); showToast(`Generated ${result.questions.length} bilingual questions`);
    } catch (err) {
      setQuizError(err.message);
    } finally {
      setLoadingQuiz(false);
    }
  }

  const answeredCount = useMemo(() => (quiz ? quiz.questions.filter((q, i) => quizAnswers[q.id || i] !== undefined).length : 0), [quiz, quizAnswers]);
  const quizScore = useMemo(() => (!quiz || !quizSubmitted ? 0 : quiz.questions.reduce((s, q, i) => s + (quizAnswers[q.id || i] === q.correct_index ? 1 : 0), 0)), [quiz, quizAnswers, quizSubmitted]);
  const ringCircumference = 2 * Math.PI * 34;
  const ringRatio = quiz?.questions?.length ? quizScore / quiz.questions.length : 0;
  const activeLangMeta = langByCode[selectedLang];

  return (
    <>
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <div className="app-shell">
        <header className="topbar">
          <div className="brand-group">
            <div className="brand-logo"><WaveIcon /></div>
            <div>
              <h1 className="brand-title">VaniSTEM</h1>
              <p className="brand-sub">Multimodal STEM accessibility • English &amp; 22 Indian languages</p>
            </div>
          </div>
          <div className="topbar-actions">
            {health ? (
              <span className="badge badge-success" title={`Fallback pool: ${(health.fallback_models || []).join(", ")}`}>
                <span className="pulse-dot" aria-hidden="true" />
                {health.model} • {health.supported_languages_count} langs
              </span>
            ) : healthError ? (
              <span className="badge badge-error">API Offline</span>
            ) : (
              <span className="badge">Connecting…</span>
            )}
            <div className="segmented" role="group" aria-label="Theme mode">
              {THEME_ORDER.map((mode) => (
                <button key={mode} type="button" className={theme === mode ? "active" : ""} aria-pressed={theme === mode} onClick={() => setTheme(mode)}>
                  {THEME_LABELS[mode]}
                </button>
              ))}
            </div>
            <button type="button" className="btn btn-icon" onClick={() => setShowShortcuts(true)} aria-label="Open keyboard shortcuts" title="Keyboard shortcuts (?)">?</button>
          </div>
        </header>

        <main id="main-content">
          {healthError && (
            <div className="alert alert-error" role="alert">
              <strong>Backend unreachable:</strong> {healthError}. Start FastAPI with <code>uvicorn main:app --reload</code>, or click <strong>Try Verified Sample</strong> below to explore the UI.
            </div>
          )}

          {!diagram && (
            <div className="fade-in">
              <section className="hero">
                <div className="hero-eyebrow"><SparklesIcon /> Built for blind &amp; low-vision learners across India</div>
                <h2>Turn every textbook diagram into an <span className="gradient-text">interactive audio tutor</span></h2>
                <p>Upload any NCERT or State Board diagram. VaniSTEM extracts a verified spatial graph, speaks naturally in regional Indian languages, flags absent parts instead of guessing, and lets teachers verify before students learn.</p>
                <div className="btn-row" style={{ justifyContent: "center", marginTop: "1.25rem" }}>
                  <button type="button" className="btn btn-primary btn-lg" onClick={handleLoadDemoSample}>
                    <SparklesIcon /> Try Verified Sample: Plant Stem (Tamil)
                  </button>
                </div>
              </section>

              <section className="feature-strip" aria-label="Core capabilities">
                <div className="feature-tile"><div className="feature-icon"><GraphIcon /></div><div><strong>Spatial JSON Graph</strong><span>Captures layers, order &amp; links standard alt-text misses</span></div></div>
                <div className="feature-tile"><div className="feature-icon"><ShieldIcon /></div><div><strong>Grounded Q&amp;A</strong><span>Cites visible nodes and flags missing concepts explicitly</span></div></div>
                <div className="feature-tile"><div className="feature-icon"><EditIcon /></div><div><strong>Teacher-in-the-Loop</strong><span>Edit regional script &amp; export verified JSON / worksheets</span></div></div>
                <div className="feature-tile"><div className="feature-icon"><MicIcon /></div><div><strong>Voice + Keyboard First</strong><span>High contrast, guided audio tour &amp; mic input</span></div></div>
              </section>

              <section className="card" aria-labelledby="upload-heading">
                <form onSubmit={handleAnalyze}>
                  <div className="grid-upload">
                    <div
                      className={`dropzone ${isDragOver ? "is-drag" : ""}`}
                      onDragOver={(e) => { e.preventDefault(); setIsDragOver(true); }}
                      onDragLeave={() => setIsDragOver(false)}
                      onDrop={(e) => { e.preventDefault(); setIsDragOver(false); loadValidatedFile(e.dataTransfer.files?.[0] || null); }}
                    >
                      <input id="diagram-file" type="file" accept="image/png,image/jpeg,image/webp" aria-label="Upload STEM diagram image (PNG, JPEG, or WebP, max 5 MB)" onChange={(e) => loadValidatedFile(e.target.files?.[0] || null)} />
                      {previewUrl ? (
                        <>
                          <img src={previewUrl} alt="Selected STEM diagram preview" />
                          <div className="file-meta">{selectedFile?.name} • {Math.round((selectedFile?.size || 0) / 1024)} KB • Drop or click to swap</div>
                        </>
                      ) : (
                        <>
                          <div className="dropzone-icon"><UploadIcon /></div>
                          <strong style={{ fontSize: "1.02rem" }}>Drop your diagram here or click to browse</strong>
                          <span className="muted" style={{ marginTop: "0.3rem" }}>Supports PNG, JPEG, or WebP up to 5 MB</span>
                        </>
                      )}
                    </div>

                    <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
                      <div>
                        <h2 id="upload-heading" style={{ marginBottom: "0.3rem" }}>Configure Analysis</h2>
                        <p className="muted" style={{ marginTop: 0 }}>Choose one of {languages.length} supported languages for narration, Q&amp;A, and quizzes.</p>
                        <div className="field">
                          <span style={{ fontSize: "0.88rem", fontWeight: 700 }}>Quick select</span>
                          <div className="chip-row" role="group" aria-label="Quick language select">
                            {quickLanguages.map((lang) => (
                              <button key={lang.code} type="button" className={`chip ${selectedLang === lang.code ? "active" : ""}`} onClick={() => setSelectedLang(lang.code)}>
                                {lang.native_name}
                              </button>
                            ))}
                          </div>
                        </div>
                        <div className="field">
                          <label htmlFor="target-lang">All {languages.length} languages</label>
                          <select id="target-lang" value={selectedLang} onChange={(e) => setSelectedLang(e.target.value)}>
                            {languages.map((lang) => (
                              <option key={lang.code} value={lang.code}>{lang.name} — {lang.native_name} ({lang.code})</option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div>
                        <button type="submit" className="btn btn-primary btn-lg" style={{ width: "100%" }} disabled={analyzing || !selectedFile}>
                          {analyzing ? "Analyzing Diagram…" : `Analyze in ${activeLangMeta?.name || selectedLang}`}
                        </button>
                        {analyzing && (
                          <div className="analyzing-bar" role="status" aria-live="polite">
                            <strong style={{ fontSize: "0.86rem" }}>{ANALYZING_STEPS[analyzingStep]}</strong>
                            <div className="shimmer-track"><div className="shimmer-fill" /></div>
                          </div>
                        )}
                        {analyzeError && <div className="alert alert-error" role="alert">{analyzeError}</div>}
                      </div>
                    </div>
                  </div>
                </form>
              </section>
            </div>
          )}

          {diagram && (
            <div className="fade-in">
              <section className="card">
                <div className="workspace-head">
                  <div>
                    <h2 className="workspace-title">
                      {displayMode === "english" ? diagram.title_en : <span lang={diagram.language_code}>{diagram.title_local}</span>}
                    </h2>
                    <div className="meta-row">
                      <span className="badge badge-accent">{diagram.subject || "STEM"}</span>
                      <span className="badge">{diagram.language_name} ({diagram.language_code})</span>
                      <span className="badge">{diagram.nodes.length} parts • {diagram.edges.length} links</span>
                      {isTeacherVerified ? (
                        <span className="badge badge-success">✓ Teacher Verified{verifiedAt ? ` • ${verifiedAt}` : ""}</span>
                      ) : (
                        <span className="badge badge-warn">{hasEdits ? "Edited Draft" : "AI Draft"}</span>
                      )}
                      {isDemoSample && <span className="badge">Interactive Demo Sample</span>}
                    </div>
                  </div>
                  <div className="btn-row">
                    <div className="segmented" role="group" aria-label="Script display mode">
                      {[["both", "Both"], ["local", diagram.language_name], ["english", "English"]].map(([key, label]) => (
                        <button key={key} type="button" className={displayMode === key ? "active" : ""} aria-pressed={displayMode === key} onClick={() => setDisplayMode(key)}>
                          {label}
                        </button>
                      ))}
                    </div>
                    <button type="button" className="btn btn-sm" onClick={handleNewDiagram}>+ New Diagram</button>
                  </div>
                </div>

                {!diagram.is_readable ? (
                  <div className="alert alert-warn" role="alert">
                    <strong>Image unclear:</strong> {diagram.quality_note_en}
                    <div lang={diagram.language_code} style={{ marginTop: "0.3rem" }}>{diagram.quality_note_local}</div>
                  </div>
                ) : (
                  <div className="row-between">
                    <div className="btn-row">
                      <button type="button" className="btn btn-primary btn-sm" onClick={toggleWalkthroughSpeech}>
                        <WaveIcon /> {isSpeaking ? "Stop Audio" : "Listen Walkthrough"}
                      </button>
                      <button type="button" className="btn btn-sm" onClick={() => (tourActive ? stopAllSpeech() : startGuidedTour(0))}>
                        {tourActive ? `Stop Tour (${tourIndex + 1}/${diagram.nodes.length})` : "Start Guided Tour"}
                      </button>
                      <button type="button" className="btn btn-sm" onClick={() => stepNode(-1)} aria-label="Previous diagram part">← Prev</button>
                      <button type="button" className="btn btn-sm" onClick={() => stepNode(1)} aria-label="Next diagram part">Next →</button>
                    </div>
                    <div className="btn-row">
                      <span className="muted" style={{ fontWeight: 700 }}>Speed</span>
                      <div className="segmented" role="group" aria-label="Speech speed">
                        {SPEED_OPTIONS.map((rate) => (
                          <button key={rate} type="button" className={speechRate === rate ? "active" : ""} aria-pressed={speechRate === rate} onClick={() => setSpeechRate(rate)}>
                            {rate}x
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
                {speechNotice && <p className="muted" role="status" aria-live="polite" style={{ margin: "0.7rem 0 0" }}>{speechNotice}</p>}
              </section>

              {readyForStage2 && (
                <nav className="tabbar" aria-label="Workspace views">
                  <button type="button" className={`tab-btn ${activeTab === "explore" ? "active" : ""}`} onClick={() => setActiveTab("explore")}><GraphIcon /> Explore &amp; Graph <span className="tab-count">{diagram.nodes.length}</span></button>
                  <button type="button" className={`tab-btn ${activeTab === "ask" ? "active" : ""}`} onClick={() => setActiveTab("ask")}><MicIcon /> Ask Tutor <span className="tab-count">{chatHistory.filter((m) => m.role === "assistant").length}</span></button>
                  <button type="button" className={`tab-btn ${activeTab === "quiz" ? "active" : ""}`} onClick={() => setActiveTab("quiz")}><QuizIcon /> Self-Check Quiz {quiz && <span className="tab-count">{quiz.questions.length}</span>}</button>
                  <button type="button" className={`tab-btn ${activeTab === "teacher" ? "active" : ""}`} onClick={() => setActiveTab("teacher")}><EditIcon /> Teacher Review</button>
                </nav>
              )}

              {readyForStage2 && activeTab === "explore" && (
                <div className="fade-in">
                  {tourActive && selectedNode && (
                    <div className="tour-banner" role="status" aria-live="polite">
                      <div><strong>Guided Spatial Tour ({tourIndex + 1}/{diagram.nodes.length}):</strong> {selectedNode.label_en} — {selectedNode.position_hint}</div>
                      <button type="button" className="btn btn-sm" onClick={() => stopAllSpeech("Tour paused.")}>Stop Tour</button>
                    </div>
                  )}
                  <div className="grid-explore">
                    <section className="card" aria-labelledby="graph-heading">
                      <div className="row-between" style={{ marginBottom: "0.65rem" }}>
                        <h3 id="graph-heading" style={{ margin: 0 }}>Interactive Knowledge Graph</h3>
                        {highlightedNodeIds.length > 0 && <button type="button" className="btn btn-sm" onClick={() => setHighlightedNodeIds([])}>Clear Highlights</button>}
                      </div>
                      <p className="muted" style={{ marginTop: 0 }}>Click any node (or press Tab + Enter) to highlight its spatial neighbors and hear its role aloud.</p>
                      <DiagramGraph nodes={diagram.nodes} edges={diagram.edges} selectedNodeId={selectedNodeId} highlightedNodeIds={highlightedNodeIds} displayMode={displayMode} onSelectNode={(node) => handleSelectNode(node, true)} />
                      <div className="card-subtle" style={{ marginTop: "1rem" }}>
                        <div className="row-between" style={{ marginBottom: "0.45rem" }}>
                          <strong>Audio Walkthrough Transcript</strong>
                          <button type="button" className="btn btn-sm" onClick={handleCopySummary}>Copy Alt Summary</button>
                        </div>
                        {displayMode !== "english" && <p lang={diagram.language_code} style={{ margin: "0 0 0.65rem" }}>{diagram.walkthrough_local}</p>}
                        {displayMode !== "local" && <p className={displayMode === "both" ? "muted" : ""} lang="en" style={{ margin: 0 }}>{diagram.walkthrough_en}</p>}
                      </div>
                    </section>

                    <aside className="card" aria-labelledby="inspector-heading">
                      <h3 id="inspector-heading" style={{ marginBottom: "0.65rem" }}>Part Inspector</h3>
                      {previewUrl ? (
                        <img src={previewUrl} alt={diagram.title_en} className="preview-thumb" style={{ marginBottom: "0.9rem" }} />
                      ) : isDemoSample ? (
                        <div className="card-subtle" style={{ marginBottom: "0.9rem", padding: "0.5rem" }}><SampleStemArtwork /></div>
                      ) : null}
                      {selectedNode ? (
                        <div>
                          <span className="badge badge-accent">{selectedNode.position_hint}</span>
                          <h4 style={{ margin: "0.6rem 0 0.25rem", fontSize: "1.15rem" }}>
                            {displayMode !== "english" ? <span lang={diagram.language_code}>{selectedNode.label_local}</span> : selectedNode.label_en}
                          </h4>
                          {displayMode === "both" && <div className="muted" style={{ marginBottom: "0.5rem" }}>{selectedNode.label_en}</div>}
                          {displayMode !== "english" && <p lang={diagram.language_code} style={{ margin: "0.4rem 0" }}>{selectedNode.role_local}</p>}
                          {displayMode !== "local" && <p className={displayMode === "both" ? "muted" : ""} lang="en" style={{ margin: "0.3rem 0 0.75rem" }}>{selectedNode.role_en}</p>}
                          <button type="button" className="btn btn-primary btn-sm" onClick={() => handleSelectNode(selectedNode, true)}><WaveIcon /> Speak Part &amp; Neighbors</button>
                          <h4 style={{ margin: "1rem 0 0.45rem", fontSize: "0.92rem" }}>Direct Connections ({selectedNodeEdges.length})</h4>
                          {selectedNodeEdges.length === 0 ? <p className="muted">No links connected to this part.</p> : selectedNodeEdges.map((edge, idx) => (
                            <div className="edge-item active" key={`${edge.source_id}-${edge.target_id}-${idx}`}>
                              <strong style={{ fontSize: "0.84rem" }}>{nodeById[edge.source_id]?.label_en || edge.source_id} → {edge.relationship_en} → {nodeById[edge.target_id]?.label_en || edge.target_id}</strong>
                              {displayMode !== "english" && <span lang={diagram.language_code} className="muted">{edge.relationship_local}</span>}
                            </div>
                          ))}
                        </div>
                      ) : <p className="muted">Select any node on the graph to inspect it.</p>}
                    </aside>
                  </div>

                  <section className="card">
                    <h3 style={{ marginBottom: "0.3rem" }}>All Extracted Parts</h3>
                    <div className="node-cards">
                      {diagram.nodes.map((node, idx) => (
                        <button key={node.id} type="button" className={`node-card ${selectedNodeId === node.id ? "active" : ""}`} onClick={() => handleSelectNode(node, true)}>
                          <div>
                            <span className="node-card-num">{idx + 1}</span>
                            <strong>{displayMode === "english" ? node.label_en : <span lang={diagram.language_code}>{node.label_local}</span>}</strong>
                          </div>
                          <div className="muted" style={{ marginTop: "0.3rem" }}>{node.position_hint}</div>
                        </button>
                      ))}
                    </div>
                  </section>
                </div>
              )}

              {readyForStage2 && activeTab === "ask" && (
                <section className="card fade-in" aria-labelledby="ask-heading">
                  <div className="row-between" style={{ marginBottom: "0.65rem" }}>
                    <div>
                      <h3 id="ask-heading" style={{ margin: 0 }}>Ask the Verified Graph (Grounded Q&amp;A)</h3>
                      <p className="muted" style={{ margin: "0.2rem 0 0" }}>Answers strictly from extracted nodes and links. Absent concepts are flagged explicitly.</p>
                    </div>
                    <select aria-label="Answer language" value={askLang} onChange={(e) => setAskLang(e.target.value)} style={{ width: "auto", minWidth: "200px" }}>
                      {languages.map((l) => <option key={l.code} value={l.code}>{l.name} — {l.native_name}</option>)}
                    </select>
                  </div>

                  <div className="chip-row" style={{ marginBottom: "0.9rem" }}>
                    {suggestionPrompts.map((chip) => (
                      <button key={chip.label} type="button" className="chip" onClick={() => submitQuestion(chip.text)} disabled={asking}>
                        {chip.isTest ? "🛡 " : "✦ "}{chip.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid-explore">
                    <div>
                      <div className="chat-thread" aria-live="polite">
                        {chatHistory.length === 0 ? (
                          <div className="chat-empty">
                            <strong>No questions yet</strong>
                            <p className="muted" style={{ marginBottom: 0 }}>Try a prompt chip above—including the <strong>Anti-Hallucination Test</strong>—or ask via microphone.</p>
                          </div>
                        ) : chatHistory.map((msg) => msg.role === "user" ? (
                          <div className="chat-msg chat-user" key={msg.id}>{msg.text}</div>
                        ) : (
                          <div className="chat-msg chat-bot" key={msg.id}>
                            <div className="row-between" style={{ marginBottom: "0.45rem" }}>
                              <span className={`badge ${msg.result.in_diagram ? "badge-success" : "badge-warn"}`}>
                                {msg.result.in_diagram ? "✓ Grounded in diagram" : "⚠ Not shown in diagram"}
                              </span>
                              <div className="btn-row">
                                <button type="button" className="btn btn-sm" onClick={() => handleSpeak({ text: displayMode === "english" ? msg.result.answer_en : msg.result.answer_local, langCode: displayMode === "english" ? "en-IN" : msg.result.language_code, fallbackEnglishText: msg.result.answer_en, label: "Q&A Answer" })}>Listen</button>
                                {msg.result.referenced_node_ids?.length > 0 && (
                                  <button type="button" className="btn btn-sm" onClick={() => { setHighlightedNodeIds(msg.result.referenced_node_ids); setSelectedNodeId(msg.result.referenced_node_ids[0]); setActiveTab("explore"); }}>Show on Graph</button>
                                )}
                              </div>
                            </div>
                            {displayMode !== "english" && <p lang={msg.result.language_code} style={{ margin: "0 0 0.35rem" }}>{msg.result.answer_local}</p>}
                            {displayMode !== "local" && <p className={displayMode === "both" ? "muted" : ""} lang="en" style={{ margin: 0 }}>{msg.result.answer_en}</p>}
                            {msg.result.referenced_node_ids?.length > 0 && (
                              <div className="chip-row" style={{ marginTop: "0.55rem" }}>
                                {msg.result.referenced_node_ids.map((id) => <span className="badge badge-accent" key={id}>{nodeById[id]?.label_en || id}</span>)}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                      {askError && <div className="alert alert-error" role="alert">{askError}</div>}
                      <form onSubmit={(e) => { e.preventDefault(); submitQuestion(question); }} style={{ marginTop: "0.75rem" }}>
                        <div className="field">
                          <label htmlFor="question-input" className="sr-only">Ask a question about the diagram</label>
                          <input id="question-input" type="text" placeholder="Ask about a layer, connection, or flow direction…" value={question} onChange={(e) => setQuestion(e.target.value)} />
                        </div>
                        <div className="btn-row">
                          <button type="submit" className="btn btn-primary" disabled={asking}>{asking ? "Checking Graph…" : "Ask Tutor"}</button>
                          <button type="button" className={`btn ${isListening ? "btn-listening" : ""}`} onClick={handleVoiceInput} disabled={!micSupported}><MicIcon /> {isListening ? "Listening…" : "Speak Question"}</button>
                          {chatHistory.length > 0 && <button type="button" className="btn btn-sm" onClick={() => { setChatHistory([]); setHighlightedNodeIds([]); }}>Clear Chat</button>}
                        </div>
                      </form>
                    </div>

                    <div className="card-subtle">
                      <strong style={{ display: "block", marginBottom: "0.4rem" }}>Live Grounding Map</strong>
                      <p className="muted" style={{ marginTop: 0 }}>Green halos mark exact nodes cited by the latest answer.</p>
                      <DiagramGraph nodes={diagram.nodes} edges={diagram.edges} selectedNodeId={selectedNodeId} highlightedNodeIds={highlightedNodeIds} displayMode="english" compact onSelectNode={(node) => handleSelectNode(node, true)} />
                    </div>
                  </div>
                </section>
              )}

              {readyForStage2 && activeTab === "quiz" && (
                <section className="card fade-in" aria-labelledby="quiz-heading">
                  <div className="row-between" style={{ marginBottom: "0.75rem" }}>
                    <div>
                      <h3 id="quiz-heading" style={{ margin: 0 }}>Interactive Comprehension Quiz</h3>
                      <p className="muted" style={{ margin: "0.2rem 0 0" }}>Spatial and relationship questions generated from your verified diagram graph.</p>
                    </div>
                    <div className="btn-row">
                      <select aria-label="Number of questions" value={numQuestions} onChange={(e) => setNumQuestions(Number(e.target.value))} style={{ width: "auto" }}>
                        {[3, 4, 5, 6, 7, 8, 9, 10].map((n) => <option key={n} value={n}>{n} questions</option>)}
                      </select>
                      <select aria-label="Quiz language" value={quizLang} onChange={(e) => setQuizLang(e.target.value)} style={{ width: "auto", minWidth: "170px" }}>
                        {languages.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
                      </select>
                      <button type="button" className="btn btn-primary" onClick={handleGenerateQuiz} disabled={loadingQuiz}>{loadingQuiz ? "Generating…" : quiz ? "Regenerate" : "Generate Quiz"}</button>
                    </div>
                  </div>
                  {quizError && <div className="alert alert-error" role="alert">{quizError}</div>}
                  {!quiz && !loadingQuiz && (
                    <div className="chat-empty">
                      <strong>Ready to test understanding?</strong>
                      <p className="muted" style={{ marginBottom: 0 }}>Click <strong>Generate Quiz</strong> to create bilingual multiple-choice questions with audio readout.</p>
                    </div>
                  )}
                  {quiz && (
                    <div>
                      <div className="row-between">
                        <span className="muted" style={{ fontWeight: 700 }}>Answered {answeredCount} of {quiz.questions.length}</span>
                        {quizSubmitted && <span className="badge badge-success">Score: {quizScore}/{quiz.questions.length}</span>}
                      </div>
                      <div className="quiz-progress-track"><div className="quiz-progress-fill" style={{ width: `${(answeredCount / quiz.questions.length) * 100}%` }} /></div>
                      {quiz.questions.map((q, qIdx) => {
                        const qKey = q.id || qIdx;
                        const chosen = quizAnswers[qKey];
                        const isCorrect = chosen === q.correct_index;
                        return (
                          <fieldset className="quiz-card" key={qKey}>
                            <legend>Q{qIdx + 1}. {displayMode === "english" ? q.question_en : <span lang={quiz.language_code}>{q.question_local}</span>}</legend>
                            <div className="row-between" style={{ marginBottom: "0.75rem" }}>
                              {displayMode === "both" ? <span className="muted" lang="en">{q.question_en}</span> : <span />}
                              <button type="button" className="btn btn-sm" onClick={() => handleSpeak({
                                text: displayMode === "english" ? `${q.question_en}. ${q.options_en.map((o, i) => `Option ${String.fromCharCode(65 + i)}: ${o}`).join(". ")}` : `${q.question_local}. ${q.options_local.map((o, i) => `Option ${String.fromCharCode(65 + i)}: ${o}`).join(". ")}`,
                                langCode: displayMode === "english" ? "en-IN" : quiz.language_code,
                                fallbackEnglishText: `${q.question_en}. ${q.options_en.map((o, i) => `Option ${String.fromCharCode(65 + i)}: ${o}`).join(". ")}`,
                                label: `Question ${qIdx + 1}`,
                              })}>Listen</button>
                            </div>
                            {q.options_local.map((optLocal, optIdx) => {
                              const isSelected = chosen === optIdx;
                              let cls = isSelected ? "selected" : "";
                              if (quizSubmitted) cls = optIdx === q.correct_index ? "correct" : isSelected ? "incorrect" : "";
                              return (
                                <label className={`quiz-option ${cls}`} key={`${qKey}-${optIdx}`}>
                                  <input type="radio" className="sr-only" name={`quiz-${qKey}`} checked={isSelected} disabled={quizSubmitted} onChange={() => setQuizAnswers((p) => ({ ...p, [qKey]: optIdx }))} />
                                  <span className="opt-letter">{String.fromCharCode(65 + optIdx)}</span>
                                  <span>
                                    {displayMode !== "english" && <span lang={quiz.language_code}>{optLocal}</span>}{" "}
                                    {displayMode !== "local" && <span className={displayMode === "both" ? "muted" : ""} lang="en">{displayMode === "both" ? `(${q.options_en[optIdx]})` : q.options_en[optIdx]}</span>}
                                    {quizSubmitted && optIdx === q.correct_index && <strong> — ✓ Correct</strong>}
                                    {quizSubmitted && isSelected && optIdx !== q.correct_index && <strong> — ✗ Your choice</strong>}
                                  </span>
                                </label>
                              );
                            })}
                            {quizSubmitted && (
                              <div className={`alert ${isCorrect ? "alert-success" : "alert-warn"}`}>
                                <div className="row-between">
                                  <strong>{isCorrect ? "✓ Correct!" : "Review this part:"}</strong>
                                  <button type="button" className="btn btn-sm" onClick={() => handleSpeak({ text: displayMode === "english" ? q.explanation_en : q.explanation_local, langCode: displayMode === "english" ? "en-IN" : quiz.language_code, fallbackEnglishText: q.explanation_en, label: `Q${qIdx + 1} Explanation` })}>Listen Explanation</button>
                                </div>
                                {displayMode !== "english" && <div lang={quiz.language_code}>{q.explanation_local}</div>}
                                {displayMode !== "local" && <div className="muted" lang="en">{q.explanation_en}</div>}
                              </div>
                            )}
                          </fieldset>
                        );
                      })}
                      <div className="btn-row">
                        {!quizSubmitted ? (
                          <button type="button" className="btn btn-primary btn-lg" disabled={answeredCount === 0} onClick={() => { setQuizSubmitted(true); showToast("Quiz graded"); }}>Submit Quiz ({answeredCount}/{quiz.questions.length})</button>
                        ) : (
                          <button type="button" className="btn" onClick={() => { setQuizAnswers({}); setQuizSubmitted(false); }}>Retry Quiz</button>
                        )}
                      </div>
                      {quizSubmitted && (
                        <div className="score-banner" role="status" aria-live="polite">
                          <div className="score-ring-wrap">
                            <svg width="88" height="88" viewBox="0 0 88 88" aria-hidden="true">
                              <circle cx="44" cy="44" r="34" fill="none" stroke="rgba(148,163,184,0.28)" strokeWidth="9" />
                              <circle cx="44" cy="44" r="34" fill="none" stroke="var(--success)" strokeWidth="9" strokeLinecap="round" strokeDasharray={ringCircumference} strokeDashoffset={ringCircumference * (1 - ringRatio)} transform="rotate(-90 44 44)" />
                            </svg>
                            <div className="score-ring-label">{Math.round(ringRatio * 100)}%</div>
                          </div>
                          <div>
                            <h4 style={{ margin: 0, fontSize: "1.2rem" }}>You scored {quizScore} out of {quiz.questions.length}</h4>
                            <p className="muted" style={{ margin: "0.25rem 0 0" }}>{ringRatio >= 0.8 ? "Strong grasp of spatial structure and relationships." : "Replay the Guided Spatial Tour on the Explore tab to reinforce the layers."}</p>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </section>
              )}

              {readyForStage2 && activeTab === "teacher" && (
                <section className="card fade-in" aria-labelledby="teacher-heading">
                  <div className="row-between" style={{ marginBottom: "0.85rem" }}>
                    <div>
                      <h3 id="teacher-heading" style={{ margin: 0 }}>Teacher Verify, Edit &amp; Export</h3>
                      <p className="muted" style={{ margin: "0.2rem 0 0" }}>Edits immediately update the graph, Q&amp;A grounding, and quiz generator.</p>
                    </div>
                    <div className="btn-row">
                      <button type="button" className="btn btn-primary btn-sm" onClick={handleToggleVerify}>{isTeacherVerified ? "Remove Verification" : "Mark as Teacher Verified"}</button>
                      {hasEdits && draftSnapshot && <button type="button" className="btn btn-sm" onClick={handleResetToDraft}>Reset to AI Draft</button>}
                    </div>
                  </div>
                  <div className="card-subtle" style={{ marginBottom: "1rem" }}>
                    <div className="row-between">
                      <strong>Export Accessible Materials</strong>
                      <div className="btn-row">
                        <button type="button" className="btn btn-sm" onClick={handleExportJson}>Download JSON</button>
                        <button type="button" className="btn btn-sm" onClick={handleExportStudyGuide}>Export Study Guide (.md)</button>
                        <button type="button" className="btn btn-sm" onClick={handleCopySummary}>Copy Alt Summary</button>
                        <button type="button" className="btn btn-sm" onClick={() => window.print()}>Print / Large-Print PDF</button>
                      </div>
                    </div>
                  </div>

                  <div className="grid-2">
                    <div className="field"><label htmlFor="edit-title-local">Title ({diagram.language_name})</label><input id="edit-title-local" type="text" lang={diagram.language_code} value={diagram.title_local} onChange={(e) => updateDiagramField("title_local", e.target.value)} /></div>
                    <div className="field"><label htmlFor="edit-title-en">Title (English)</label><input id="edit-title-en" type="text" value={diagram.title_en} onChange={(e) => updateDiagramField("title_en", e.target.value)} /></div>
                  </div>
                  <div className="field"><label htmlFor="edit-walkthrough-local">Walkthrough ({diagram.language_name})</label><textarea id="edit-walkthrough-local" lang={diagram.language_code} value={diagram.walkthrough_local} onChange={(e) => updateDiagramField("walkthrough_local", e.target.value)} /></div>
                  <div className="field"><label htmlFor="edit-walkthrough-en">Walkthrough (English)</label><textarea id="edit-walkthrough-en" value={diagram.walkthrough_en} onChange={(e) => updateDiagramField("walkthrough_en", e.target.value)} /></div>

                  <div className="row-between" style={{ margin: "1rem 0 0.55rem" }}>
                    <h4 style={{ margin: 0 }}>Parts ({diagram.nodes.length})</h4>
                    <button type="button" className="btn btn-sm" onClick={addNode}>+ Add Part</button>
                  </div>
                  {diagram.nodes.map((node, idx) => (
                    <div className="edit-grid" key={node.id}>
                      <div className="field" style={{ marginBottom: 0 }}><label htmlFor={`nl-${node.id}`}>Label ({diagram.language_name})</label><input id={`nl-${node.id}`} type="text" lang={diagram.language_code} value={node.label_local} onChange={(e) => updateNodeField(idx, "label_local", e.target.value)} /></div>
                      <div className="field" style={{ marginBottom: 0 }}><label htmlFor={`ne-${node.id}`}>Label (English)</label><input id={`ne-${node.id}`} type="text" value={node.label_en} onChange={(e) => updateNodeField(idx, "label_en", e.target.value)} /></div>
                      <div className="field" style={{ marginBottom: 0 }}><label htmlFor={`np-${node.id}`}>Position hint</label><input id={`np-${node.id}`} type="text" value={node.position_hint} onChange={(e) => updateNodeField(idx, "position_hint", e.target.value)} /></div>
                      <div className="field" style={{ marginBottom: 0 }}><label htmlFor={`nr-${node.id}`}>Role ({diagram.language_name})</label><input id={`nr-${node.id}`} type="text" lang={diagram.language_code} value={node.role_local} onChange={(e) => updateNodeField(idx, "role_local", e.target.value)} /></div>
                      <div className="field" style={{ marginBottom: 0 }}><label htmlFor={`nre-${node.id}`}>Role (English)</label><input id={`nre-${node.id}`} type="text" value={node.role_en} onChange={(e) => updateNodeField(idx, "role_en", e.target.value)} /></div>
                      <div style={{ display: "flex", alignItems: "flex-end" }}><button type="button" className="btn btn-sm" disabled={diagram.nodes.length <= 1} onClick={() => deleteNode(node.id)}>Remove Part</button></div>
                    </div>
                  ))}

                  <div className="row-between" style={{ margin: "1rem 0 0.55rem" }}>
                    <h4 style={{ margin: 0 }}>Spatial Connections ({diagram.edges.length})</h4>
                    <button type="button" className="btn btn-sm" disabled={diagram.nodes.length < 2} onClick={addEdge}>+ Add Connection</button>
                  </div>
                  {diagram.edges.map((edge, idx) => (
                    <div className="edit-grid" key={`edge-${idx}`}>
                      <div className="field" style={{ marginBottom: 0 }}>
                        <label htmlFor={`es-${idx}`}>From</label>
                        <select id={`es-${idx}`} value={edge.source_id} onChange={(e) => updateEdgeField(idx, "source_id", e.target.value)}>
                          {diagram.nodes.map((n) => <option key={n.id} value={n.id}>{n.label_en}</option>)}
                        </select>
                      </div>
                      <div className="field" style={{ marginBottom: 0 }}>
                        <label htmlFor={`et-${idx}`}>To</label>
                        <select id={`et-${idx}`} value={edge.target_id} onChange={(e) => updateEdgeField(idx, "target_id", e.target.value)}>
                          {diagram.nodes.map((n) => <option key={n.id} value={n.id}>{n.label_en}</option>)}
                        </select>
                      </div>
                      <div className="field" style={{ marginBottom: 0 }}><label htmlFor={`er-${idx}`}>Relation (English)</label><input id={`er-${idx}`} type="text" value={edge.relationship_en} onChange={(e) => updateEdgeField(idx, "relationship_en", e.target.value)} /></div>
                      <div className="field" style={{ marginBottom: 0 }}><label htmlFor={`erl-${idx}`}>Relation ({diagram.language_name})</label><input id={`erl-${idx}`} type="text" lang={diagram.language_code} value={edge.relationship_local} onChange={(e) => updateEdgeField(idx, "relationship_local", e.target.value)} /></div>
                      <div style={{ display: "flex", alignItems: "flex-end" }}><button type="button" className="btn btn-sm" onClick={() => deleteEdge(idx)}>Remove Link</button></div>
                    </div>
                  ))}
                </section>
              )}
            </div>
          )}

          <footer className="footer-bar">
            <span>VaniSTEM • Accessible multimodal STEM tutor powered by Gemini API</span>
            <span>Press <kbd>?</kbd> for keyboard shortcuts • <kbd>Alt</kbd>+<kbd>C</kbd> cycles contrast themes</span>
          </footer>
        </main>
      </div>

      {isSpeaking && (
        <div className="audio-dock" role="region" aria-label="Active audio playback">
          <div className="waveform playing" aria-hidden="true"><span /><span /><span /><span /><span /><span /></div>
          <span className="audio-dock-text">{activeSpeechLabel || "Speaking…"}</span>
          <button type="button" className="btn btn-sm" onClick={() => stopAllSpeech("Audio stopped.")}>Stop (Esc)</button>
        </div>
      )}

      {toast && <div className="toast" role="status" aria-live="polite">{toast}</div>}

      {showShortcuts && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="kbd-title" onClick={() => setShowShortcuts(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="row-between" style={{ marginBottom: "0.75rem" }}>
              <h3 id="kbd-title" style={{ margin: 0 }}>Keyboard Shortcuts</h3>
              <button type="button" className="btn btn-sm" onClick={() => setShowShortcuts(false)}>Close</button>
            </div>
            {[
              ["Toggle this shortcuts guide", "?"],
              ["Switch tabs (Explore / Ask / Quiz / Teacher)", "Alt + 1–4"],
              ["Play / stop full walkthrough", "Alt + L"],
              ["Previous / next part on graph", "Alt + ← / →"],
              ["Cycle Dark / Light / High Contrast", "Alt + C"],
              ["Stop audio or close dialog", "Esc"],
            ].map(([label, keys]) => (
              <div className="kbd-row" key={label}><span>{label}</span><kbd>{keys}</kbd></div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}