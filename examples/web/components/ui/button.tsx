import { cva, type VariantProps } from 'class-variance-authority';
import type { ButtonHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

// Pills. One filled button per view (`default`); the others are outlined or plain.
const buttonVariants = cva(
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-full border px-5 py-2 text-center text-[15px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45',
  {
    variants: {
      variant: {
        default: 'border-fg bg-fg text-on-fg hover:border-fg-strong hover:bg-fg-strong',
        outline: 'border-rule-strong bg-transparent text-fg hover:border-fg hover:bg-surface-2',
        ghost: 'border-transparent bg-transparent text-fg hover:bg-surface-2',
      },
    },
    defaultVariants: { variant: 'default' },
  },
);

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonVariants>;

export function Button({ className, variant, ...props }: ButtonProps) {
  return <button className={cn(buttonVariants({ variant }), className)} {...props} />;
}
