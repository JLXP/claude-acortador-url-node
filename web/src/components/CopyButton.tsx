import { useState } from 'react';

export function CopyButton({ text }: { text: string }) {
  const [label, setLabel] = useState('Copiar');

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setLabel('Copiado');
    } catch {
      setLabel('No se pudo copiar');
    }
    setTimeout(() => setLabel('Copiar'), 2000);
  }

  return (
    <button type="button" className="button-quiet" onClick={copy} aria-label={`${label} ${text}`}>
      {label}
    </button>
  );
}
