// Simple client-side quiz generator
(function(){
  const notesEl = document.getElementById('notes');
  const createBtn = document.getElementById('createBtn');
  const modal = document.getElementById('modal');
  const numQ = document.getElementById('numQ');
  const proceedBtn = document.getElementById('proceedBtn');
  const cancelBtn = document.getElementById('cancelBtn');
  const quizTitle = document.getElementById('quizTitle');

  createBtn.addEventListener('click', ()=>{
    modal.classList.remove('hidden');
    numQ.focus();
  });

  cancelBtn.addEventListener('click', ()=> modal.classList.add('hidden'));

  proceedBtn.addEventListener('click', async ()=>{
    const raw = notesEl.value.trim();
    const n = Math.max(1, Math.min(100, parseInt(numQ.value)||10));
    if(!raw){alert('Please paste your notes first.'); return}

    const title = quizTitle.value.trim() || 'Study Quiz';
    const sentences = extractSentences(raw).filter(s=>s.split(' ').length>3);
    if(sentences.length===0){alert('Not enough content to create questions. Paste more notes.'); return}
    const useLLM = document.getElementById('useLLM').checked;
    modal.classList.add('hidden');
    const loading = document.getElementById('loading');
    loading.classList.remove('hidden');
    loading.setAttribute('aria-hidden','false');
    if(useLLM){
      try{
        const res = await fetch('/api/generate-quiz',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:raw,numQuestions:n,title})});
        if(!res.ok) throw new Error('Server error');
        const quiz = await res.json();
        localStorage.setItem('studybuddy_quiz', JSON.stringify(quiz));
        loading.classList.add('hidden');
        loading.setAttribute('aria-hidden','true');
        window.location.href='quiz.html';
        return;
      }catch(err){
        console.warn('LLM generation failed, falling back to local generator',err);
        // show a friendly message and fall back
        alert('LLM generation failed or server is not running — using local generator instead.');
      }
    }

    const quiz = buildQuizFromSentences(sentences, n, title);
    // save to localStorage
    localStorage.setItem('studybuddy_quiz', JSON.stringify(quiz));
    // go to quiz page
    loading.classList.add('hidden');
    loading.setAttribute('aria-hidden','true');
    window.location.href = 'quiz.html';
  });

  // naive sentence splitter — splits on period, question mark, exclamation
  function extractSentences(text){
    return text.split(/(?<=[\.\?\!])\s+/).map(s=>s.replace(/\s+/g,' ').trim()).filter(Boolean);
  }

  function pickRandom(arr){ return arr[Math.floor(Math.random()*arr.length)]; }

  // Build questions by picking sentences and turning them into a question by masking a keyword
  function buildQuizFromSentences(sentences, num, title){
    const pool = [...sentences];
    const questions = [];
    for(let i=0;i<num;i++){
      if(pool.length===0) pool.push(...sentences);
      const idx = Math.floor(Math.random()*pool.length);
      const sent = pool.splice(idx,1)[0];
      const q = makeQuestionFromSentence(sent);
      questions.push(q);
    }
    return {title,questions,createdAt:Date.now()};
  }

  // create a question object {question, choices:[...], answerIndex}
  function makeQuestionFromSentence(sent){
    // pick a word to mask — prefer nouns/longer words heuristically
    const words = sent.replace(/[\.,\?\!]/g,'').split(' ').filter(Boolean);
    const candidates = words.filter(w=>w.length>3);
    const target = pickRandom(candidates.length?candidates:words);
    const correct = target;
    // create question by replacing target with blank
    const questionText = sent.replace(new RegExp('\\b'+escapeRegExp(target)+'\\b','i'), '_____');

    // create distractors by picking other words from sentences or simple variants
    const distractors = new Set();
    distractors.add(correct);
    // gather pool from random sentences
    const sentencesPool = sentencesConcat(sentencesFromWindow());
    while(distractors.size<4){
      const cand = pickRandom(sentencesPool).split(/\s+/).find(w=>w.length>2) || 'option';
      if(cand.toLowerCase()!==correct.toLowerCase()) distractors.add(stripPunct(cand));
    }

    const choices = Array.from(distractors).slice(0,4);
    // shuffle choices
    for(let i=choices.length-1;i>0;i--){
      const j=Math.floor(Math.random()*(i+1));[choices[i],choices[j]]=[choices[j],choices[i]];
    }
    const answerIndex = choices.findIndex(c=>c.toLowerCase()===correct.toLowerCase());
    return {question:questionText, choices, answerIndex, raw:sent};
  }

  // helper: try to collect nearby sentences from textarea by reading current value
  function sentencesFromWindow(){
    return extractSentences(notesEl.value);
  }

  function sentencesConcat(arr){
    return arr.length?arr: ['option','example','answer','choice'];
  }

  function stripPunct(s){ return s.replace(/^[^\w]+|[^\w]+$/g, '') }
  function escapeRegExp(s){ return s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'); }

})();
