import { HttpException, Inject, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Countersign, type VerifiedCall } from '../application/countersign.ts';
import { CountersignError } from '../domain/errors.ts';
import { HTTP_STATUS_BY_CODE } from './http-errors.ts';
import { COUNTERSIGN_OPTIONS, COUNTERSIGNED, VERIFIED_CALL, type CountersignedOptions } from './tokens.ts';
import type { CountersignModuleOptions } from './countersign.module.ts';

interface RequestLike {
  headers: Record<string, string | string[] | undefined>;
  [VERIFIED_CALL]?: VerifiedCall;
}

/**
 * Confirms (or rejects) the token sent in the request header before the handler runs,
 * and exposes the signed call through `@CountersignedCall()`. The handler never reads
 * tool arguments from the request.
 */
@Injectable()
export class CountersignGuard implements CanActivate {
  readonly #reflector: Reflector;
  readonly #options: CountersignModuleOptions;

  constructor(
    @Inject(Reflector) reflector: Reflector,
    @Inject(COUNTERSIGN_OPTIONS) options: CountersignModuleOptions,
  ) {
    this.#reflector = reflector;
    this.#options = options;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const route = this.#reflector.getAllAndOverride<CountersignedOptions | undefined>(COUNTERSIGNED, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!route) return true;
    const request = context.switchToHttp().getRequest<RequestLike>();
    const token = readHeader(request, this.#options.header ?? 'x-countersign-token');
    if (!token) throw httpError('missing_token', 'send the preview token in the request header');
    const audience = await this.#options.audience?.(context);
    request[VERIFIED_CALL] = await this.#spend(route, token, audience);
    return true;
  }

  async #spend(
    route: CountersignedOptions,
    token: string,
    audience: string | undefined,
  ): Promise<VerifiedCall> {
    const countersign: Countersign = this.#options.countersign;
    const spendOptions = {
      ...(route.tool === undefined ? {} : { tool: route.tool }),
      ...(audience === undefined ? {} : { audience }),
    };
    try {
      return route.action === 'reject'
        ? await countersign.reject(token, spendOptions)
        : await countersign.confirm(token, spendOptions);
    } catch (error) {
      if (error instanceof CountersignError) throw httpError(error.code, error.message);
      throw error;
    }
  }
}

function readHeader(request: RequestLike, name: string): string | undefined {
  const value = request.headers[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value;
}

function httpError(code: keyof typeof HTTP_STATUS_BY_CODE, message: string): HttpException {
  return new HttpException({ error: code, message }, HTTP_STATUS_BY_CODE[code]);
}
