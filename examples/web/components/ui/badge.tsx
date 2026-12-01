import { cva, type VariantProps } from 'class-variance-authority';
import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

const badgeVariants = cva('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium', {
  variants: {
    variant: {
      default: 'bg-zinc-100 text-zinc-700',
      danger: 'bg-red-50 text-red-700 ring-1 ring-red-200',
      success: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200',
      accent: 'bg-violet-50 text-violet-700 ring-1 ring-violet-200',
    },
  },
  defaultVariants: { variant: 'default' },
});

export function Badge({
  className,
  variant,
  ...props
}: HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
