import { useEffect, useMemo, useRef, useState } from "react";
import {
  analyzeDiagram,
  askQuestion,
  generateQuiz,
  getHealth,
  getLanguages,
} from "./api";
import {
  createSpeechRecognition,
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  speakText,
  stopSpeaking,
} from "./speech";

const FALLBACK_LANGUAGES = [
  { code: "ta-IN", name: "Tamil", native_name: "தமிழ்" },
  { code: "en-IN", name: "English", native_name: "English" },
  { code: "hi-IN", name: "Hindi", native_name: "हिन्दी" },
  { code: "kn-IN", name: "Kannada", native_name: "ಕನ್ನಡ" },
  { code: "te-IN", name: "Telugu", native_name: "తెలుగు" },
  { code: "ml-IN", name: "Malayalam", native_name: "മലയാളം" },
];

export default function App() {
  const [highContrast, setHighContrast] = useState(false);
  const [health, setHealth] = useState(null);
  const [healthError, setHealthError] = useState("");

  const [languages, setLanguages] = useState(FALLBACK_LANGUAGES);
  const [selectedLang, setSelectedLang] = useState("ta-IN");

  // Stage 1 state
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState("");
  const [diagram, setDiagram] = useState(null);
  const [showEditor, setShowEditor] = useState(false);
  const [isTeacherVerified, setIsTeacherVerified] = useState(false);

  // Speech state
  const [voices, setVoices] = useState([]);
  const [speechRate, setSpeechRate] = useState(1);
  const [speechStatus, setSpeechStatus] = useState("");
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef(null);

  // Stage 2 Q&A state
  const [question, setQuestion] = useState("");
  const [askLang, setAskLang] = useState("ta-IN");
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState("");
  const [askResult, setAskResult] = useState(null);

  // Stage 2 Quiz state
  const [quizLang, setQuizLang] = useState("ta-IN");
  const [numQuestions, setNumQuestions] = useState(5);
  const [loadingQuiz, setLoadingQuiz] = useState(false);
  const [quizError, setQuizError] = useState("");
  const [quiz, setQuiz] = useState(null);
  const [quizAnswers, setQuizAnswers] = useState({});
  const [quizSubmitted, setQuizSubmitted] = useState(false);

  const micSupported = isSpeechRecognitionSupported();

  // Apply theme
  useEffect(() => {
    document.documentElement.setAttribute(
      "data-theme",
      highContrast ? "high-contrast" : "light"
    );
  }, [highContrast]);

  // Load backend health + 23 languages
  useEffect(() => {
    let active = true;
    getHealth()
      .then((data) => {
        if (active) setHealth(data);
      })
      .catch((err) => {
        if (active) setHealthError(err.message);
      });

    getLanguages()
      .then((data) => {
        if (active && Array.isArray(data) && data.length > 0) {
          setLanguages(data);
        }
      })
      .catch(() => {
        // Keep fallback list if API isn't up yet
      });

    return () => {
      active = false;
    };
  }, []);

  // Track browser TTS voices
  useEffect(() => {
    if (!isSpeechSynthesisSupported()) return;
    const loadVoices = () => setVoices(window.speechSynthesis.getVoices());
    loadVoices();
    window.speechSynthesis.addEventListener("voiceschanged", loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener("voiceschanged", loadVoices);
      stopSpeaking();
      recognitionRef.current?.stop();
    };
  }, []);

  // Clean up object URL for preview
  useEffect(() => {
    if (!selectedFile) {
      setPreviewUrl("");
      return;
    }
    const url = URL.createObjectURL(selectedFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [selectedFile]);

  const langByCode = useMemo(() => {
    const map = {};
    languages.forEach((l) => {
      map[l.code] = l;
    });
    return map;
  }, [languages]);

  const nodeById = useMemo(() => {
    const map = {};
    diagram?.nodes?.forEach((n) => {
      map[n.id] = n;
    });
    return map;
  }, [diagram]);

  const readyForStage2 = Boolean(
    diagram && diagram.is_readable && diagram.nodes && diagram.nodes.length > 0
  );

  function handleFileChange(event) {
    const file = event.target.files?.[0] || null;
    setAnalyzeError("");
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setAnalyzeError("Image exceeds the 5 MB limit. Choose a smaller PNG, JPEG, or WebP file.");
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
  }

  function handleSpeak({ text, langCode, fallbackEnglishText = "" }) {
    const langMeta = langByCode[langCode];
    const outcome = speakText({
      text,
      langCode,
      languageName: langMeta?.name || langCode,
      fallbackEnglishText,
      rate: speechRate,
      voices,
      onEnd: () => setIsSpeaking(false),
      onError: () => {
        setIsSpeaking(false);
        setSpeechStatus("Audio playback failed in this browser. Read the text directly or try English audio.");
      },
    });
    setSpeechStatus(outcome.message);
    setIsSpeaking(outcome.ok);
  }

  function handleStopSpeech() {
    stopSpeaking();
    setIsSpeaking(false);
    setSpeechStatus("Audio stopped.");
  }

  async function handleAnalyze(event) {
    event.preventDefault();
    if (!selectedFile) {
      setAnalyzeError("Please choose a STEM diagram image first.");
      return;
    }

    stopSpeaking();
    setIsSpeaking(false);
    setAnalyzing(true);
    setAnalyzeError("");
    setAskResult(null);
    setAskError("");
    setQuiz(null);
    setQuizError("");
    setQuizAnswers({});
    setQuizSubmitted(false);
    setIsTeacherVerified(false);
    setShowEditor(false);

    try {
      const result = await analyzeDiagram(selectedFile, selectedLang);
      setDiagram(result);
      setAskLang(result.language_code);
      setQuizLang(result.language_code);
      setSpeechStatus("Diagram analysis ready. Click Listen to hear the walkthrough.");
    } catch (err) {
      setAnalyzeError(err.message);
    } finally {
      setAnalyzing(false);
    }
  }

  function updateDiagramField(field, value) {
    setDiagram((prev) => (prev ? { ...prev, [field]: value } : prev));
    setIsTeacherVerified(false);
  }

  function updateNodeField(index, field, value) {
    setDiagram((prev) => {
      if (!prev) return prev;
      const updatedNodes = prev.nodes.map((node, idx) =>
        idx === index ? { ...node, [field]: value } : node
      );
      return { ...prev, nodes: updatedNodes };
    });
    setIsTeacherVerified(false);
  }

  function handleVoiceInput() {
    if (!micSupported) return;
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const recognition = createSpeechRecognition(askLang);
    if (!recognition) return;

    recognitionRef.current = recognition;
    setAskError("");
    setIsListening(true);
    setSpeechStatus(
      `Listening in ${langByCode[askLang]?.name || askLang}... speak your question.`
    );

    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || "";
      if (transcript) {
        setQuestion((prev) => (prev ? `${prev} ${transcript}` : transcript));
        setSpeechStatus("Voice question captured. Review it and press Ask.");
      }
    };

    recognition.onerror = (event) => {
      setAskError(`Microphone capture issue: ${event.error}. You can type your question instead.`);
      setIsListening(false);
    };

    recognition.onend = () => {
      setIsListening(false);
    };

    recognition.start();
  }

  async function handleAsk(event) {
    event.preventDefault();
    if (!readyForStage2) return;
    const trimmed = question.trim();
    if (!trimmed) {
      setAskError("Enter or speak a question about the diagram first.");
      return;
    }

    setAsking(true);
    setAskError("");
    setAskResult(null);

    try {
      const result = await askQuestion(diagram, trimmed, askLang);
      setAskResult(result);
    } catch (err) {
      setAskError(err.message);
    } finally {
      setAsking(false);
    }
  }

  async function handleGenerateQuiz() {
    if (!readyForStage2) return;
    setLoadingQuiz(true);
    setQuizError("");
    setQuiz(null);
    setQuizAnswers({});
    setQuizSubmitted(false);

    try {
      const result = await generateQuiz(diagram, quizLang, Number(numQuestions));
      setQuiz(result);
    } catch (err) {
      setQuizError(err.message);
    } finally {
      setLoadingQuiz(false);
    }
  }

  const quizScore = useMemo(() => {
    if (!quiz || !quizSubmitted) return 0;
    return quiz.questions.reduce(
      (sum, q, idx) =>
        sum + (quizAnswers[q.id || idx] === q.correct_index ? 1 : 0),
      0
    );
  }, [quiz, quizAnswers, quizSubmitted]);

  const activeLangMeta = langByCode[selectedLang];

  return (
    <>
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>

      <div className="app-shell">
        <header className="topbar">
          <div className="brand">
            <h1>VaniSTEM</h1>
            <p>
              Accessible multimodal STEM diagram tutor across English and 22 Indian languages
            </p>
          </div>
          <div className="topbar-actions">
            {health ? (
              <span className="badge badge-success">
                API Ready ({health.model})
              </span>
            ) : healthError ? (
              <span className="badge badge-error">API Offline</span>
            ) : (
              <span className="badge">Connecting to API...</span>
            )}

            <button
              type="button"
              className="btn btn-small"
              aria-pressed={highContrast}
              onClick={() => setHighContrast((prev) => !prev)}
            >
              {highContrast ? "Light Theme" : "High Contrast"}
            </button>
          </div>
        </header>

        <main id="main-content">
          {healthError && (
            <div className="alert alert-error" role="alert">
              Could not reach FastAPI backend: {healthError}. Make sure{" "}
              <code>uvicorn main:app --reload</code> is running on port 8000.
            </div>
          )}

          {/* STAGE 1: UPLOAD & LANGUAGE */}
          <section className="card" aria-labelledby="upload-heading">
            <h2 id="upload-heading">1. Upload a STEM Diagram</h2>
            <form onSubmit={handleAnalyze}>
              <div className="grid-2">
                <div>
                  <div className="field">
                    <label htmlFor="diagram-file">
                      Diagram image (PNG, JPEG, or WebP, up to 5 MB)
                    </label>
                    <input
                      id="diagram-file"
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleFileChange}
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="target-lang">
                      Explanation language ({languages.length} available)
                    </label>
                    <select
                      id="target-lang"
                      value={selectedLang}
                      onChange={(e) => setSelectedLang(e.target.value)}
                    >
                      {languages.map((lang) => (
                        <option key={lang.code} value={lang.code}>
                          {lang.name} — {lang.native_name} ({lang.code})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="btn-row">
                    <button
                      type="submit"
                      className="btn btn-primary"
                      disabled={analyzing || !selectedFile}
                    >
                      {analyzing
                        ? "Analyzing Diagram..."
                        : `Analyze in ${activeLangMeta?.name || selectedLang}`}
                    </button>
                  </div>
                </div>

                <div className="preview-box" aria-label="Uploaded diagram preview">
                  {previewUrl ? (
                    <img
                      src={previewUrl}
                      alt={
                        diagram?.title_en
                          ? `Uploaded diagram: ${diagram.title_en}`
                          : "Preview of selected STEM diagram"
                      }
                    />
                  ) : (
                    <span className="muted">Image preview appears here</span>
                  )}
                </div>
              </div>
            </form>

            {analyzeError && (
              <div className="alert alert-error" role="alert">
                {analyzeError}
              </div>
            )}
          </section>

          {/* SPEECH STATUS */}
          {speechStatus && (
            <div className="alert alert-info" role="status" aria-live="polite">
              {speechStatus}
            </div>
          )}

          {/* STAGE 1 RESULT */}
          {diagram && (
            <section className="card" aria-labelledby="walkthrough-heading">
              <div className="header-flex">
                <div>
                  <h2 id="walkthrough-heading" style={{ marginBottom: "0.25rem" }}>
                    <span lang={diagram.language_code}>{diagram.title_local}</span>
                  </h2>
                  <p className="muted" style={{ margin: 0 }}>
                    {diagram.title_en} • Subject: {diagram.subject} • Language:{" "}
                    {diagram.language_name} ({diagram.language_code})
                  </p>
                </div>

                <div className="btn-row" style={{ margin: 0 }}>
                  {isTeacherVerified ? (
                    <span className="badge badge-success">✓ Teacher Verified</span>
                  ) : (
                    <span className="badge badge-warn">Draft AI Extraction</span>
                  )}
                </div>
              </div>

              {!diagram.is_readable ? (
                <div className="alert alert-warn" role="alert">
                  <strong>Diagram not clear enough:</strong> {diagram.quality_note_en}
                  <div lang={diagram.language_code} style={{ marginTop: "0.35rem" }}>
                    {diagram.quality_note_local}
                  </div>
                </div>
              ) : (
                <>
                  {/* Audio Walkthrough Controls */}
                  <div className="btn-row">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() =>
                        handleSpeak({
                          text: diagram.walkthrough_local,
                          langCode: diagram.language_code,
                          fallbackEnglishText: diagram.walkthrough_en,
                        })
                      }
                    >
                      Listen ({diagram.language_name})
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() =>
                        handleSpeak({
                          text: diagram.walkthrough_en,
                          langCode: "en-IN",
                        })
                      }
                    >
                      Listen (English)
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={handleStopSpeech}
                      disabled={!isSpeaking}
                    >
                      Stop Audio
                    </button>
                    <label className="rate-control" htmlFor="speech-rate">
                      Speed: {speechRate.toFixed(2)}x
                      <input
                        id="speech-rate"
                        type="range"
                        min="0.75"
                        max="1.5"
                        step="0.25"
                        value={speechRate}
                        onChange={(e) => setSpeechRate(Number(e.target.value))}
                      />
                    </label>
                  </div>

                  {/* Walkthrough text */}
                  <div className="grid-2" style={{ marginTop: "0.75rem" }}>
                    <div className="text-block">
                      <h3 style={{ marginTop: 0 }}>
                        Audio Walkthrough ({diagram.language_name})
                      </h3>
                      <p lang={diagram.language_code} style={{ marginBottom: 0 }}>
                        {diagram.walkthrough_local}
                      </p>
                    </div>
                    <div className="text-block">
                      <h3 style={{ marginTop: 0 }}>Audio Walkthrough (English)</h3>
                      <p lang="en" style={{ marginBottom: 0 }}>
                        {diagram.walkthrough_en}
                      </p>
                    </div>
                  </div>

                  {/* Teacher Verify & Edit */}
                  <div className="btn-row" style={{ marginTop: "1rem" }}>
                    <button
                      type="button"
                      className="btn"
                      aria-expanded={showEditor}
                      onClick={() => setShowEditor((prev) => !prev)}
                    >
                      {showEditor ? "Hide Teacher Editor" : "Teacher Verify & Edit"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => setIsTeacherVerified((prev) => !prev)}
                    >
                      {isTeacherVerified
                        ? "Remove Verified Tag"
                        : "Mark as Teacher Verified"}
                    </button>
                  </div>

                  {showEditor && (
                    <div className="editor-panel">
                      <h3 style={{ marginTop: 0 }}>
                        Edit Extracted Graph (updates Q&amp;A and Quiz immediately)
                      </h3>
                      <p className="muted">
                        Fix any regional terminology or spatial hint before students listen
                        or take the quiz. Any edits are passed directly to Stage 2.
                      </p>

                      <div className="grid-2">
                        <div className="field">
                          <label htmlFor="edit-title-local">
                            Title ({diagram.language_name})
                          </label>
                          <input
                            id="edit-title-local"
                            type="text"
                            lang={diagram.language_code}
                            value={diagram.title_local}
                            onChange={(e) =>
                              updateDiagramField("title_local", e.target.value)
                            }
                          />
                        </div>
                        <div className="field">
                          <label htmlFor="edit-title-en">Title (English)</label>
                          <input
                            id="edit-title-en"
                            type="text"
                            value={diagram.title_en}
                            onChange={(e) =>
                              updateDiagramField("title_en", e.target.value)
                            }
                          />
                        </div>
                      </div>

                      <div className="field">
                        <label htmlFor="edit-walkthrough-local">
                          Walkthrough ({diagram.language_name})
                        </label>
                        <textarea
                          id="edit-walkthrough-local"
                          lang={diagram.language_code}
                          value={diagram.walkthrough_local}
                          onChange={(e) =>
                            updateDiagramField("walkthrough_local", e.target.value)
                          }
                        />
                      </div>

                      <div className="field">
                        <label htmlFor="edit-walkthrough-en">Walkthrough (English)</label>
                        <textarea
                          id="edit-walkthrough-en"
                          value={diagram.walkthrough_en}
                          onChange={(e) =>
                            updateDiagramField("walkthrough_en", e.target.value)
                          }
                        />
                      </div>

                      <h3>Component Labels &amp; Roles</h3>
                      {diagram.nodes.map((node, idx) => (
                        <div className="node-edit-grid" key={node.id}>
                          <div className="field" style={{ marginBottom: 0 }}>
                            <label htmlFor={`node-label-${node.id}`}>
                              {node.label_en} ({diagram.language_name})
                            </label>
                            <input
                              id={`node-label-${node.id}`}
                              type="text"
                              lang={diagram.language_code}
                              value={node.label_local}
                              onChange={(e) =>
                                updateNodeField(idx, "label_local", e.target.value)
                              }
                            />
                          </div>
                          <div className="field" style={{ marginBottom: 0 }}>
                            <label htmlFor={`node-role-${node.id}`}>
                              Role ({diagram.language_name})
                            </label>
                            <input
                              id={`node-role-${node.id}`}
                              type="text"
                              lang={diagram.language_code}
                              value={node.role_local}
                              onChange={(e) =>
                                updateNodeField(idx, "role_local", e.target.value)
                              }
                            />
                          </div>
                          <div className="field" style={{ marginBottom: 0 }}>
                            <label htmlFor={`node-pos-${node.id}`}>Position hint</label>
                            <input
                              id={`node-pos-${node.id}`}
                              type="text"
                              value={node.position_hint}
                              onChange={(e) =>
                                updateNodeField(idx, "position_hint", e.target.value)
                              }
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Nodes & Edges Breakdown */}
                  <div className="grid-2" style={{ marginTop: "1rem" }}>
                    <div>
                      <h3>Parts Detected ({diagram.nodes.length})</h3>
                      <ul className="item-list">
                        {diagram.nodes.map((node) => (
                          <li className="item-card" key={node.id}>
                            <strong lang={diagram.language_code}>
                              {node.label_local}
                            </strong>{" "}
                            <span className="muted">({node.position_hint})</span>
                            <div lang={diagram.language_code}>{node.role_local}</div>
                            <div className="muted" lang="en">
                              {node.role_en}
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div>
                      <h3>Spatial Connections ({diagram.edges.length})</h3>
                      {diagram.edges.length === 0 ? (
                        <p className="muted">No connections listed.</p>
                      ) : (
                        <ul className="item-list">
                          {diagram.edges.map((edge, idx) => {
                            const src = nodeById[edge.source_id];
                            const dst = nodeById[edge.target_id];
                            return (
                              <li className="item-card" key={`${edge.source_id}-${edge.target_id}-${idx}`}>
                                <strong>{src?.label_en || edge.source_id}</strong>{" "}
                                → <span>{edge.relationship_en}</span> →{" "}
                                <strong>{dst?.label_en || edge.target_id}</strong>
                                <div lang={diagram.language_code}>
                                  {edge.relationship_local}
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  </div>
                </>
              )}
            </section>
          )}

          {/* STAGE 2: GROUNDED Q&A */}
          {readyForStage2 && (
            <section className="card" aria-labelledby="ask-heading">
              <h2 id="ask-heading">2. Ask the Diagram (Grounded Q&amp;A)</h2>
              <form onSubmit={handleAsk}>
                <div className="grid-2">
                  <div className="field">
                    <label htmlFor="question-input">
                      Ask about parts, flow, or spatial position
                    </label>
                    <input
                      id="question-input"
                      type="text"
                      placeholder="e.g., Which layer lies between Phloem and Xylem?"
                      value={question}
                      onChange={(e) => setQuestion(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="ask-lang">Answer language</label>
                    <select
                      id="ask-lang"
                      value={askLang}
                      onChange={(e) => setAskLang(e.target.value)}
                    >
                      {languages.map((lang) => (
                        <option key={lang.code} value={lang.code}>
                          {lang.name} — {lang.native_name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="btn-row">
                  <button type="submit" className="btn btn-primary" disabled={asking}>
                    {asking ? "Checking diagram..." : "Ask"}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={handleVoiceInput}
                    disabled={!micSupported}
                    title={
                      micSupported
                        ? "Use microphone to ask a question"
                        : "Voice input not supported in this browser"
                    }
                  >
                    {isListening ? "Stop Listening" : "Speak Question"}
                  </button>
                  {!micSupported && (
                    <span className="muted">
                      Voice input unavailable in this browser; type your question above.
                    </span>
                  )}
                </div>
              </form>

              {askError && (
                <div className="alert alert-error" role="alert">
                  {askError}
                </div>
              )}

              {askResult && (
                <div className="text-block" style={{ marginTop: "0.75rem" }} aria-live="polite">
                  <div className="header-flex">
                    <span
                      className={`badge ${
                        askResult.in_diagram ? "badge-success" : "badge-warn"
                      }`}
                    >
                      {askResult.in_diagram
                        ? "✓ Supported by diagram"
                        : "! Not shown in diagram"}
                    </span>
                    <div className="btn-row" style={{ margin: 0 }}>
                      <button
                        type="button"
                        className="btn btn-small"
                        onClick={() =>
                          handleSpeak({
                            text: askResult.answer_local,
                            langCode: askResult.language_code,
                            fallbackEnglishText: askResult.answer_en,
                          })
                        }
                      >
                        Listen ({askResult.language_name})
                      </button>
                      <button
                        type="button"
                        className="btn btn-small"
                        onClick={() =>
                          handleSpeak({
                            text: askResult.answer_en,
                            langCode: "en-IN",
                          })
                        }
                      >
                        Listen (English)
                      </button>
                    </div>
                  </div>

                  <p lang={askResult.language_code} style={{ margin: "0.4rem 0" }}>
                    {askResult.answer_local}
                  </p>
                  <p className="muted" lang="en" style={{ margin: "0.4rem 0" }}>
                    {askResult.answer_en}
                  </p>

                  {askResult.referenced_node_ids?.length > 0 && (
                    <p className="muted" style={{ marginBottom: 0 }}>
                      <strong>Referenced parts:</strong>{" "}
                      {askResult.referenced_node_ids
                        .map((id) => nodeById[id]?.label_en || id)
                        .join(", ")}
                    </p>
                  )}
                </div>
              )}
            </section>
          )}

          {/* STAGE 2: QUIZ */}
          {readyForStage2 && (
            <section className="card" aria-labelledby="quiz-heading">
              <h2 id="quiz-heading">3. Self-Check Quiz</h2>
              <div className="grid-2">
                <div className="field">
                  <label htmlFor="quiz-count">Number of questions</label>
                  <select
                    id="quiz-count"
                    value={numQuestions}
                    onChange={(e) => setNumQuestions(Number(e.target.value))}
                  >
                    {[3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                      <option key={n} value={n}>
                        {n} questions
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="quiz-lang">Quiz language</label>
                  <select
                    id="quiz-lang"
                    value={quizLang}
                    onChange={(e) => setQuizLang(e.target.value)}
                  >
                    {languages.map((lang) => (
                      <option key={lang.code} value={lang.code}>
                        {lang.name} — {lang.native_name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="btn-row">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleGenerateQuiz}
                  disabled={loadingQuiz}
                >
                  {loadingQuiz ? "Generating Quiz..." : "Generate Quiz"}
                </button>
              </div>

              {quizError && (
                <div className="alert alert-error" role="alert">
                  {quizError}
                </div>
              )}

              {quiz && (
                <div style={{ marginTop: "1rem" }}>
                  {quiz.questions.map((q, qIdx) => {
                    const qKey = q.id || qIdx;
                    const chosen = quizAnswers[qKey];
                    const isCorrect = chosen === q.correct_index;

                    return (
                      <fieldset className="quiz-card" key={qKey}>
                        <legend>
                          Question {qIdx + 1}:{" "}
                          <span lang={quiz.language_code}>{q.question_local}</span>
                        </legend>
                        <div className="header-flex">
                          <span className="muted" lang="en">
                            {q.question_en}
                          </span>
                          <button
                            type="button"
                            className="btn btn-small"
                            onClick={() =>
                              handleSpeak({
                                text: `${q.question_local}. ${q.options_local
                                  .map((o, i) => `Option ${i + 1}: ${o}`)
                                  .join(". ")}`,
                                langCode: quiz.language_code,
                                fallbackEnglishText: `${q.question_en}. ${q.options_en
                                  .map((o, i) => `Option ${i + 1}: ${o}`)
                                  .join(". ")}`,
                              })
                            }
                          >
                            Listen
                          </button>
                        </div>

                        {q.options_local.map((optLocal, optIdx) => {
                          let stateClass = "";
                          if (quizSubmitted) {
                            if (optIdx === q.correct_index) stateClass = "correct";
                            else if (chosen === optIdx) stateClass = "incorrect";
                          }
                          return (
                            <label
                              className={`quiz-option ${stateClass}`}
                              key={`${qKey}-${optIdx}`}
                            >
                              <input
                                type="radio"
                                name={`quiz-${qKey}`}
                                checked={chosen === optIdx}
                                disabled={quizSubmitted}
                                onChange={() =>
                                  setQuizAnswers((prev) => ({
                                    ...prev,
                                    [qKey]: optIdx,
                                  }))
                                }
                              />
                              <span>
                                <span lang={quiz.language_code}>{optLocal}</span>{" "}
                                <span className="muted" lang="en">
                                  ({q.options_en[optIdx]})
                                </span>
                                {quizSubmitted && optIdx === q.correct_index && (
                                  <strong> — ✓ Correct answer</strong>
                                )}
                                {quizSubmitted &&
                                  chosen === optIdx &&
                                  optIdx !== q.correct_index && (
                                    <strong> — ✗ Your choice</strong>
                                  )}
                              </span>
                            </label>
                          );
                        })}

                        {quizSubmitted && (
                          <div
                            className={`alert ${
                              isCorrect ? "alert-success" : "alert-warn"
                            }`}
                          >
                            <strong>
                              {isCorrect ? "✓ Correct!" : "Review this concept:"}
                            </strong>
                            <div lang={quiz.language_code}>
                              {q.explanation_local}
                            </div>
                            <div className="muted" lang="en">
                              {q.explanation_en}
                            </div>
                          </div>
                        )}
                      </fieldset>
                    );
                  })}

                  <div className="btn-row">
                    {!quizSubmitted ? (
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => setQuizSubmitted(true)}
                      >
                        Check Answers
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn"
                        onClick={() => {
                          setQuizAnswers({});
                          setQuizSubmitted(false);
                        }}
                      >
                        Retry Quiz
                      </button>
                    )}
                  </div>

                  {quizSubmitted && (
                    <div
                      className="alert alert-success"
                      role="status"
                      aria-live="polite"
                    >
                      <strong>
                        Score: {quizScore} / {quiz.questions.length}
                      </strong>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}
        </main>
      </div>
    </>
  );
}