import asyncio
import json
import os
import time
from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from google import genai
from google.genai import types

from languages import SUPPORTED_LANGUAGES
from schemas import (
    AskRequest,
    AskResponse,
    DiagramGraph,
    QuizRequest,
    QuizResponse,
)

load_dotenv()

API_KEY = os.getenv("GEMINI_API_KEY")
MODEL_NAME = os.getenv("GEMINI_MODEL", "gemini-3.5-flash")
FALLBACK_MODELS = [
    m.strip()
    for m in os.getenv("GEMINI_FALLBACK_MODELS", "").split(",")
    if m.strip()
]
ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.getenv("ALLOWED_ORIGINS", "http://localhost:5173").split(",")
    if origin.strip()
]

app = FastAPI(title="VaniSTEM API", version="0.3.1")

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

MAX_IMAGE_BYTES = 5 * 1024 * 1024  # 5 MB
ALLOWED_MIME_TYPES = {"image/png", "image/jpeg", "image/jpg", "image/webp"}

STAGE_1_PROMPT_TEMPLATE = """
You are an accessibility-focused STEM educator analyzing a textbook diagram
(such as Class 10-12 NCERT or State Board science/CS diagrams) for visually
impaired and low-vision students in India.

Target output language: {language_name} ({native_name}), code: {language_code}.

Rules:
1. First check whether the image is readable and actually a STEM diagram.
   If it is blurry, heavily cropped, dark, or unrelated, set is_readable=false
   and explain clearly how to retake the image instead of guessing.
2. Only list nodes, labels, and directional/spatial links clearly visible
   in the image. Do not invent missing parts.
3. Write all *_local fields in natural, student-friendly {language_name}
   using its standard script (avoid robotic word-for-word translation).
   Include the English technical term in parentheses when helpful for exams.
   If the target language is English, keep *_local consistent with *_en.
4. Make walkthrough_en and walkthrough_local smooth to read aloud via
   text-to-speech (no markdown bullets, no asterisks, clear sequential flow).
""".strip()

STAGE_2_ASK_PROMPT_TEMPLATE = """
You are VaniSTEM, a patient, accessibility-first STEM tutor for visually
impaired and low-vision students in India.

Answer the student's question STRICTLY using the verified diagram JSON graph
provided below. Do not invent parts, values, or connections not in the graph.

Target output language: {language_name} ({native_name}), code: {language_code}.

Rules:
1. If the question asks about a component or concept NOT present in the graph,
   set in_diagram=false, keep referenced_node_ids empty, and politely say what
   is visible in the diagram instead of guessing.
2. For spatial or connection questions (e.g., "What connects to the left of X?"),
   check both nodes[*].position_hint and edges[*] carefully and cite their IDs
   in referenced_node_ids.
3. Keep answer_en and answer_local concise (2-4 sentences), warm, and smooth
   for text-to-speech (no markdown bullets, no asterisks, no raw JSON IDs in
   the spoken text). Include English technical terms in parentheses in
   answer_local where helpful. If target language is English, keep answer_local
   consistent with answer_en.

Verified Diagram JSON:
{diagram_json}

Student Question:
{question}
""".strip()

STAGE_2_QUIZ_PROMPT_TEMPLATE = """
You are VaniSTEM, an accessibility-first STEM educator creating a quick
comprehension check for visually impaired and low-vision students in India.

Generate exactly {num_questions} multiple-choice questions strictly from the
verified diagram JSON graph below.

Target output language: {language_name} ({native_name}), code: {language_code}.

Rules:
1. Include at least 2 questions that test relationships, flow direction, or
   spatial positions (from edges and position_hint)—the exact concepts
   standard alt-text misses.
2. Each question must have exactly 4 distinct options in options_en and
   4 matching options in options_local in the same order.
3. correct_index must be 0, 1, 2, or 3 and point to the single right answer.
4. Keep text concise and TTS-friendly (no markdown or asterisks). Include
   English technical terms in parentheses in *_local fields where helpful.
   If target language is English, keep *_local consistent with *_en.

Verified Diagram JSON:
{diagram_json}
""".strip()


def is_api_key_ready() -> bool:
    return bool(API_KEY and API_KEY != "your_actual_api_key_here")


def get_gemini_client() -> genai.Client:
    if not is_api_key_ready():
        raise HTTPException(
            status_code=500,
            detail="GEMINI_API_KEY is missing or still set to the placeholder in backend/.env.",
        )
    return genai.Client(api_key=API_KEY)


def is_transient_error(exc: Exception) -> bool:
    code = getattr(exc, "code", None)
    if code in {429, 500, 503, 504}:
        return True
    msg = str(exc).upper()
    return any(
        token in msg
        for token in (
            "503",
            "UNAVAILABLE",
            "HIGH DEMAND",
            "429",
            "RESOURCE_EXHAUSTED",
            "TIMEOUT",
        )
    )


def generate_with_retry(contents, config):
    client = get_gemini_client()
    models_to_try = [MODEL_NAME] + [m for m in FALLBACK_MODELS if m != MODEL_NAME]
    last_exc = None

    for model in models_to_try:
        for attempt in range(2):  # 2 quick attempts per model before rotating
            try:
                print(f"[Gemini] Trying {model} (attempt {attempt + 1}/2)...")
                return client.models.generate_content(
                    model=model,
                    contents=contents,
                    config=config,
                )
            except Exception as exc:
                last_exc = exc
                msg_upper = str(exc).upper()
                is_not_found = (
                    getattr(exc, "code", None) == 404 or "NOT_FOUND" in msg_upper
                )

                if is_transient_error(exc) and attempt < 1:
                    print(f"[Gemini] Temporary error on {model}, retrying in 1.5s...")
                    time.sleep(1.5)
                    continue
                if is_transient_error(exc) or is_not_found:
                    print(f"[Gemini] Rotating away from {model}: {exc}")
                    break
                raise HTTPException(
                    status_code=502,
                    detail=f"Gemini API request failed: {exc}",
                ) from exc

    status = 503 if (last_exc and is_transient_error(last_exc)) else 502
    raise HTTPException(
        status_code=status,
        detail=(
            f"Gemini API unavailable across models ({', '.join(models_to_try)}): {last_exc}"
        ),
    )


