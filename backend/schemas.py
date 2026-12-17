from typing import List
from pydantic import BaseModel, Field


class DiagramNode(BaseModel):
    id: str = Field(description="Short unique ID such as n1, n2.")
    label_en: str = Field(description="Component or step label in English.")
    label_local: str = Field(
        description="Component or step label in the selected Indian language."
    )
    role_en: str = Field(description="Simple 1-sentence role of this part in English.")
    role_local: str = Field(
        description="Simple 1-sentence role of this part in the selected Indian language."
    )
    position_hint: str = Field(
        description="Spatial position such as top-left, center, right, bottom."
    )


class DiagramEdge(BaseModel):
    source_id: str = Field(description="ID of the starting node.")
    target_id: str = Field(description="ID of the connected/next node.")
    relationship_en: str = Field(
        description="How source connects or flows to target in English."
    )
    relationship_local: str = Field(
        description="How source connects or flows to target in the selected Indian language."
    )


class DiagramGraph(BaseModel):
    language_code: str = Field(description="BCP-47 language code, e.g. ta-IN or hi-IN.")
    language_name: str = Field(description="English name of the target language.")
    is_readable: bool = Field(
        description="False if the image is too blurry, cropped, not a STEM diagram, or unreadable."
    )
    quality_note_en: str = Field(
        description="If unreadable, explain why and ask for a clearer upload; else say 'Clear diagram detected.'"
    )
    quality_note_local: str = Field(
        description="Selected-language version of quality_note_en."
    )
    title_en: str = Field(description="Short title of the diagram in English.")
    title_local: str = Field(
        description="Short title of the diagram in the selected Indian language."
    )
    subject: str = Field(
        description="Physics, Biology, Chemistry, Computer Science, Math, or Other."
    )
    nodes: List[DiagramNode] = Field(
        description="All labeled parts/steps visible in the diagram. Empty if unreadable."
    )
    edges: List[DiagramEdge] = Field(
        description="Directed connections/spatial links between nodes. Empty if unreadable."
    )
    walkthrough_en: str = Field(
        description="Step-by-step, screen-reader-friendly audio walkthrough in plain English."
    )
    walkthrough_local: str = Field(
        description="Step-by-step, screen-reader-friendly audio walkthrough in the selected language using everyday analogies."
    )


class AskRequest(BaseModel):
    diagram: DiagramGraph = Field(
        description="The verified Stage 1 DiagramGraph JSON (including any teacher edits)."
    )
    question: str = Field(
        min_length=1,
        max_length=1000,
        description="Student question about the diagram (voice transcript or typed).",
    )
    language_code: str = Field(
        default="ta-IN",
        description="Target BCP-47 language code from GET /api/languages.",
    )


class AskResponse(BaseModel):
    language_code: str = Field(description="BCP-47 code used for the answer.")
    language_name: str = Field(description="English name of the answer language.")
    in_diagram: bool = Field(
        description="True if the answer is supported by the provided diagram graph; False if missing or out of scope."
    )
    referenced_node_ids: List[str] = Field(
        description="Node IDs from diagram.nodes used to answer the question."
    )
    answer_en: str = Field(
        description="Short, clear, TTS-friendly answer in plain English (no markdown)."
    )
    answer_local: str = Field(
        description="Short, clear, TTS-friendly answer in the selected Indian language (no markdown)."
    )


class QuizRequest(BaseModel):
    diagram: DiagramGraph = Field(
        description="The verified Stage 1 DiagramGraph JSON."
    )
    language_code: str = Field(
        default="ta-IN",
        description="Target BCP-47 language code from GET /api/languages.",
    )
    num_questions: int = Field(
        default=5,
        ge=3,
        le=10,
        description="Number of multiple-choice questions to generate (3 to 10).",
    )


class QuizQuestion(BaseModel):
    id: str = Field(description="Short ID such as q1, q2.")
    question_en: str = Field(description="Question text in plain English.")
    question_local: str = Field(
        description="Question text in the selected Indian language."
    )
    options_en: List[str] = Field(
        description="Exactly 4 concise answer options in English."
    )
    options_local: List[str] = Field(
        description="Exactly 4 concise answer options in the selected Indian language."
    )
    correct_index: int = Field(
        ge=0,
        le=3,
        description="Zero-based index (0, 1, 2, or 3) of the correct option.",
    )
    explanation_en: str = Field(
        description="Brief, encouraging 1-2 sentence explanation in English."
    )
    explanation_local: str = Field(
        description="Brief, encouraging 1-2 sentence explanation in the selected Indian language."
    )
    focus_node_ids: List[str] = Field(
        description="Node IDs tested by this question."
    )


class QuizResponse(BaseModel):
    language_code: str = Field(description="BCP-47 code used for the quiz.")
    language_name: str = Field(description="English name of the quiz language.")
    questions: List[QuizQuestion] = Field(
        description="Generated multiple-choice questions."
    )