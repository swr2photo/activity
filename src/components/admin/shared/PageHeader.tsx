import React from 'react';
import { cn } from '@/lib/utils';

export interface PageHeaderProps {
  title: string;
  subtitle?: string | React.ReactNode;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

/** หัวหน้าแอดมิน — ไอคอนสีธีม (ไม่มีพื้นหลัง) + แอนิเมชันเข้า */
export function PageHeader({ title, subtitle, icon, actions, className }: PageHeaderProps) {
  return (
    <div
      className={cn(
        'relative flex w-full min-w-0 max-w-full animate-fade-down flex-col items-start justify-between gap-3 pb-1 sm:gap-4 md:flex-row md:items-center',
        className
      )}
    >
      <div className="flex min-w-0 max-w-full flex-1 items-center gap-2.5 sm:gap-3">
        {icon && (
          // ไอคอนสีธีม ไม่มีกล่องพื้นหลัง
          <div className="flex shrink-0 animate-pop-in items-center text-primary [&_svg]:h-6 [&_svg]:w-6 sm:[&_svg]:h-7 sm:[&_svg]:w-7">{icon}</div>
        )}
        <div className="min-w-0 flex-1 overflow-hidden">
          <h1 className="truncate text-xl font-extrabold tracking-tight text-foreground sm:text-2xl">
            {title}
          </h1>
          {subtitle && <div className="truncate text-sm text-muted-foreground">{subtitle}</div>}
        </div>
      </div>
      {actions && (
        <div className="flex w-full min-w-0 max-w-full shrink-0 flex-wrap gap-2 md:w-auto">{actions}</div>
      )}
    </div>
  );
}
