// Global State
let mediaRecorder = null;
let recordingChunks = [];
let recordedBlob = null;
let currentSubject = null;
let isSpeaking = false;
let currentAudio = null;
let currentAudioUrl = null;
let currentUtterance = null;

const API_BASE_URL = "http://127.0.0.1:5000";
const SCORE_CIRCLE_LENGTH = 251.2;

// DOM Elements
const welcomeState = document.getElementById("welcomeState");
const interviewState = document.getElementById("interviewState");
const subjectBtns = document.querySelectorAll(".subject-btn");
const subjectBadge = document.getElementById("subjectBadge");
const subjectIcon = document.getElementById("subjectIcon");
const questionNum = document.getElementById("questionNum");
const speakingBubble = document.getElementById("speakingBubble");
const questionCard = document.getElementById("questionCard");
const questionText = document.getElementById("questionText");
const startInterviewBtn = document.getElementById("startInterviewBtn");
const recordBtn = document.getElementById("recordBtn");
const micIcon = document.getElementById("micIcon");
const stopIcon = document.getElementById("stopIcon");
const recordingStatus = document.getElementById("recordingStatus");
const submitBtn = document.getElementById("submitBtn");
const endInterviewBtn = document.getElementById("endInterviewBtn");
const answerInput = document.getElementById("answerInput");
const feedbackSection = document.getElementById("feedbackSection");
const getFeedbackArea = document.getElementById("getFeedbackArea");
const getFeedbackBtn = document.getElementById("getFeedbackBtn");
const feedbackContent = document.getElementById("feedbackContent");
const feedbackSubject = document.getElementById("feedbackSubject");
const scoreCircle = document.getElementById("scoreCircle");
const scoreValue = document.getElementById("scoreValue");
const feedbackText = document.getElementById("feedbackText");
const improvementText = document.getElementById("improvementText");
const newInterviewBtn = document.getElementById("newInterviewBtn");

// Subject Icons Map
const iconMap = {
    "Self Introduction": "fas fa-user text-blue-400",
    "Generative AI": "fas fa-brain text-purple-400",
    "Python": "fab fa-python text-yellow-400",
    "English": "fas fa-language text-green-400",
    "HTML": "fab fa-html5 text-orange-400",
    "CSS": "fab fa-css3-alt text-blue-400"
};

const startInterviewApiUrl = `${API_BASE_URL}/start-interview`;
const submitAnswerApiUrl = `${API_BASE_URL}/submit-answer`;
const getFeedbackApiUrl = `${API_BASE_URL}/get-feedback`;


// ========== UI HELPERS ==========

function setStatus(message) {
    recordingStatus.textContent = message;
}

function setQuestionText(text) {
    if (!text) {
        questionText.textContent = "";
        questionCard.classList.add("hidden");
        return;
    }

    questionText.textContent = text;
    questionCard.classList.remove("hidden");
}

function resetCapturedAudio() {
    recordedBlob = null;
    recordingChunks = [];
}

function clearAnswerInputs() {
    resetCapturedAudio();
    answerInput.value = "";
    updateSubmitAvailability();
}

function updateScoreCircle(score) {
    const numericScore = Math.max(0, Math.min(5, Number(score) || 0));
    const offset = SCORE_CIRCLE_LENGTH - (numericScore / 5) * SCORE_CIRCLE_LENGTH;
    scoreCircle.style.strokeDasharray = `${SCORE_CIRCLE_LENGTH}`;
    scoreCircle.style.strokeDashoffset = offset;
    scoreValue.textContent = numericScore;
}

function updateSubmitAvailability() {
    const hasTypedAnswer = answerInput.value.trim().length > 0;
    const hasRecordedAnswer = Boolean(recordedBlob);
    const canSubmit = !isSpeaking && (hasTypedAnswer || hasRecordedAnswer);

    submitBtn.disabled = !canSubmit;

    if (hasTypedAnswer || hasRecordedAnswer) {
        submitBtn.classList.remove("hidden");
    } else {
        submitBtn.classList.add("hidden");
    }
}

function showInterviewPanel(subject) {
    currentSubject = subject;

    subjectBtns.forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.subject === subject);
    });

    welcomeState.classList.add("hidden");
    interviewState.classList.remove("hidden");
    feedbackSection.classList.add("hidden");

    subjectBadge.textContent = subject;
    subjectIcon.className = `${iconMap[subject] || iconMap.Python} text-2xl`;
    questionNum.textContent = "1";

    answerInput.disabled = false;
    answerInput.value = "";
    setQuestionText("");

    speakingBubble.classList.add("hidden");
    startInterviewBtn.classList.remove("hidden");
    recordBtn.classList.add("hidden");
    recordBtn.disabled = true;
    submitBtn.classList.add("hidden");
    submitBtn.disabled = true;
    endInterviewBtn.disabled = true;
    setStatus("Click Start Interview to begin.");
}

