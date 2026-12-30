import { DrizzleQueryError } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { errorText } from './error-text.js';

describe('errorText', () => {
  it('says what failed in a query, without its values', () => {
    const error = new DrizzleQueryError(
      'insert into x values ($1)',
      ['ana@example.test'],
      new Error('connection lost'),
    );
    for (const text of [errorText(error), errorText(error, 'stack')]) {
      expect(text).toContain('insert into x values ($1)');
      expect(text).toContain('connection lost');
      expect(text).not.toContain('ana@example.test');
    }
  });

  it('keeps other errors as they are', () => {
    expect(errorText(new Error('no'))).toBe('no');
    expect(errorText(new Error('no'), 'stack')).toContain('error-text.spec');
    expect(errorText('odd')).toBe('odd');
  });

  it('names each address that could not be reached, since the error itself says nothing', () => {
    const tried = ['::1', '127.0.0.1'].map((address) => new Error(`connect ECONNREFUSED ${address}:5432`));
    expect(errorText(new AggregateError(tried))).toBe(
      'connect ECONNREFUSED ::1:5432, connect ECONNREFUSED 127.0.0.1:5432',
    );
    expect(errorText(new AggregateError(tried, 'All failed'))).toBe('All failed');
  });
});
