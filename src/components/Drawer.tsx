import React, { ReactNode, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ComponentTone } from '../utils/componentTone';
import { X } from 'lucide-react';
import { AppTheme } from '../utils/theme';

interface DrawerProps {
  isOpen: boolean;
  onClose: () => void;
  width?: number | string;
  children: ReactNode;
  tone?: ComponentTone;
  theme?: AppTheme;
  contentClassName?: string;
  panelClassName?: string;
  showCloseButton?: boolean;
}

export function Drawer({
  isOpen,
  onClose,
  width = 420,
  children,
  tone,
  theme,
  contentClassName,
  panelClassName,
  showCloseButton = true,
}: DrawerProps) {
  const [shouldRender, setShouldRender] = useState(isOpen);

  // Mount when opened
  useEffect(() => {
    if (isOpen) setShouldRender(true);
  }, [isOpen]);

  // Unmount AFTER close animation
  const handleAnimationEnd = (event: React.AnimationEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget) return;
    if (!isOpen) setShouldRender(false);
  };

  // Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [isOpen, onClose]);

  // Scroll lock
	useEffect(() => {
	  if (!isOpen) return;

	  const scrollbarWidth =
	    window.innerWidth - document.documentElement.clientWidth;

	  const prevOverflow = document.body.style.overflow;
	  const prevPaddingRight = document.body.style.paddingRight;

	  document.body.style.overflow = 'hidden';
	  document.body.style.paddingRight = `${scrollbarWidth}px`;

	  return () => {
	    document.body.style.overflow = prevOverflow;
	    document.body.style.paddingRight = prevPaddingRight;
	  };
	}, [isOpen]);

  if (!shouldRender) return null;

  return createPortal(
    <div data-theme={theme} style={{ display: 'contents' }}>
      <div
        className="drawer-backdrop"
        onPointerDown={onClose}
        style={{ opacity: isOpen ? 1 : 0 }}
      />

      <aside
        data-tone={tone}
        className={`drawer-panel color-context ${isOpen ? 'open' : 'closed'}${panelClassName ? ` ${panelClassName}` : ''}`}
        style={{ width }}
        onAnimationEnd={handleAnimationEnd}
      >
        {showCloseButton && <button className="drawer-close" onClick={onClose} aria-label="Close drawer">
          <X aria-hidden="true" size={22} />
        </button>}
        <div className={`drawer-content color-context--opaque${contentClassName ? ` ${contentClassName}` : ''}`}>{children}</div>
      </aside>
    </div>,
    document.body
  );
}