function updateQuestionNumber(number) {
    questionNum.textContent = String(number);
}

function showSpeakingBubble() {
    speakingBubble.classList.remove("hidden");
}

function hideSpeakingBubble() {
    speakingBubble.classList.add("hidden");
}

function enableRecording() {
    if (feedbackSection.classList.contains("hidden")) {
        recordBtn.disabled = false;
        endInterviewBtn.disabled = false;
        answerInput.disabled = false;
        setStatus("Record or type your answer.");
        updateSubmitAvailability();
    }
}

function disableRecording() {
    recordBtn.disabled = true;
    submitBtn.disabled = true;
}

function showFeedbackSection() {
    feedbackSection.classList.remove("hidden");
    getFeedbackArea.classList.remove("hidden");
    feedbackContent.classList.add("hidden");
    endInterviewBtn.disabled = true;
    answerInput.disabled = true;
    disableRecording();
    setStatus("Interview ended.");
    hideSpeakingBubble();
}

function displayFeedback(data) {
    feedbackSubject.textContent = data.subject || currentSubject || "Interview";
    updateScoreCircle(data.candidate_score || 0);
    feedbackText.textContent = data.feedback || "No feedback available.";
    improvementText.textContent = data.areas_of_improvement || "No suggestions available.";

    getFeedbackArea.classList.add("hidden");
    feedbackContent.classList.remove("hidden");
}

function cleanupAudioUrl() {
    if (currentAudioUrl) {
        URL.revokeObjectURL(currentAudioUrl);
        currentAudioUrl = null;
    }
}

function stopActiveSpeech() {
    if (currentAudio) {
        currentAudio.pause();
        currentAudio = null;
    }
    cleanupAudioUrl();

    if ("speechSynthesis" in window) {
        window.speechSynthesis.cancel();
    }
    currentUtterance = null;
    isSpeaking = false;
    hideSpeakingBubble();
}

function startSpeakingState() {
    stopActiveSpeech();
    isSpeaking = true;
    showSpeakingBubble();
    recordBtn.disabled = true;
    submitBtn.disabled = true;
    setStatus("Natalie is speaking...");
}

function finishSpeakingState() {
    isSpeaking = false;
    hideSpeakingBubble();
    updateSubmitAvailability();

    if (feedbackSection.classList.contains("hidden")) {
        enableRecording();
    }
}

function resetToWelcome() {
    currentSubject = null;
    mediaRecorder = null;
    stopActiveSpeech();
    clearAnswerInputs();

    subjectBtns.forEach((btn) => {
        btn.classList.remove("active");
    });

    welcomeState.classList.remove("hidden");
    interviewState.classList.add("hidden");
    feedbackSection.classList.add("hidden");
    getFeedbackArea.classList.remove("hidden");
    feedbackContent.classList.add("hidden");
    setQuestionText("");

    recordBtn.classList.remove("bg-red-500", "text-white", "recording-active");
    recordBtn.classList.add("bg-zinc-800/80", "text-gray-400");
    micIcon.classList.remove("hidden");
    stopIcon.classList.add("hidden");
    answerInput.disabled = false;

    updateScoreCircle(0);
    getFeedbackBtn.textContent = "Get Feedback";
    getFeedbackBtn.disabled = false;
    setStatus("Click Start Interview to begin.");
}


// ========== NETWORK HELPERS ==========

async function getErrorMessage(response) {
    try {
        const data = await response.json();
        return data.error || data.details || `Request failed (${response.status})`;
    } catch {
        return `Request failed (${response.status})`;
    }
}

function getQuestionTextFromHeaders(response) {
    const encodedText = response.headers.get("X-Question-Text");
    if (!encodedText) return "";

    try {
        return decodeURIComponent(encodedText);
    } catch {
        return encodedText;
    }
}


// ========== AUDIO FUNCTIONS ==========

