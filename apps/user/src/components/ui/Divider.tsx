import type { HTMLAttributes } from 'react';
import { cn } from '../../lib/cn.js';

export function Divider({ className, ...props }: HTMLAttributes<HTMLHRElement>) {
  return (
    <hr
      className={cn('border-0 border-t border-[var(--sd-border)] my-2', className)}
      {...props}
    />
  );
}
