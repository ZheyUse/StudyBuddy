Study Buddy — local server for LLM-based quiz generation

Quick start

1. Install dependencies:

   npm install

2. (Optional) Configure an LLM provider. Copy `.env.example` to `.env` and set `OPENAI_API_KEY` (or provide another provider integration in `server.js`).

3. Start the server:

   npm start

4. Open http://localhost:3000/index.html in your browser and paste notes. Toggle "Use LLM (server)" to have the server attempt to generate a better quiz.

Notes
- The server includes a basic OpenAI chat completions example. Replace or extend it for Google Gemini or other providers.
- The server runs static files from the `studybuddy` directory.

Vertex AI (Gemini) notes

- To call Vertex with an API key, create an API key in Google Cloud and set `VERTEX_API_KEY`.
- The `GOOGLE_PROJECT` should be your GCP project id and `VERTEX_LOCATION` the model region (default `us-central1`).
- Optionally set `VERTEX_MODEL` to the model name (e.g., `text-bison@001` or a Gemini model name).
- The `server.js` contains a minimal example. For production use, prefer service account authentication and the official Google Cloud client libraries.

Strict JSON responses

- The server asks the model to return strict JSON only. If the model returns extra text the server will attempt to extract JSON from the response. That improves reliability but is not perfect — monitor results and adjust the prompt if needed.

Starting with environment variables (PowerShell example)

From your project root (PowerShell):

```powershell
$env:VERTEX_API_KEY = 'YOUR_KEY'
$env:GOOGLE_PROJECT = 'your-gcp-project-id'
npm start
```

OpenRouter example

If you use OpenRouter (openrouter.ai) to access models like `google/gemini-2.0-flash-exp:free`, set:

```powershell
$env:OPENROUTER_API_KEY = 'sk-...'
$env:OPENROUTER_MODEL = 'google/gemini-2.0-flash-exp:free'
npm start
```


Security reminder

- Do not commit API keys. Use `.env` in your local machine and add `.env` to `.gitignore`.
- Revoke and rotate keys if they are exposed.


