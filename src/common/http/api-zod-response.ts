import { applyDecorators } from '@nestjs/common';
import { ApiResponse, type ApiResponseSchemaHost } from '@nestjs/swagger';
import { STATUS_CODES } from 'node:http';
import { z } from 'zod';

type ApiResponseSchema = ApiResponseSchemaHost['schema'];

/**
 * Documents a response with the same Zod schema the handler's return type is
 * inferred from, so the OpenAPI document (and the portal's generated client)
 * cannot drift from the code.
 */
export function ApiZodResponse(status: number, schema: z.ZodType, description?: string) {
  const jsonSchema = z.toJSONSchema(schema, {
    target: 'openapi-3.0',
    io: 'output',
    unrepresentable: 'any',
    // Dates are sent as ISO 8601 strings in JSON.
    override: (context) => {
      if (context.zodSchema._zod.def.type === 'date') {
        context.jsonSchema['type'] = 'string';
        context.jsonSchema['format'] = 'date-time';
      }
    },
  });
  return applyDecorators(
    ApiResponse({
      status,
      description: description ?? STATUS_CODES[status] ?? '',
      schema: jsonSchema as ApiResponseSchema,
    }),
  );
}
