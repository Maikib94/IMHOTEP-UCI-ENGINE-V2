// src/hooks/useEscapeToClose.ts
//
// Escape cierra el panel abierto. En una PC es lo que la mano espera, y
// ahorra buscar la cruz con el mouse en cada panel.
//
// Solo escucha mientras el panel esta abierto, asi que un panel cerrado no se
// come la tecla de nadie.

import { useEffect } from 'react';

export function useEscapeToClose(isOpen: boolean, onClose: () => void): void {
  useEffect(() => {
    if (!isOpen) return;
    function onKey(e: KeyboardEvent): void {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);
}
