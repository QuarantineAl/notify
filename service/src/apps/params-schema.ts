import { z } from 'zod';

// The params an event type accepts, written as a small subset of JSON Schema:
// a flat object of strings (with a maximum length), numbers, integers and
// booleans, with no other keys. An app that defines its params with zod gets
// this from z.toJSONSchema(). Unknown keys are refused, so personal data
// can't slip into a notification by accident (design, Contract).

export const PARAM_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const MAX_PARAMS = 30;

const stringParam = z
  .object({
    type: z.literal('string'),
    maxLength: z.int().min(1).max(500),
    minLength: z.int().min(0).optional(),
    enum: z.array(z.string().max(500)).min(1).max(100).optional(),
    description: z.string().max(500).optional(),
  })
  .strict();

const numberParam = z
  .object({
    type: z.enum(['number', 'integer']),
    minimum: z.number().optional(),
    maximum: z.number().optional(),
    description: z.string().max(500).optional(),
  })
  .strict();

const booleanParam = z.object({ type: z.literal('boolean'), description: z.string().max(500).optional() }).strict();

const paramSchema = z.discriminatedUnion('type', [stringParam, numberParam, booleanParam]);

export const paramsSchemaSchema = z
  .object({
    $schema: z.string().optional(),
    type: z.literal('object'),
    properties: z
      .record(z.string().regex(PARAM_NAME), paramSchema)
      .refine((properties) => Object.keys(properties).length <= MAX_PARAMS, `At most ${MAX_PARAMS} params`),
    required: z.array(z.string()).optional(),
    additionalProperties: z.literal(false).optional(),
  })
  .strict()
  .refine((schema) => (schema.required ?? []).every((name) => name in schema.properties), {
    message: 'Every name in required must be a property',
    path: ['required'],
  });

export type ParamsSchema = z.infer<typeof paramsSchemaSchema>;
type ParamSchema = z.infer<typeof paramSchema>;

export function paramNames(schema: ParamsSchema): string[] {
  return Object.keys(schema.properties);
}

// The checker for one type's params, built once from its schema.
export function paramsValidator(schema: ParamsSchema): z.ZodType<Record<string, string | number | boolean>> {
  const required = new Set(schema.required ?? []);
  const shape: Record<string, z.ZodType> = {};
  for (const [name, param] of Object.entries(schema.properties)) {
    const field = fieldFor(param);
    shape[name] = required.has(name) ? field : field.optional();
  }
  return z.strictObject(shape) as unknown as z.ZodType<Record<string, string | number | boolean>>;
}

function fieldFor(param: ParamSchema): z.ZodType {
  switch (param.type) {
    case 'string': {
      let field = z.string().max(param.maxLength);
      if (param.minLength !== undefined) field = field.min(param.minLength);
      if (param.enum) {
        const allowed = new Set(param.enum);
        return field.refine((value) => allowed.has(value), 'Not one of the allowed values');
      }
      return field;
    }
    case 'number':
    case 'integer': {
      let field = param.type === 'integer' ? z.int() : z.number();
      if (param.minimum !== undefined) field = field.min(param.minimum);
      if (param.maximum !== undefined) field = field.max(param.maximum);
      return field;
    }
    case 'boolean':
      return z.boolean();
  }
}

// A value of each param that passes its schema, to try every template with.
export function sampleParams(schema: ParamsSchema): Record<string, string | number | boolean> {
  const sample: Record<string, string | number | boolean> = {};
  for (const [name, param] of Object.entries(schema.properties)) {
    switch (param.type) {
      case 'string':
        sample[name] = param.enum?.[0] ?? 'x'.repeat(Math.max(param.minLength ?? 1, 1));
        break;
      case 'number':
      case 'integer':
        sample[name] = param.minimum ?? (param.maximum !== undefined ? Math.min(param.maximum, 1) : 1);
        break;
      case 'boolean':
        sample[name] = true;
        break;
    }
  }
  return sample;
}
