import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

/** A status shown as a shape plus a word: `ok` filled disc, `fail` diamond, `warn` half disc, `none` ring. */
export function State({
  kind,
  className,
  ...props
}: HTMLAttributes<HTMLSpanElement> & { kind: 'ok' | 'fail' | 'warn' | 'none' }) {
  return <span className={cn('state text-sm', kind !== 'none' && kind, className)} {...props} />;
}
