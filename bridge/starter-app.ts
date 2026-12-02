import type { BuiltApp } from './booth/builtApp';

/**
 * Starter app for a new booth session (copied to src/app.ts on lift).
 * The student says what "done" means; Kiro edits this file until the locked rules pass.
 */
const ANSWER = 'The capital of India is New Delhi.';

const app: BuiltApp = {
  title: 'Answer Box',
  html: '<h3>Answer Box</h3><p class="q">What is the capital of India?</p><p class="a" aria-live="polite"></p><button type="button" class="ask">Ask</button>',
  wire(root, speak) {
    const a = root.querySelector('.a')!;
    const ask = () => {
      a.textContent = ANSWER;
      speak(ANSWER);
    };
    root.querySelector('.ask')!.addEventListener('click', ask);
    ask();
  },
  code: ['const ask = () => { answer.textContent = ANSWER; speak(ANSWER); };'],
  change: 'Starter Answer Box: one Ask button.',
};

export default app;
