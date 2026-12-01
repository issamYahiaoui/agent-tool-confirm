import {
  SetMetadata,
  UseGuards,
  applyDecorators,
  createParamDecorator,
  type ExecutionContext,
} from '@nestjs/common';
import type { VerifiedCall } from '../application/countersign.ts';
import { CountersignGuard } from './countersign.guard.ts';
import { COUNTERSIGNED, VERIFIED_CALL, type CountersignedOptions } from './tokens.ts';

/** Marks a handler as requiring a countersigned token, and binds the guard. */
export function Countersigned(options: CountersignedOptions = {}): MethodDecorator & ClassDecorator {
  return applyDecorators(SetMetadata(COUNTERSIGNED, options), UseGuards(CountersignGuard));
}

/** Injects the verified call: the arguments the human approved, read from the token. */
export const CountersignedCall = createParamDecorator(
  (_data: unknown, context: ExecutionContext): VerifiedCall => {
    const request = context.switchToHttp().getRequest<{ [VERIFIED_CALL]?: VerifiedCall }>();
    const verified = request[VERIFIED_CALL];
    if (!verified) throw new Error('@CountersignedCall() used on a route without @Countersigned()');
    return verified;
  },
);
