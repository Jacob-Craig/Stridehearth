import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/api/client';
import type { ApiErrorResponse } from '../src/types/api';
import { parseApiError } from '../src/utils/error';

describe('parseApiError', () => {
  // The kinds every endpoint can answer with (#108). The fallback is for an envelope with an empty message.
  it.each<[ApiErrorResponse['kind'], number, string]>([
    ['FORBIDDEN', 403, 'You are not allowed to do this.'],
    ['METHOD_NOT_ALLOWED', 405, 'This action is not supported.'],
    ['PAYLOAD_TOO_LARGE', 413, 'The request is larger than the Server accepts.'],
    ['UNSUPPORTED_MEDIA_TYPE', 415, 'This content type is not supported.'],
    ['INTERNAL_ERROR', 500, 'An unexpected error occurred. Please try again.'],
  ])("shows the Server's message for %s, or a fallback without one", (kind, status, fallback) => {
    const parse = (message: string) =>
      parseApiError(new ApiError(status, { kind, message } as ApiErrorResponse));

    expect(parse('From the Server.')).toEqual({
      generalError: 'From the Server.',
      fieldErrors: {},
    });
    expect(parse('')).toEqual({ generalError: fallback, fieldErrors: {} });
  });
});
