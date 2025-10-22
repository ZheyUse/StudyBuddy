// Lightweight Express server to proxy to an LLM provider for quiz generation
// Usage: set environment variables per README and run `node server.js`
// Load local .env when present
try{ require('dotenv').config(); }catch(e){}
const express = require('express');
const fetch = require('node-fetch');
// Optional proxy agent if HTTPS_PROXY/HTTP_PROXY is set in environment
let proxyAgent = null;
const proxyUrl = process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy || null;
if(proxyUrl){
  try{
    const HttpsProxyAgent = require('https-proxy-agent');
    proxyAgent = new HttpsProxyAgent(proxyUrl);
    console.log('Using proxy for outbound requests:', proxyUrl.replace(/(:\/\/).+/,'$1[REDACTED]'));
  }catch(e){
    console.warn('https-proxy-agent not installed or failed to load; outbound requests will not use proxy.');
  }
}
const path = require('path');
const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3000;

// Small helper to report which providers are configured (DO NOT print keys)
function providerStatus(){
  return {
    openrouter: !!process.env.OPENROUTER_API_KEY,
    vertex: !!process.env.VERTEX_API_KEY && !!process.env.GOOGLE_PROJECT,
    openai: !!process.env.OPENAI_API_KEY
  };
}

app.post('/api/generate-quiz', async (req, res) => {
  const { text, numQuestions=10, title='Study Quiz' } = req.body || {};
  if(!text) return res.status(400).json({error:'text is required'});

  let lastError = null;

  // Try Vertex AI (Google Gemini) if configured via VERTEX_API_KEY and GOOGLE_PROJECT
  const vertexKey = process.env.VERTEX_API_KEY;
  const googleProject = process.env.GOOGLE_PROJECT;
  const vertexLocation = process.env.VERTEX_LOCATION || 'us-central1';
  const vertexModel = process.env.VERTEX_MODEL || 'text-bison@001';
  if(vertexKey && googleProject){
    try{
      // Note: Vertex AI endpoints and request shapes can differ between models and versions.
      // This call uses the REST generative `:generateText` style endpoint with an API key.
      const url = `https://${vertexLocation}-aiplatform.googleapis.com/v1/projects/${googleProject}/locations/${vertexLocation}/models/${encodeURIComponent(vertexModel)}:generateText?key=${vertexKey}`;
  // Strong prompt that instructs the model to return strict JSON only.
  const prompt = `You are a helpful assistant that MUST return valid JSON only (no backticks, no surrounding text, no markdown).\nReturn an object with shape:\n{\n  "title": string,\n  "questions": [ { "question": string, "choices": [string,string,string,string], "answerIndex": 0|1|2|3, "raw": string } ... ]\n}\nCreate ${numQuestions} multiple-choice questions (4 choices each) from the following study notes. Each question should be concise and meaningful. The 'raw' field should contain the original sentence or phrase the question was generated from.\nNotes:\n${text}`;
      const r = await fetch(url,{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({prompt, temperature:0.2, maxOutputTokens:800}),
        agent: proxyAgent || undefined
      });
      if(!r.ok) throw new Error(`Vertex error ${r.status}`);
      const j = await r.json();
      // Vertex responses vary; attempt to find text in known fields
      const textResp = j?.candidates?.[0]?.content || j?.output || JSON.stringify(j);
      try{ const obj = JSON.parse(textResp); return res.json(obj); }catch(e){
        return res.json({title,questions:[{question:textResp,choices:['A','B','C','D'],answerIndex:0,raw:textResp}]});
      }
    }catch(err){
      console.error('Vertex call failed',err);
      lastError = `Vertex error: ${err.message}`;
      // fall through to try OpenAI if available
    }
  }

  // Try OpenRouter (openrouter.ai) if configured. This supports many third-party models through OpenRouter.
  const openRouterKey = process.env.OPENROUTER_API_KEY;
  const openRouterModel = process.env.OPENROUTER_MODEL || process.env.VERTEX_MODEL;
  if(openRouterKey){
    try{
      console.log(`Attempting OpenRouter model: ${openRouterModel}`);
      const prompt = `You are a helpful assistant that MUST return valid JSON only (no backticks, no surrounding text, no markdown).\nReturn an object with shape:\n{\n  "title": string,\n  "questions": [ { "question": string, "choices": [string,string,string,string], "answerIndex": 0|1|2|3, "raw": string } ... ]\n}\nCreate ${numQuestions} multiple-choice questions (4 choices each) from the following study notes. Each question should be concise and meaningful. The 'raw' field should contain the original sentence or phrase the question was generated from.\nNotes:\n${text}`;
      // Use OpenRouter API path and message.content as an array (matches the curl example)
      const body = {
        model: openRouterModel,
        messages: [ { role: 'user', content: [ { type: 'text', text: prompt } ] } ],
        temperature: 0.2
      };
      // Use retry logic for transient upstream rate limits (HTTP 429)
      const doFetch = async ()=>{
        const resp = await fetch('https://openrouter.ai/api/v1/chat/completions',{
          method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${openRouterKey}`},body:JSON.stringify(body),
          agent: proxyAgent || undefined
        });
        const raw = await resp.text();
        if(!resp.ok) throw new Error(`OpenRouter error ${resp.status}: ${raw.slice(0,500)}`);
        return raw;
      };
      const raw = await retryWithBackoff(doFetch, {retries:3, minDelay:800, maxDelay:3500});
      let j;
      try{ j = JSON.parse(raw); }catch(e){ throw new Error(`OpenRouter returned invalid JSON (first 500 chars): ${raw.slice(0,500)}`); }
      // OpenRouter may return message.content as an array of blocks; extract any text blocks
      function extractTextFromContent(c){
        if(!c) return null;
        if(typeof c === 'string') return c;
        if(Array.isArray(c)){
          // join text fields from known block shapes
          const parts = [];
          for(const item of c){
            if(!item) continue;
            if(typeof item === 'string') parts.push(item);
            else if(item.type === 'text' && item.text) parts.push(item.text);
            else if(item.type === 'output_text' && item.text) parts.push(item.text);
            else if(item.type === 'message' && item.content){
              // nested content
              const nested = extractTextFromContent(item.content);
              if(nested) parts.push(nested);
            }
            else if(item.text) parts.push(item.text);
          }
          return parts.join('\n\n');
        }
        if(typeof c === 'object' && c.text) return c.text;
        return null;
      }
      const content = j.choices?.[0]?.message?.content || j.choices?.[0]?.text || j;
      const textResp = extractTextFromContent(content) || JSON.stringify(j);
      const parsed = tryParseJSON(textResp);
      if(parsed) return res.json(parsed);
      return res.json({title,questions:[{question:textResp,choices:['A','B','C','D'],answerIndex:0,raw:textResp}]});
    }catch(err){
      console.error('OpenRouter call failed',err);
      lastError = `OpenRouter error: ${err.message}`;
      // fall through to try other providers
    }
  }

  // Example: If OPENAI_API_KEY is set, call OpenAI's /v1/chat/completions OR use other providers
  const openaiKey = process.env.OPENAI_API_KEY;
  if(openaiKey){
    try{
      const prompt = `Create ${numQuestions} multiple-choice questions (4 choices each, label answers 0-3 as answerIndex) from the following study notes. Return JSON: {title,questions:[{question,choices,answerIndex,raw}]}. Avoid extra commentary.\n\nNotes:\n${text}`;
      const body = {
        model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
        messages:[{role:'user',content:prompt}],
        max_tokens: 1000,
      };
      const r = await fetch('https://api.openai.com/v1/chat/completions',{
        method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${openaiKey}`},body:JSON.stringify(body),
        agent: proxyAgent || undefined
      });
      if(!r.ok) throw new Error(`OpenAI error ${r.status}`);
      const j = await r.json();
      // Try to parse assistant reply as JSON (robust extraction)
      const textResp = j.choices?.[0]?.message?.content || j.choices?.[0]?.text || '';
      const parsed = tryParseJSON(textResp);
      if(parsed) return res.json(parsed);
      // fallback: return a minimal structured response containing the raw text
      return res.json({title,questions:[{question:textResp,choices:['A','B','C','D'],answerIndex:0,raw:textResp}]});
    }catch(err){
      console.error('LLM call failed',err);
      lastError = `OpenAI error: ${err.message}`;
      // return below after attempting all providers
    }
  }

  // If we tried providers and they failed, return a 502 with the last error message (no keys)
  if(lastError) return res.status(502).json({error: 'LLM providers attempted but failed', detail: lastError});

  // If no provider configured at all, return 503
  return res.status(503).json({error:'No LLM configured on server. See README to configure OPENROUTER_API_KEY, VERTEX_API_KEY, or OPENAI_API_KEY.'});
});

