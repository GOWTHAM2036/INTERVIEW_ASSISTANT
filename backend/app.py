from __future__ import annotations

import base64
import json
import os
import re
import tempfile
from pathlib import Path
from typing import Any, Iterable
from urllib.parse import quote

import assemblyai as aai
import requests
from dotenv import load_dotenv
from flask import Flask, Response, jsonify, request, stream_with_context
from flask_cors import CORS
from langchain.chat_models import init_chat_model


BASE_DIR = Path(__file__).resolve().parent
load_dotenv(dotenv_path=BASE_DIR / ".env")


def _clean_env_value(value: str | None) -> str | None:
    if value is None:
        return None
    return value.strip().strip('"').strip("'")


GOOGLE_API_KEY = _clean_env_value(os.getenv("GOOGLE_API_KEY"))
MURF_API_KEY = _clean_env_value(os.getenv("MURF_API_KEY"))
ASSEMBLYAI_API_KEY = _clean_env_value(os.getenv("ASSEMBLYAI_API_KEY"))

if ASSEMBLYAI_API_KEY:
    aai.settings.api_key = ASSEMBLYAI_API_KEY


app = Flask(__name__)
CORS(app)


MAX_QUESTIONS = 5
DEFAULT_SUBJECT = "Python"
MURF_STREAM_URL = "https://global.api.murf.ai/v1/speech/stream"

QUESTION_BANKS = {
    "Self Introduction": [
        "Tell me about yourself and the kind of role you are preparing for.",
        "Which strength do you rely on most in professional settings, and why?",
        "Describe a project or responsibility that represents your work well.",
        "What kind of team environment helps you perform at your best?",
        "Why are you a strong fit for the opportunity you are targeting?",
    ],
    "Generative AI": [
        "What is the difference between generative AI and traditional discriminative models?",
        "How would you explain prompt engineering to a teammate who is new to LLMs?",
        "What risks do you watch for when deploying a generative AI feature?",
        "When would you choose retrieval-augmented generation over fine-tuning?",
        "How would you evaluate whether an LLM feature is actually useful in production?",
    ],
    "Python": [
        "How do lists and tuples differ in Python, and when would you choose each one?",
        "What is the difference between a generator and a normal function return?",
        "How do you handle exceptions cleanly in production Python code?",
        "Explain how Python manages memory and why that matters in real projects.",
        "Describe a Python project where code structure or debugging mattered a lot.",
    ],
    "English": [
        "Please introduce yourself in clear professional English.",
        "Describe a situation where communication helped you solve a problem.",
        "How do you make sure your message is clear when explaining technical work?",
        "Tell me about a time you had to speak with confidence under pressure.",
        "What part of your spoken English are you currently trying to improve?",
    ],
    "HTML": [
        "What is semantic HTML, and why is it important?",
        "How do forms, labels, and inputs work together for accessibility?",
        "When would you use a button instead of a link in HTML?",
        "How do you structure a page so it is easier to maintain and style later?",
        "Describe an HTML mistake that can create problems for users or search engines.",
    ],
    "CSS": [
        "How do the box model and `box-sizing` affect layout behavior?",
        "What is the difference between Flexbox and CSS Grid in practice?",
        "How do you approach responsive design for both mobile and desktop screens?",
        "What CSS issues usually cause unexpected spacing or overflow bugs?",
        "Describe a styling problem you solved using good CSS structure or debugging.",
    ],
    "General": [
        "Tell me about a project you have worked on recently.",
        "What part of that work was the most challenging?",
        "How did you approach solving that challenge?",
        "What did you learn from the outcome?",
        "What would you improve if you built it again?",
    ],
}

INTERVIEW_PROMPT = """You are Natalie, a friendly interviewer running a natural {subject} interview.

Rules:
- Ask only one question at a time.
- This is question {question_number} of {max_questions}.
- Keep the full reply under 45 words.
- Be warm, but concise.
- If there is prior candidate context, briefly acknowledge only what the candidate actually said.
- Never invent facts about the candidate.
- Do not use numbering, bullet points, markdown, or long explanations.
"""

