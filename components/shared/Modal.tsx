import React from 'react';
import { X } from '@phosphor-icons/react';
import { BottomSheet } from './BottomSheet';

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  children: React.ReactNode;
  maxWidth?: string; // e.g. 'max-w-[440px]'
  className?: string;
  showCloseButton?: boolean;
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  children,
  maxWidth = 'max-w-[440px]',
  className = '',
  showCloseButton = true,
}) => {
  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      maxWidthClass={maxWidth}
      desktopCentered={true}
      panelClassName={className}
    >
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 sm:px-6 pt-1 sm:pt-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] sm:pb-5 space-y-4 sm:space-y-5">
        {/* Header (No bottom divider) */}
        {(title || showCloseButton) && (
          <div className="flex items-center justify-between gap-4">
            {title ? (
              <h3 className="text-base font-semibold text-[var(--text-primary)]">
                {title}
              </h3>
            ) : <div />}

            {showCloseButton && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close dialog"
                className="w-10 h-10 sm:w-8 sm:h-8 rounded-[8px] sm:rounded-[6px] border border-[var(--border-default)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] active:scale-95 active:bg-[var(--bg-subtle)] transition-transform duration-100 ease-out cursor-pointer shrink-0"
              >
                <X size={16} strokeWidth={1.5} />
              </button>
            )}
          </div>
        )}

        {/* Modal Body & Actions */}
        <div>
          {children}
        </div>
      </div>
    </BottomSheet>
  );
};
