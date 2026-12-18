import {
  Injectable,
  type NestInterceptor,
  type ExecutionContext,
  type CallHandler,
} from '@nestjs/common';
import type { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

export interface ResponseEnvelope<T> {
  success: boolean;
  data: T;
  timestamp: string;
}

/**
 * Wraps every successful response in `{ success, data, timestamp }`.
 *
 * Keys listed in `redactKeys` are removed from the payload at any depth, as a
 * backstop so that a column such as a password hash can never reach a client
 * even when a handler returns a raw entity.
 */
@Injectable()
export class ResponseInterceptor<T>
  implements NestInterceptor<T, ResponseEnvelope<T>>
{
  private readonly redactKeys: ReadonlySet<string>;

  constructor(redactKeys: readonly string[] = []) {
    this.redactKeys = new Set(redactKeys);
  }

  intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Observable<ResponseEnvelope<T>> {
    return next.handle().pipe(
      map((data: T) => ({
        success: true,
        data:
          this.redactKeys.size > 0
            ? (redact(data, this.redactKeys, new WeakMap()) as T)
            : data,
        timestamp: new Date().toISOString(),
      })),
    );
  }
}

function redact(
  value: unknown,
  keys: ReadonlySet<string>,
  seen: WeakMap<object, unknown>,
): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (
    value instanceof Date ||
    ArrayBuffer.isView(value) ||
    value instanceof ArrayBuffer
  ) {
    return value;
  }
  const known = seen.get(value);
  if (known !== undefined) {
    return known;
  }
  if (Array.isArray(value)) {
    const copy: unknown[] = [];
    seen.set(value, copy);
    for (const item of value) {
      copy.push(redact(item, keys, seen));
    }
    return copy;
  }
  // Leave objects that serialize themselves (toJSON), Maps and Sets alone.
  const proto = Object.getPrototypeOf(value);
  if (
    typeof (value as { toJSON?: unknown }).toJSON === 'function' ||
    value instanceof Map ||
    value instanceof Set
  ) {
    return value;
  }
  const copy: Record<string, unknown> = Object.create(
    proto === null ? null : Object.prototype,
  );
  seen.set(value, copy);
  for (const [key, child] of Object.entries(value)) {
    if (!keys.has(key)) {
      copy[key] = redact(child, keys, seen);
    }
  }
  return copy;
}
