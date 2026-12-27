// src/hooks/useViewportWidth.ts
//
// Ancho de la ventana, para los paneles que muestran mas o menos cosas segun
// el lugar que tienen. Se actualiza cuando el usuario redimensiona.

import { useEffect, useState } from 'react';

export function useViewportWidth(): number {
  const [ancho, setAncho] = useState<number>(() =>
    typeof window === 'undefined' ? 1280 : window.innerWidth,
  );

  useEffect(() => {
    function alRedimensionar(): void {
      setAncho(window.innerWidth);
    }
    window.addEventListener('resize', alRedimensionar);
    return () => window.removeEventListener('resize', alRedimensionar);
  }, []);

  return ancho;
}