function playBrowserSpeech(text, onComplete) {
    setQuestionText(text);

    if (!("speechSynthesis" in window)) {
        finishSpeakingState();
        if (onComplete) onComplete();
        return;
    }

    const utterance = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices();
    const preferredVoice = voices.find((voice) => /^en/i.test(voice.lang)) || null;

    if (preferredVoice) {
        utterance.voice = preferredVoice;
    }

    utterance.rate = 1;
    utterance.pitch = 1;
    currentUtterance = utterance;

    startSpeakingState();

    utterance.onend = () => {
        currentUtterance = null;
        finishSpeakingState();
        if (onComplete) onComplete();
    };

    utterance.onerror = () => {
        currentUtterance = null;
        finishSpeakingState();
        if (onComplete) onComplete();
    };

    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
}

function handleAudioStream(response, onComplete) {
    const reader = response.body && response.body.getReader ? response.body.getReader() : null;
    if (!reader || !("MediaSource" in window)) {
        playBrowserSpeech(getQuestionTextFromHeaders(response), onComplete);
        return;
    }

    const decoder = new TextDecoder();
    const mediaSource = new MediaSource();
    const audioUrl = URL.createObjectURL(mediaSource);
    let sourceBuffer = null;
    let queue = [];
    let streamFinished = false;
    let finalized = false;

    startSpeakingState();

    currentAudio = new Audio(audioUrl);
    currentAudioUrl = audioUrl;

    function finalizePlayback() {
        if (finalized) return;
        finalized = true;
        currentAudio = null;
        cleanupAudioUrl();
        finishSpeakingState();
        if (onComplete) onComplete();
    }

    function flushQueue() {
        if (!sourceBuffer || sourceBuffer.updating) return;

        if (queue.length > 0) {
            sourceBuffer.appendBuffer(queue.shift());
            return;
        }

        if (streamFinished && mediaSource.readyState === "open") {
            try {
                mediaSource.endOfStream();
            } catch {
                finalizePlayback();
            }
        }
    }

    mediaSource.addEventListener("sourceopen", () => {
        try {
            sourceBuffer = mediaSource.addSourceBuffer("audio/mpeg");
            sourceBuffer.addEventListener("updateend", flushQueue);
            flushQueue();
        } catch {
            finalizePlayback();
        }
    });

    currentAudio.onended = finalizePlayback;
    currentAudio.onerror = finalizePlayback;

    const playAttempt = currentAudio.play();
    if (playAttempt && typeof playAttempt.catch === "function") {
        playAttempt.catch(() => {
            finalizePlayback();
        });
    }

    function processChunk({ done, value }) {
        if (done) {
            streamFinished = true;
            flushQueue();
            return;
        }

        const textChunk = decoder.decode(value, { stream: true });
        textChunk.split("\n").forEach((line) => {
            if (!line.trim()) return;

            try {
                const binaryString = atob(line);
                const bytes = new Uint8Array(binaryString.length);

                for (let index = 0; index < binaryString.length; index += 1) {
                    bytes[index] = binaryString.charCodeAt(index);
                }

                queue.push(bytes);
                flushQueue();
            } catch (error) {
                console.error("Audio decode error:", error);
            }
        });

        reader.read().then(processChunk).catch(finalizePlayback);
    }

    reader.read().then(processChunk).catch(finalizePlayback);
}


// ========== RECORDING FUNCTIONS ==========

function startRecording() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setStatus("Microphone access is not supported in this browser.");
        return;
    }

    navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
        const options = { mimeType: "audio/webm;codecs=opus" };
        if (!MediaRecorder.isTypeSupported(options.mimeType)) {
            options.mimeType = "audio/webm";
        }

        resetCapturedAudio();
        updateSubmitAvailability();

        mediaRecorder = new MediaRecorder(stream, options);
        recordingChunks = [];

        mediaRecorder.ondataavailable = (event) => {
            if (event.data.size > 0) {
                recordingChunks.push(event.data);
            }
        };

        mediaRecorder.onstop = () => {
            recordedBlob = new Blob(recordingChunks, { type: "audio/webm" });
            stream.getTracks().forEach((track) => track.stop());
            setStatus("Recording complete. Submit or keep editing your typed answer.");
            updateSubmitAvailability();
        };

        mediaRecorder.start();

        recordBtn.classList.remove("bg-zinc-800/80", "text-gray-400");
        recordBtn.classList.add("bg-red-500", "text-white", "recording-active");
        micIcon.classList.add("hidden");
        stopIcon.classList.remove("hidden");
        submitBtn.classList.add("hidden");
        endInterviewBtn.disabled = true;
        setStatus("Recording...");
    }).catch(() => {
        setStatus("Microphone permission was denied. Type your answer instead.");
    });
}