def validate_ready_diagram(diagram: DiagramGraph, language_code: str) -> dict:
    lang = SUPPORTED_LANGUAGES.get(language_code)
    if not lang:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Unsupported language_code '{language_code}'. "
                "Call GET /api/languages for valid codes."
            ),
        )
    if not diagram.is_readable or not diagram.nodes:
        raise HTTPException(
            status_code=400,
            detail="A readable diagram with at least one extracted node is required.",
        )
    return lang


@app.get("/")
def root():
    return {
        "message": "VaniSTEM API is running",
        "docs": "/docs",
        "health": "/api/health",
    }


@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "model": MODEL_NAME,
        "fallback_models": FALLBACK_MODELS,
        "api_key_configured": is_api_key_ready(),
        "supported_languages_count": len(SUPPORTED_LANGUAGES),
    }


@app.get("/api/languages")
def list_languages():
    return [
        {"code": code, "name": meta["name"], "native_name": meta["native_name"]}
        for code, meta in SUPPORTED_LANGUAGES.items()
    ]


@app.post("/api/analyze-diagram", response_model=DiagramGraph)
async def analyze_diagram(
    file: UploadFile = File(...),
    language_code: str = Form("ta-IN"),
):
    lang = SUPPORTED_LANGUAGES.get(language_code)
    if not lang:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Unsupported language_code '{language_code}'. "
                "Call GET /api/languages for valid codes (e.g., ta-IN, hi-IN, kn-IN)."
            ),
        )

    mime_type = (file.content_type or "").lower()
    if mime_type == "image/jpg":
        mime_type = "image/jpeg"
    if mime_type not in ALLOWED_MIME_TYPES:
        raise HTTPException(
            status_code=400,
            detail="Unsupported file type. Upload a PNG, JPEG, or WebP diagram image.",
        )

    image_bytes = await file.read()
    if not image_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(image_bytes) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="Image exceeds 5 MB limit.")

    prompt = STAGE_1_PROMPT_TEMPLATE.format(
        language_name=lang["name"],
        native_name=lang["native_name"],
        language_code=language_code,
    )

    response = await asyncio.to_thread(
        generate_with_retry,
        contents=[
            types.Part.from_bytes(data=image_bytes, mime_type=mime_type),
            prompt,
        ],
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=DiagramGraph,
            temperature=0.2,
        ),
    )

    if not response.text:
        raise HTTPException(
            status_code=502,
            detail="Gemini returned an empty response. Try a clearer image.",
        )

    try:
        result = DiagramGraph.model_validate_json(response.text)
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Failed to validate structured JSON output: {exc}",
        ) from exc

    result.language_code = language_code
    result.language_name = lang["name"]
    return result


@app.post("/api/ask", response_model=AskResponse)
def ask_about_diagram(payload: AskRequest):
    lang = validate_ready_diagram(payload.diagram, payload.language_code)
    question = payload.question.strip()
    if not question:
        raise HTTPException(status_code=400, detail="Question cannot be empty.")

    diagram_json = json.dumps(
        payload.diagram.model_dump(), ensure_ascii=False, indent=2
    )
    prompt = STAGE_2_ASK_PROMPT_TEMPLATE.format(
        language_name=lang["name"],
        native_name=lang["native_name"],
        language_code=payload.language_code,
        diagram_json=diagram_json,
        question=question,
    )

    response = generate_with_retry(
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=AskResponse,
            temperature=0.2,
        ),
    )

    if not response.text:
        raise HTTPException(
            status_code=502,
            detail="Gemini returned an empty answer. Please try again.",
        )

    try:
        result = AskResponse.model_validate_json(response.text)
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Failed to validate structured answer JSON: {exc}",
        ) from exc

    result.language_code = payload.language_code
    result.language_name = lang["name"]
    return result


@app.post("/api/quiz", response_model=QuizResponse)
def generate_quiz(payload: QuizRequest):
    lang = validate_ready_diagram(payload.diagram, payload.language_code)

    diagram_json = json.dumps(
        payload.diagram.model_dump(), ensure_ascii=False, indent=2
    )
    prompt = STAGE_2_QUIZ_PROMPT_TEMPLATE.format(
        num_questions=payload.num_questions,
        language_name=lang["name"],
        native_name=lang["native_name"],
        language_code=payload.language_code,
        diagram_json=diagram_json,
    )

    response = generate_with_retry(
        contents=prompt,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=QuizResponse,
            temperature=0.3,
        ),
    )

    if not response.text:
        raise HTTPException(
            status_code=502,
            detail="Gemini returned an empty quiz. Please try again.",
        )

    try:
        result = QuizResponse.model_validate_json(response.text)
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Failed to validate structured quiz JSON: {exc}",
        ) from exc

    for q in result.questions:
        if len(q.options_en) != 4 or len(q.options_local) != 4:
            raise HTTPException(
                status_code=502,
                detail="Generated quiz had an invalid number of options. Please retry.",
            )
        if not (0 <= q.correct_index <= 3):
            raise HTTPException(
                status_code=502,
                detail="Generated quiz returned an invalid correct_index. Please retry.",
            )

    result.language_code = payload.language_code
    result.language_name = lang["name"]
    return result