import { describe, expect, it } from 'vitest';
import { paramsSchemaSchema, paramsValidator, sampleParams } from './params-schema.js';
import { checkTemplates, pickLocale, placeholders, render } from './templates.js';

describe('render', () => {
  it('fills placeholders and leaves missing ones empty', () => {
    expect(render('{{actor}} wrote in {{ group }}{{missing}}', { actor: 'Ana', group: 'Santa' })).toBe(
      'Ana wrote in Santa',
    );
  });

  it('lists placeholders', () => {
    expect(placeholders('{{a}} and {{ b }}')).toEqual(['a', 'b']);
  });
});

describe('checkTemplates', () => {
  const sample = { actor: 'x', group: 'x' };

  it('accepts templates that use declared params', () => {
    const problems = checkTemplates(
      { en: { inApp: { title: '{{actor}} wrote', body: 'in {{group}}' }, push: { title: 'New message' } } },
      ['actor', 'group'],
      [],
      sample,
    );
    expect(problems).toEqual([]);
  });

  it('refuses an unknown param', () => {
    const problems = checkTemplates({ en: { inApp: { title: '{{who}}' } } }, ['actor'], [], sample);
    expect(problems).toContainEqual({ path: 'en.inApp.title', message: 'Unknown param {{who}}' });
  });

  it('refuses a param in a push that is not in pushParams', () => {
    const problems = checkTemplates(
      { en: { inApp: { title: 'x' }, push: { title: '{{actor}} reserved' } } },
      ['actor'],
      [],
      sample,
    );
    expect(problems[0]?.path).toBe('en.push.title');
  });

  it('allows a param in a push that is in pushParams', () => {
    const problems = checkTemplates(
      { en: { inApp: { title: 'x' }, push: { title: '{{group}}' } } },
      ['group'],
      ['group'],
      sample,
    );
    expect(problems).toEqual([]);
  });

  it('refuses a placeholder that is not closed', () => {
    const problems = checkTemplates({ en: { inApp: { title: 'Hi {{actor' } } }, ['actor'], [], sample);
    expect(problems[0]?.message).toMatch(/not closed/);
  });
});

describe('params schema', () => {
  const schema = paramsSchemaSchema.parse({
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    type: 'object',
    properties: {
      actor: { type: 'string', maxLength: 50 },
      count: { type: 'integer', minimum: 1 },
      kind: { type: 'string', maxLength: 10, enum: ['gift', 'group'] },
    },
    required: ['actor'],
    additionalProperties: false,
  });

  it('accepts what zod writes with toJSONSchema', () => {
    expect(paramsValidator(schema).safeParse({ actor: 'Ana', count: 2, kind: 'gift' }).success).toBe(true);
  });

  it('refuses unknown keys, missing required ones and wrong values', () => {
    const check = paramsValidator(schema);
    expect(check.safeParse({ actor: 'Ana', email: 'ana@example.com' }).success).toBe(false);
    expect(check.safeParse({ count: 2 }).success).toBe(false);
    expect(check.safeParse({ actor: 'x'.repeat(51) }).success).toBe(false);
    expect(check.safeParse({ actor: 'Ana', kind: 'other' }).success).toBe(false);
    expect(check.safeParse({ actor: 'Ana', count: 1.5 }).success).toBe(false);
  });

  it('makes sample params that pass', () => {
    expect(paramsValidator(schema).safeParse(sampleParams(schema)).success).toBe(true);
  });

  it('refuses a string without maxLength and nested objects', () => {
    expect(paramsSchemaSchema.safeParse({ type: 'object', properties: { a: { type: 'string' } } }).success).toBe(false);
    expect(paramsSchemaSchema.safeParse({ type: 'object', properties: { a: { type: 'object' } } }).success).toBe(false);
  });
});

describe('pickLocale', () => {
  it('falls back from region to language to default', () => {
    expect(pickLocale(['en', 'sq'], 'sq-AL', 'en')).toBe('sq');
    expect(pickLocale(['en', 'sq'], 'de', 'en')).toBe('en');
    expect(pickLocale(['sq'], undefined, 'en')).toBe('sq');
  });
});
