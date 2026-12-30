import { BadRequestException, StandardSchemaValidationPipe } from '@nestjs/common';

// Checks every @Body/@Query/@Param that names a schema (NEST-03) and answers
// 400 with each problem's path, in the shape of the error filter.
export function validationPipe(): StandardSchemaValidationPipe {
  return new StandardSchemaValidationPipe({
    transform: true,
    // Our own ones too, when they name a schema (@CustomerOf).
    validateCustomDecorators: true,
    exceptionFactory: (issues) =>
      new BadRequestException({
        code: 'invalid-request',
        message: 'The request is not valid',
        errors: issues.slice(0, 50).map((issue) => ({
          path: (issue.path ?? [])
            .map((part) => (typeof part === 'object' ? String(part.key) : String(part)))
            .join('.'),
          message: issue.message,
        })),
      }),
  });
}