// Health endpoint for quick checks
app.get('/health', (req,res)=>{
  res.json({ok:true, providers:providerStatus()});
});

// Serve static files from the directory where server.js lives (robust when run from root)
app.use(express.static(path.join(__dirname)));

app.listen(PORT, ()=>{
  console.log(`Server listening on http://localhost:${PORT}`);
  console.log('Provider status:', providerStatus());
});

// Helper: attempt to extract JSON object from a string that may contain extra text
function tryParseJSON(s){
  if(!s || typeof s !== 'string') return null;
  // First, try direct parse
  try{ return JSON.parse(s); }catch(e){}
  // Attempt to extract substring between first { and last }
  const first = s.indexOf('{');
  const last = s.lastIndexOf('}');
  if(first>=0 && last>first){
    const sub = s.slice(first, last+1);
    try{ return JSON.parse(sub); }catch(e){}
  }
  return null;
}

// retry with exponential backoff for transient errors
async function retryWithBackoff(fn, opts={retries:3,minDelay:500,maxDelay:2000}){
  const {retries,minDelay,maxDelay} = opts;
  let attempt = 0;
  while(true){
    try{ return await fn(); }catch(err){
      attempt++;
      // if no retries left, rethrow
      if(attempt>retries) throw err;
      // if it's not a 429-like error, rethrow immediately
      const msg = (err && err.message) || '';
      if(!/429|rate-limit|rate limit|rate_limited/i.test(msg)) throw err;
      const delay = Math.min(maxDelay, Math.floor(minDelay * Math.pow(2, attempt-1)) + Math.floor(Math.random()*200));
      console.log(`Transient error, retrying in ${delay}ms (attempt ${attempt}/${retries})`);
      await new Promise(r=>setTimeout(r, delay));
    }
  }
}