FEEDBACK_PROMPT = """You are an interview coach.

Review the transcript and return strict JSON with this shape:
{
  "candidate_score": 1-5,
  "feedback": "short paragraph",
  "areas_of_improvement": "short paragraph"
}

Rules:
- Base the evaluation only on the transcript.
- Keep the score as an integer from 1 to 5.
- Be specific, balanced, and concise.
- Return JSON only, with no markdown fences.
"""


def _new_interview_state(subject: str = DEFAULT_SUBJECT) -> dict[str, Any]:
    return {
        "subject": subject,
        "question_count": 0,
        "questions": [],
        "answers": [],
        "complete": False,
        "feedback": None,
    }


interview_state = _new_interview_state()
chat_model = None


def _normalize_whitespace(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def _extract_text(payload: Any) -> str:
    content = getattr(payload, "content", payload)
    if isinstance(content, str):
        return _normalize_whitespace(content)
    if isinstance(content, list):
        parts: list[str] = []
        for item in content:
            if isinstance(item, str):
                parts.append(item)
            elif isinstance(item, dict):
                text = item.get("text") or item.get("content") or ""
                if isinstance(text, str):
                    parts.append(text)
        return _normalize_whitespace(" ".join(parts))
    return _normalize_whitespace(str(content))


def _clean_model_output(text: str) -> str:
    if not text:
        return ""
    cleaned = _normalize_whitespace(text)
    cleaned = re.sub(r"^question\s*\d+\s*[:.-]\s*", "", cleaned, flags=re.IGNORECASE)
    return cleaned.strip(' "\'')


def _summarize_answer(answer: str, max_words: int = 10) -> str:
    words = _normalize_whitespace(answer).split()
    if not words:
        return ""
    summary = " ".join(words[:max_words])
    if len(words) > max_words:
        summary += "..."
    return summary


def _fallback_question(subject: str, question_number: int, previous_answer: str | None = None) -> str:
    question_bank = QUESTION_BANKS.get(subject, QUESTION_BANKS["General"])
    index = min(question_number - 1, len(question_bank) - 1)
    question = question_bank[index]
    if question_number == 1 or not previous_answer:
        return question
    summary = _summarize_answer(previous_answer)
    if not summary:
        return question
    return f'You mentioned "{summary}". {question}'


def _get_model():
    global chat_model
    if chat_model is not None:
        return chat_model
    if not GOOGLE_API_KEY:
        return None
    try:
        chat_model = init_chat_model(
            "google_genai:gemini-2.5-flash",
            api_key=GOOGLE_API_KEY,
        )
    except Exception:
        chat_model = None
    return chat_model


def _generate_question(question_number: int, previous_answer: str | None = None) -> str:
    subject = interview_state["subject"]
    model = _get_model()
    if model is None:
        return _fallback_question(subject, question_number, previous_answer)

    messages = [
        {
            "role": "system",
            "content": INTERVIEW_PROMPT.format(
                subject=subject,
                question_number=question_number,
                max_questions=MAX_QUESTIONS,
            ),
        }
    ]

    for index, question in enumerate(interview_state["questions"]):
        messages.append({"role": "assistant", "content": question})
        if index < len(interview_state["answers"]):
            messages.append(
                {"role": "user", "content": interview_state["answers"][index]}
            )

    if question_number == 1:
        prompt = (
            f"Begin the {subject} interview with a short greeting and ask the first "
            "question."
        )
    else:
        prompt = (
            f"Ask question {question_number} of {MAX_QUESTIONS}. Briefly acknowledge "
            "the candidate's last answer only if it is directly supported by the "
            "transcript, then ask the next question."
        )
    messages.append({"role": "user", "content": prompt})

    try:
        response = model.invoke(messages)
        generated = _clean_model_output(_extract_text(response))
        if generated:
            return generated
    except Exception:
        pass

    return _fallback_question(subject, question_number, previous_answer)


def _json_error(message: str, status_code: int, details: str | None = None):
    payload: dict[str, Any] = {"error": message}
    if details:
        payload["details"] = details
    response = jsonify(payload)
    response.status_code = status_code
    return response


def _stream_murf_audio(text: str) -> Iterable[str] | None:
    if not MURF_API_KEY:
        return None

    payload = {
        "text": text,
        "voiceId": "en-US-natalie",
        "model": "FALCON",
        "multiNativeLocale": "en-US",
        "sampleRate": 24000,
        "format": "MP3",
    }
    headers = {
        "Content-Type": "application/json",
        "api-key": MURF_API_KEY,
    }

    try:
        response = requests.post(
            MURF_STREAM_URL,
            headers=headers,
            json=payload,
            stream=True,
            timeout=(10, 120),
        )
        response.raise_for_status()
    except requests.RequestException:
        return None

    def _generate():
        try:
            for chunk in response.iter_content(chunk_size=4096):
                if chunk:
                    yield base64.b64encode(chunk).decode("utf-8") + "\n"
        finally:
            response.close()

    return _generate()


def _question_response(
    text: str,
    question_number: int,
    interview_complete: bool = False,
):
    headers = {
        "X-Question-Number": str(question_number),
        "X-Interview-Complete": "true" if interview_complete else "false",
        "X-Question-Text": quote(text, safe=""),
    }

    audio_stream = _stream_murf_audio(text)
    if audio_stream is not None:
        return Response(
            stream_with_context(audio_stream),
            headers=headers,
            mimetype="text/plain",
        )

    response = jsonify(
        {
            "question": text,
            "question_number": question_number,
            "complete": interview_complete,
        }
    )
    response.headers.extend(headers)
    return response


def _transcribe_audio_file(audio_file) -> str:
    if not ASSEMBLYAI_API_KEY:
        raise RuntimeError("ASSEMBLYAI_API_KEY is not configured.")

    suffix = Path(audio_file.filename or "answer.webm").suffix or ".webm"
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as temp_file:
        temp_path = temp_file.name

    try:
        audio_file.save(temp_path)
        transcriber = aai.Transcriber()
        config = aai.TranscriptionConfig(language_detection=True)
        transcript = transcriber.transcribe(temp_path, config=config)
        error_text = getattr(transcript, "error", None)
        if error_text:
            raise RuntimeError(str(error_text))
        return _normalize_whitespace(transcript.text or "")
    finally:
        if os.path.exists(temp_path):
            os.unlink(temp_path)


def _extract_json_object(text: str) -> dict[str, Any] | None:
    match = re.search(r"\{.*\}", text, flags=re.DOTALL)
    if not match:
        return None
    try:
        parsed = json.loads(match.group(0))
    except json.JSONDecodeError:
        return None
    if isinstance(parsed, dict):
        return parsed
    return None


def _fallback_feedback() -> dict[str, Any]:
    answers = [answer for answer in interview_state["answers"] if answer.strip()]
    total_questions_answered = len(answers)
    word_counts = [len(answer.split()) for answer in answers]
    average_words = (
        sum(word_counts) / total_questions_answered if total_questions_answered else 0
    )
    example_markers = ("for example", "for instance", "i built", "i worked", "because")
    example_count = sum(
        1
        for answer in answers
        if any(marker in answer.lower() for marker in example_markers)
    )

    score = 2
    if total_questions_answered >= 3:
        score += 1
    if average_words >= 18:
        score += 1
    if example_count >= 2:
        score += 1
    score = max(1, min(5, score))

    if total_questions_answered == 0:
        feedback = (
            "The interview ended before any answer was captured, so there is not enough "
            "material to evaluate communication or subject knowledge."
        )
        improvements = (
            "Answer each question directly, add one concrete example, and explain the "
            "reasoning behind your choices."
        )
    else:
        detail_note = (
            "Your answers had useful detail."
            if average_words >= 18
            else "Several answers were brief and could use more depth."
        )
        example_note = (
            "You used concrete examples in parts of the interview."
            if example_count >= 2
            else "Most answers would be stronger with concrete examples or outcomes."
        )
        feedback = (
            f"You completed {total_questions_answered} answer(s) in the "
            f"{interview_state['subject']} interview. {detail_note} {example_note}"
        )
        improvements = (
            "Use a clear structure, mention one real example for each answer, and explain "
            "trade-offs or outcomes instead of staying at a definition level."
        )

    return {
        "subject": interview_state["subject"],
        "candidate_score": score,
        "feedback": feedback,
        "areas_of_improvement": improvements,
    }


def _generate_feedback() -> dict[str, Any]:
    if interview_state["feedback"] is not None:
        return interview_state["feedback"]

    transcript_lines = []
    for index, question in enumerate(interview_state["questions"], start=1):
        transcript_lines.append(f"Interviewer Q{index}: {question}")
        if index <= len(interview_state["answers"]):
            transcript_lines.append(
                f"Candidate A{index}: {interview_state['answers'][index - 1]}"
            )
    transcript = "\n".join(transcript_lines).strip()

    model = _get_model()
    if model is not None and transcript:
        try:
            response = model.invoke(
                [
                    {"role": "system", "content": FEEDBACK_PROMPT},
                    {
                        "role": "user",
                        "content": (
                            f"Subject: {interview_state['subject']}\n"
                            f"Transcript:\n{transcript}"
                        ),
                    },
                ]
            )
            parsed = _extract_json_object(_extract_text(response))
            if parsed is not None:
                score = parsed.get("candidate_score", 0)
                try:
                    parsed["candidate_score"] = max(1, min(5, int(score)))
                except (TypeError, ValueError):
                    parsed["candidate_score"] = 3
                parsed["subject"] = interview_state["subject"]
                parsed.setdefault("feedback", "Feedback could not be generated.")
                parsed.setdefault(
                    "areas_of_improvement",
                    "Add more specific examples and explain your reasoning more clearly.",
                )
                interview_state["feedback"] = parsed
                return parsed
        except Exception:
            pass

    interview_state["feedback"] = _fallback_feedback()
    return interview_state["feedback"]


@app.route("/health", methods=["GET"])
def health_check():
    return jsonify(
        {
            "status": "ok",
            "subject": interview_state["subject"],
            "question_count": interview_state["question_count"],
            "google_model_available": bool(_get_model()),
            "murf_available": bool(MURF_API_KEY),
            "assemblyai_available": bool(ASSEMBLYAI_API_KEY),
        }
    )


@app.route("/start-interview", methods=["POST"])
def start_interview():
    data = request.get_json(silent=True) or {}
    subject = _normalize_whitespace(str(data.get("subject") or DEFAULT_SUBJECT))
    if not subject:
        subject = DEFAULT_SUBJECT

    interview_state.clear()
    interview_state.update(_new_interview_state(subject=subject))

    first_question = _generate_question(question_number=1)
    interview_state["questions"].append(first_question)
    interview_state["question_count"] = 1

    return _question_response(
        text=first_question,
        question_number=interview_state["question_count"],
        interview_complete=False,
    )


@app.route("/submit-answer", methods=["POST"])
def submit_answer():
    if interview_state["question_count"] == 0:
        return _json_error("Start the interview before submitting an answer.", 400)

    if interview_state["complete"]:
        return _json_error("This interview session has already ended.", 400)

    answer = _normalize_whitespace(request.form.get("answer_text", ""))
    audio_file = request.files.get("audio")

    if not answer and audio_file and audio_file.filename:
        try:
            answer = _transcribe_audio_file(audio_file)
        except Exception as exc:
            return _json_error(
                "Speech-to-text failed. Type the answer instead or check AssemblyAI.",
                502,
                str(exc),
            )

    if not answer:
        return _json_error(
            "No answer was provided. Record audio or type an answer before submitting.",
            400,
        )

    interview_state["answers"].append(answer)
    interview_state["feedback"] = None

    if interview_state["question_count"] >= MAX_QUESTIONS:
        interview_state["complete"] = True
        closing_text = (
            "Thanks, that wraps up the interview. Open the feedback section to review "
            "your results."
        )
        return _question_response(
            text=closing_text,
            question_number=interview_state["question_count"],
            interview_complete=True,
        )

    next_question_number = interview_state["question_count"] + 1
    next_question = _generate_question(
        question_number=next_question_number,
        previous_answer=answer,
    )
    interview_state["questions"].append(next_question)
    interview_state["question_count"] = next_question_number

    return _question_response(
        text=next_question,
        question_number=interview_state["question_count"],
        interview_complete=False,
    )


@app.route("/get-feedback", methods=["POST"])
def get_feedback():
    if interview_state["question_count"] == 0:
        return _json_error("Start an interview before requesting feedback.", 400)

    interview_state["complete"] = True
    feedback = _generate_feedback()
    return jsonify({"success": True, "feedback": feedback})


if __name__ == "__main__":
    app.run(debug=True, port=5000)
