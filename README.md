# AI Interview Assistant

A comprehensive AI-powered tool designed to help candidates prepare for interviews through real-time interaction, voice recognition, and personalized feedback.

## Features

- **Interactive Interviews:** Engaging AI-driven interview sessions across multiple topics.
- **Topic Selection:** Choose from specialized tracks including:
  - Self Introduction
  - Generative AI
  - Python
  - English Communication
  - HTML & CSS
  - General Professional Skills
- **Multi-Modal Input:** Submit answers via voice recording (speech-to-text) or manual typing.
- **Real-Time AI Response:** Natalie, the AI interviewer, provides verbal and textual questions.
- **Voice Synthesis:** High-quality audio streaming for an immersive experience.
- **Automated Feedback:** Receive detailed performance reports with:
  - Overall Score (1-5)
  - Detailed feedback on communication and content
  - Actionable areas of improvement

## Tech Stack

### Backend
- **Framework:** Flask (Python)
- **AI Orchestration:** LangChain
- **LLM:** Google Gemini (gemini-2.5-flash)
- **Speech-to-Text:** AssemblyAI
- **Text-to-Speech:** Murf AI

### Frontend
- **Languages:** HTML5, CSS3, JavaScript (Vanilla)
- **Styling:** Tailwind CSS (via CDN)
- **Icons:** Font Awesome

## Prerequisites

- Python 3.9+
- API Keys for the following services:
  - [Google AI Studio](https://aistudio.google.com/) (Gemini API)
  - [AssemblyAI](https://www.assemblyai.com/) (Transcription)
  - [Murf AI](https://murf.ai/) (Voice Synthesis)

## Installation & Setup

1. **Clone the repository:**
   ```bash
   git clone https://github.com/GOWTHAM2036/INTERVIEW_ASSISTANT.git
   cd INTERVIEW_ASSISTANT
   ```

2. **Backend Setup:**
   - Navigate to the `backend` directory:
     ```bash
     cd backend
     ```
   - Create a virtual environment:
     ```bash
     python -m venv venv
     source venv/bin/activate  # On Windows: venv\Scripts\activate
     ```
   - Install dependencies:
     ```bash
     pip install flask flask-cors requests python-dotenv assemblyai langchain langchain-google-genai
     ```
   - Create a `.env` file in the `backend` directory and add your API keys:
     ```env
     GOOGLE_API_KEY=your_google_api_key
     ASSEMBLYAI_API_KEY=your_assemblyai_api_key
     MURF_API_KEY=your_murf_api_key
     ```

3. **Running the Application:**
   - Start the Flask server:
     ```bash
     python app.py
     ```
   - The backend will run on `http://127.0.0.1:5000`.

4. **Frontend Setup:**
   - Simply open `frontend/index.html` in your preferred web browser.
   - Alternatively, use a Live Server extension if using VS Code.

## Usage

1. Select a topic from the sidebar.
2. Click **Start Interview** to begin.
3. Listen to the interviewer's question and read it on the screen.
4. Provide your answer by clicking the **Mic** icon to record or by typing in the text area.
5. Click **Submit Answer** to proceed to the next question (Total 5 questions).
6. After the interview, click **Get Feedback** to review your performance analysis.

## License

This project is open-source. Please check the repository for license details.
