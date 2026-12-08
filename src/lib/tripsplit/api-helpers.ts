import { NextResponse } from 'next/server';
import { ZodError } from 'zod';
import { mapRpcError } from './trip-service';

export function jsonError(message: string, status = 400, code = 'BAD_REQUEST') {
  return NextResponse.json({ error: message, code }, { status });
}

export function handleRouteError(err: unknown) {
  if (err instanceof ZodError) {
    const first = err.errors[0];
    return jsonError(
      first ? `${first.path.join('.') || 'input'}: ${first.message}` : 'Invalid request payload',
      400,
      'VALIDATION_ERROR'
    );
  }
  if (err instanceof Error) {
    const mapped = mapRpcError({ message: err.message });
    return jsonError(mapped.message, mapped.status, mapped.code);
  }
  return jsonError('Unexpected server error', 500, 'INTERNAL_ERROR');
}
