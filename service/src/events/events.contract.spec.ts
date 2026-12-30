import { expect, it } from 'vitest';
import { z } from 'zod';
import { postEventSchema } from './events.contract.js';

// It comes from the admin page's contract, where apps are named. A change
// there must not change what apps may send without anyone noticing.
it('POST /v1/events takes the names of apps as released', () => {
  expect(z.toJSONSchema(postEventSchema.shape.app)).toMatchObject({
    type: 'string',
    pattern: '^[a-z][a-z0-9-]{0,62}$',
  });
});
