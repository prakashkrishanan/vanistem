export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000"
).replace(/\/$/, "");

async function parseError(response) {
  let detail = `Request failed (${response.status})`;
  try {
    const body = await response.json();
    if (typeof body?.detail === "string") {
      detail = body.detail;
    } else if (Array.isArray(body?.detail)) {
      detail = body.detail.map((item) => item.msg || JSON.stringify(item)).join("; ");
    }
  } catch {
    // keep default status message
  }
  return new Error(detail);
}

export async function getHealth() {
  const response = await fetch(`${API_BASE_URL}/api/health`);
  if (!response.ok) throw await parseError(response);
  return response.json();
}

export async function getLanguages() {
  const response = await fetch(`${API_BASE_URL}/api/languages`);
  if (!response.ok) throw await parseError(response);
  return response.json();
}

export async function analyzeDiagram(file, languageCode) {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("language_code", languageCode);

  const response = await fetch(`${API_BASE_URL}/api/analyze-diagram`, {
    method: "POST",
    body: formData,
  });
  if (!response.ok) throw await parseError(response);
  return response.json();
}

export async function askQuestion(diagram, question, languageCode) {
  const response = await fetch(`${API_BASE_URL}/api/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      diagram,
      question,
      language_code: languageCode,
    }),
  });
  if (!response.ok) throw await parseError(response);
  return response.json();
}

export async function generateQuiz(diagram, languageCode, numQuestions = 5) {
  const response = await fetch(`${API_BASE_URL}/api/quiz`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      diagram,
      language_code: languageCode,
      num_questions: numQuestions,
    }),
  });
  if (!response.ok) throw await parseError(response);
  return response.json();
}