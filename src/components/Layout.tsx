// src/components/Layout.tsx
import React from 'react';

type LayoutProps = {
  children: React.ReactNode;
  padded?: boolean;
  scrollable?: boolean;
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl';
  unboxed?: boolean;
};

export function Layout({
  children,
  padded = true,
  scrollable = false,
  maxWidth = 'md',
  unboxed = false,
}: LayoutProps) {
  const classNames = [
    'layout',
    'color-context',
    'color-context--raised',
    padded ? 'layout--padded' : '',
    scrollable ? 'layout--scrollable' : '',
    maxWidth ? `layout--${maxWidth}` : '',
    unboxed ? 'layout--unboxed' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return <div className={classNames}>{children}</div>;
}
