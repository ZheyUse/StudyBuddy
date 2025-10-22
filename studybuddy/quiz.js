(function(){
  const storageKey = 'studybuddy_quiz';
  const data = JSON.parse(localStorage.getItem(storageKey) || 'null');
  const quizTitle = document.getElementById('quizTitle');
  const meta = document.getElementById('meta');
  const qnum = document.getElementById('qnum');
  const questionEl = document.getElementById('question');
  const choicesEl = document.getElementById('choices');
  const feedbackEl = document.getElementById('feedback');
  const nextBtn = document.getElementById('nextBtn');
  const quitBtn = document.getElementById('quitBtn');
  const resultArea = document.getElementById('resultArea');
  const questionArea = document.getElementById('questionArea');
  const scoreText = document.getElementById('scoreText');
  const retakeBtn = document.getElementById('retakeBtn');
  const backBtn = document.getElementById('backBtn');

  if(!data){
    questionArea.innerHTML = '<p>No quiz found. Go back to create one.</p><p><a href="index.html">Create quiz</a></p>';
    return;
  }

  let idx = 0; let score = 0; const questions = data.questions;
  quizTitle.textContent = data.title || 'Quiz';
  meta.textContent = `${questions.length} questions · created ${new Date(data.createdAt).toLocaleString()}`;

  function render(){
    const q = questions[idx];
    qnum.textContent = `Question ${idx+1} of ${questions.length}`;
    questionEl.textContent = q.question;
    choicesEl.innerHTML = '';
    feedbackEl.classList.add('hidden');
    nextBtn.disabled = true;
    nextBtn.setAttribute('aria-disabled','true');

    // Shuffle indices so displayed letters change each render
    const indices = q.choices.map((_,i)=>i);
    for(let i = indices.length - 1; i > 0; i--){
      const j = Math.floor(Math.random()*(i+1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }

    const labels = ['A','B','C','D'];
    indices.forEach((origIndex, displayIndex) => {
      const text = q.choices[origIndex];
      const b = document.createElement('button');
      b.className = 'choice';
      b.type = 'button';
      b.setAttribute('tabindex','0');
      b.dataset.originalIndex = String(origIndex);
      if(origIndex === q.answerIndex) b.dataset.isCorrect = 'true';
      b.innerHTML = `<strong>${labels[displayIndex] || ''}</strong> <span class="txt">${text}</span>`;
      b.addEventListener('click', ()=> onSelect(displayIndex,b,q));
      choicesEl.appendChild(b);
    });
  }

  function onSelect(choiceIndex, btnEl, q){
    // disable all choices visually
    Array.from(choicesEl.children).forEach(ch=>ch.classList.add('disabled'));

    // Use the data attribute set during render to determine correctness
    const isCorrect = btnEl.dataset.isCorrect === 'true';
    if(isCorrect){
      btnEl.classList.add('correct');
      feedbackEl.textContent = 'Correct ✅';
      score++;
    } else {
      btnEl.classList.add('wrong');
      // find the correct button (marked by data-is-correct)
      const correctBtn = choicesEl.querySelector('[data-is-correct="true"]');
      if(correctBtn) correctBtn.classList.add('correct');
      const correctText = correctBtn ? correctBtn.querySelector('.txt').textContent : q.choices[q.answerIndex];
      feedbackEl.innerHTML = `Wrong — correct answer: <strong>${correctText}</strong>`;
    }
    feedbackEl.classList.remove('hidden');
    nextBtn.disabled = false;
    nextBtn.setAttribute('aria-disabled','false');
  }

  nextBtn.addEventListener('click', ()=>{
    idx++;
    if(idx>=questions.length){
      finish();
    } else render();
  });

  quitBtn.addEventListener('click', ()=>{
    if(confirm('Quit quiz and go back?')) window.location.href='index.html';
  });

  function finish(){
    questionArea.classList.add('hidden');
    resultArea.classList.remove('hidden');
    scoreText.textContent = `You scored ${score} out of ${questions.length} — ${(score/questions.length*100).toFixed(0)}%`;
  }

  retakeBtn.addEventListener('click', ()=>{
    // reset
    idx=0;score=0; questionArea.classList.remove('hidden'); resultArea.classList.add('hidden'); render();
  });

  backBtn.addEventListener('click', ()=> window.location.href='index.html');

  render();

})();