function stopRecording() {
    if (!mediaRecorder || mediaRecorder.state === "inactive") return;

    mediaRecorder.stop();

    recordBtn.classList.remove("bg-red-500", "text-white", "recording-active");
    recordBtn.classList.add("bg-zinc-800/80", "text-gray-400");
    micIcon.classList.remove("hidden");
    stopIcon.classList.add("hidden");
    endInterviewBtn.disabled = false;
    setStatus("Processing recording...");
}


// ========== API FLOW ==========

async function handleInterviewResponse(response) {
    if (!response.ok) {
        throw new Error(await getErrorMessage(response));
    }

    const questionNumber = response.headers.get("X-Question-Number");
    const headerQuestionText = getQuestionTextFromHeaders(response);
    const isComplete = response.headers.get("X-Interview-Complete") === "true";
    const contentType = response.headers.get("content-type") || "";

    if (questionNumber) {
        updateQuestionNumber(questionNumber);
    }

    if (headerQuestionText) {
        setQuestionText(headerQuestionText);
    }

    if (contentType.includes("text/plain")) {
        handleAudioStream(response, () => {
            if (isComplete) {
                showFeedbackSection();
            }
        });
        return;
    }

    const data = await response.json();
    const spokenText = data.question || headerQuestionText || "";

    if (spokenText) {
        playBrowserSpeech(spokenText, () => {
            if (isComplete) {
                showFeedbackSection();
            }
        });
    } else if (isComplete) {
        showFeedbackSection();
    } else {
        enableRecording();
    }
}

async function startInterview() {
    startInterviewBtn.classList.add("hidden");
    recordBtn.classList.remove("hidden");
    clearAnswerInputs();
    setStatus("Connecting...");

    try {
        const response = await fetch(startInterviewApiUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ subject: currentSubject })
        });

        await handleInterviewResponse(response);
    } catch (error) {
        setStatus(error.message || "Backend not connected.");
        hideSpeakingBubble();
        recordBtn.classList.add("hidden");
        startInterviewBtn.classList.remove("hidden");
    }
}

async function submitAnswer() {
    const typedAnswer = answerInput.value.trim();
    if (!recordedBlob && !typedAnswer) return;

    disableRecording();
    endInterviewBtn.disabled = true;
    setStatus("Submitting...");

    const formData = new FormData();
    if (recordedBlob) {
        formData.append("audio", recordedBlob, "answer.webm");
    }
    if (typedAnswer) {
        formData.append("answer_text", typedAnswer);
    }

    try {
        const response = await fetch(submitAnswerApiUrl, {
            method: "POST",
            body: formData
        });

        await handleInterviewResponse(response);
        clearAnswerInputs();
    } catch (error) {
        setStatus(error.message || "Connection error.");
        enableRecording();
    }
}

async function endInterview() {
    if (!confirm("End interview and get feedback?")) return;

    disableRecording();
    endInterviewBtn.disabled = true;
    setStatus("Ending interview...");

    await getFeedback();
}

async function getFeedback() {
    showFeedbackSection();
    getFeedbackBtn.textContent = "Generating...";
    getFeedbackBtn.disabled = true;

    try {
        const response = await fetch(getFeedbackApiUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({})
        });

        if (!response.ok) {
            throw new Error(await getErrorMessage(response));
        }

        const data = await response.json();
        if (data.success) {
            displayFeedback(data.feedback);
            return;
        }

        throw new Error("Feedback could not be generated.");
    } catch (error) {
        getFeedbackBtn.textContent = "Error - Retry";
        getFeedbackBtn.disabled = false;
        setStatus(error.message || "Feedback generation failed.");
    }
}


// ========== EVENT LISTENERS ==========

subjectBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
        if (currentSubject === btn.dataset.subject) return;
        resetToWelcome();
        showInterviewPanel(btn.dataset.subject);
    });
});

answerInput.addEventListener("input", () => {
    updateSubmitAvailability();
    if (answerInput.value.trim() && !isSpeaking) {
        setStatus("Ready to submit your answer.");
    } else if (!answerInput.value.trim() && !recordedBlob && !isSpeaking) {
        setStatus("Record or type your answer.");
    }
});

startInterviewBtn.addEventListener("click", startInterview);

recordBtn.addEventListener("click", () => {
    if (isSpeaking || recordBtn.disabled) return;

    if (!mediaRecorder || mediaRecorder.state === "inactive") {
        startRecording();
    } else {
        stopRecording();
    }
});

submitBtn.addEventListener("click", submitAnswer);
endInterviewBtn.addEventListener("click", endInterview);
getFeedbackBtn.addEventListener("click", getFeedback);
newInterviewBtn.addEventListener("click", resetToWelcome);
