import { describe, expect, it } from 'vitest';
import { DEFAULT_FAQS } from './default-faqs.js';

describe('default FAQs', () => {
  it('cover every question in English and Urdu', () => {
    for (const faq of DEFAULT_FAQS) {
      expect(faq.en.question.length).toBeGreaterThan(5);
      expect(faq.ur.question).toMatch(/[؀-ۿ]/);
      expect(faq.ur.answer).toMatch(/[؀-ۿ]/);
    }
  });

  it('state that recording is off and monitoring is disclosed', () => {
    const answers = DEFAULT_FAQS.map((faq) => faq.en.answer).join(' ');
    expect(answers).toContain('recording is turned off');
    expect(answers).toContain('every observation is logged');
  });
});
